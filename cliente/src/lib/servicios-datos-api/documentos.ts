/**
 * Capa: ServiciosDatosAPI — documentos en Google Drive.
 *
 * El backend es la única puerta a Drive: acá solo se piden listados, subidas,
 * visualizaciones y la configuración de la conexión. La clave privada nunca
 * viaja de vuelta al navegador.
 */

export type ModuloDocumento = 'FACTURACION' | 'COBRANZA' | 'ORDENES_COMPRA' | 'REPORTES';
export type EntidadDocumento = 'FACTURA' | 'COMPROBANTE' | 'ORDEN_COMPRA' | 'SERVICIO';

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
	creadoPor: string | null;
	creadoEn: string;
	eliminadoEn: string | null;
}

export interface DriveConexionVista {
	id: number;
	nombre: string;
	clientEmail: string;
	projectId: string | null;
	sharedDriveId: string;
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

export interface ResultadoConexionDrive {
	ok: boolean;
	conexion: DriveConexionVista;
	verificacion: { ok: boolean; error?: string } & Partial<VerificacionDrive>;
}

async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
	const respuesta = await fetch(url, { cache: 'no-store', ...init });
	const datos = (await respuesta.json().catch(() => ({}))) as Record<string, unknown>;
	if (!respuesta.ok) {
		const detalles = Array.isArray(datos.detalles)
			? `: ${datos.detalles
					.map((detalle) => (detalle as { mensaje?: string }).mensaje)
					.filter(Boolean)
					.join('; ')}`
			: '';
		throw new Error(
			typeof datos.error === 'string'
				? `${datos.error}${detalles}`
				: 'No se pudo completar la operación'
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
}): Promise<DocumentoVista> {
	const form = new FormData();
	form.set('archivo', datos.archivo);
	form.set('modulo', datos.modulo);
	form.set('entidadTipo', datos.entidadTipo);
	form.set('entidadId', String(datos.entidadId));
	if (datos.periodo) form.set('periodo', datos.periodo);
	if (datos.reemplazaA) form.set('reemplazaA', String(datos.reemplazaA));
	return await pedir<DocumentoVista>('/api/documentos', { method: 'POST', body: form });
}

export async function eliminarDocumento(id: number): Promise<boolean> {
	const datos = await pedir<{ ok: boolean }>(`/api/documentos/${id}`, { method: 'DELETE' });
	return datos.ok;
}

/** URL para ver el PDF inline con la sesión del CRM. */
export function urlVerDocumento(id: number): string {
	return `/api/documentos/${id}/archivo`;
}

/** URL para descargar el PDF como adjunto. */
export function urlDescargarDocumento(id: number): string {
	return `/api/documentos/${id}/archivo?descargar=1`;
}

export async function listarConexionesDrive(): Promise<DriveConexionVista[]> {
	const datos = await pedir<{ conexiones: DriveConexionVista[] }>('/api/configuracion/drive');
	return datos.conexiones;
}

export async function crearConexionDrive(datos: {
	nombre: string;
	serviceAccountJson: string;
	sharedDriveId: string;
	rootFolderId: string;
}): Promise<ResultadoConexionDrive> {
	return await pedir<ResultadoConexionDrive>('/api/configuracion/drive', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(datos)
	});
}

export async function verificarConexionDrive(id: number): Promise<VerificacionDrive> {
	const datos = await pedir<{ ok: boolean; verificacion: VerificacionDrive }>(
		`/api/configuracion/drive/${id}/verificar`,
		{ method: 'POST' }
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
