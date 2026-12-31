import { spawn } from 'node:child_process';
import { mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
	capturaRepositorio,
	comprobantesRepositorio,
	serviciosRepositorio
} from '../../repositorios/index.ts';
import { obtenerAccesosZureo } from '../../repositorios/configuracion.ts';
import { matchearDiario, type FilaDiario, type FacturaLote } from './matcher.ts';
import {
	claveComprobante,
	marcarComprobantesDuplicados,
	ventanaPeriodosDe
} from './comprobantes.ts';
import { contarFaltantesPdf, faltaPdf } from './bandeja.ts';
import { almacenCarpetasDrizzle } from '../../repositorios/drive-carpetas.ts';
import { repositorioDocumentosDrizzle } from '../../repositorios/documentos.ts';
import { obtenerConexionDriveActiva } from '../../repositorios/drive.ts';
import { clienteDriveActivo } from '../drive.ts';
import { subirDocumento } from '../documentos-archivos.ts';
import { existeEntidadDocumento } from '../documentos-entidades.ts';
import { prepararEnvio } from '../envio-facturas/preparar.ts';

/**
 * Servicio: job de captura en segundo plano.
 *
 * Orquesta al worker Python (una sesión: diario → espera del matcheo → PDFs)
 * y al backend (parsear, matchear, guardar masivo y subir a Drive). Todo
 * corre fuera del request: la UI solo observa el estado del lote.
 *
 * Cierre: un lote solo queda CERRADO cuando TODOS sus comprobantes tienen
 * número y PDF archivado. Si falta alguno, queda en ERROR con el conteo y se
 * puede reintentar sin volver a capturar lo que ya está bien.
 */

export function directorioTrabajo(): string {
	return process.env.ZUREO_TRABAJO_DIR ?? path.join(process.cwd(), 'trabajo-zureo');
}

function scriptWorker(): string {
	return (
		process.env.ZUREO_WORKER_SCRIPT ?? path.join(process.cwd(), '..', 'worker-zureo', 'captura.py')
	);
}

function pythonWorker(): string {
	return process.env.ZUREO_PYTHON ?? 'python';
}

function comandoWorker(
	directorio: string,
	soloPdfs = false
): { comando: string; args: string[] } {
	const args = [scriptWorker(), 'capturar-lote', '--directorio', directorio];
	if (soloPdfs) args.push('--solo-pdfs');
	return { comando: pythonWorker(), args };
}

const dormir = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

interface ResumenWorker {
	facturas: { numero: string; estado: string; archivo: string; detalle: string }[];
	error?: string;
}

async function esperarArchivo(
	ruta: string,
	tiempoLimiteMs: number,
	mensaje: string
): Promise<void> {
	const limite = Date.now() + tiempoLimiteMs;
	while (Date.now() < limite) {
		try {
			await readFile(ruta, 'utf-8');
			return;
		} catch {
			await dormir(2000);
		}
	}
	throw new Error(mensaje);
}

/**
 * Espera el diario, pero si el worker escribe un resultado con error antes,
 * falla rápido con ese mensaje en vez de agotar el tiempo.
 */
async function esperarFase1(directorio: string, tiempoLimiteMs: number): Promise<void> {
	const fase1 = path.join(directorio, 'fase1.json');
	const resultado = path.join(directorio, 'resultado.json');
	const limite = Date.now() + tiempoLimiteMs;

	while (Date.now() < limite) {
		try {
			await readFile(fase1, 'utf-8');
			return;
		} catch {
			// sigue esperando
		}
		try {
			const crudo = await readFile(resultado, 'utf-8');
			const datos = JSON.parse(crudo) as { error?: string };
			if (datos.error) throw new Error(`El worker falló: ${datos.error}`);
		} catch (error) {
			if ((error as Error).message.startsWith('El worker falló')) throw error;
		}
		await dormir(2000);
	}
	throw new Error('El worker no descargó el diario a tiempo (3 min)');
}

