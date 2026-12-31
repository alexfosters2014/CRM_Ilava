import { json } from '@sveltejs/kit';
import { capturaRepositorio, comprobantesRepositorio } from '#lib/server/repositorios/index.ts';
import { mensajeConflictoComprobante } from '#lib/server/servicios/captura/comprobantes.ts';
import { repositorioDocumentosDrizzle } from '#lib/server/repositorios/documentos.ts';
import { almacenCarpetasDrizzle } from '#lib/server/repositorios/drive-carpetas.ts';
import { clienteDriveActivo } from '#lib/server/servicios/drive.ts';
import {
	MAX_BYTES_DOCUMENTO,
	subirDocumento
} from '#lib/server/servicios/documentos-archivos.ts';
import { existeEntidadDocumento } from '#lib/server/servicios/documentos-entidades.ts';
import { respuestaErrorDocumentos } from '#lib/server/http/documentos.ts';
import { resolverManualSchema } from '#lib/server/validaciones/captura.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/captura/lotes/:id/filas/:filaId/manual (multipart)
 *
 * Resuelve a mano una revisión: el usuario escribe la serie y el número que
 * encontró, y opcionalmente adjunta el PDF. La fila deja de ser REVISAR, la
 * factura queda EMITIDA con esa numeración y el PDF se archiva en Drive.
 */

function valor(form: FormData, clave: string): string | undefined {
	const dato = form.get(clave);
	return typeof dato === 'string' && dato.trim() ? dato.trim() : undefined;
}

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const usuario = locals.usuario;
	if (!usuario) return json({ error: 'Sesión inválida' }, { status: 401 });

	const loteId = Number(params.id);
	const filaId = Number(params.filaId);
	if (!Number.isInteger(loteId) || loteId <= 0 || !Number.isInteger(filaId) || filaId <= 0) {
		return json({ error: 'Lote o fila inválidos' }, { status: 400 });
	}

	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return json({ error: 'El cuerpo debe ser multipart/form-data' }, { status: 400 });
	}

	const validacion = resolverManualSchema.safeParse({
		serie: valor(form, 'serie'),
		numero: valor(form, 'numero')
	});
	if (!validacion.success) {
		return json(
			{
				error: 'Datos inválidos',
				detalles: validacion.error.issues.map((issue) => ({
					campo: issue.path.join('.'),
					mensaje: issue.message
				}))
			},
			{ status: 400 }
		);
	}

	// La serie se guarda como la usa Zureo (mayúsculas); el número queda tal cual.
	const serie = validacion.data.serie.toUpperCase();
	const numero = validacion.data.numero;

	const adjunto = form.get('archivo');
	let archivo: File | null = null;
	if (adjunto instanceof File) {
		if (adjunto.size === 0) {
			return json({ error: 'El archivo adjunto está vacío' }, { status: 400 });
		}
		if (adjunto.size > MAX_BYTES_DOCUMENTO) {
			return json({ error: 'El PDF supera el máximo de 20 MB' }, { status: 413 });
		}
		const tipo = (adjunto.type || '').toLowerCase();
		const esPdf = tipo === 'application/pdf' || (!tipo && /\.pdf$/i.test(adjunto.name));
		if (!esPdf || !/\.pdf$/i.test(adjunto.name)) {
			return json({ error: 'El comprobante debe ser un archivo PDF' }, { status: 400 });
		}
		archivo = adjunto;
	}

	const fila = await capturaRepositorio.filaDelLote(loteId, filaId);
	if (!fila) return json({ error: 'La fila no pertenece al lote' }, { status: 404 });
	if (fila.facturaId === null || fila.esNotaCredito) {
		return json(
			{ error: 'La fila no está vinculada a una factura del lote' },
			{ status: 409 }
		);
	}
	if (!fila.periodoFactura) {
		return json({ error: 'La factura de la fila no tiene período' }, { status: 409 });
	}
	const conflicto = await comprobantesRepositorio.buscarConflictoComprobante({
		serie,
		numero,
		periodo: fila.periodoFactura,
		excluirFacturaIds: [fila.facturaId],
		excluirFilaIds: [filaId]
	});
	if (conflicto) {
		return json(
			{
				error: mensajeConflictoComprobante(serie, numero, conflicto),
				conflicto
			},
			{ status: 409 }
		);
	}

	let documentoId: number | null = null;
	if (archivo) {
		try {
			const { conexion, cliente } = await clienteDriveActivo();
			const documento = await subirDocumento(
				{
					contenido: Buffer.from(await archivo.arrayBuffer()),
					nombreOriginal: archivo.name || `${serie}-${numero}.pdf`,
					mime: 'application/pdf',
					modulo: 'FACTURACION',
					entidadTipo: 'FACTURA',
					entidadId: fila.facturaId,
					usuarioId: usuario.id,
					origen: 'MANUAL'
				},
				{
					conexion,
					cliente,
					almacenCarpetas: almacenCarpetasDrizzle(),
					documentos: repositorioDocumentosDrizzle(),
					existeEntidad: existeEntidadDocumento
				}
			);
			documentoId = documento.id;
		} catch (error) {
			return respuestaErrorDocumentos(error);
		}
	}

	const resultado = await capturaRepositorio.resolverManual(loteId, filaId, {
		serie,
		numero,
		documentoId,
		usuario: usuario.id
	});

	if ('error' in resultado) {
		if (resultado.error === 'DUPLICADO') {
			return json(
				{
					error: mensajeConflictoComprobante(serie, numero, resultado.conflicto),
					conflicto: resultado.conflicto
				},
				{ status: 409 }
			);
		}
		if (resultado.error === 'SIN_FACTURA') {
			return json(
				{ error: 'La fila no está vinculada a una factura del lote' },
				{ status: 409 }
			);
		}
		return json({ error: 'La fila no pertenece al lote' }, { status: 404 });
	}

	await capturaRepositorio.agregarLog(
		loteId,
		`Revisión resuelta a mano: ${serie}-${numero}${documentoId !== null ? ' · PDF adjunto' : ''}`
	);

	return json({ ok: true, documentoId });
};
