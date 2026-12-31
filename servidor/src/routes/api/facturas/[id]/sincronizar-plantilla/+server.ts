import { json } from '@sveltejs/kit';
import { facturasRepositorio } from '#lib/server/repositorios/index.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/facturas/:id/sincronizar-plantilla
 *
 * Pisa la cabecera, el snapshot del servicio y las líneas de la factura con lo
 * que tiene hoy su plantilla de origen. Solo se permite en facturas editables
 * (PROCESO/PENDIENTE) que vengan de una plantilla viva y con líneas.
 */
export const POST: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Factura inválida' }, { status: 400 });
	}

	try {
		const factura = await facturasRepositorio.sincronizarFacturaConPlantilla(id);
		return json({ ok: true, factura });
	} catch (error) {
		if (error instanceof facturasRepositorio.ErrorFactura) {
			const status = /no existe/i.test(error.message) ? 404 : 400;
			return json({ error: error.message }, { status });
		}
		throw error;
	}
};
