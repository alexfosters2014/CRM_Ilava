import { json } from '@sveltejs/kit';
import { respuestaErrorDocumentos } from '#lib/server/http/documentos.ts';
import {
	crearConexionDrive,
	ErrorConexionDrive,
	listarConexionesDrive
} from '#lib/server/repositorios/drive.ts';
import { verificarConexionDrive } from '#lib/server/servicios/drive.ts';
import { crearConexionDriveSchema } from '#lib/server/validaciones/drive.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/configuracion/drive — conexiones cargadas, sin secretos.
 * POST /api/configuracion/drive — crea una conexión y la verifica contra Google.
 *
 * Solo ADMIN: la conexión contiene la clave privada de un service account.
 */

function esAdmin(locals: App.Locals): boolean {
	return locals.usuario?.rol === 'ADMIN';
}

export const GET: RequestHandler = async ({ locals }) => {
	if (!esAdmin(locals)) {
		return json({ error: 'Solo un administrador puede ver las conexiones de Drive' }, { status: 403 });
	}
	return json({ conexiones: await listarConexionesDrive() });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!esAdmin(locals) || !locals.usuario) {
		return json({ error: 'Solo un administrador puede configurar Drive' }, { status: 403 });
	}

	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const validacion = crearConexionDriveSchema.safeParse(cuerpo);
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

	let conexion;
	try {
		conexion = await crearConexionDrive({
			...validacion.data,
			usuarioId: locals.usuario.id
		});
	} catch (error) {
		if (error instanceof ErrorConexionDrive) {
			return json({ error: error.message }, { status: 400 });
		}
		return respuestaErrorDocumentos(error);
	}

	try {
		const verificacion = await verificarConexionDrive(conexion.id);
		return json({ ok: true, conexion, verificacion }, { status: 201 });
	} catch (error) {
		const mensaje = error instanceof Error ? error.message : 'No se pudo verificar la conexión';
		return json(
			{ ok: false, conexion, verificacion: { ok: false, error: mensaje } },
			{ status: 201 }
		);
	}
};
