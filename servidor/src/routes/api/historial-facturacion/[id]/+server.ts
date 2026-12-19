import { json } from '@sveltejs/kit';
import { historialFacturacionRepositorio } from '#lib/server/repositorios/index.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/historial-facturacion/:id
 *
 * Detalle de solo lectura de una factura emitida: cabecera, líneas y todos
 * sus envíos por mail (destinatarios, fecha/hora y resultado).
 */
export const GET: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Factura inválida' }, { status: 400 });
	}

	const detalle = await historialFacturacionRepositorio.obtenerDetalleFactura(id);
	if (!detalle) {
		return json({ error: 'Factura no encontrada en el historial' }, { status: 404 });
	}

	return json(detalle);
};
