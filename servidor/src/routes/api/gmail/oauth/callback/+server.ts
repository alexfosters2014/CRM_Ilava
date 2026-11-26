import { isRedirect, redirect } from '@sveltejs/kit';
import { BETTER_AUTH_URL } from '$app/env/private';
import {
	accessTokenDeCuenta,
	conectarCuentaGmail,
	validarEstadoOAuth
} from '#lib/server/repositorios/gmail.ts';
import { sincronizarIdentidadesCuenta } from '#lib/server/repositorios/gmail-identidades.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/gmail/oauth/callback
 *
 * Google vuelve acá con `code` y `state`. Se valida la firma, el usuario y la
 * ruta de vuelta. Se conecta la casilla, se sincronizan sus identidades y se
 * redirige a la pantalla de origen.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
	const base = (BETTER_AUTH_URL ?? 'http://localhost:5173').replace(/\/$/, '');
	let volver = '/principal';
	const destino = (estado: string) => {
		const destinoUrl = new URL(volver, `${base}/`);
		destinoUrl.searchParams.set('gmail', estado);
		return destinoUrl.toString();
	};

	try {
		const state = url.searchParams.get('state');
		if (!state) throw new Error('Google no devolvió el estado de autorización');

		const datos = validarEstadoOAuth(state);
		volver = datos.volver;
		if (!locals.usuario || locals.usuario.id !== datos.usuarioId) {
			throw new Error('La sesión cambió durante la autorización. Volvé a intentar.');
		}

		const errorGoogle = url.searchParams.get('error');
		if (errorGoogle) throw redirect(303, destino('cancelado'), { external: true });

		const code = url.searchParams.get('code');
		if (!code) throw new Error('Google no devolvió el código de autorización');

		const cuenta = await conectarCuentaGmail(code, datos.usuarioId);
		try {
			const token = await accessTokenDeCuenta(cuenta.id);
			await sincronizarIdentidadesCuenta(cuenta.id, token);
		} catch (error) {
			// La casilla quedó conectada; el admin puede reintentar la
			// sincronización desde Configuración → Correo.
			console.error('[gmail] no se pudieron sincronizar las identidades:', error);
		}
		throw redirect(303, destino('ok'), { external: true });
	} catch (error) {
		if (isRedirect(error)) throw error;
		console.error('[gmail] error de OAuth:', error);
		throw redirect(303, destino('error'), { external: true });
	}
};
