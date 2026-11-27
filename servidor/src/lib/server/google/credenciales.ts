import {
	GMAIL_CLIENT_ID,
	GMAIL_CLIENT_SECRET,
	GOOGLE_OAUTH_CLIENT_ID,
	GOOGLE_OAUTH_CLIENT_SECRET
} from '$app/env/private';
import { descifrarCredencial } from '../autenticacion/cifrado.ts';

/**
 * Capa: Google — credenciales OAuth compartidas.
 *
 * Prioridad:
 * 1. Configuración guardada desde la UI (tabla google_oauth_configuracion).
 * 2. Variables de entorno, manteniendo el comportamiento anterior.
 *
 * La fila de la base se carga una vez al arrancar y se actualiza al guardar.
 * El Client secret nunca sale de este módulo ni se devuelve al navegador.
 */

export type TipoCredencialesGoogle = 'gmail' | 'drive';
export type OrigenCredencialesGoogle = 'db' | 'env' | 'ninguno';

export interface CredencialesGoogle {
	clientId: string;
	clientSecret: string;
	origen: 'db' | 'env';
}

let cacheDb: { clientId: string; clientSecret: string } | null = null;

/** Lee la fila singleton de la base y actualiza el cache en memoria. */
export async function cargarCredencialesGoogle(): Promise<void> {
	try {
		const [{ db }, { googleOauthConfiguracion }, { eq }] = await Promise.all([
			import('../base-datos/conexion.ts'),
			import('../base-datos/esquemas/google-oauth.ts'),
			import('drizzle-orm')
		]);
		const [fila] = await db
			.select()
			.from(googleOauthConfiguracion)
			.where(eq(googleOauthConfiguracion.id, 1))
			.limit(1);

		cacheDb = fila
			? {
					clientId: fila.clientId,
					clientSecret: descifrarCredencial(fila.clientSecretCifrado)
				}
			: null;
	} catch (error) {
		cacheDb = null;
		console.error(
			'[google] no se pudieron cargar las credenciales guardadas; se usan las variables de entorno:',
			error instanceof Error ? error.message : error
		);
	}
}

/** Actualiza el cache después de guardar desde la UI. */
export function actualizarCacheCredencialesGoogle(
	datos: { clientId: string; clientSecret: string } | null
): void {
	cacheDb = datos ? { ...datos } : null;
}

/** Credenciales de entorno, sin consultar la base. Exportada para tests. */
export function resolverCredencialesEntorno(
	tipo: TipoCredencialesGoogle
): CredencialesGoogle | null {
	const clientId =
		tipo === 'drive'
			? (GOOGLE_OAUTH_CLIENT_ID ?? GMAIL_CLIENT_ID)?.trim()
			: GMAIL_CLIENT_ID?.trim();
	const clientSecret =
		tipo === 'drive'
			? (GOOGLE_OAUTH_CLIENT_SECRET ?? GMAIL_CLIENT_SECRET)?.trim()
			: GMAIL_CLIENT_SECRET?.trim();

	if (!clientId || !clientSecret) return null;
	return { clientId, clientSecret, origen: 'env' };
}

/** Credenciales efectivas: base primero, entorno como fallback. */
export function credencialesGoogle(tipo: TipoCredencialesGoogle): CredencialesGoogle | null {
	if (cacheDb) return { ...cacheDb, origen: 'db' };
	return resolverCredencialesEntorno(tipo);
}

/** Estado actual sin exponer el secret. */
export function origenCredencialesGoogle(): OrigenCredencialesGoogle {
	if (cacheDb) return 'db';
	const entorno = resolverCredencialesEntorno('gmail') ?? resolverCredencialesEntorno('drive');
	return entorno ? 'env' : 'ninguno';
}
