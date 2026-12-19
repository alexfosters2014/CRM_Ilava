import { json } from '@sveltejs/kit';
import { historialFacturacionRepositorio } from '#lib/server/repositorios/index.ts';
import type { RequestHandler } from './$types';

const PERIODO_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * GET /api/historial-facturacion?periodo=YYYY-MM
 *
 * Facturas emitidas del período indicado (o del último período facturado),
 * ordenadas de forma ascendente por fecha, con el neto sin IVA calculado.
 */
export const GET: RequestHandler = async ({ url }) => {
	const periodo = url.searchParams.get('periodo')?.trim() || null;

	if (periodo && !PERIODO_RE.test(periodo)) {
		return json({ error: 'El período debe tener el formato YYYY-MM' }, { status: 400 });
	}

	const historial = await historialFacturacionRepositorio.listarHistorialFacturacion(periodo);
	return json(historial);
};
