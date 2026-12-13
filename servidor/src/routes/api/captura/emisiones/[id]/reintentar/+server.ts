import { json } from '@sveltejs/kit';
import { capturaRepositorio } from '#lib/server/repositorios/index.ts';
import { iniciarCaptura, reintentarPendientes } from '#lib/server/servicios/captura/job.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/captura/emisiones/:id/reintentar
 *
 * Crea un lote nuevo con las mismas fechas del último intento y lo arranca.
 * Solo aplica cuando el último lote quedó en ERROR: un lote activo o cerrado no
 * se reprocesa desde acá.
 */
export const POST: RequestHandler = async ({ params, locals }) => {
	const emisionId = Number(params.id);
	if (!Number.isInteger(emisionId) || emisionId <= 0) {
		return json({ error: 'Emisión inválida' }, { status: 400 });
	}

	const ultimo = await capturaRepositorio.ultimoLoteDeEmision(emisionId);
	if (!ultimo) return json({ error: 'La emisión no tiene lotes' }, { status: 404 });
	if (!ultimo.fechaDesde || !ultimo.fechaHasta) {
		return json({ error: 'El lote anterior no tiene fechas guardadas' }, { status: 400 });
	}

	// Si el lote ya tiene números matcheados, no hace falta re-capturar: se
	// reintenta solo lo pendiente (PDFs/archivado) conservando la numeración.
	// Vale también para lotes viejos que quedaron CERRADO con PDFs fallidos.
	const filas = await capturaRepositorio.filasDelLote(ultimo.id);
	if (filas.some((fila) => fila.numero)) {
		const reintento = await reintentarPendientes(ultimo.id, locals.usuario?.id ?? null);
		if (!reintento.ok) {
			const status = reintento.codigo === 'EN_CURSO' ? 409 : 400;
			return json(reintento, { status });
		}
		return json({ id: ultimo.id, ...reintento }, { status: 202 });
	}

	if (ultimo.estado !== 'ERROR') {
		return json(
			{ error: 'Solo se puede reintentar un lote con error de captura' },
			{ status: 409 }
		);
	}

	const creado = await capturaRepositorio.crearLote(emisionId, {
		fechaDesde: ultimo.fechaDesde,
		fechaHasta: ultimo.fechaHasta,
		creadoPor: locals.usuario?.id ?? null
	});
	if ('error' in creado) {
		return json(
			{
				error:
					creado.error === 'YA_EXISTE_ACTIVO'
						? 'La emisión ya tiene un lote activo'
						: 'Emisión no encontrada'
			},
			{ status: creado.error === 'YA_EXISTE_ACTIVO' ? 409 : 404 }
		);
	}

	const inicio = await iniciarCaptura(creado.id, locals.usuario?.id ?? null);
	if ('error' in inicio) {
		return json({ error: inicio.error }, { status: 500 });
	}

	return json({ id: creado.id }, { status: 201 });
};
