import { json } from '@sveltejs/kit';
import { iniciarCaptura } from '#lib/server/servicios/captura/job.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/captura/lotes/:id/iniciar
 *
 * Dispara la captura del lote en SEGUNDO PLANO: prepara el directorio de
 * trabajo, deja el pedido para el worker y vuelve enseguida. Cualquier error
 * se devuelve como JSON con el mensaje real (nunca un 500 mudo).
 */
export const POST: RequestHandler = async ({ params, locals }) => {
	const usuario = locals.usuario;
	if (!usuario) return json({ error: 'Sesión inválida' }, { status: 401 });

	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Lote inválido' }, { status: 400 });
	}

	try {
		const resultado = await iniciarCaptura(id, usuario.id);
		if ('error' in resultado) {
			return json({ error: resultado.error }, { status: 409 });
		}
		return json({ ok: true, mensaje: 'Captura iniciada en segundo plano' });
	} catch (error) {
		console.error('[captura] error al iniciar el lote', id, error);
		return json(
			{ error: `Error interno al iniciar: ${(error as Error).message}` },
			{ status: 500 }
		);
	}
};
