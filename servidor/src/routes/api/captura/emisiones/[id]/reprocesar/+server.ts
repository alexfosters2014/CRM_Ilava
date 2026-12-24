import { json } from '@sveltejs/kit';
import { capturaRepositorio } from '#lib/server/repositorios/index.ts';
import { iniciarCaptura } from '#lib/server/servicios/captura/job.ts';
import { reprocesarCapturaSchema } from '#lib/server/validaciones/captura.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/captura/emisiones/:id/reprocesar
 *
 * Vuelve a capturar una emisión cuyo último lote quedó en ERROR usando un
 * rango de fechas nuevo: crea un lote nuevo (el anterior queda como historial)
 * y lo arranca en segundo plano.
 */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	const emisionId = Number(params.id);
	if (!Number.isInteger(emisionId) || emisionId <= 0) {
		return json({ error: 'Emisión inválida' }, { status: 400 });
	}

	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const validacion = reprocesarCapturaSchema.safeParse(cuerpo);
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

	const ultimo = await capturaRepositorio.ultimoLoteDeEmision(emisionId);
	if (!ultimo) {
		return json({ error: 'La emisión no tiene lotes para reprocesar' }, { status: 404 });
	}
	if (ultimo.estado !== 'ERROR') {
		return json(
			{ error: 'Solo se puede reprocesar una emisión con error de captura' },
			{ status: 409 }
		);
	}

	const usuarioId = locals.usuario?.id ?? null;
	const creado = await capturaRepositorio.crearLote(emisionId, {
		fechaDesde: validacion.data.fechaDesde,
		fechaHasta: validacion.data.fechaHasta,
		creadoPor: usuarioId
	});
	if ('error' in creado) {
		if (creado.error === 'YA_EXISTE_ACTIVO') {
			return json({ error: 'La emisión ya tiene un lote activo' }, { status: 409 });
		}
		return json({ error: 'Emisión no encontrada' }, { status: 404 });
	}

	const inicio = await iniciarCaptura(creado.id, usuarioId);
	if ('error' in inicio) {
		const mensaje = `No se pudo iniciar la captura: ${inicio.error}`;
		await capturaRepositorio
			.actualizarLote(creado.id, { estado: 'ERROR', error: mensaje })
			.catch(() => {});
		await capturaRepositorio.agregarLog(creado.id, `ERROR: ${mensaje}`).catch(() => {});
		return json({ error: mensaje }, { status: 500 });
	}

	return json({ ok: true, id: creado.id }, { status: 201 });
};
