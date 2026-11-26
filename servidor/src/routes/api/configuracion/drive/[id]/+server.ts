import { json } from '@sveltejs/kit';
import { respuestaErrorDocumentos } from '#lib/server/http/documentos.ts';
import {
	actualizarConexionDrive,
	ErrorConexionDrive
} from '#lib/server/repositorios/drive.ts';
import { actualizarConexionDriveSchema } from '#lib/server/validaciones/drive.ts';
import type { RequestHandler } from './$types';

/** PATCH /api/configuracion/drive/:id — edita nombre, credenciales o estado. */
export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	if (locals.usuario?.rol !== 'ADMIN') {
		return json({ error: 'Solo un administrador puede configurar Drive' }, { status: 403 });
	}

	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Conexión inválida' }, { status: 400 });
	}

	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const validacion = actualizarConexionDriveSchema.safeParse(cuerpo);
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

	try {
		const conexion = await actualizarConexionDrive(id, validacion.data);
		if (!conexion) return json({ error: 'Conexión no encontrada' }, { status: 404 });
		return json({ ok: true, conexion });
	} catch (error) {
		if (error instanceof ErrorConexionDrive) {
			return json({ error: error.message }, { status: 400 });
		}
		return respuestaErrorDocumentos(error);
	}
};
