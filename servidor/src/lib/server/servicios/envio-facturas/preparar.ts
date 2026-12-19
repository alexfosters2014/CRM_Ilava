import { capturaRepositorio } from '../../repositorios/index.ts';
import { obtenerConfiguracionFacturacion } from '../../repositorios/configuracion.ts';
import {
	buscarIdentidadCorreo,
	remitentePredeterminado
} from '../../repositorios/correo.ts';
import * as enviosRepo from '../../repositorios/envios-facturacion.ts';
import {
	agruparEnvios,
	hashDestino,
	normalizarDestinos,
	type FacturaEnvio,
	type GrupoEnvio
} from './agrupar.ts';
import { contarFaltantesPdf } from '../captura/bandeja.ts';

/**
 * Capa: Servicios — preparación del lote de envío.
 *
 * Toma el lote de captura cerrado, arma los grupos (servicio + destino) y los
 * persiste como borrador. No envía nada: eso lo hace la cola.
 */

export const ASUNTO_ENVIO_DEFAULT = 'Comprobantes {{periodo}} — Vector Seguridad S.A.';
export const MENSAJE_ENVIO_DEFAULT =
	'Hola {{contacto}}:\n\n' +
	'Adjuntamos {{cantidad}} comprobante(s) del período {{periodo}}:\n' +
	'{{comprobantes}}\n\n' +
	'Ante cualquier consulta, respondé este correo.\n\n' +
	'Saludos,\nFacturación — Vector Seguridad S.A.';

export interface ResultadoPreparacion {
	loteId: number;
	grupos: number;
	comprobantes: number;
	yaEnviados: number;
	sinServicio: number;
}

/**
 * Conserva los ajustes manuales de un borrador al regenerar los grupos:
 * destinatarios editados, asunto/mensaje por fila y exclusiones manuales.
 */
function aplicarAjustesExistentes(
	grupos: GrupoEnvio[],
	anteriores: Awaited<ReturnType<typeof enviosRepo.gruposDelLote>>
): void {
	const usados = new Set<number>();
	for (const grupo of grupos) {
		const hashNuevo = hashDestino(grupo.destinatarios);
		let anterior = anteriores.find(
			(item) =>
				!usados.has(item.id) &&
				item.servicioId === grupo.servicioId &&
				hashDestino(item.destinatarios) === hashNuevo &&
				(item.etiqueta ?? null) === (grupo.etiqueta ?? null)
		);
		if (!anterior) {
			anterior = anteriores.find(
				(item) =>
					!usados.has(item.id) &&
					item.servicioId === grupo.servicioId &&
					(item.destinatariosOverride ||
						item.excluidaManual ||
						item.asunto !== null ||
						item.mensaje !== null) &&
					((item.etiqueta ?? null) === (grupo.etiqueta ?? null) || grupo.etiqueta === null)
			);
		}
		if (!anterior) continue;
		usados.add(anterior.id);

		if (anterior.destinatariosOverride && anterior.destinatarios.length > 0) {
			grupo.destinatariosBase = [...grupo.destinatarios];
			grupo.destinatarios = [...anterior.destinatarios];
			grupo.destinatariosOverride = true;
			grupo.destinoHash = hashDestino(grupo.destinatarios);
		}
		if (anterior.asunto !== null) grupo.asunto = anterior.asunto;
		if (anterior.mensaje !== null) grupo.mensaje = anterior.mensaje;
		if (anterior.excluidaManual) {
			grupo.excluidaManual = true;
			grupo.incluida = false;
			grupo.estadoInicial = 'OMITIDO';
			grupo.motivo = null;
		}
	}
}