/**
 * Lanza la captura de un lote: prepara el directorio, deja el pedido para el
 * worker (contenedor o proceso host) y monitorea el ciclo completo en segundo
 * plano. La respuesta vuelve apenas el pedido queda escrito.
 */
export async function iniciarCaptura(
	loteId: number,
	usuarioId: string | null
): Promise<{ ok: true } | { error: string }> {
	try {
		const detalle = await capturaRepositorio.obtenerLote(loteId);
		if (!detalle) return { error: 'Lote no encontrado' };
		const { lote } = detalle;

		if (lote.estado !== 'ESPERA') return { error: 'El lote ya está en proceso o terminó' };
		if (!lote.fechaDesde || !lote.fechaHasta) return { error: 'Faltan las fechas del lote' };

		const accesos = await obtenerAccesosZureo();
		if (!accesos) {
			return { error: 'Faltan los accesos a Zureo en Configuración → Facturación' };
		}

		const drive = await obtenerConexionDriveActiva().catch(() => undefined);
		if (!drive) {
			return {
				error: 'No hay una conexión de Drive activa. Conectala en Configuración → Documentos'
			};
		}

		const directorio = path.join(directorioTrabajo(), `lote-${loteId}`);
		await mkdir(path.join(directorio, 'pdfs'), { recursive: true });

		for (const archivo of [
			'numeros.json',
			'resultado.json',
			'fase1.json',
			'diario.json',
			'progreso.json',
			'log.txt',
			'modo.json',
			'.lock',
			'.procesado'
		]) {
			await unlink(path.join(directorio, archivo)).catch(() => {});
		}

		// Fechas: el diario se consulta en formato dd/mm/yyyy (el worker convierte).
		await writeFile(
			path.join(directorio, 'trabajo.json'),
			JSON.stringify({
				fechaDesde: aDdMmYyyy(lote.fechaDesde),
				fechaHasta: aDdMmYyyy(lote.fechaHasta)
			}),
			'utf-8'
		);
		await writeFile(
			path.join(directorio, 'credenciales.json'),
			JSON.stringify({ rut: accesos.rut, usuario: accesos.usuario, password: accesos.password }),
			{ encoding: 'utf-8', mode: 0o600 }
		);

		await capturaRepositorio.actualizarLote(loteId, { estado: 'EN_PROCESO', error: null });
		await capturaRepositorio.agregarLog(loteId, 'Job encolado: pedido escrito para el worker');

		lanzarWorkerHost(directorio, false, accesos);

		void monitorearJob(loteId, usuarioId, directorio).catch(async (error) => {
			await capturaRepositorio.agregarLog(loteId, `ERROR: ${(error as Error).message}`);
			await capturaRepositorio.actualizarLote(loteId, {
				estado: 'ERROR',
				error: (error as Error).message
			});
		});

		return { ok: true };
	} catch (error) {
		const mensaje = `No se pudo iniciar la captura: ${(error as Error).message}`;
		await capturaRepositorio.agregarLog(loteId, `ERROR: ${mensaje}`).catch(() => {});
		return { error: mensaje };
	}
}

function aDdMmYyyy(fecha: string): string {
	const [anio, mes, dia] = fecha.split('-');
	return `${dia}/${mes}/${anio}`;
}

/**
 * En desarrollo en el host (sin contenedor worker) se puede lanzar el proceso
 * directo definiendo ZUREO_WORKER_CMD (p. ej. "python3"). En Docker el worker
 * es un contenedor que vigila el volumen compartido.
 */
function lanzarWorkerHost(
	directorio: string,
	soloPdfs: boolean,
	accesos: { url: string; rut: string; usuario: string; password: string }
): void {
	if (!process.env.ZUREO_WORKER_CMD) return;

	const { comando, args } = comandoWorker(directorio, soloPdfs);
	const proceso = spawn(comando, args, {
		stdio: 'ignore',
		env: {
			...process.env,
			ZUREO_URL: accesos.url,
			ZUREO_RUT: accesos.rut,
			ZUREO_USUARIO: accesos.usuario,
			ZUREO_PASSWORD: accesos.password
		}
	});
	proceso.on('error', () => {
		// El monitoreo detecta el timeout y deja el error en el lote.
	});
}

