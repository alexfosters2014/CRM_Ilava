import { spawn } from 'node:child_process';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { capturaRepositorio, serviciosRepositorio } from '../../repositorios/index.ts';
import { obtenerAccesosZureo } from '../../repositorios/configuracion.ts';
import {
	matchearDiario,
	type FilaDiario,
	type FacturaLote
} from './matcher.ts';
import { almacenCarpetasDrizzle } from '../../repositorios/drive-carpetas.ts';
import { repositorioDocumentosDrizzle } from '../../repositorios/documentos.ts';
import { obtenerConexionDriveActiva } from '../../repositorios/drive.ts';
import { clienteDriveActivo } from '../drive.ts';
import { normalizarRut } from '../normalizar.ts';
import { subirDocumento } from '../documentos-archivos.ts';
import { existeEntidadDocumento } from '../documentos-entidades.ts';
import { procesarEnvios } from './envio.ts';

/**
 * Servicio: job de captura en segundo plano.
 *
 * Orquesta al worker Python (una sesión: diario → espera del matcheo → PDFs)
 * y al backend (parsear, matchear, guardar masivo y subir a Drive). Todo
 * corre fuera del request: la UI solo observa el estado del lote.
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

function comandoWorker(directorio: string): { comando: string; args: string[] } {
	return {
		comando: pythonWorker(),
		args: [scriptWorker(), 'capturar-lote', '--directorio', directorio]
	};
}

const dormir = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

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
			return { error: 'No hay una conexión de Drive activa. Conectala en Configuración → Documentos' };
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
			'.lock',
			'.procesado'
		]) {
			await unlink(path.join(directorio, archivo)).catch(() => {});
		}

		// Fechas: el diario se consulta en formato dd/mm/yyyy (el worker convierte).
		const ddMM = (fecha: string) => {
			const [anio, mes, dia] = fecha.split('-');
			return `${dia}/${mes}/${anio}`;
		};

		await writeFile(
			path.join(directorio, 'trabajo.json'),
			JSON.stringify({ fechaDesde: ddMM(lote.fechaDesde), fechaHasta: ddMM(lote.fechaHasta) }),
			'utf-8'
		);
		await writeFile(
			path.join(directorio, 'credenciales.json'),
			JSON.stringify({ rut: accesos.rut, usuario: accesos.usuario, password: accesos.password }),
			{ encoding: 'utf-8', mode: 0o600 }
		);

		await capturaRepositorio.actualizarLote(loteId, { estado: 'EN_PROCESO', error: null });
		await capturaRepositorio.agregarLog(loteId, 'Job encolado: pedido escrito para el worker');

		// En desarrollo en el host (sin contenedor worker) se puede lanzar el
		// proceso directo definiendo ZUREO_WORKER_CMD (p. ej. "python3").
		// En Docker el worker es un contenedor que vigila el volumen compartido.
		if (process.env.ZUREO_WORKER_CMD) {
			const { comando, args } = comandoWorker(directorio);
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
			proceso.on('error', (error) => {
				void capturaRepositorio.actualizarLote(loteId, {
					estado: 'ERROR',
					error: `No se pudo lanzar el worker: ${error.message}`
				});
			});
		}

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

	const facturas = (await capturaRepositorio.facturasDeEmision(detalle.lote.emisionId)).map(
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

	// ALCANCE: solo las facturas de la emisión; las notas de crédito solo si
	// anulan una factura del lote. Todo lo demás del diario se ignora.
	const resultadosLote = resultados.filter(
		(r) => r.facturaId !== null || (r.esNotaCredito && r.facturaAnuladaId !== null)
	);

	const numeros = [...new Set(resultadosLote.filter((r) => r.n !== '').map((r) => r.numero))];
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
		estadoEnvio: null,
		error: r.motivo
	}));

	await capturaRepositorio.reemplazarFilas(loteId, filasNuevas);
	const matchedLote = resultadosLote.filter((r) => r.facturaId !== null && r.matchTipo !== 'REVISAR').length;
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
		`Matcheo: ${resultadosLote.length} filas del lote · ${matchedLote} match · ${revisarLote} revisar · ${numeros.length} comprobantes a descargar`
	);

	// ---- Fase 2: PDFs descargados por el worker ----
	await esperarArchivo(
		path.join(directorio, 'resultado.json'),
		1_800_000,
		'El worker no terminó la descarga de PDFs a tiempo (30 min)'
	);

	const resumen = JSON.parse(
		await readFile(path.join(directorio, 'resultado.json'), 'utf-8')
	) as { facturas: { numero: string; estado: string; archivo: string; detalle: string }[]; error?: string };

	if (resumen.error) {
		await capturaRepositorio.agregarLog(loteId, `ERROR del worker: ${resumen.error}`);
		await capturaRepositorio.actualizarLote(loteId, {
			estado: 'ERROR',
			error: `El worker falló: ${resumen.error}`
		});
		return;
	}

	const porNumero = new Map(
		resultados.filter((r) => r.numero !== '').map((r) => [r.numero, r])
	);
	const filas = await capturaRepositorio.filasDelLote(loteId);
	const filaPorNumero = new Map(filas.map((f) => [f.numero, f]));

	await capturaRepositorio.actualizarLote(loteId, { estado: 'ARCHIVANDO', error: null });
	await capturaRepositorio.agregarLog(loteId, 'Subiendo PDFs a Drive…');

	const descargas: { numero: string; estadoDescarga: 'DESCARGADO' | 'FALLIDO' | 'NO_ENCONTRADA'; error?: string | null }[] = [];

	for (const item of resumen.facturas) {
		const match = porNumero.get(item.numero);
		const fila = filaPorNumero.get(item.numero);
		if (!match || !fila) continue;

		if (item.estado === 'OK') {
			try {
				const documentoId = await archivarPdf(
					directorio,
					item,
					match,
					detalle.lote.emisionId,
					usuarioId
				);
				if (documentoId !== null) {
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

	await capturaRepositorio.actualizarDescargas(loteId, descargas);

	// ---- Guardado masivo: numeración + estados (una transacción por fase) ----
	// Regla de envío: un comprobante con numeración (RUT/CI) va directo por DGI y
	// no se manda por mail. Se mira la factura, no el nivel del matcher: el nombre
	// puede resolver el match aunque el comprobante tenga RUT.
	const facturasConNumeracion = new Set(
		facturas.filter((factura) => normalizarRut(factura.numeracion)).map((factura) => factura.facturaId)
	);
	const cambiosNumeracion = resultados
		.filter((r) => r.facturaId !== null || (r.esNotaCredito && r.facturaAnuladaId !== null))
		.map((r) => {
			const fila = filaPorNumero.get(r.numero);
			if (!fila) return null;
			return {
				filaId: fila.id,
				facturaId: r.facturaId,
				serie: r.serie,
				numero: r.numero,
				estadoEnvio: (
					r.esNotaCredito || (r.facturaId !== null && facturasConNumeracion.has(r.facturaId))
						? 'NO_ENVIA'
						: 'PENDIENTE'
				) as 'NO_ENVIA' | 'PENDIENTE',
				esNotaCredito: r.esNotaCredito,
				anuladaPorNota: r.anuladaPorNota ?? null
			};
		})
		.filter((c): c is NonNullable<typeof c> => c !== null);

	await capturaRepositorio.aplicarNumeracion(loteId, usuarioId, cambiosNumeracion);

	// ---- Envío selectivo (regla AUTO: RUT → NO_ENVIA, resto por SMTP) ----
	await capturaRepositorio.actualizarLote(loteId, { estado: 'ENVIANDO', error: null });
	await capturaRepositorio.agregarLog(loteId, 'Enviando comprobantes pendientes…');
	const envios = await procesarEnvios(loteId);
	await capturaRepositorio.agregarLog(
		loteId,
		`Envío: ${envios.enviados} enviados · ${envios.omitidos} NO_ENVIA · ${envios.fallidos} fallidos`
	);

	// ---- Cierre ----
	const ok = descargas.filter((d) => d.estadoDescarga === 'DESCARGADO').length;
	await capturaRepositorio.agregarLog(
		loteId,
		`PDFs: ${ok} archivados · ${descargas.filter((d) => d.estadoDescarga !== 'DESCARGADO').length} con problemas`
	);
	await capturaRepositorio.actualizarLote(loteId, { estado: 'CERRADO', ok, error: null });
	await capturaRepositorio.agregarLog(loteId, 'Lote CERRADO');
}

/**
 * Sube el PDF a Drive (documentos + drive_carpetas) y devuelve el id del
 * documento. Para notas de crédito sin factura del lote devuelve null (el
 * archivo queda en el directorio del lote).
 */
async function archivarPdf(
	directorio: string,
	item: { archivo: string },
	match: { facturaId: number | null; facturaAnuladaId: number | null },
	_emisionId: number,
	usuarioId: string | null
): Promise<number | null> {
	const entidadId = match.facturaId ?? match.facturaAnuladaId;
	if (entidadId === null) return null;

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