export async function prepararEnvio(datos: {
	loteCapturaId: number;
	asunto?: string | null;
	mensaje?: string | null;
	cuentaId?: number | null;
	aliasId?: number | null;
	usuarioId: string | null;
	/** Conserva ajustes por fila de un borrador existente (resincronización). */
	preservarAjustes?: boolean;
}): Promise<ResultadoPreparacion> {
	const detalle = await capturaRepositorio.obtenerLote(datos.loteCapturaId);
	if (!detalle) throw new enviosRepo.ErrorEnvioFacturacion('El lote de captura no existe');
	if (detalle.lote.estado !== 'CERRADO') {
		throw new enviosRepo.ErrorEnvioFacturacion(
			'El lote de captura todavía no terminó: esperá a que cierre para preparar el envío'
		);
	}

	// No se arma el envío con comprobantes sin PDF: primero se resuelve la
	// captura (reintento o carga manual).
	const filasLote = await capturaRepositorio.filasDelLote(datos.loteCapturaId);
	const pendientes = contarFaltantesPdf(filasLote);
	if (pendientes > 0) {
		throw new enviosRepo.ErrorEnvioFacturacion(
			`Faltan ${pendientes} comprobante(s) sin PDF: resolvé la captura antes de preparar el envío`
		);
	}

	const configuracion = await obtenerConfiguracionFacturacion();
	const asunto = datos.asunto?.trim() || configuracion.asuntoEnvio || ASUNTO_ENVIO_DEFAULT;
	const mensaje = datos.mensaje?.trim() || configuracion.mensajeEnvio || MENSAJE_ENVIO_DEFAULT;

	// Remitente: si la pantalla eligió uno, se valida; si no, el default global.
	let remitente;
	if (datos.cuentaId !== undefined || datos.aliasId !== undefined) {
		remitente = await buscarIdentidadCorreo(datos.cuentaId ?? 0, datos.aliasId ?? null);
		if (!remitente) {
			throw new enviosRepo.ErrorEnvioFacturacion(
				'Elegí un remitente válido: la cuenta o el alias no están activos'
			);
		}
	} else {
		remitente = await remitentePredeterminado();
	}

	const filas = await enviosRepo.filasParaEnvio(datos.loteCapturaId);
	const servicioIds = [
		...new Set(filas.map((fila) => fila.servicioId).filter((id): id is number => id !== null))
	];
	const [servicios, documentosPorFactura, yaEnviados] = await Promise.all([
		enviosRepo.serviciosParaEnvio(servicioIds),
		enviosRepo.documentosParaEnvio(datos.loteCapturaId),
		enviosRepo.comprobantesYaEnviados()
	]);

	let omitidosPorDuplicado = 0;
	let sinServicio = 0;
	const facturas: FacturaEnvio[] = [];

	for (const fila of filas) {
		if (fila.servicioId === null) {
			sinServicio += 1;
			continue;
		}

		const clave = fila.serie && fila.numero ? `${fila.serie}-${fila.numero}` : null;
		if (clave && yaEnviados.has(clave)) {
			omitidosPorDuplicado += 1;
			continue;
		}

		// Viaja el PDF capturado del comprobante y los manuales marcados.
		const adjuntos = (documentosPorFactura.get(fila.facturaDestinoId ?? -1) ?? [])
			.filter(
				(documento) => documento.enviarPorCorreo || documento.documentoId === fila.documentoId
			)
			.map((documento) => ({
				documentoId: documento.documentoId,
				nombre: documento.nombre,
				mime: documento.mime,
				bytes: documento.bytes
			}));

		facturas.push({
			filaId: fila.filaId,
			adjuntos,
			facturaId: fila.facturaId,
			servicioId: fila.servicioId,
			etiquetaEnvio: fila.etiquetaNombre ?? fila.etiquetaEnvio,
			etiquetaId: fila.etiquetaId,
			correoEnvio: fila.correoEnvio,
			serie: fila.serie,
			numero: fila.numero,
			documentoId: fila.documentoId,
			pdfDisponible: fila.documentoId !== null,
			esNotaCredito: fila.esNotaCredito,
			envioFactura: fila.envioFactura
		});
	}

	const grupos = agruparEnvios(facturas, servicios).filter((grupo) => grupo.facturas.length > 0);

	if (datos.preservarAjustes) {
		const existente = await enviosRepo.obtenerLoteDeCaptura(datos.loteCapturaId);
		if (existente?.estado === 'BORRADOR') {
			const anteriores = await enviosRepo.gruposDelLote(existente.id);
			aplicarAjustesExistentes(grupos, anteriores);
		}
	}

	const lote = await enviosRepo.crearBorrador({
		emisionId: detalle.lote.emisionId,
		loteCapturaId: datos.loteCapturaId,
		asunto,
		mensaje,
		cuentaId: remitente?.cuentaId ?? null,
		aliasId: remitente?.aliasId ?? null,
		usuarioId: datos.usuarioId
	});

	await enviosRepo.reemplazarGrupos(lote.id, grupos);

	return {
		loteId: lote.id,
		grupos: grupos.length,
		comprobantes: grupos.reduce((total, grupo) => total + grupo.facturas.length, 0),
		yaEnviados: omitidosPorDuplicado,
		sinServicio
	};
}

/**
 * Si un borrador tiene filas SIN_MAIL y el servicio ya recibió mails de
 * facturación/compartidos desde Servicios, regenera el borrador conservando
 * los ajustes manuales. Devuelve true si actualizó los grupos.
 */
export async function sincronizarEnvioPendiente(datos: {
	loteCapturaId: number;
	usuarioId: string | null;
}): Promise<boolean> {
	const existente = await enviosRepo.obtenerLoteDeCaptura(datos.loteCapturaId);
	if (!existente || existente.estado !== 'BORRADOR') return false;

	const actuales = await enviosRepo.gruposDelLote(existente.id);
	const sinMail = actuales.filter((grupo) => grupo.estado === 'SIN_MAIL');
	if (sinMail.length === 0) return false;

	const servicios = await enviosRepo.serviciosParaEnvio([
		...new Set(sinMail.map((grupo) => grupo.servicioId))
	]);
	const hayMailsNuevos = sinMail.some(
		(grupo) => (servicios.get(grupo.servicioId)?.mails.length ?? 0) > 0
	);
	if (!hayMailsNuevos) return false;

	await prepararEnvio({
		loteCapturaId: datos.loteCapturaId,
		asunto: existente.asunto,
		mensaje: existente.mensaje,
		...(existente.cuentaId !== null
			? { cuentaId: existente.cuentaId, aliasId: existente.aliasId }
			: {}),
		usuarioId: datos.usuarioId,
		preservarAjustes: true
	});
	return true;
}

/** Normaliza y valida destinatarios editados desde la pantalla. */
export function validarDestinatarios(valor: string[] | string): string[] {
	const mails = normalizarDestinos(valor);
	if (mails.length === 0) {
		throw new enviosRepo.ErrorEnvioFacturacion('Ingresá al menos un mail de destino');
	}
	const invalidos = mails.filter((mail) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail));
	if (invalidos.length > 0) {
		throw new enviosRepo.ErrorEnvioFacturacion(`Email inválido: ${invalidos.join(', ')}`);
	}
	return mails;
}

export type { GrupoEnvio };
