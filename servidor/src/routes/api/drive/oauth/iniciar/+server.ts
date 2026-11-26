import { json, redirect } from '@sveltejs/kit';
import {
	configuracionDriveOAuth,
	crearEstadoDrive,
	urlConsentimientoDrive
} from '#lib/server/drive/oauth.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/drive/oauth/iniciar
 *
 * Inicia el consentimiento de Google Drive. La cuenta que autoriza es la
 * dueña del My Drive donde se creará la carpeta CRM.
 */
export const GET: RequestHandler = async ({ locals }) => {
	const usuario = locals.usuario;
	if (!usuario || usuario.rol !== 'ADMIN') {
		return json({ error: 'Solo un administrador puede conectar Google Drive' }, { status: 403 });
	}
	if (!configuracionDriveOAuth()) {
		return json(
			{
				error:
					'Falta configurar Google OAuth: definí GOOGLE_OAUTH_CLIENT_ID/SECRET o GMAIL_CLIENT_ID/SECRET.'
			},
			{ status: 503 }
		);
	}

	const state = crearEstadoDrive(usuario.id);
	throw redirect(303, urlConsentimientoDrive(state), { external: true });
};
