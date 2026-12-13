import { json } from '@sveltejs/kit';
import { reintentarPendientes } from '#lib/server/servicios/captura/job.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/captura/lotes/:id/reintentar
 *
 * Reintenta solo lo pendiente de un lote ya capturado:
 * - Si el PDF está en disco, lo vuelve a archivar en Drive.
 * - Si falta, encola al worker en modo solo-PDFs con los números ya matcheados.
 *
 * No renumera ni reemplaza filas. Responde 202 cuando el worker quedó
 * encolado y 400/409 cuando no hay nada que hacer o falta Drive.
 */
export const POST: RequestHandler = async ({ params, locals }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Lote inválido' }, { status: 400 });
	}

	const resultado = await reintentarPendientes(id, locals.usuario?.id ?? null);

	if (!resultado.ok) {
		const status = resultado.codigo === 'EN_CURSO' ? 409 : 400;
		return json(resultado, { status });
	}

	return json(resultado, { status: 202 });
};