/** Monitorea el ciclo completo del lote y persiste cada fase. */
async function monitorearJob(
	loteId: number,
	usuarioId: string | null,
	directorio: string
): Promise<void> {
	// ---- Fase 1: diario descargado y parseado por el worker ----
	await esperarFase1(directorio, 180_000);

	const diarioCrudo = JSON.parse(
		await readFile(path.join(directorio, 'diario.json'), 'utf-8')
	) as { filas: FilaDiario[] };
	await capturaRepositorio.agregarLog(
		loteId,
		`Diario descargado y parseado (${diarioCrudo.filas.length} filas)`
	);

	// ---- Matcheo (la sesión del worker queda abierta) ----
	const detalle = await capturaRepositorio.obtenerLote(loteId);
	if (!detalle) throw new Error('El lote desapareció durante la captura');

	const filasFacturas = await capturaRepositorio.facturasDeEmision(detalle.lote.emisionId);
	const facturas = filasFacturas.map(
		(fila): FacturaLote => ({
			facturaId: fila.facturaId,
			orden: fila.orden ?? 0,
			contactoFacturacion: fila.contactoFacturacion,
			numeracion: fila.numeracion,
			neto: fila.neto,
			moneda: fila.moneda,
			tipoAbreviatura: fila.tipoZureoAbreviatura ?? fila.tipoAbreviatura,
			comentarioGeneral: fila.comentarioGeneral
		})
	);

	// RUT que el maestro comparte entre sucursales: el matcher no puede usarlo
	// solo para decidir a cuál pertenece un comprobante.
	const rutsCompartidos = await serviciosRepositorio.numeracionesCompartidas();
	const resultados = matchearDiario(diarioCrudo.filas, facturas, { rutsCompartidos });

	// Comprobantes ya ocupados en la ventana (período de la factura + 2 meses):
	// si el matcheo automático cae en uno repetido, se degrada a REVISAR y se
	// conserva la serie/número tentativos para que el usuario lo vea y resuelva.
	const periodosVentana = ventanaPeriodosDe(filasFacturas.map((fila) => fila.periodo));
	const ocupados = await comprobantesRepositorio.comprobantesOcupados(
		periodosVentana,
		filasFacturas.map((fila) => fila.facturaId)
	);
	const duplicados = marcarComprobantesDuplicados(resultados, ocupados);

	// ALCANCE: solo las facturas de la emisión; las notas de crédito solo si
	// anulan una factura del lote. Todo lo demás del diario se ignora.
	const resultadosLote = resultados.filter(
		(r) => r.facturaId !== null || (r.esNotaCredito && r.facturaAnuladaId !== null)
	);

	const numeros = [
		...new Set(
			resultadosLote
				.filter((r) => r.n !== '' && r.matchTipo !== 'REVISAR')
				.map((r) => r.numero)
		)
	];
	await writeFile(
		path.join(directorio, 'numeros.json'),
		JSON.stringify({ numeros }, null, 2),
		'utf-8'
	);

	const filasNuevas = resultadosLote.map((r) => ({
		facturaId: r.facturaId,
		serie: r.serie || null,
		numero: r.numero || null,
		moneda: r.moneda,
		iva: r.iva !== null ? String(r.iva) : null,
		redondeo: r.redondeo !== null ? String(r.redondeo) : null,
		tipoZureo: r.tipoZureo || null,
		tipoVerificado: r.tipoVerificado,
		matchTipo: r.matchTipo,
		esNotaCredito: r.esNotaCredito,
		facturaAnuladaId: r.facturaAnuladaId,
		estadoDescarga: 'PENDIENTE' as const,
		error: r.motivo
	}));

	await capturaRepositorio.reemplazarFilas(loteId, filasNuevas);
	const matchedLote = resultadosLote.filter(
		(r) => r.facturaId !== null && r.matchTipo !== 'REVISAR'
	).length;
	const revisarLote = resultadosLote.filter((r) => r.matchTipo === 'REVISAR').length;
	await capturaRepositorio.actualizarLote(loteId, {
		estado: 'MATCHED',
		total: resultadosLote.length,
		matched: matchedLote,
		revisar: revisarLote,
		error: null
	});
	await capturaRepositorio.agregarLog(
		loteId,
		`Matcheo: ${resultadosLote.length} filas del lote · ${matchedLote} match · ${revisarLote} revisar · ${numeros.length} comprobantes a descargar${
			duplicados > 0 ? ` · ${duplicados} duplicado(s)` : ''
		}`
	);

	// ---- Fase 2: PDFs descargados por el worker ----
	await esperarArchivo(
		path.join(directorio, 'resultado.json'),
		1_800_000,
		'El worker no terminó la descarga de PDFs a tiempo (30 min)'
	);

	const resumen = JSON.parse(
		await readFile(path.join(directorio, 'resultado.json'), 'utf-8')
	) as ResumenWorker;

	if (resumen.error) {
		await capturaRepositorio.agregarLog(loteId, `ERROR del worker: ${resumen.error}`);
		await capturaRepositorio.actualizarLote(loteId, {
			estado: 'ERROR',
			error: `El worker falló: ${resumen.error}`
		});
		return;
	}

	await capturaRepositorio.actualizarLote(loteId, { estado: 'ARCHIVANDO', error: null });
	await capturaRepositorio.agregarLog(loteId, 'Subiendo PDFs a Drive…');
	const archivo = await archivarPdfsDelLote({ loteId, directorio, resumen, usuarioId });

	// ---- Guardado masivo: numeración + estados (una transacción por fase) ----
	const filas = await capturaRepositorio.filasDelLote(loteId);
	const filaPorComprobante = new Map(
		filas
			.filter((fila) => fila.serie && fila.numero)
			.map((fila) => [claveComprobante(fila.serie, fila.numero), fila])
	);

	const cambiosNumeracion = resultados
		.filter(
			(r) =>
				(r.facturaId !== null && r.matchTipo !== 'REVISAR') ||
				(r.esNotaCredito && r.facturaAnuladaId !== null)
		)
		.map((r) => {
			const fila = filaPorComprobante.get(claveComprobante(r.serie, r.numero));
			if (!fila) return null;
			return {
				filaId: fila.id,
				facturaId: r.facturaId,
				serie: r.serie,
				numero: r.numero,
				esNotaCredito: r.esNotaCredito,
				anuladaPorNota: r.anuladaPorNota ?? null
			};
		})
		.filter((c): c is NonNullable<typeof c> => c !== null);

	await capturaRepositorio.aplicarNumeracion(loteId, usuarioId, cambiosNumeracion);

	await capturaRepositorio.agregarLog(
		loteId,
		`PDFs: ${archivo.archivados} archivados · ${archivo.conProblemas} con problemas`
	);
	await cerrarLote(loteId, usuarioId);
}

