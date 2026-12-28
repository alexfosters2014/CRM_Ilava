import { json } from '@sveltejs/kit';
import { enviosFacturacionRepositorio } from '#lib/server/repositorios/index.ts';
import { validarCierreSinEnvios } from '#lib/server/servicios/envio-facturas/cierre.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/envios-facturacion/lote/:id/cerrar-sin-envios
 *
 * Cierra un lote en borrador cuando todas sus filas quedaron OMITIDO (por
 * ejemplo, comprobantes enviados manualmente fuera de la app). No envía nada.
 */
export const POST: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) return json({ error: 'Lote inválido' }, { status: 400 });

	const lote = await enviosFacturacionRepositorio.obtenerLote(id);
	if (!lote) return json({ error: 'Lote no encontrado' }, { status: 404 });
	if (lote.estado !== 'BORRADOR') {
		return json({ error: 'El lote ya está en curso o terminado' }, { status: 409 });
	}

	const grupos = await enviosFacturacionRepositorio.gruposDelLote(id);
	const validacion = validarCierreSinEnvios(grupos.map((grupo) => grupo.estado));
	if (!validacion.ok) {
		return json({ error: validacion.error }, { status: 409 });
	}

	const cerrado = await enviosFacturacionRepositorio.cerrarLoteSinEnvios(id);
	if (!cerrado) {
		return json({ error: 'El lote cambió de estado, recargá la pantalla' }, { status: 409 });
	}
	return json({ ok: true, id });
};
