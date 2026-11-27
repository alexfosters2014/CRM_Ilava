import { json } from '@sveltejs/kit';
import type { ZodError } from 'zod';
import { ErrorDrive } from '../drive/cliente.ts';
import { ErrorConexionDrive } from '../repositorios/drive.ts';
import { ErrorDocumento } from '../servicios/documentos-archivos.ts';

/**
 * `Content-Disposition` seguro: nombre ASCII para clientes viejos y UTF-8 para
 * el resto. Se comparte entre el proxy con sesión y el enlace público firmado.
 */
export function disposicionArchivo(nombre: string, descargar: boolean): string {
	const ascii = nombre.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
	return `${descargar ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`;
}

/** Respuestas HTTP comunes del módulo de documentos. */
export function respuestaErrorDocumentos(error: unknown): Response {
	if (error instanceof ErrorDocumento) {
		const status = error.codigo === 'ARCHIVO_GRANDE' ? 413 : 400;
		return json({ error: error.message, codigo: error.codigo }, { status });
	}
	if (error instanceof ErrorDrive) {
		const status =
			error.estadoHttp === 404 ? 404 : error.estadoHttp === 503 ? 503 : 502;
		return json({ error: error.message, codigo: error.codigo ?? 'DRIVE' }, { status });
	}
	if (error instanceof ErrorConexionDrive) {
		console.error('[documentos] error de conexión:', error.message);
		return json({ error: error.message, codigo: 'CONEXION' }, { status: 500 });
	}
	console.error('[documentos] error no controlado:', error);
	return json({ error: 'Error interno al procesar el documento' }, { status: 500 });
}

export function respuestaValidacionDocumentos(error: ZodError): Response {
	return json(
		{
			error: 'Datos inválidos',
			detalles: error.issues.map((issue) => ({
				campo: issue.path.join('.'),
				mensaje: issue.message
			}))
		},
		{ status: 400 }
	);
}
