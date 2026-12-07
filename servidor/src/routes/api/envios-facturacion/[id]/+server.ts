import { json } from '@sveltejs/kit';
import { enviosFacturacionRepositorio } from '#lib/server/repositorios/index.ts';
import { ErrorEnvioFacturacion } from '#lib/server/repositorios/envios-facturacion.ts';
import { actualizarEnvioSchema } from '#lib/server/validaciones/envios-facturacion.ts';
import type { RequestHandler } from './$types';

/**
 * PATCH /api/envios-facturacion/:id
 *
 * Override de un envío mientras el lote está en borrador: destinatarios,
 * asunto o mensaje. Un campo ausente se deja como estaba.
 */

export const PATCH: RequestHandler = async ({ params, request }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) return json({ error: 'Envío inválido' }, { status: 400 });

	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const validacion = actualizarEnvioSchema.safeParse(cuerpo);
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
		const actualizado = await enviosFacturacionRepositorio.actualizarOverride(id, validacion.data);
		if (!actualizado) return json({ error: 'Envío no encontrado' }, { status: 404 });
		return json({ ok: true, id });
	} catch (error) {
		if (error instanceof ErrorEnvioFacturacion) {
			return json({ error: error.message }, { status: 409 });
		}
		throw error;
	}
};
