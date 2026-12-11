import { json } from '@sveltejs/kit';
import { catalogoPermisos } from '#lib/server/repositorios/usuarios.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/permisos/catalogo
 *
 * Pantallas y opciones para el modal de usuarios. Incluye las `soloAdmin` con
 * su flag: el modal las muestra bloqueadas porque no se otorgan.
 */
export const GET: RequestHandler = async ({ locals }) => {
	if (locals.usuario?.rol !== 'ADMIN') {
		return json({ error: 'Solo un administrador puede ver el catálogo de permisos' }, { status: 403 });
	}

	return json({ pantallas: catalogoPermisos() });
};
