import { json } from '@sveltejs/kit';
import { etiquetasServicioRepositorio } from '#lib/server/repositorios/index.ts';
import { usuarioDePeticion } from '#lib/server/autenticacion/usuario.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/servicios/:id/etiquetas — destinos del servicio, con su conteo.
 */
export const GET: RequestHandler = async ({ params }) => {
	const servicioId = Number(params.id);
	if (!Number.isInteger(servicioId) || servicioId <= 0) {
		return json({ error: 'ID inválido' }, { status: 400 });
	}
	return json(await etiquetasServicioRepositorio.listarEtiquetasServicio(servicioId));
};

/**
 * POST /api/servicios/:id/etiquetas — Body: { nombre }
 *
 * La etiqueta vive en el servicio y no se borra: se desactiva.
 */
export const POST: RequestHandler = async ({ params, request }) => {
	const servicioId = Number(params.id);
	if (!Number.isInteger(servicioId) || servicioId <= 0) {
		return json({ error: 'ID inválido' }, { status: 400 });
	}
	const cuerpo = await request.json().catch(() => null);
	try {
		const etiqueta = await etiquetasServicioRepositorio.crearEtiquetaServicio(
			servicioId,
			String(cuerpo?.nombre ?? ''),
			await usuarioDePeticion(request, cuerpo?.usuario)
		);
		return json(etiqueta, { status: 201 });
	} catch (error) {
		return json(
			{ error: error instanceof Error ? error.message : 'No se pudo crear la etiqueta' },
			{ status: 400 }
		);
	}
};
