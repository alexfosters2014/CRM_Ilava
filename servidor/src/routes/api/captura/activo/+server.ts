import { json } from '@sveltejs/kit';
import { capturaRepositorio } from '#lib/server/repositorios/index.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/captura/activo
 *
 * Último lote que sigue corriendo (o en cola), para el indicador del
 * encabezado. Devuelve null si no hay nada en curso.
 */
export const GET: RequestHandler = async () => {
	const lote = await capturaRepositorio.loteActivo();
	if (!lote) return json(null);
	return json({
		id: lote.id,
		emisionId: lote.emisionId,
		estado: lote.estado,
		total: lote.total,
		matched: lote.matched,
		revisar: lote.revisar,
		ok: lote.ok
	});
};
