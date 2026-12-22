/**
 * Capa: ServiciosDatosAPI — documentos en Google Drive.
 *
 * El backend es la única puerta a Drive: acá solo se piden listados, subidas,
 * visualizaciones y la configuración de la conexión. La clave privada nunca
 * viaja de vuelta al navegador.
 */

export type ModuloDocumento = 'FACTURACION' | 'COBRANZA' | 'ORDENES_COMPRA' | 'REPORTES';
export type EntidadDocumento = 'FACTURA' | 'COMPROBANTE' | 'ORDEN_COMPRA' | 'SERVICIO';
export type OrigenDocumento = 'MANUAL' | 'CAPTURA';

export interface ConteoDocumentos {
	total: number;
	envio: number;
	manualesEnvio: number;
}

export interface DocumentoVista {
	id: number;
	conexionId: number;
	carpetaId: number;
	modulo: ModuloDocumento;
	entidadTipo: EntidadDocumento;
	entidadId: number;
	periodo: string | null;
	driveFileId: string;
	nombreOriginal: string;
	nombreDrive: string;
	mime: string;
	bytes: number;
	sha256: string;
	version: number;
	reemplazaA: number | null;
	estado: 'ACTIVO' | 'ELIMINADO';
	enviarPorCorreo: boolean;
	origen: OrigenDocumento;
	creadoPor: string | null;
	creadoEn: string;
	eliminadoEn: string | null;
}

export interface DriveConexionVista {
	id: number;
	nombre: string;
	email: string | null;
	sharedDriveId: string | null;
	rootFolderId: string;
	activo: boolean;
	verificadoEn: string | null;
	ultimoError: string | null;
	creadoEn: string;
	actualizadoEn: string;
}

export interface VerificacionDrive {
	unidad: string;
	carpetaRaiz: string;
}

async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
	const respuesta = await fetch(url, { cache: 'no-store', ...init });
	const texto = await respuesta.text();
	let datos: Record<string, unknown> = {};
	try {
		datos = JSON.parse(texto) as Record<string, unknown>;
	} catch {
		datos = {};
	}
	if (!respuesta.ok) {
		const detalles = Array.isArray(datos.detalles)
			? `: ${datos.detalles
					.map((detalle) => (detalle as { mensaje?: string }).mensaje)
					.filter(Boolean)
					.join('; ')}`
			: '';
		// El CSRF de SvelteKit responde texto plano; mostrarlo ayuda a
		// distinguirlo de un error JSON de la API.
		const plano =
			texto.trim() && !texto.trim().startsWith('{') && !texto.trim().startsWith('[')
				? texto.trim().slice(0, 200)
				: '';
		throw new Error(
			typeof datos.error === 'string'
				? `${datos.error}${detalles}`
				: typeof datos.message === 'string'
					? `${datos.message} (HTTP ${respuesta.status})`
					: plano
						? `${plano} (HTTP ${respuesta.status})`
						: `No se pudo completar la operación (HTTP ${respuesta.status})`
		);
	}
	return datos as T;
}

export async function listarDocumentos(datos: {
	modulo: ModuloDocumento;
	entidadTipo: EntidadDocumento;
	entidadId: number;
}): Promise<DocumentoVista[]> {
	const query = new URLSearchParams({
		modulo: datos.modulo,
		entidadTipo: datos.entidadTipo,
		entidadId: String(datos.entidadId)
	});
	return await pedir<DocumentoVista[]>(`/api/documentos?${query.toString()}`);
}

export async function subirDocumento(datos: {
	archivo: File;
	modulo: ModuloDocumento;
	entidadTipo: EntidadDocumento;
	entidadId: number;
	periodo?: string | null;
	reemplazaA?: number | null;
	/** Si el documento queda marcado para enviarse por mail (default backend: false). */
	enviarPorCorreo?: boolean;
}): Promise<DocumentoVista> {
	const form = new FormData();
	form.set('archivo', datos.archivo);
	form.set('modulo', datos.modulo);
	form.set('entidadTipo', datos.entidadTipo);
	form.set('entidadId', String(datos.entidadId));
	if (datos.periodo) form.set('periodo', datos.periodo);
	if (datos.reemplazaA) form.set('reemplazaA', String(datos.reemplazaA));
	if (datos.enviarPorCorreo !== undefined) {
		form.set('enviarPorCorreo', String(datos.enviarPorCorreo));
	}
	return await pedir<DocumentoVista>('/api/documentos', { method: 'POST', body: form });
}

export async function actualizarEnvioDocumento(
	id: number,
	enviarPorCorreo: boolean
): Promise<DocumentoVista> {
	const datos = await pedir<{ ok: boolean; documento: DocumentoVista }>(
		`/api/documentos/${id}`,
		{
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ enviarPorCorreo })
		}
	);
	return datos.documento;
}

export async function contarDocumentos(datos: {
	modulo: ModuloDocumento;
	entidadTipo: EntidadDocumento;
	ids: number[];
}): Promise<Record<number, ConteoDocumentos>> {
	if (datos.ids.length === 0) return {};
	const query = new URLSearchParams({
		modulo: datos.modulo,
		entidadTipo: datos.entidadTipo,
		ids: datos.ids.join(',')
	});
	const respuesta = await pedir<{ conteos: Record<string, ConteoDocumentos> }>(
		`/api/documentos/conteo?${query.toString()}`
	);
	return Object.fromEntries(
		Object.entries(respuesta.conteos ?? {}).map(([id, conteo]) => [Number(id), conteo])
	);
}

export async function eliminarDocumento(id: number): Promise<boolean> {
	const datos = await pedir<{ ok: boolean }>(`/api/documentos/${id}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' });
	return datos.ok;
}

/** URL para ver el archivo inline con la sesión del CRM. */
export function urlVerDocumento(id: number): string {
	return `/api/documentos/${id}/archivo`;
}

/** URL para descargar el archivo como adjunto. */
export function urlDescargarDocumento(id: number): string {
	return `/api/documentos/${id}/archivo?descargar=1`;
}

/**
 * Pide al backend la URL temporal del visor de Google. El archivo no se
 * comparte en Drive: Google lo descarga desde un enlace firmado que vence.
 */
export async function obtenerUrlGoogleDocumento(id: number): Promise<string> {
	const datos = await pedir<{ url: string }>(`/api/documentos/${id}/google`);
	return datos.url;
}

export async function listarConexionesDrive(): Promise<DriveConexionVista[]> {
	const datos = await pedir<{ conexiones: DriveConexionVista[] }>('/api/configuracion/drive');
	return datos.conexiones;
}

/** Inicia el consentimiento de Google Drive (redirige a Google). */
export function urlConectarDrive(): string {
	return '/api/drive/oauth/iniciar';
}

export async function verificarConexionDrive(id: number): Promise<VerificacionDrive> {
	const datos = await pedir<{ ok: boolean; verificacion: VerificacionDrive }>(
		`/api/configuracion/drive/${id}/verificar`,
		{ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
	);
	return datos.verificacion;
}

export async function actualizarConexionDrive(
	id: number,
	cambios: { activo?: boolean; nombre?: string }
): Promise<DriveConexionVista> {
	const datos = await pedir<{ ok: boolean; conexion: DriveConexionVista }>(
		`/api/configuracion/drive/${id}`,
		{
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(cambios)
		}
	);
	return datos.conexion;
}
