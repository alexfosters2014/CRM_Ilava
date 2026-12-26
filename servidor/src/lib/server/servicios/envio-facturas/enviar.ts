import { ErrorEnvioCorreo, enviarConCuenta } from '../../repositorios/correo.ts';
import * as enviosRepo from '../../repositorios/envios-facturacion.ts';
import { clasificarErrorCorreo } from '../correo-errores.ts';
import { clienteDriveActivo } from '../drive.ts';
import { sustituirVariables } from '../variables.ts';
import { mensajeAHtml } from './mensaje-html.ts';

/**
 * Capa: Servicios — envío de un grupo (un mail).
 *
 * Estados: PENDIENTE → CONFECCIONANDO (baja los adjuntos de Drive y valida)
 * → ENVIANDO (SMTP) → ENVIADO / FALLIDO. Un grupo incompleto no se envía.
 */

export interface ResultadoEnvio {
	estado: 'ENVIADO' | 'FALLIDO' | 'OMITIDO';
	loteId: number;
	error?: string;
	errorTipo?: string;
}

function valoresDelGrupo(datos: enviosRepo.DatosEnvio, comprobantes: { serie: string | null; numero: string | null }[]) {
	return {
		contacto: datos.envio.servicio,
		periodo: datos.envio.periodo ?? '',
		cantidad: String(comprobantes.length),
		comprobantes: comprobantes
			.map((comprobante) => `${comprobante.serie ?? ''}-${comprobante.numero ?? ''}`)
			.join(', '),
		etiqueta: datos.envio.etiqueta ?? datos.envio.servicio
	};
}

export async function enviarGrupo(envioId: number): Promise<ResultadoEnvio> {
	const datos = await enviosRepo.datosParaEnviar(envioId);
	if (!datos) {
		return { estado: 'FALLIDO', loteId: 0, error: 'El envío no existe' };
	}

	const loteId = datos.lote.id;

	// Defensa extra: aunque un grupo llegue a la cola, nunca se manda si tiene
	// facturas marcadas NO ENVIAR (DGI directo).
	if (await enviosRepo.grupoConFacturasNoEnviables(envioId)) {
		await enviosRepo.marcarEstado(envioId, 'OMITIDO', {
			error: 'Las facturas están marcadas para no enviarse por mail'
		});
		return { estado: 'OMITIDO', loteId, error: 'No enviar por mail' };
	}

	if (!datos.lote.cuentaId) {
		await enviosRepo.marcarEstado(envioId, 'FALLIDO', {
			error: 'No hay una cuenta SMTP configurada para el envío',
			errorTipo: 'CONFIGURACION'
		});
		return { estado: 'FALLIDO', loteId, error: 'Sin cuenta SMTP', errorTipo: 'CONFIGURACION' };
	}

	if (datos.envio.destinatarios.length === 0) {
		await enviosRepo.marcarEstado(envioId, 'SIN_MAIL', {
			error: 'El envío no tiene destinatarios'
		});
		return { estado: 'OMITIDO', loteId, error: 'Sin destinatarios' };
	}

	if (datos.adjuntos.length === 0) {
		await enviosRepo.marcarEstado(envioId, 'OMITIDO', {
			error: 'El envío no tiene archivos adjuntos'
		});
		return { estado: 'OMITIDO', loteId, error: 'Sin adjuntos' };
	}

	const faltantes = datos.adjuntos.filter((adjunto) => !adjunto.driveFileId);
	if (faltantes.length > 0) {
		const detalle = faltantes.map((adjunto) => adjunto.nombre).join(', ');
		await enviosRepo.marcarEstado(envioId, 'INCOMPLETO', {
			error: `Falta el archivo en Drive: ${detalle}`
		});
		return { estado: 'OMITIDO', loteId, error: `Falta el archivo en Drive: ${detalle}` };
	}

	const valores = valoresDelGrupo(datos, datos.comprobantes);
	const asunto = sustituirVariables(datos.envio.asunto ?? datos.lote.asunto, valores) ?? '';
	const mensaje = sustituirVariables(datos.envio.mensaje ?? datos.lote.mensaje, valores) ?? '';

	let adjuntos: { filename: string; content: Buffer; contentType: string }[];
	try {
		const { cliente } = await clienteDriveActivo();
		adjuntos = [];
		for (const adjunto of datos.adjuntos) {
			const { contenido } = await cliente.descargarArchivo(adjunto.driveFileId);
			adjuntos.push({
				filename: adjunto.nombre,
				content: contenido,
				contentType: adjunto.mime
			});
		}
	} catch (error) {
		const mensajeError = `No se pudieron bajar los adjuntos de Drive: ${(error as Error).message}`;
		await enviosRepo.marcarEstado(envioId, 'FALLIDO', {
			error: mensajeError,
			errorTipo: 'DRIVE'
		});
		await enviosRepo.sumarIntento(envioId);
		return { estado: 'FALLIDO', loteId, error: mensajeError, errorTipo: 'DRIVE' };
	}

	await enviosRepo.marcarEstado(envioId, 'ENVIANDO');

	try {
		const mensajeId = await enviarConCuenta({
			cuentaId: datos.lote.cuentaId,
			aliasId: datos.lote.aliasId,
			para: datos.envio.destinatarios,
			asunto,
			texto: mensaje,
			html: mensajeAHtml(mensaje),
			// El From puede ser un alias compartido; las respuestas vuelven a la
			// casilla que realmente autenticó el envío.
			replyTo: datos.lote.cuentaEmail,
			adjuntos
		});
		const intentos = await enviosRepo.sumarIntento(envioId);
		await enviosRepo.marcarEstado(envioId, 'ENVIADO', {
			error: null,
			errorTipo: null,
			mensajeId,
			asuntoFinal: asunto,
			mensajeFinal: mensaje,
			enviado: true,
			intentos
		});
		return { estado: 'ENVIADO', loteId };
	} catch (error) {
		const clasificacion =
			error instanceof ErrorEnvioCorreo ? error.clasificacion : clasificarErrorCorreo(error);
		const intentos = await enviosRepo.sumarIntento(envioId);
		await enviosRepo.marcarEstado(envioId, 'FALLIDO', {
			error: clasificacion.mensaje.slice(0, 500),
			errorTipo: clasificacion.tipo,
			asuntoFinal: asunto,
			mensajeFinal: mensaje,
			intentos
		});
		return {
			estado: 'FALLIDO',
			loteId,
			error: clasificacion.mensaje,
			errorTipo: clasificacion.tipo
		};
	}
}
