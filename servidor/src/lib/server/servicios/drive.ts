import { crearClienteDrive, ErrorDrive, type ClienteDrive } from '../drive/cliente.ts';
import {
	credencialDeConexion,
	marcarVerificacionDrive,
	obtenerConexionDrive,
	obtenerConexionDriveActiva,
	type DriveConexion
} from '../repositorios/drive.ts';

/**
 * Capa: Servicios — Google Drive.
 *
 * Resuelve la conexión activa y construye el cliente. La verificación deja
 * registrado el resultado para que Configuración muestre el estado real.
 */

export function clienteDeConexion(
	conexion: DriveConexion,
	opciones?: Parameters<typeof crearClienteDrive>[1]
): ClienteDrive {
	return crearClienteDrive(credencialDeConexion(conexion), opciones);
}

export async function verificarConexionDrive(
	id: number
): Promise<{ unidad: string; carpetaRaiz: string }> {
	const conexion = await obtenerConexionDrive(id);
	if (!conexion) throw new ErrorDrive('La conexión de Drive no existe');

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
	opciones?: Parameters<typeof crearClienteDrive>[1]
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
