import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
	BETTER_AUTH_SECRET,
	BETTER_AUTH_URL,
	GOOGLE_DRIVE_REDIRECT_URI
} from '$app/env/private';
import { credencialesGoogle } from '../google/credenciales.ts';

/**
 * Capa: Drive — OAuth 2.0 con Google.
 *
 * Se reutiliza el cliente OAuth de Gmail si no hay credenciales específicas de
 * Drive. El consentimiento pide `drive` (acceso a la cuenta que autoriza) y
 * `openid email` para conocer qué cuenta quedó conectada.
 */

const TOKEN = 'https://oauth2.googleapis.com/token';
const AUTORIZACION = 'https://accounts.google.com/o/oauth2/v2/auth';
const USERINFO = 'https://www.googleapis.com/oauth2/v2/userinfo';

export const SCOPES_DRIVE = [
	'openid',
	'email',
	'https://www.googleapis.com/auth/drive'
] as const;

export const SCOPE_DRIVE = 'https://www.googleapis.com/auth/drive';

const ESTADO_VALIDEZ_MS = 10 * 60 * 1000;

export class ErrorDriveOAuth extends Error {
	constructor(
		message: string,
		readonly codigo:
			| 'NO_CONFIGURADO'
			| 'ESTADO_INVALIDO'
			| 'TOKEN'
			| 'API' = 'API'
	) {
		super(message);
		this.name = 'ErrorDriveOAuth';
	}
}

export interface ConfiguracionDriveOAuth {
	clientId: string;
	clientSecret: string;
	redirectUri: string;
}

export interface TokensDrive {
	accessToken: string;
	refreshToken: string | null;
	expiraEn: Date;
	scope: string | null;
}

/** URI exacta que hay que registrar en Google Cloud para Drive. */
export function redirectUriDrive(): string {
	return (
		GOOGLE_DRIVE_REDIRECT_URI?.trim() ||
		`${(BETTER_AUTH_URL ?? 'http://localhost:5173').replace(/\/$/, '')}/api/drive/oauth/callback`
	);
}

export function configuracionDriveOAuth(): ConfiguracionDriveOAuth | null {
	const credenciales = credencialesGoogle('drive');
	if (!credenciales) return null;
	return {
		clientId: credenciales.clientId,
		clientSecret: credenciales.clientSecret,
		redirectUri: redirectUriDrive()
	};
}

function firmaEstado(payload: string): string {
	return createHmac('sha256', BETTER_AUTH_SECRET ?? '').update(payload).digest('base64url');
}

/** `state` firmado: incluye el usuario y vence a los 10 minutos. */
export function crearEstadoDrive(usuarioId: string): string {
	const payload = Buffer.from(
		JSON.stringify({ u: usuarioId, ts: Date.now(), n: randomBytes(8).toString('hex') })
	).toString('base64url');
	return `${payload}.${firmaEstado(payload)}`;
}

export function validarEstadoDrive(estado: string): string {
	const [payload, firma] = estado.split('.');
	if (!payload || !firma) {
		throw new ErrorDriveOAuth('Estado OAuth inválido', 'ESTADO_INVALIDO');
	}
	const esperada = Buffer.from(firmaEstado(payload));
	const recibida = Buffer.from(firma);
	if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) {
		throw new ErrorDriveOAuth('Estado OAuth inválido', 'ESTADO_INVALIDO');
	}
	const datos = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
		u?: string;
		ts?: number;
	};
	if (!datos.u || !datos.ts || Date.now() - datos.ts > ESTADO_VALIDEZ_MS) {
		throw new ErrorDriveOAuth('El estado OAuth expiró', 'ESTADO_INVALIDO');
	}
	return datos.u;
}

export function urlConsentimientoDrive(state: string): string {
	const config = configuracionDriveOAuth();
	if (!config) {
		throw new ErrorDriveOAuth(
			'Falta configurar Google OAuth: definí GOOGLE_OAUTH_CLIENT_ID/SECRET o GMAIL_CLIENT_ID/SECRET',
			'NO_CONFIGURADO'
		);
	}
	const parametros = new URLSearchParams({
		client_id: config.clientId,
		redirect_uri: config.redirectUri,
		response_type: 'code',
		scope: SCOPES_DRIVE.join(' '),
		access_type: 'offline',
		// Fuerza refresh_token y el selector de cuentas: la cuenta de Drive puede
		// ser distinta de la que se usa para Gmail.
		prompt: 'select_account consent',
		include_granted_scopes: 'true',
		state
	});
	return `${AUTORIZACION}?${parametros.toString()}`;
}

async function pedirToken(cuerpo: URLSearchParams): Promise<TokensDrive> {
	const config = configuracionDriveOAuth();
	if (!config) {
		throw new ErrorDriveOAuth(
			'Falta configurar Google OAuth: definí GOOGLE_OAUTH_CLIENT_ID/SECRET o GMAIL_CLIENT_ID/SECRET',
			'NO_CONFIGURADO'
		);
	}
	cuerpo.set('client_id', config.clientId);
	cuerpo.set('client_secret', config.clientSecret);

	const respuesta = await fetch(TOKEN, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: cuerpo
	});
	if (!respuesta.ok) {
		const detalle = await respuesta.text().catch(() => '');
		throw new ErrorDriveOAuth(
			`Google rechazó la autorización: ${detalle.slice(0, 500) || respuesta.statusText}`,
			'TOKEN'
		);
	}
	const datos = (await respuesta.json()) as {
		access_token?: string;
		refresh_token?: string;
		expires_in?: number;
		scope?: string;
	};
	if (!datos.access_token) {
		throw new ErrorDriveOAuth('Google no devolvió un access_token', 'TOKEN');
	}
	return {
		accessToken: datos.access_token,
		refreshToken: datos.refresh_token ?? null,
		expiraEn: new Date(Date.now() + (datos.expires_in ?? 3600) * 1000),
		scope: datos.scope ?? null
	};
}

export async function intercambiarCodigoDrive(code: string): Promise<TokensDrive> {
	const config = configuracionDriveOAuth();
	if (!config) {
		throw new ErrorDriveOAuth('Google OAuth no está configurado', 'NO_CONFIGURADO');
	}
	return pedirToken(
		new URLSearchParams({
			code,
			redirect_uri: config.redirectUri,
			grant_type: 'authorization_code'
		})
	);
}

export async function refrescarTokenDrive(refreshToken: string): Promise<TokensDrive> {
	return pedirToken(
		new URLSearchParams({
			refresh_token: refreshToken,
			grant_type: 'refresh_token'
		})
	);
}

/** Email de la cuenta que autorizó, para mostrarla y deduplicar la conexión. */
export async function obtenerEmailDrive(accessToken: string): Promise<string> {
	const respuesta = await fetch(USERINFO, {
		headers: { Authorization: `Bearer ${accessToken}` }
	});
	if (!respuesta.ok) {
		throw new ErrorDriveOAuth('No se pudo leer la cuenta de Google autorizada', 'API');
	}
	const datos = (await respuesta.json()) as { email?: string };
	if (!datos.email) {
		throw new ErrorDriveOAuth('Google no devolvió el email de la cuenta', 'API');
	}
	return datos.email;
}
