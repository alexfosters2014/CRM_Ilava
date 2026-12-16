import { json } from '@sveltejs/kit';
import { BETTER_AUTH_URL } from '$app/env/private';
import { redirectUriDrive } from '#lib/server/drive/oauth.ts';
import {
	guardarConfiguracionGoogle,
	obtenerEstadoConfiguracionGoogle,
	type EstadoConfiguracionGoogle
} from '#lib/server/repositorios/google-oauth.ts';
import { redirectUriGmail } from '#lib/server/servicios/gmail.ts';
import { googleOAuthSchema } from '#lib/server/validaciones/google.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/configuracion/google — estado de las credenciales OAuth.
 * PUT /api/configuracion/google — guarda Client ID/Secret.
 *
 * Solo ADMIN. El secret se guarda cifrado y nunca se devuelve: el GET solo
 * informa si existe. Las redirect URIs se muestran para copiarlas en Google
 * Cloud, pero no se guardan acá.
 */

function origenApp(): string {
	const base = BETTER_AUTH_URL ?? 'http://localhost:5173';
	try {
		return new URL(base).origin;
	} catch {
		return base.replace(/\/$/, '');
	}
}

function respuesta(estado: EstadoConfiguracionGoogle): Response {
	return json({
		...estado,
		origenJavaScript: origenApp(),
		redirectGmail: redirectUriGmail(),
		redirectDrive: redirectUriDrive()
	});
}

function soloAdmin(rol: string | undefined): Response | null {
	if (rol === 'ADMIN') return null;
	return json({ error: 'Solo un administrador puede configurar Google OAuth' }, { status: 403 });
}

export const GET: RequestHandler = async ({ locals }) => {
	const negado = soloAdmin(locals.usuario?.rol);
	if (negado) return negado;
	return respuesta(await obtenerEstadoConfiguracionGoogle());
};

export const PUT: RequestHandler = async ({ request, locals }) => {
	const negado = soloAdmin(locals.usuario?.rol);
	if (negado) return negado;

	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const validacion = googleOAuthSchema.safeParse(cuerpo);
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

	try {
		const estado = await guardarConfiguracionGoogle(validacion.data, locals.usuario!.id);
		return respuesta(estado);
	} catch (error) {
		return json(
			{ error: error instanceof Error ? error.message : 'No se pudo guardar la configuración' },
			{ status: 400 }
		);
	}
};