/**
 * Archiva en Drive los PDFs del resumen del worker y actualiza el estado de
 * descarga de cada fila. No toca la numeración: es idempotente y se puede
 * repetir en un reintento.
 */
export async function archivarPdfsDelLote(datos: {
	loteId: number;
	directorio: string;
	resumen: ResumenWorker;
	usuarioId: string | null;
}): Promise<{ archivados: number; conProblemas: number }> {
	const filas = await capturaRepositorio.filasDelLote(datos.loteId);
	const filaPorNumero = new Map(
		filas.filter((fila) => fila.numero).map((fila) => [fila.numero as string, fila])
	);

	const descargas: {
		numero: string;
		estadoDescarga: 'DESCARGADO' | 'FALLIDO' | 'NO_ENCONTRADA';
		error?: string | null;
	}[] = [];

	for (const item of datos.resumen.facturas) {
		const fila = filaPorNumero.get(item.numero);
		if (!fila) continue;

		if (item.estado === 'OK') {
			try {
				const entidadId = fila.facturaId ?? fila.facturaAnuladaId ?? null;
				if (entidadId !== null) {
					const documentoId = await archivarPdf(
						datos.directorio,
						item,
						entidadId,
						datos.usuarioId
					);
					await capturaRepositorio.actualizarDocumentoFila(fila.id, documentoId);
				}
				descargas.push({ numero: item.numero, estadoDescarga: 'DESCARGADO' });
			} catch (error) {
				descargas.push({
					numero: item.numero,
					estadoDescarga: 'FALLIDO',
					error: (error as Error).message
				});
			}
		} else if (item.estado === 'NO ENCONTRADA') {
			descargas.push({ numero: item.numero, estadoDescarga: 'NO_ENCONTRADA' });
		} else {
			descargas.push({ numero: item.numero, estadoDescarga: 'FALLIDO', error: item.detalle });
		}
	}

	await capturaRepositorio.actualizarDescargas(datos.loteId, descargas);
	const archivados = descargas.filter((d) => d.estadoDescarga === 'DESCARGADO').length;
	return { archivados, conProblemas: descargas.length - archivados };
}

