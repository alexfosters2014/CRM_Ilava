import { json } from '@sveltejs/kit';
import { listarConexionesDrive } from '#lib/server/repositorios/drive.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/configuracion/drive — conexiones cargadas, sin tokens.
 *
 * La conexión se crea con OAuth desde /api/drive/oauth/iniciar. Solo ADMIN.
 */
export const GET: RequestHandler = async ({ locals }) => {
	if (locals.usuario?.rol !== 'ADMIN') {
		return json({ error: 'Solo un administrador puede ver las conexiones de Drive' }, { status: 403 });
	}
	return json({ conexiones: await listarConexionesDrive() });
};
