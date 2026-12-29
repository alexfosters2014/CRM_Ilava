import { json } from '@sveltejs/kit';
import { facturasRepositorio } from '#lib/server/repositorios/index.ts';
import { crearFacturaManualSchema } from '#lib/server/validaciones/facturas.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/facturas/manual
 * Crea una factura desde cero en el Facturador, sin plantilla.
 * Body: { servicioId, periodo, fecha, tipoComprobante, tipoPrecio, serie,
 * moneda, comentarioGeneral, lineas[] }
 */
export const POST: RequestHandler = async ({ request }) => {
	let cuerpo: unknown;

	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const validacion = crearFacturaManualSchema.safeParse(cuerpo);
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

	try {
		const creada = await facturasRepositorio.crearFacturaManual(validacion.data);
		return json(creada, { status: 201 });
	} catch (error) {
		if (
			error instanceof facturasRepositorio.ErrorFactura ||
			error instanceof facturasRepositorio.ErrorArticuloInexistente
		) {
			return json({ error: error.message }, { status: 400 });
		}
		throw error;
	}
};
