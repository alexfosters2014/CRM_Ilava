import { eq } from 'drizzle-orm';
import { cifrarCredencial, descifrarCredencial } from '../autenticacion/cifrado.ts';
import { db } from '../base-datos/conexion.ts';
import { googleOauthConfiguracion } from '../base-datos/esquemas/google-oauth.ts';
import {
	actualizarCacheCredencialesGoogle,
	resolverCredencialesEntorno,
	type OrigenCredencialesGoogle
} from '../google/credenciales.ts';

/**
 * Repositorio: credenciales OAuth de Google.
 *
 * La fila es única (id = 1). El Client ID se guarda tal cual; el secret se
 * cifra con AES-256-GCM y nunca se devuelve en el estado público.
 */

export interface EstadoConfiguracionGoogle {
	configurado: boolean;
	origen: OrigenCredencialesGoogle;
	clientId: string | null;
	secretoConfigurado: boolean;
	actualizadoEn: string | null;
	actualizadoPor: string | null;
}

export interface DatosConfiguracionGoogle {
	clientId: string;
	clientSecret?: string;
}

function filaEstado(fila: typeof googleOauthConfiguracion.$inferSelect): EstadoConfiguracionGoogle {
	return {
		configurado: true,
		origen: 'db',
		clientId: fila.clientId,
		secretoConfigurado: true,
		actualizadoEn: fila.actualizadoEn.toISOString(),
		actualizadoPor: fila.actualizadoPor
	};
}

function estadoEntorno(): EstadoConfiguracionGoogle {
	const entorno = resolverCredencialesEntorno('gmail') ?? resolverCredencialesEntorno('drive');
	if (!entorno) {
		return {
			configurado: false,
			origen: 'ninguno',
			clientId: null,
			secretoConfigurado: false,
			actualizadoEn: null,
			actualizadoPor: null
		};
	}
	return {
		configurado: true,
		origen: 'env',
		clientId: entorno.clientId,
		secretoConfigurado: true,
		actualizadoEn: null,
		actualizadoPor: null
	};
}

export async function obtenerEstadoConfiguracionGoogle(): Promise<EstadoConfiguracionGoogle> {
	const [fila] = await db
		.select()
		.from(googleOauthConfiguracion)
		.where(eq(googleOauthConfiguracion.id, 1))
		.limit(1);
	return fila ? filaEstado(fila) : estadoEntorno();
}

export async function guardarConfiguracionGoogle(
	datos: DatosConfiguracionGoogle,
	usuarioId: string
): Promise<EstadoConfiguracionGoogle> {
	const clientId = datos.clientId.trim();
	if (!clientId) throw new Error('El Client ID es obligatorio');

	const [existente] = await db
		.select()
		.from(googleOauthConfiguracion)
		.where(eq(googleOauthConfiguracion.id, 1))
		.limit(1);

	const secretoNuevo = datos.clientSecret?.trim() ?? '';
	if (!secretoNuevo && !existente) {
		throw new Error('El Client secret es obligatorio la primera vez');
	}
	if (!secretoNuevo && existente && existente.clientId !== clientId) {
		throw new Error('Si cambiás el Client ID, ingresá también el nuevo Client secret');
	}

	let secretoFinal: string;
	let secretoCifrado: string;
	if (secretoNuevo) {
		secretoFinal = secretoNuevo;
		secretoCifrado = cifrarCredencial(secretoNuevo);
	} else {
		try {
			secretoFinal = descifrarCredencial(existente!.clientSecretCifrado);
			secretoCifrado = existente!.clientSecretCifrado;
		} catch {
			throw new Error('No se pudo leer el secret guardado. Volvé a ingresarlo.');
		}
	}

	await db
		.insert(googleOauthConfiguracion)
		.values({
			id: 1,
			clientId,
			clientSecretCifrado: secretoCifrado,
			actualizadoPor: usuarioId
		})
		.onConflictDoUpdate({
			target: googleOauthConfiguracion.id,
			set: {
				clientId,
				clientSecretCifrado: secretoCifrado,
				actualizadoPor: usuarioId,
				actualizadoEn: new Date()
			}
		});

	actualizarCacheCredencialesGoogle({ clientId, clientSecret: secretoFinal });
	return obtenerEstadoConfiguracionGoogle();
}
