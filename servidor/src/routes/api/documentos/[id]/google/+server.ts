import { json } from '@sveltejs/kit';
import { BETTER_AUTH_SECRET, BETTER_AUTH_URL } from '$app/env/private';
import {
	esModuloDocumento,
	puedeAccederModuloDocumento
} from '#lib/server/documentos/acceso.ts';
import {
	crearTokenDocumento,
	crearUrlGoogleDocs,
	crearUrlPublicaDocumento,
	DURACION_TOKEN_DOCUMENTO_MS,
	esOrigenLocal,
	puedeAbrirEnGoogle,
	resolverOrigenPublico
} from '#lib/server/documentos/enlaces.ts';
import { repositorioDocumentosDrizzle } from '#lib/server/repositorios/documentos.ts';
import { obtenerConexionDrive } from '#lib/server/repositorios/drive.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/documentos/:id/google
 *
 * Genera un enlace firmado de corta vida y devuelve la URL del visor de Google
 * para abrir el documento en otra pestaña. El archivo no se comparte en Drive:
 * Google lo descarga desde /api/publico/documentos/:id/archivo con el token.
 */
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
	if (!esModuloDocumento(documento.modulo)) {
		return json({ error: 'El documento tiene un módulo desconocido' }, { status: 500 });
	}
	if (!puedeAccederModuloDocumento(usuario, documento.modulo)) {
		return json({ error: 'No tenés permiso para ver este documento' }, { status: 403 });
	}
	if (!puedeAbrirEnGoogle(documento.mime)) {
		return json(
			{ error: 'Este formato no se puede previsualizar en Google. Descargalo para abrirlo.' },
			{ status: 400 }
		);
	}
	const origenPublico = resolverOrigenPublico(url, BETTER_AUTH_URL);
	if (esOrigenLocal(origenPublico)) {
		return json(
			{
				error: `Google no puede acceder a una URL local (${origenPublico}). Configurá un dominio público o un túnel y volvé a intentar.`
			},
			{ status: 409 }
		);
	}

	const conexion = await obtenerConexionDrive(documento.conexionId);
	if (!conexion || !conexion.activo) {
		return json({ error: 'La conexión de Drive del documento no está activa' }, { status: 503 });
	}

	const ahora = Date.now();
	try {
		const token = crearTokenDocumento(id, BETTER_AUTH_SECRET ?? '', ahora);
		const urlPublica = crearUrlPublicaDocumento(
			origenPublico,
			id,
			token,
			documento.nombreDrive || documento.nombreOriginal || 'documento'
		);
		return json(
			{
				url: crearUrlGoogleDocs(urlPublica),
				expiraEn: new Date(ahora + DURACION_TOKEN_DOCUMENTO_MS).toISOString()
			},
			{ headers: { 'Cache-Control': 'no-store' } }
		);
	} catch (error) {
		console.error('[documentos] no se pudo generar el enlace para Google:', error);
		return json({ error: 'No se pudo generar el enlace para Google' }, { status: 500 });
	}
};
