import { json } from '@sveltejs/kit';
import { capturaRepositorio } from '#lib/server/repositorios/index.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/captura/bandeja
 *
 * Todas las emisiones con su estado de captura y envío, el conteo de errores a
 * resolver y los conteos por filtro. El estado se deriva en el servidor con la
 * regla estricta de cierre.
 */
export const GET: RequestHandler = async ({ url }) => {
	const valor = url.searchParams.get('incluirCerrados');
	const incluirCerrados = valor === '1' || valor === 'true';
	return json(await capturaRepositorio.listarBandejaCaptura({ incluirCerrados }));
};
