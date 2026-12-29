import { json } from '@sveltejs/kit';
import { facturasRepositorio } from '#lib/server/repositorios/index.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/facturas/:id/copiar
 * Duplica una factura del Facturador: copia todos sus datos y líneas, sin
 * adjuntos, conserva la misma plantilla y el mismo período, y deja la copia
 * en estado PROCESO.
 */
export const POST: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Factura inválida' }, { status: 400 });
	}

	try {
		const copia = await facturasRepositorio.copiarFactura(id);
		return json(copia, { status: 201 });
	} catch (error) {
		if (error instanceof facturasRepositorio.ErrorFactura) {
			return json({ error: error.message }, { status: 404 });
		}
		throw error;
	}
};
