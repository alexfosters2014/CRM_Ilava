import { and, asc, eq, ne } from 'drizzle-orm';
import { db } from '../base-datos/conexion.ts';
import {
	driveConexiones,
	type DriveConexion
} from '../base-datos/esquemas/documentos.ts';
import { cifrarCredencial, descifrarCredencial } from '../autenticacion/cifrado.ts';
import { SCOPE_DRIVE, type TokensDrive } from '../drive/oauth.ts';

/**
 * Capa: Repositorios — conexiones con Google Drive por OAuth.
 *
 * Nunca devuelve tokens. La vista pública solo expone la cuenta, la carpeta y
 * el estado; el cliente de Drive descifra los tokens al momento de usarlos.
 */

export class ErrorConexionDrive extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ErrorConexionDrive';
	}
}

export interface DriveConexionVista {
	id: number;
	nombre: string;
	email: string | null;
	sharedDriveId: string | null;
	rootFolderId: string;
	activo: boolean;
	verificadoEn: Date | null;
	ultimoError: string | null;
	creadoEn: Date;
	actualizadoEn: Date;
}

function vista(fila: DriveConexion): DriveConexionVista {
	return {
		id: fila.id,
		nombre: fila.nombre,
		email: fila.email,
		sharedDriveId: fila.sharedDriveId,
		rootFolderId: fila.rootFolderId,
		activo: fila.activo,
		verificadoEn: fila.verificadoEn,
		ultimoError: fila.ultimoError,
		creadoEn: fila.creadoEn,
		actualizadoEn: fila.actualizadoEn
	};
}

export async function listarConexionesDrive(): Promise<DriveConexionVista[]> {
	const filas = await db.select().from(driveConexiones).orderBy(asc(driveConexiones.id));
	return filas.map(vista);
}

export async function obtenerConexionDrive(id: number): Promise<DriveConexion | undefined> {
	const [fila] = await db
		.select()
		.from(driveConexiones)
		.where(eq(driveConexiones.id, id))
		.limit(1);
	return fila;
}

export async function obtenerConexionDriveActiva(): Promise<DriveConexion | undefined> {
	const [fila] = await db
		.select()
		.from(driveConexiones)
		.where(eq(driveConexiones.activo, true))
		.orderBy(asc(driveConexiones.id))
		.limit(1);
	return fila;
}

/**
 * Guarda o actualiza la conexión de la cuenta que autorizó.
 *
 * La carpeta raíz ya se creó o encontró en el callback. Deja una sola conexión
 * activa: las demás se desactivan para que no haya ambigüedad.
 */
export async function guardarConexionDriveOAuth(datos: {
	email: string;
	refreshToken: string;
	accessToken: string;
	accessTokenExpiraEn: Date;
	rootFolderId: string;
	scope?: string | null;
	nombre: string;
	usuarioId: string;
}): Promise<DriveConexionVista> {
	const [existente] = await db
		.select()
		.from(driveConexiones)
		.where(eq(driveConexiones.email, datos.email))
		.limit(1);

	const valores = {
		nombre: existente?.nombre ?? datos.nombre,
		tipo: 'OAUTH' as const,
		email: datos.email,
		refreshTokenCifrado: cifrarCredencial(datos.refreshToken),
		accessTokenCifrado: cifrarCredencial(datos.accessToken),
		accessTokenExpiraEn: datos.accessTokenExpiraEn,
		sharedDriveId: null,
		rootFolderId: datos.rootFolderId,
		scope: datos.scope ?? SCOPE_DRIVE,
		activo: true,
		ultimoError: null,
		verificadoEn: new Date(),
		actualizadoEn: new Date()
	};

	const [fila] = existente
		? await db
				.update(driveConexiones)
				.set(valores)
				.where(eq(driveConexiones.id, existente.id))
				.returning()
		: await db
				.insert(driveConexiones)
				.values({ ...valores, creadoPor: datos.usuarioId })
				.returning();

	await db
		.update(driveConexiones)
		.set({ activo: false, actualizadoEn: new Date() })
		.where(and(ne(driveConexiones.id, fila.id), eq(driveConexiones.activo, true)));

	return vista(fila);
}

export async function actualizarTokensConexionDrive(
	id: number,
	tokens: TokensDrive
): Promise<void> {
	await db
		.update(driveConexiones)
		.set({
			accessTokenCifrado: cifrarCredencial(tokens.accessToken),
			accessTokenExpiraEn: tokens.expiraEn,
			...(tokens.refreshToken
				? { refreshTokenCifrado: cifrarCredencial(tokens.refreshToken) }
				: {}),
			...(tokens.scope ? { scope: tokens.scope } : {}),
			ultimoError: null,
			actualizadoEn: new Date()
		})
		.where(eq(driveConexiones.id, id));
}

export async function marcarErrorConexionDrive(id: number, error: string): Promise<void> {
	await db
		.update(driveConexiones)
		.set({ ultimoError: error.slice(0, 1000), actualizadoEn: new Date() })
		.where(eq(driveConexiones.id, id));
}

export async function limpiarErrorConexionDrive(id: number): Promise<void> {
	await db
		.update(driveConexiones)
		.set({ ultimoError: null, actualizadoEn: new Date() })
		.where(eq(driveConexiones.id, id));
}

export async function actualizarConexionDrive(
	id: number,
	cambios: { nombre?: string; activo?: boolean }
): Promise<DriveConexionVista | undefined> {
	const valores: Partial<typeof driveConexiones.$inferInsert> = {
		actualizadoEn: new Date()
	};
	if (cambios.nombre !== undefined) valores.nombre = cambios.nombre;
	if (cambios.activo !== undefined) valores.activo = cambios.activo;

	if (cambios.activo === true) {
		await db
			.update(driveConexiones)
			.set({ activo: false, actualizadoEn: new Date() })
			.where(and(ne(driveConexiones.id, id), eq(driveConexiones.activo, true)));
	}

	const [fila] = await db
		.update(driveConexiones)
		.set(valores)
		.where(eq(driveConexiones.id, id))
		.returning();
	return fila ? vista(fila) : undefined;
}

export async function marcarVerificacionDrive(
	id: number,
	resultado: { ok: boolean; error?: string }
): Promise<void> {
	await db
		.update(driveConexiones)
		.set({
			verificadoEn: resultado.ok ? new Date() : null,
			ultimoError: resultado.ok ? null : (resultado.error ?? 'Error desconocido'),
			actualizadoEn: new Date()
		})
		.where(eq(driveConexiones.id, id));
}

export interface CredencialDriveOAuth {
	refreshToken: string;
	accessToken: string | null;
	accessTokenExpiraEn: Date | null;
	scope: string;
	rootFolderId: string;
}

/** Descifra los tokens para usarlos con el cliente. */
export function credencialDeConexion(conexion: DriveConexion): CredencialDriveOAuth {
	if (!conexion.refreshTokenCifrado) {
		throw new ErrorConexionDrive(
			'La conexión de Drive no tiene refresh token. Volvé a conectar la cuenta.'
		);
	}
	try {
		return {
			refreshToken: descifrarCredencial(conexion.refreshTokenCifrado),
			accessToken: conexion.accessTokenCifrado
				? descifrarCredencial(conexion.accessTokenCifrado)
				: null,
			accessTokenExpiraEn: conexion.accessTokenExpiraEn,
			scope: conexion.scope,
			rootFolderId: conexion.rootFolderId
		};
	} catch {
		throw new ErrorConexionDrive(
			'No se pudieron descifrar los tokens de Drive. Revisá CORREO_CLAVE o volvé a conectar.'
		);
	}
}

export type { DriveConexion };
