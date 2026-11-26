import { json } from '@sveltejs/kit';
import { respuestaErrorGmail, respuestaValidacion } from '#lib/server/http/gmail.ts';
import {
	actualizarIdentidad,
	asignarUsuariosIdentidad
} from '#lib/server/repositorios/gmail-identidades.ts';
import { actualizarIdentidadSchema } from '#lib/server/validaciones/gmail.ts';
import type { RequestHandler } from './$types';

/** PATCH /api/gmail/admin/identidades/:id — nombre, activo y usuarios asignados. */
export const PATCH: RequestHandler = async ({ params, request }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Identidad inválida' }, { status: 400 });
	}

	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}
	const validacion = actualizarIdentidadSchema.safeParse(cuerpo);
	if (!validacion.success) return respuestaValidacion(validacion.error);

	try {
		if (validacion.data.usuarioIds !== undefined) {
			await asignarUsuariosIdentidad(id, validacion.data.usuarioIds);
		}
		const identidad = await actualizarIdentidad(id, {
			nombre: validacion.data.nombre,
			activo: validacion.data.activo,
			buzonId: validacion.data.buzonId
		});
		if (!identidad) return json({ error: 'Identidad no encontrada' }, { status: 404 });
		return json({ ok: true, identidad });
	} catch (error) {
		return respuestaErrorGmail(error);
	}
};