/**
 * Cierra el lote solo si todos los comprobantes tienen su PDF. Si falta
 * alguno, lo deja en ERROR con el conteo para poder reintentar.
 */
export async function cerrarLote(
	loteId: number,
	usuarioId: string | null
): Promise<{ cerrado: boolean; pendientes: number }> {
	const filas = await capturaRepositorio.filasDelLote(loteId);
	const pendientes = contarFaltantesPdf(filas);
	const ok = filas.filter((fila) => fila.documentoId !== null).length;

	if (pendientes > 0) {
		await capturaRepositorio.actualizarLote(loteId, {
			estado: 'ERROR',
			ok,
			error: `Captura incompleta: ${pendientes} comprobante(s) sin PDF. Reintentá los pendientes o resolvelos a mano.`
		});
		await capturaRepositorio.agregarLog(
			loteId,
			`Lote abierto: ${pendientes} comprobante(s) sin PDF`
		);
		return { cerrado: false, pendientes };
	}

	await capturaRepositorio.actualizarLote(loteId, { estado: 'CERRADO', ok, error: null });
	await capturaRepositorio.agregarLog(loteId, 'Lote CERRADO');

	try {
		const preparado = await prepararEnvio({ loteCapturaId: loteId, usuarioId });
		await capturaRepositorio.agregarLog(
			loteId,
			`Envío preparado: ${preparado.grupos} mails · ${preparado.comprobantes} comprobantes · ${preparado.yaEnviados} ya enviados`
		);
	} catch (error) {
		await capturaRepositorio.agregarLog(
			loteId,
			`No se pudo preparar el envío: ${(error as Error).message}`
		);
	}

	return { cerrado: true, pendientes: 0 };
}

export interface ResultadoReintento {
	ok: boolean;
	modo?: 'archivos' | 'descargas';
	pendientes?: number;
	error?: string;
	codigo?: 'DRIVE' | 'SIN_NUMERO' | 'SIN_PENDIENTES' | 'EN_CURSO';
}

/**
 * Reintenta solo lo que falta de un lote ya capturado:
 * - Si el PDF ya está en el directorio del lote, reintenta únicamente el
 *   archivado en Drive (no vuelve a Zureo).
 * - Si falta el PDF, encola al worker en modo solo-PDFs con los números ya
 *   matcheados, sin volver a descargar el diario.
 *
 * No renumera ni reemplaza filas. Es seguro repetirlo.
 */
