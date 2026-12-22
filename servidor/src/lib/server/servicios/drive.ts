import {
	crearClienteDrive,
	ErrorDrive,
	type ClienteDrive,
	type OpcionesClienteDrive
} from '../drive/cliente.ts';
import {
	configuracionDriveOAuth,
	ErrorDriveOAuth,
	intercambiarCodigoDrive,
	obtenerEmailDrive,
	refrescarTokenDrive
} from '../drive/oauth.ts';
import {
	actualizarTokensConexionDrive,
	credencialDeConexion,
	guardarConexionDriveOAuth,
	limpiarErrorConexionDrive,
	marcarErrorConexionDrive,
	marcarVerificacionDrive,
	obtenerConexionDrive,
	obtenerConexionDriveActiva,
	type DriveConexion,
	type DriveConexionVista
} from '../repositorios/drive.ts';

/**
 * Capa: Servicios — Google Drive por OAuth.
 *
 * Resuelve la conexión activa, construye el cliente y hace el bootstrap de la
 * carpeta `CRM` en el My Drive de la cuenta que autorizó.
 */

function configuracion(): NonNullable<ReturnType<typeof configuracionDriveOAuth>> {
	const config = configuracionDriveOAuth();
	if (!config) {
		throw new ErrorDrive(
			'Falta configurar Google OAuth: definí GOOGLE_OAUTH_CLIENT_ID/SECRET o GMAIL_CLIENT_ID/SECRET.',
			503,
			'NO_CONFIGURADO'
		);
	}
	return config;
}

export function clienteDeConexion(
	conexion: DriveConexion,
	opciones: OpcionesClienteDrive = {}
): ClienteDrive {
	configuracion();
	const credencial = credencialDeConexion(conexion);
	let errorRegistrado: string | null = conexion.ultimoError;

	async function registrarError(mensaje: string): Promise<void> {
		const limpio = mensaje.trim().slice(0, 1000);
		if (!limpio || limpio === errorRegistrado) return;
		errorRegistrado = limpio;
		conexion.ultimoError = limpio;
		await marcarErrorConexionDrive(conexion.id, limpio);
	}

	return crearClienteDrive(credencial, {
		...opciones,
		refrescarToken: opciones.refrescarToken ?? refrescarTokenDrive,
		alRefrescarToken: async (tokens) => {
			if (opciones.alRefrescarToken) {
				await opciones.alRefrescarToken(tokens);
			} else {
				await actualizarTokensConexionDrive(conexion.id, tokens);
			}
			errorRegistrado = null;
			conexion.ultimoError = null;
		},
		alFallarToken: async (error) => {
			const mensaje =
				error instanceof Error ? error.message : String(error ?? 'No se pudo renovar el token.');
			await registrarError(mensaje || 'No se pudo renovar el token de Google Drive.');
		},
		alFallarOperacion: async (error) => {
			await registrarError(error.message || 'Error de Google Drive.');
		},
		alOperacionExitosa: async () => {
			if (errorRegistrado === null) return;
			errorRegistrado = null;
			conexion.ultimoError = null;
			await limpiarErrorConexionDrive(conexion.id);
		}
	});
}

/** Conecta la cuenta, crea `CRM` si no existe y persiste la conexión. */
export async function conectarDriveOAuth(
	code: string,
	usuarioId: string
): Promise<{ conexion: DriveConexionVista; carpetaRaiz: string }> {
	configuracion();
	const tokens = await intercambiarCodigoDrive(code);
	const email = await obtenerEmailDrive(tokens.accessToken);
	if (!tokens.refreshToken) {
		throw new ErrorDriveOAuth(
			'Google no devolvió refresh_token. Revocá el acceso de la app y volvé a conectar.',
			'TOKEN'
		);
	}

	const cliente = crearClienteDrive(
		{
			refreshToken: tokens.refreshToken,
			accessToken: tokens.accessToken,
			accessTokenExpiraEn: tokens.expiraEn,
			rootFolderId: null
		},
		{ refrescarToken: refrescarTokenDrive }
	);

	let carpeta = await cliente.buscarCarpeta('CRM', 'root');
	if (!carpeta) {
		carpeta = await cliente.crearCarpeta('CRM', 'root', { crm_root: 'true' });
	}

	const conexion = await guardarConexionDriveOAuth({
		email,
		refreshToken: tokens.refreshToken,
		accessToken: tokens.accessToken,
		accessTokenExpiraEn: tokens.expiraEn,
		rootFolderId: carpeta.id,
		scope: tokens.scope,
		nombre: 'CRM Documentos',
		usuarioId
	});

	return { conexion, carpetaRaiz: carpeta.name };
}

export async function verificarConexionDrive(
	id: number
): Promise<{ unidad: string; carpetaRaiz: string }> {
	const conexion = await obtenerConexionDrive(id);
	if (!conexion) throw new ErrorDrive('La conexión de Drive no existe', 404, 'API');

	try {
		const resultado = await clienteDeConexion(conexion).verificar();
		await marcarVerificacionDrive(id, { ok: true });
		return resultado;
	} catch (error) {
		await marcarVerificacionDrive(id, {
			ok: false,
			error: error instanceof Error ? error.message.slice(0, 1000) : 'Error desconocido'
		});
		throw error;
	}
}

export async function clienteDriveActivo(
	opciones: OpcionesClienteDrive = {}
): Promise<{ conexion: DriveConexion; cliente: ClienteDrive }> {
	const conexion = await obtenerConexionDriveActiva();
	if (!conexion) {
		throw new ErrorDrive(
			'No hay una conexión de Google Drive activa. Configurala en Configuración → Documentos.',
			503,
			'NO_CONFIGURADO'
		);
	}
	return { conexion, cliente: clienteDeConexion(conexion, opciones) };
}
