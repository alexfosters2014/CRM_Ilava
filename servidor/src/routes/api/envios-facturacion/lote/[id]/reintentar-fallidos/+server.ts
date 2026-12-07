import { json } from '@sveltejs/kit';
import { enviosFacturacionRepositorio } from '#lib/server/repositorios/index.ts';
import type { RequestHandler } from './$types';

/** POST /api/envios-facturacion/lote/:id/reintentar-fallidos */
export const POST: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) return json({ error: 'Lote inválido' }, { status: 400 });

	const reintentados = await enviosFacturacionRepositorio.reintentarFallidos(id);
	if (reintentados === 0) {
		return json({ error: 'El lote no tiene envíos fallidos' }, { status: 400 });
	}
	return json({ ok: true, reintentados });
};
