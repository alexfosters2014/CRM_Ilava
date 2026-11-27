import { json } from '@sveltejs/kit';
import {
	MODULOS_DOCUMENTO,
	type ModuloDocumento
} from '#lib/server/base-datos/esquemas/documentos.ts';
import { puedeAccederModuloDocumento } from '#lib/server/documentos/acceso.ts';
import { respuestaErrorDocumentos } from '#lib/server/http/documentos.ts';
import { repositorioDocumentosDrizzle } from '#lib/server/repositorios/documentos.ts';
import { obtenerConexionDrive } from '#lib/server/repositorios/drive.ts';
import { clienteDeConexion } from '#lib/server/servicios/drive.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/documentos/:id/archivo
 *
 * El backend pide el PDF a Drive y lo devuelve con la sesión del CRM. Nunca se
 * expone un link de Drive. `?descargar=1` cambia `inline` por `attachment`.
 */

function esModulo(valor: string): valor is ModuloDocumento {
	return (MODULOS_DOCUMENTO as readonly string[]).includes(valor);
}

function disposicion(nombre: string, descargar: boolean): string {
	const ascii = nombre.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
	return `${descargar ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`;
}

export const GET: RequestHandler = async ({ params, url, locals }) => {
	const usuario = locals.usuario;
	if (!usuario) return json({ error: 'Sesión inválida' }, { status: 401 });

	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Documento inválido' }, { status: 400 });
	}

	const repositorio = repositorioDocumentosDrizzle();
	const documento = await repositorio.obtener(id);
	if (!documento || documento.estado !== 'ACTIVO') {
		return json({ error: 'Documento no encontrado' }, { status: 404 });
	}
	if (!esModulo(documento.modulo)) {
		return json({ error: 'El documento tiene un módulo desconocido' }, { status: 500 });
	}
	if (!puedeAccederModuloDocumento(usuario, documento.modulo)) {
		return json({ error: 'No tenés permiso para ver este documento' }, { status: 403 });
	}

	const conexion = await obtenerConexionDrive(documento.conexionId);
	if (!conexion || !conexion.activo) {
		return json({ error: 'La conexión de Drive del documento no está activa' }, { status: 503 });
	}

	try {
		const archivo = await clienteDeConexion(conexion).descargarArchivo(documento.driveFileId);
		const mime = documento.mime || archivo.contentType || 'application/octet-stream';
		const puedeVerseInline = mime === 'application/pdf' || mime.startsWith('image/');
		const descargar = url.searchParams.get('descargar') === '1' || !puedeVerseInline;
		const nombre = documento.nombreOriginal || documento.nombreDrive;
		return new Response(new Uint8Array(archivo.contenido), {
			headers: {
				'Content-Type': mime,
				'Content-Length': String(archivo.contenido.length),
				'Content-Disposition': disposicion(nombre, descargar),
				'Cache-Control': 'private, no-store'
			}
		});
	} catch (error) {
		return respuestaErrorDocumentos(error);
	}
};
