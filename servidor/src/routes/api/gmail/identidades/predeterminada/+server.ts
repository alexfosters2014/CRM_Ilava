import { json } from '@sveltejs/kit';
import { respuestaErrorGmail, respuestaValidacion } from '#lib/server/http/gmail.ts';
import { establecerIdentidadPredeterminada } from '#lib/server/repositorios/gmail-identidades.ts';
import { identidadPredeterminadaSchema } from '#lib/server/validaciones/gmail.ts';
import type { RequestHandler } from './$types';

/** PUT /api/gmail/identidades/predeterminada — el usuario elige su From por defecto. */
export const PUT: RequestHandler = async ({ request, locals }) => {
	if (!locals.usuario) return json({ error: 'Sesión inválida' }, { status: 401 });

	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}
	const validacion = identidadPredeterminadaSchema.safeParse(cuerpo);
	if (!validacion.success) return respuestaValidacion(validacion.error);

	try {
		await establecerIdentidadPredeterminada(locals.usuario.id, validacion.data.identidadId);
		return json({ ok: true });
	} catch (error) {
		return respuestaErrorGmail(error);
	}
};
