import { isRedirect, redirect } from '@sveltejs/kit';
import { BETTER_AUTH_URL } from '$app/env/private';
import { validarEstadoDrive } from '#lib/server/drive/oauth.ts';
import { conectarDriveOAuth } from '#lib/server/servicios/drive.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/drive/oauth/callback
 *
 * Google vuelve con `code` y `state`. Se valida la firma y el usuario, se
 * intercambia el código, se crea/encentra la carpeta CRM y se guarda la
 * conexión. Nunca se muestran tokens.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
	const base = (BETTER_AUTH_URL ?? 'http://localhost:5173').replace(/\/$/, '');
	const destino = (estado: string) => `${base}/configuracion?seccion=documentos&drive=${estado}`;

	const errorGoogle = url.searchParams.get('error');
	if (errorGoogle) throw redirect(303, destino('cancelado'), { external: true });

	try {
		const code = url.searchParams.get('code');
		const state = url.searchParams.get('state');
		if (!code || !state) throw new Error('Google no devolvió el código de autorización');

		const usuarioId = validarEstadoDrive(state);
		if (!locals.usuario || locals.usuario.id !== usuarioId) {
			throw new Error('La sesión cambió durante la autorización. Volvé a intentar.');
		}

		await conectarDriveOAuth(code, usuarioId);
		throw redirect(303, destino('ok'), { external: true });
	} catch (error) {
		if (isRedirect(error)) throw error;
		console.error('[drive] error de OAuth:', error);
		throw redirect(303, destino('error'), { external: true });
	}
};
