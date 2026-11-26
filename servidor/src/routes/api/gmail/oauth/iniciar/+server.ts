import { isRedirect, redirect } from '@sveltejs/kit';
import { urlInicioOAuth } from '#lib/server/repositorios/gmail.ts';
import { respuestaErrorGmail } from '#lib/server/http/gmail.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/gmail/oauth/iniciar?volver=/ruta
 *
 * Redirige al consentimiento de Google. El estado va firmado con el usuario de
 * la sesión, la ruta de vuelta y vence en 10 minutos. Cualquier usuario
 * autenticado puede conectar su propia casilla.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
	try {
		const volver = url.searchParams.get('volver') ?? undefined;
		throw redirect(302, urlInicioOAuth(locals.usuario!.id, volver), { external: true });
	} catch (error) {
		if (isRedirect(error)) throw error;
		return respuestaErrorGmail(error);
	}
};
