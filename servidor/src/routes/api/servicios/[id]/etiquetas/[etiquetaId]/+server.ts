import { json } from '@sveltejs/kit';
import { etiquetasServicioRepositorio } from '#lib/server/repositorios/index.ts';
import { usuarioDePeticion } from '#lib/server/autenticacion/usuario.ts';
import type { RequestHandler } from './$types';

/**
 * PATCH /api/servicios/:id/etiquetas/:etiquetaId
 * Body: { nombre?: string, activo?: boolean }
 *
 * Renombrar o activar/desactivar. La etiqueta nunca se borra: desactivarla
 * conserva los mails y las plantillas que la referencian.
 */
export const PATCH: RequestHandler = async ({ params, request }) => {
	const etiquetaId = Number(params.etiquetaId);
	if (!Number.isInteger(etiquetaId) || etiquetaId <= 0) {
		return json({ error: 'ID inválido' }, { status: 400 });
	}
	const cuerpo = await request.json().catch(() => null);
	if (!cuerpo || (cuerpo.nombre === undefined && cuerpo.activo === undefined)) {
		return json({ error: 'No hay cambios para aplicar' }, { status: 400 });
	}

	try {
		const usuario = await usuarioDePeticion(request, cuerpo?.usuario);
		let etiqueta = null;
		if (cuerpo.nombre !== undefined) {
			etiqueta = await etiquetasServicioRepositorio.renombrarEtiquetaServicio(
				etiquetaId,
				String(cuerpo.nombre),
				usuario
			);
		}
		if (cuerpo.activo !== undefined) {
			etiqueta = await etiquetasServicioRepositorio.cambiarActivoEtiqueta(
				etiquetaId,
				Boolean(cuerpo.activo),
				usuario
			);
		}
		return json(etiqueta);
	} catch (error) {
		return json(
			{ error: error instanceof Error ? error.message : 'No se pudo actualizar la etiqueta' },
			{ status: 400 }
		);
	}
};

/**
 * DELETE /api/servicios/:id/etiquetas/:etiquetaId
 *
 * Baja lógica: se desactiva, nunca se borra. Devuelve la etiqueta.
 */
export const DELETE: RequestHandler = async ({ params, request }) => {
	const etiquetaId = Number(params.etiquetaId);
	if (!Number.isInteger(etiquetaId) || etiquetaId <= 0) {
		return json({ error: 'ID inválido' }, { status: 400 });
	}
	try {
		const cuerpo = await request.json().catch(() => null);
		const etiqueta = await etiquetasServicioRepositorio.cambiarActivoEtiqueta(
			etiquetaId,
			false,
			await usuarioDePeticion(request, cuerpo?.usuario)
		);
		return json(etiqueta);
	} catch (error) {
		return json(
			{ error: error instanceof Error ? error.message : 'No se pudo desactivar la etiqueta' },
			{ status: 400 }
		);
	}
};
