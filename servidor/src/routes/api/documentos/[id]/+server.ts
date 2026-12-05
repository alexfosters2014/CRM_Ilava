import { json } from '@sveltejs/kit';
import {
	MODULOS_DOCUMENTO,
	type ModuloDocumento
} from '#lib/server/base-datos/esquemas/documentos.ts';
import { puedeAccederModuloDocumento } from '#lib/server/documentos/acceso.ts';
import { respuestaErrorDocumentos } from '#lib/server/http/documentos.ts';
import { repositorioDocumentosDrizzle } from '#lib/server/repositorios/documentos.ts';
import { actualizarEnvioDocumentoSchema } from '#lib/server/validaciones/documentos.ts';
import type { RequestHandler } from './$types';

/**
 * DELETE /api/documentos/:id
 *
 * Baja lógica: el documento deja de mostrarse, pero el archivo sigue en Drive
 * para conservar el historial. Solo el autor o un ADMIN pueden eliminarlo.
 */

function esModulo(valor: string): valor is ModuloDocumento {
	return (MODULOS_DOCUMENTO as readonly string[]).includes(valor);
}

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const usuario = locals.usuario;
	if (!usuario) return json({ error: 'Sesión inválida' }, { status: 401 });

	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Documento inválido' }, { status: 400 });
	}

	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const validacion = actualizarEnvioDocumentoSchema.safeParse(cuerpo);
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

	const repositorio = repositorioDocumentosDrizzle();
	const documento = await repositorio.obtener(id);
	if (!documento || documento.estado !== 'ACTIVO') {
		return json({ error: 'Documento no encontrado' }, { status: 404 });
	}
	if (!esModulo(documento.modulo)) {
		return json({ error: 'El documento tiene un módulo desconocido' }, { status: 500 });
	}
	if (!puedeAccederModuloDocumento(usuario, documento.modulo)) {
		return json({ error: 'No tenés permiso para modificar este documento' }, { status: 403 });
	}

	try {
		const actualizado = await repositorio.actualizarEnvioPorCorreo(
			id,
			validacion.data.enviarPorCorreo
		);
		if (!actualizado) return json({ error: 'Documento no encontrado' }, { status: 404 });
		return json({ ok: true, documento: actualizado });
	} catch (error) {
		return respuestaErrorDocumentos(error);
	}
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const usuario = locals.usuario;
	if (!usuario) return json({ error: 'Sesión inválida' }, { status: 401 });

	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Documento inválido' }, { status: 400 });
	}

	const repositorio = repositorioDocumentosDrizzle();
	const documento = await repositorio.obtener(id);
	if (!documento || documento.estado !== 'ACTIVO') {
		return json({ error: 'Documento no encontrado' }, { status: 404 });
	}
	if (!esModulo(documento.modulo)) {
		return json({ error: 'El documento tiene un módulo desconocido' }, { status: 500 });
	}
	if (!puedeAccederModuloDocumento(usuario, documento.modulo)) {
		return json({ error: 'No tenés permiso para eliminar este documento' }, { status: 403 });
	}
	if (!usuario.admin && documento.creadoPor !== usuario.id) {
		return json(
			{ error: 'Solo quien subió el documento o un administrador puede eliminarlo' },
			{ status: 403 }
		);
	}

	try {
		const eliminado = await repositorio.marcarEliminado(id, usuario.id);
		if (!eliminado) return json({ error: 'Documento no encontrado' }, { status: 404 });
		return json({ ok: true, id });
	} catch (error) {
		return respuestaErrorDocumentos(error);
	}
};
