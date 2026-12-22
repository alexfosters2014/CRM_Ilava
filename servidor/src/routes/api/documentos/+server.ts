import { json } from '@sveltejs/kit';
import { MODULOS_DOCUMENTO } from '#lib/server/base-datos/esquemas/documentos.ts';
import { puedeAccederModuloDocumento } from '#lib/server/documentos/acceso.ts';
import { respuestaErrorDocumentos, respuestaValidacionDocumentos } from '#lib/server/http/documentos.ts';
import { repositorioDocumentosDrizzle } from '#lib/server/repositorios/documentos.ts';
import { almacenCarpetasDrizzle } from '#lib/server/repositorios/drive-carpetas.ts';
import { clienteDriveActivo } from '#lib/server/servicios/drive.ts';
import {
	MAX_BYTES_DOCUMENTO,
	subirDocumento
} from '#lib/server/servicios/documentos-archivos.ts';
import { existeEntidadDocumento } from '#lib/server/servicios/documentos-entidades.ts';
import {
	listarDocumentosQuerySchema,
	subirDocumentoSchema
} from '#lib/server/validaciones/documentos.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/documentos?modulo=&entidadTipo=&entidadId=
 * Lista los documentos activos de una entidad.
 *
 * POST /api/documentos (multipart)
 * Sube un PDF, Excel, Word o una imagen y lo asocia a la entidad. El módulo
 * define la carpeta y el permiso; la entidad se valida antes de tocar Drive.
 */

function valor(form: FormData, clave: string): string | undefined {
	const dato = form.get(clave);
	return typeof dato === 'string' && dato.trim() ? dato.trim() : undefined;
}

export const GET: RequestHandler = async ({ url, locals }) => {
	const usuario = locals.usuario;
	if (!usuario) return json({ error: 'Sesión inválida' }, { status: 401 });

	const validacion = listarDocumentosQuerySchema.safeParse({
		modulo: url.searchParams.get('modulo') ?? undefined,
		entidadTipo: url.searchParams.get('entidadTipo') ?? undefined,
		entidadId: url.searchParams.get('entidadId') ?? undefined
	});
	if (!validacion.success) return respuestaValidacionDocumentos(validacion.error);

	const datos = validacion.data;
	if (!puedeAccederModuloDocumento(usuario, datos.modulo)) {
		return json({ error: 'No tenés permiso para ver documentos de este módulo' }, { status: 403 });
	}

	const documentos = await repositorioDocumentosDrizzle().listarPorEntidad(
		datos.modulo,
		datos.entidadTipo,
		datos.entidadId
	);
	return json(documentos);
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const usuario = locals.usuario;
	if (!usuario) return json({ error: 'Sesión inválida' }, { status: 401 });

	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return json({ error: 'El cuerpo debe ser multipart/form-data' }, { status: 400 });
	}

	const archivo = form.get('archivo');
	if (!(archivo instanceof File) || archivo.size === 0) {
		return json({ error: 'Adjuntá un archivo' }, { status: 400 });
	}
	if (archivo.size > MAX_BYTES_DOCUMENTO) {
		return json({ error: 'El archivo supera el máximo de 20 MB' }, { status: 413 });
	}

	const validacion = subirDocumentoSchema.safeParse({
		modulo: valor(form, 'modulo'),
		entidadTipo: valor(form, 'entidadTipo'),
		entidadId: valor(form, 'entidadId'),
		periodo: valor(form, 'periodo') ?? null,
		reemplazaA: valor(form, 'reemplazaA') ?? null,
		enviarPorCorreo: valor(form, 'enviarPorCorreo')
	});
	if (!validacion.success) return respuestaValidacionDocumentos(validacion.error);

	const datos = validacion.data;
	if (!puedeAccederModuloDocumento(usuario, datos.modulo)) {
		return json({ error: 'No tenés permiso para subir documentos a este módulo' }, { status: 403 });
	}
	if (!MODULOS_DOCUMENTO.includes(datos.modulo)) {
		return json({ error: 'Módulo de documentos inválido' }, { status: 400 });
	}

	try {
		const { conexion, cliente } = await clienteDriveActivo();
		const contenido = Buffer.from(await archivo.arrayBuffer());
		const documento = await subirDocumento(
			{
				contenido,
				nombreOriginal: archivo.name || 'documento.pdf',
				mime: archivo.type || null,
				modulo: datos.modulo,
				entidadTipo: datos.entidadTipo,
				entidadId: datos.entidadId,
				periodo: datos.periodo ?? null,
				usuarioId: usuario.id,
				reemplazaA: datos.reemplazaA ?? null,
				enviarPorCorreo: datos.enviarPorCorreo ?? false
			},
			{
				conexion,
				cliente,
				almacenCarpetas: almacenCarpetasDrizzle(),
				documentos: repositorioDocumentosDrizzle(),
				existeEntidad: existeEntidadDocumento
			}
		);
		return json(documento, { status: 201 });
	} catch (error) {
		return respuestaErrorDocumentos(error);
	}
};
