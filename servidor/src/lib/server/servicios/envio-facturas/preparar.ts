import { capturaRepositorio } from '../../repositorios/index.ts';
import { obtenerConfiguracionFacturacion } from '../../repositorios/configuracion.ts';
import {
	buscarIdentidadCorreo,
	remitentePredeterminado
} from '../../repositorios/correo.ts';
import * as enviosRepo from '../../repositorios/envios-facturacion.ts';
import {
	agruparEnvios,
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

export async function prepararEnvio(datos: {
	loteCapturaId: number;
	asunto?: string | null;
	mensaje?: string | null;
	cuentaId?: number | null;
	aliasId?: number | null;
	usuarioId: string | null;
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
			esNotaCredito: fila.esNotaCredito
		});
	}

	const grupos = agruparEnvios(facturas, servicios).filter((grupo) => grupo.facturas.length > 0);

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
