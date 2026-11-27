import { json } from '@sveltejs/kit';
import { BETTER_AUTH_SECRET } from '$app/env/private';
import { esModuloDocumento } from '#lib/server/documentos/acceso.ts';
import { validarTokenDocumento } from '#lib/server/documentos/enlaces.ts';
import { disposicionArchivo } from '#lib/server/http/documentos.ts';
import { repositorioDocumentosDrizzle } from '#lib/server/repositorios/documentos.ts';
import { obtenerConexionDrive } from '#lib/server/repositorios/drive.ts';
import { clienteDeConexion } from '#lib/server/servicios/drive.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/publico/documentos/:id/archivo/:nombre?token=...
 *
 * URL "capability" para que Google Docs Viewer descargue el archivo sin sesión
 * del CRM. El token firmado incluye el id y un vencimiento corto. El nombre
 * final aporta la extensión para el renderer de Google. No se expone ningún
 * link de Drive: el backend sigue siendo la única puerta.
 *
 * Ruta pública a propósito: hooks.server.ts la excluye del guard de sesión y el
 * test de cobertura la declara en la lista blanca.
 */

function noEncontrado(): Response {
	return json({ error: 'Enlace inválido o vencido' }, { status: 404 });
}

export const GET: RequestHandler = async ({ params, url }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) return noEncontrado();

	let idToken: number;
	try {
		idToken = validarTokenDocumento(
			url.searchParams.get('token') ?? '',
			BETTER_AUTH_SECRET ?? ''
		);
	} catch {
		return noEncontrado();
	}
	if (idToken !== id) return noEncontrado();

	const repositorio = repositorioDocumentosDrizzle();
	const documento = await repositorio.obtener(id);
	if (!documento || documento.estado !== 'ACTIVO') return noEncontrado();
	if (!esModuloDocumento(documento.modulo)) {
		console.error(`[documentos] enlace público con módulo desconocido: ${documento.modulo}`);
		return noEncontrado();
	}

	const conexion = await obtenerConexionDrive(documento.conexionId);
	if (!conexion || !conexion.activo) {
		return json({ error: 'El documento no está disponible' }, { status: 503 });
	}

	try {
		const archivo = await clienteDeConexion(conexion).descargarArchivo(documento.driveFileId);
		const mime = documento.mime || archivo.contentType || 'application/octet-stream';
		const nombre = documento.nombreOriginal || documento.nombreDrive;

		return new Response(new Uint8Array(archivo.contenido), {
			headers: {
				'Content-Type': mime,
				'Content-Length': String(archivo.contenido.length),
				'Content-Disposition': disposicionArchivo(nombre, false),
				'Cache-Control': 'no-store',
				'X-Robots-Tag': 'noindex, nofollow, noarchive',
				'Referrer-Policy': 'no-referrer'
			}
		});
	} catch (error) {
		console.error('[documentos] no se pudo servir el enlace público:', error);
		return json({ error: 'No se pudo obtener el documento' }, { status: 502 });
	}
};
