import { json } from '@sveltejs/kit';
import { listarMisIdentidades } from '#lib/server/repositorios/gmail-identidades.ts';
import type { RequestHandler } from './$types';

/** GET /api/gmail/identidades — identidades que puede usar el usuario actual. */
export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.usuario) return json({ error: 'Sesión inválida' }, { status: 401 });
	return json({ identidades: await listarMisIdentidades(locals.usuario.id) });
};