export async function reintentarPendientes(
	loteId: number,
	usuarioId: string | null
): Promise<ResultadoReintento> {
	const detalle = await capturaRepositorio.obtenerLote(loteId);
	if (!detalle) return { ok: false, error: 'Lote no encontrado' };

	if (['EN_PROCESO', 'MATCHED', 'DESCARGANDO', 'ARCHIVANDO'].includes(detalle.lote.estado)) {
		return { ok: false, codigo: 'EN_CURSO', error: 'El lote todavía está procesando' };
	}

	const filas = await capturaRepositorio.filasDelLote(loteId);
	const pendientes = filas.filter((fila) => faltaPdf(fila));
	if (pendientes.length === 0) {
		const cierre = await cerrarLote(loteId, usuarioId);
		return { ok: true, modo: 'archivos', pendientes: cierre.pendientes };
	}

	const sinNumero = pendientes.filter((fila) => !fila.numero);
	if (sinNumero.length > 0) {
		return {
			ok: false,
			codigo: 'SIN_NUMERO',
			error: `Hay ${sinNumero.length} comprobante(s) sin número. Resolvelos a mano antes de reintentar.`
		};
	}

	const drive = await obtenerConexionDriveActiva().catch(() => undefined);
	if (!drive) {
		return {
			ok: false,
			codigo: 'DRIVE',
			error: 'Drive no está autorizado. Reconectá la cuenta en Configuración → Documentos.'
		};
	}

	const accesos = await obtenerAccesosZureo();
	if (!accesos) {
		return {
			ok: false,
			codigo: 'DRIVE',
			error: 'Faltan los accesos a Zureo en Configuración → Facturación.'
		};
	}

	const directorio = path.join(directorioTrabajo(), `lote-${loteId}`);
	const resumenPrevio = await leerResumen(directorio);
	const enDisco: ResumenWorker['facturas'] = [];
	const aDescargar: string[] = [];

	for (const fila of pendientes) {
		const item = resumenPrevio?.facturas.find(
			(candidato) => candidato.numero === fila.numero && candidato.estado === 'OK'
		);
		if (item && (await existePdf(directorio, item.archivo))) enDisco.push(item);
		else aDescargar.push(fila.numero as string);
	}

	if (aDescargar.length === 0) {
		await capturaRepositorio.actualizarLote(loteId, { estado: 'ARCHIVANDO', error: null });
		await capturaRepositorio.agregarLog(
			loteId,
			`Reintento de archivado: ${enDisco.length} PDF(s) ya descargados`
		);
		await archivarPdfsDelLote({
			loteId,
			directorio,
			resumen: { facturas: enDisco },
			usuarioId
		});
		const cierre = await cerrarLote(loteId, usuarioId);
		return { ok: true, modo: 'archivos', pendientes: cierre.pendientes };
	}

	await escribirPedidoReintento({
		directorio,
		fechaDesde: detalle.lote.fechaDesde,
		fechaHasta: detalle.lote.fechaHasta,
		numeros: aDescargar,
		accesos
	});
	await capturaRepositorio.actualizarLote(loteId, { estado: 'EN_PROCESO', error: null });
	await capturaRepositorio.agregarLog(
		loteId,
		`Reintento de descargas: ${aDescargar.length} PDF(s) pendientes · ${enDisco.length} ya en disco`
	);

	lanzarWorkerHost(directorio, true, accesos);
	void monitorearReintento(loteId, usuarioId, directorio, enDisco).catch(async (error) => {
		await capturaRepositorio.agregarLog(loteId, `ERROR: ${(error as Error).message}`);
		await capturaRepositorio.actualizarLote(loteId, {
			estado: 'ERROR',
			error: (error as Error).message
		});
	});

	return { ok: true, modo: 'descargas', pendientes: pendientes.length };
}

