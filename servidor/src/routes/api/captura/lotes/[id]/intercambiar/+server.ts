import { json } from '@sveltejs/kit';
import { capturaRepositorio, comprobantesRepositorio } from '#lib/server/repositorios/index.ts';
import { intercambioNumeracionSchema } from '#lib/server/validaciones/captura.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/captura/lotes/:id/intercambiar
 *
 * Resolución manual de un grupo ORDEN/REVISAR: intercambia la numeración
 * (serie + número) entre dos filas del lote.
 */
export const POST: RequestHandler = async ({ params, request }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Lote inválido' }, { status: 400 });
	}

	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const validacion = intercambioNumeracionSchema.safeParse(cuerpo);
	if (!validacion.success) {
		return json({ error: 'Datos inválidos' }, { status: 400 });
	}

	try {
		await capturaRepositorio.intercambiarNumeracion(id, validacion.data.filaA, validacion.data.filaB);
		return json({ ok: true });
	} catch (error) {
		if (error instanceof comprobantesRepositorio.ErrorComprobanteDuplicado) {
			return json({ error: error.message, conflicto: error.conflicto }, { status: 409 });
		}
		return json(
			{ error: error instanceof Error ? error.message : 'No se pudo intercambiar la numeración' },
			{ status: 400 }
		);
	}
};
