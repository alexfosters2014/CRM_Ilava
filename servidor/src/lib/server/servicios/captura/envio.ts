import { capturaRepositorio } from '../../repositorios/index.ts';
import { obtenerConfiguracionFacturacion } from '../../repositorios/configuracion.ts';
import { emailsParaEnvio } from '../../repositorios/emails-servicio.ts';
import { enviarConCuenta, ErrorEnvioCorreo } from '../../repositorios/correo.ts';
import { repositorioDocumentosDrizzle } from '../../repositorios/documentos.ts';
import { clienteDriveActivo } from '../drive.ts';
import {
	facturasSinAdjuntoObligatorio,
	mensajeAdjuntosObligatorios
} from '../adjuntos-facturas.ts';

/**
 * Servicio: envío selectivo de comprobantes (Fase 2).
 *
 * Regla AUTO ya aplicada en la numeración: filas con RUT (DGI directo) quedan
 * NO_ENVIA; las filas PENDIENTE (e-Tickets sin RUT) se envían acá por la
 * cuenta SMTP configurada en Configuración → Facturación, con el PDF tomado
 * de Drive y los adjuntos que se definan.
 */

export interface ResultadoEnvios {
	enviados: number;
	omitidos: number;
	fallidos: number;
}

export async function procesarEnvios(loteId: number): Promise<ResultadoEnvios> {
	const filas = await capturaRepositorio.filasDelLote(loteId);
	const pendientes = filas.filter((fila) => fila.estadoEnvio === 'PENDIENTE');

	if (pendientes.length === 0) {
		return {
			enviados: 0,
			omitidos: filas.filter((fila) => fila.estadoEnvio === 'NO_ENVIA').length,
			fallidos: 0
		};
	}

	const facturacion = await obtenerConfiguracionFacturacion();
	if (!facturacion.correoCuentaId) {
		await capturaRepositorio.actualizarEnvios(
			loteId,
			pendientes.map((fila) => ({
				filaId: fila.id,
				estadoEnvio: 'FALLIDO',
				error: 'Sin cuenta SMTP configurada en Configuración → Facturación'
			}))
		);
		return {
			enviados: 0,
			omitidos: filas.filter((fila) => fila.estadoEnvio === 'NO_ENVIA').length,
			fallidos: pendientes.length
		};
	}

	const { cliente } = await clienteDriveActivo();
	const cambios: { filaId: number; estadoEnvio: 'ENVIADO' | 'FALLIDO'; error?: string | null }[] = [];
	let enviados = 0;
	let fallidos = 0;

	for (const fila of pendientes) {
		try {
			if (!fila.servicioId) throw new Error('La factura no tiene servicio para resolver el correo');

			if (fila.facturaId) {
				const sinAdjunto = await facturasSinAdjuntoObligatorio([fila.facturaId]);
				if (sinAdjunto.length > 0) throw new Error(mensajeAdjuntosObligatorios(sinAdjunto));
			}

			// Se adjuntan SOLO los documentos marcados para envío. El PDF de la
			// captura viene marcado automáticamente; los manuales los elige el usuario.
			const repositorio = repositorioDocumentosDrizzle();
			const documentosFactura = fila.facturaId
				? await repositorio.listarPorEntidad('FACTURACION', 'FACTURA', fila.facturaId)
				: [];
			const porId = new Map(documentosFactura.map((documento) => [documento.id, documento]));
			// Una nota de crédito puede archivar su PDF contra la factura anulada:
			// se asegura de incluir el documento puntual de esta fila.
			if (fila.documentoId && !porId.has(fila.documentoId)) {
				const documento = await repositorio.obtener(fila.documentoId);
				if (documento && documento.estado === 'ACTIVO') porId.set(documento.id, documento);
			}
			const paraEnviar = [...porId.values()].filter(
				(documento) => documento.enviarPorCorreo
			);
			if (paraEnviar.length === 0) {
				throw new Error('No hay documentos marcados para enviar por correo');
			}

			const adjuntos: { filename: string; content: Buffer; contentType: string }[] = [];
			for (const documento of paraEnviar) {
				const { contenido } = await cliente.descargarArchivo(documento.driveFileId);
				adjuntos.push({
					filename: documento.nombreDrive,
					content: contenido,
					contentType: documento.mime
				});
			}

			const emails = await emailsParaEnvio(fila.servicioId, 'FACTURACION');
			if (emails.length === 0) throw new Error('El servicio no tiene correos configurados para facturación');

			const comprobante = `${fila.serie ?? ''}-${fila.numero ?? ''}`;
			const clienteNombre = fila.contacto ?? 'cliente';

			await enviarConCuenta({
				cuentaId: facturacion.correoCuentaId,
				para: emails,
				asunto: `Comprobante ${comprobante} — FacturaPro`,
				texto:
					`Hola ${clienteNombre},\n\n` +
					`Adjuntamos el comprobante ${comprobante}${adjuntos.length > 1 ? ' y los archivos adjuntos' : ''}.\n\n` +
					`Ante cualquier consulta respondé este correo.\n\n` +
					`FacturaPro`,
				adjuntos
			});

			enviados += 1;
			cambios.push({ filaId: fila.id, estadoEnvio: 'ENVIADO', error: null });
		} catch (error) {
			fallidos += 1;
			const mensaje =
				error instanceof ErrorEnvioCorreo
					? error.clasificacion.explicacion
					: (error as Error).message;
			cambios.push({ filaId: fila.id, estadoEnvio: 'FALLIDO', error: mensaje });
		}
	}

	await capturaRepositorio.actualizarEnvios(loteId, cambios);

	return {
		enviados,
		omitidos: filas.filter((fila) => fila.estadoEnvio === 'NO_ENVIA').length,
		fallidos
	};
}