async function escribirPedidoReintento(datos: {
	directorio: string;
	fechaDesde: string | null;
	fechaHasta: string | null;
	numeros: string[];
	accesos: { url: string; rut: string; usuario: string; password: string };
}): Promise<void> {
	if (!datos.fechaDesde || !datos.fechaHasta) {
		throw new Error('El lote no tiene fechas guardadas para reintentar');
	}

	await mkdir(path.join(datos.directorio, 'pdfs'), { recursive: true });
	await writeFile(
		path.join(datos.directorio, 'trabajo.json'),
		JSON.stringify({
			fechaDesde: aDdMmYyyy(datos.fechaDesde),
			fechaHasta: aDdMmYyyy(datos.fechaHasta)
		}),
		'utf-8'
	);
	await writeFile(
		path.join(datos.directorio, 'credenciales.json'),
		JSON.stringify({
			rut: datos.accesos.rut,
			usuario: datos.accesos.usuario,
			password: datos.accesos.password
		}),
		{ encoding: 'utf-8', mode: 0o600 }
	);
	await writeFile(
		path.join(datos.directorio, 'numeros.json'),
		JSON.stringify({ numeros: datos.numeros }, null, 2),
		'utf-8'
	);
	await writeFile(
		path.join(datos.directorio, 'modo.json'),
		JSON.stringify({ soloPdfs: true }),
		'utf-8'
	);

	for (const archivo of ['resultado.json', '.procesado', '.lock']) {
		await unlink(path.join(datos.directorio, archivo)).catch(() => {});
	}
}

async function monitorearReintento(
	loteId: number,
	usuarioId: string | null,
	directorio: string,
	enDisco: ResumenWorker['facturas']
): Promise<void> {
	if (enDisco.length > 0) {
		await archivarPdfsDelLote({
			loteId,
			directorio,
			resumen: { facturas: enDisco },
			usuarioId
		});
	}

	await esperarArchivo(
		path.join(directorio, 'resultado.json'),
		1_800_000,
		'El worker no terminó el reintento de PDFs a tiempo (30 min)'
	);

	const resumen = JSON.parse(
		await readFile(path.join(directorio, 'resultado.json'), 'utf-8')
	) as ResumenWorker;

	if (resumen.error) throw new Error(`El worker falló: ${resumen.error}`);

	await capturaRepositorio.actualizarLote(loteId, { estado: 'ARCHIVANDO', error: null });
	await archivarPdfsDelLote({ loteId, directorio, resumen, usuarioId });
	await cerrarLote(loteId, usuarioId);
}

async function leerResumen(directorio: string): Promise<ResumenWorker | null> {
	try {
		return JSON.parse(
			await readFile(path.join(directorio, 'resultado.json'), 'utf-8')
		) as ResumenWorker;
	} catch {
		return null;
	}
}

async function existePdf(directorio: string, archivo: string): Promise<boolean> {
	if (!archivo) return false;
	try {
		await stat(path.join(directorio, 'pdfs', path.basename(archivo)));
		return true;
	} catch {
		return false;
	}
}

/**
 * Sube el PDF a Drive (documentos + drive_carpetas) y devuelve el id del
 * documento. El llamador garantiza que la entidad existe.
 */
async function archivarPdf(
	directorio: string,
	item: { archivo: string },
	entidadId: number,
	usuarioId: string | null
): Promise<number> {
	// El worker devuelve rutas absolutas de SU contenedor: se usa solo el
	// nombre y se resuelve contra el directorio compartido del backend.
	const nombreArchivo = path.basename(item.archivo || 'desconocido.pdf');
	const ruta = path.join(directorio, 'pdfs', nombreArchivo);
	const contenido = await readFile(ruta);

	const { conexion, cliente } = await clienteDriveActivo();
	const documento = await subirDocumento(
		{
			contenido,
			nombreOriginal: path.basename(ruta),
			mime: 'application/pdf',
			modulo: 'FACTURACION',
			entidadTipo: 'FACTURA',
			entidadId,
			usuarioId: usuarioId ?? 'captura',
			// El comprobante capturado es el adjunto principal del correo y se
			// distingue de los archivos manuales para la obligatoriedad.
			enviarPorCorreo: true,
			origen: 'CAPTURA'
		},
		{
			conexion,
			cliente,
			almacenCarpetas: almacenCarpetasDrizzle(),
			documentos: repositorioDocumentosDrizzle(),
			existeEntidad: existeEntidadDocumento
		}
	);
	return documento.id;
}
