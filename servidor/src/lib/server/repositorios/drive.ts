import { asc, eq } from 'drizzle-orm';
import { db } from '../base-datos/conexion.ts';
import {
	driveConexiones,
	type DriveConexion
} from '../base-datos/esquemas/documentos.ts';
import { cifrarCredencial, descifrarCredencial } from '../autenticacion/cifrado.ts';
import { serviceAccountJsonSchema } from '../validaciones/drive.ts';
import type { CredencialDrive } from '../drive/cliente.ts';

/**
 * Capa: Repositorios — conexiones con Google Drive.
 *
 * Nunca devuelve la clave privada. La capa HTTP expone solo la vista sin
 * secretos; el cliente de Drive la descifra al momento de usarla.
 */

export const SCOPE_DRIVE = 'https://www.googleapis.com/auth/drive';

export class ErrorConexionDrive extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ErrorConexionDrive';
	}
}

export interface DriveConexionVista {
	id: number;
	nombre: string;
	clientEmail: string;
	projectId: string | null;
	sharedDriveId: string;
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
		clientEmail: fila.clientEmail,
		projectId: fila.projectId,
		sharedDriveId: fila.sharedDriveId,
		rootFolderId: fila.rootFolderId,
		activo: fila.activo,
		verificadoEn: fila.verificadoEn,
		ultimoError: fila.ultimoError,
		creadoEn: fila.creadoEn,
		actualizadoEn: fila.actualizadoEn
	};
}

function leerServiceAccount(json: string) {
	let datos: unknown;
	try {
		datos = JSON.parse(json);
	} catch {
		throw new ErrorConexionDrive('El JSON del service account no es válido');
	}

	const validacion = serviceAccountJsonSchema.safeParse(datos);
	if (!validacion.success) {
		throw new ErrorConexionDrive(
			`El service account no es válido: ${validacion.error.issues.map((issue) => issue.message).join('; ')}`
		);
	}
	return validacion.data;
}

function esClaveDuplicada(error: unknown): boolean {
	return (
		typeof error === 'object' &&
		error !== null &&
		'code' in error &&
		(error as { code?: string }).code === '23505'
	);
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

export async function crearConexionDrive(datos: {
	nombre: string;
	serviceAccountJson: string;
	sharedDriveId: string;
	rootFolderId: string;
	usuarioId: string;
}): Promise<DriveConexionVista> {
	const cuenta = leerServiceAccount(datos.serviceAccountJson);

	try {
		const [fila] = await db
			.insert(driveConexiones)
			.values({
				nombre: datos.nombre,
				tipo: 'SERVICE_ACCOUNT',
				clientEmail: cuenta.client_email,
				privateKeyId: cuenta.private_key_id ?? null,
				privateKeyCifrada: cifrarCredencial(cuenta.private_key),
				projectId: cuenta.project_id ?? null,
				sharedDriveId: datos.sharedDriveId,
				rootFolderId: datos.rootFolderId,
				scope: SCOPE_DRIVE,
				creadoPor: datos.usuarioId
			})
			.returning();
		return vista(fila);
	} catch (error) {
		if (esClaveDuplicada(error)) {
			throw new ErrorConexionDrive('Ya existe una conexión con ese nombre');
		}
		throw error;
	}
}

export async function actualizarConexionDrive(
	id: number,
	cambios: {
		nombre?: string;
		serviceAccountJson?: string;
		sharedDriveId?: string;
		rootFolderId?: string;
		activo?: boolean;
	}
): Promise<DriveConexionVista | undefined> {
	const valores: Partial<typeof driveConexiones.$inferInsert> = {
		actualizadoEn: new Date()
	};
	let reiniciarVerificacion = false;

	if (cambios.nombre !== undefined) valores.nombre = cambios.nombre;
	if (cambios.sharedDriveId !== undefined) {
		valores.sharedDriveId = cambios.sharedDriveId;
		reiniciarVerificacion = true;
	}
	if (cambios.rootFolderId !== undefined) {
		valores.rootFolderId = cambios.rootFolderId;
		reiniciarVerificacion = true;
	}
	if (cambios.activo !== undefined) valores.activo = cambios.activo;
	if (cambios.serviceAccountJson !== undefined) {
		const cuenta = leerServiceAccount(cambios.serviceAccountJson);
		valores.clientEmail = cuenta.client_email;
		valores.privateKeyId = cuenta.private_key_id ?? null;
		valores.privateKeyCifrada = cifrarCredencial(cuenta.private_key);
		valores.projectId = cuenta.project_id ?? null;
		reiniciarVerificacion = true;
	}
	if (reiniciarVerificacion) {
		valores.verificadoEn = null;
		valores.ultimoError = null;
	}

	try {
		const [fila] = await db
			.update(driveConexiones)
			.set(valores)
			.where(eq(driveConexiones.id, id))
			.returning();
		return fila ? vista(fila) : undefined;
	} catch (error) {
		if (esClaveDuplicada(error)) {
			throw new ErrorConexionDrive('Ya existe una conexión con ese nombre');
		}
		throw error;
	}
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

/** Descifra la credencial para usarla con el cliente. */
export function credencialDeConexion(conexion: DriveConexion): CredencialDrive {
	let privateKey: string;
	try {
		privateKey = descifrarCredencial(conexion.privateKeyCifrada);
	} catch {
		throw new ErrorConexionDrive(
			'No se pudo descifrar la clave privada del service account. Revisá CORREO_CLAVE.'
		);
	}
	return {
		clientEmail: conexion.clientEmail,
		privateKey,
		privateKeyId: conexion.privateKeyId,
		scope: conexion.scope,
		sharedDriveId: conexion.sharedDriveId,
		rootFolderId: conexion.rootFolderId
	};
}

export type { DriveConexion };
