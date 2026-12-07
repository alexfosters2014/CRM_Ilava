import { json } from '@sveltejs/kit';
import { enviosFacturacionRepositorio } from '#lib/server/repositorios/index.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/envios-facturacion/:id/reintentar
 *
 * Vuelve a la cola un envío fallido o incierto. La cola lo toma sola.
 */

export const POST: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) return json({ error: 'Envío inválido' }, { status: 400 });

	const ok = await enviosFacturacionRepositorio.reintentar(id, ['FALLIDO', 'INCIERTO', 'SIN_MAIL', 'INCOMPLETO']);
	if (!ok) {
		return json(
			{ error: 'El envío no existe o no está en un estado reintentable' },
			{ status: 409 }
		);
	}
	return json({ ok: true, id });
};
