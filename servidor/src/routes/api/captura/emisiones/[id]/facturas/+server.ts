import { json } from '@sveltejs/kit';
import { capturaRepositorio } from '#lib/server/repositorios/index.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/captura/emisiones/:id/facturas
 *
 * Facturas de la emisión con cliente, cantidad de ítems y neto: la cola
 * muestra qué se va a capturar antes de iniciar el proceso.
 */
export const GET: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Emisión inválida' }, { status: 400 });
	}

	const facturas = await capturaRepositorio.resumenFacturasDeEmision(id);
	return json({ facturas });
};
