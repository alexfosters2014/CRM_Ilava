import { randomUUID } from 'node:crypto';
import type { TokensDrive } from './oauth.ts';

/**
 * Capa: Drive — cliente mínimo de Google Drive API con OAuth 2.0.
 *
 * El access token se cachea en memoria y se renueva con el refresh token. El
 * callback de persistencia permite guardar el token nuevo cifrado en la base.
 * La app opera sobre el My Drive de la cuenta que autorizó.
 */

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const TIPO_CARPETA = 'application/vnd.google-apps.folder';

export class ErrorDrive extends Error {
	constructor(
		message: string,
		readonly estadoHttp?: number,
		readonly codigo?: 'NO_CONFIGURADO' | 'REAUTENTICAR' | 'SIN_CARPETA' | 'API'
	) {
		super(message);
		this.name = 'ErrorDrive';
	}
}

export interface CredencialDriveOAuth {
	refreshToken: string;
	accessToken?: string | null;
	accessTokenExpiraEn?: Date | null;
	rootFolderId?: string | null;
}

export interface ArchivoDrive {
	id: string;
	name: string;
	size?: string;
	mimeType?: string;
}

export interface CarpetaDrive {
	id: string;
	name: string;
}

export interface ClienteDrive {
	verificar(): Promise<{ unidad: string; carpetaRaiz: string }>;
	buscarCarpeta(nombre: string, padreId: string): Promise<CarpetaDrive | null>;
	crearCarpeta(
		nombre: string,
		padreId: string,
		appProperties?: Record<string, string>
	): Promise<CarpetaDrive>;
	subirArchivo(datos: {
		nombre: string;
		padreId: string;
		contenido: Buffer;
		mime: string;
	}): Promise<ArchivoDrive>;
	descargarArchivo(id: string): Promise<{ contenido: Buffer; contentType: string }>;
	obtenerArchivo(id: string): Promise<ArchivoDrive>;
	eliminarArchivo(id: string): Promise<void>;
}

type FetchLike = typeof fetch;
type RefrescarToken = (refreshToken: string) => Promise<TokensDrive>;

export interface OpcionesClienteDrive {
	fetch?: FetchLike;
	ahora?: () => number;
	refrescarToken?: RefrescarToken;
	alRefrescarToken?: (tokens: TokensDrive) => Promise<void>;
	/** Se invoca si falla la renovación del token (p. ej. para persistir ultimoError). */
	alFallarToken?: (error: unknown) => Promise<void> | void;
	/** Se invoca si una operación de Drive falla (HTTP no ok o error de red). */
	alFallarOperacion?: (error: Error) => Promise<void> | void;
	/** Se invoca cuando una operación de Drive termina bien. */
	alOperacionExitosa?: () => Promise<void> | void;
}

function escaparQ(valor: string): string {
	return valor.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function urlDrive(ruta: string, parametros: Record<string, string | undefined> = {}): string {
	const url = new URL(`${DRIVE_API}${ruta}`);
	for (const [clave, valor] of Object.entries(parametros)) {
		if (valor !== undefined) url.searchParams.set(clave, valor);
	}
	return url.toString();
}

async function detalleError(respuesta: Response): Promise<{ mensaje: string; codigo?: string }> {
	try {
		const texto = await respuesta.text();
		if (!texto) return { mensaje: respuesta.statusText };
		try {
			const json = JSON.parse(texto) as {
				error?: { message?: string; errors?: Array<{ reason?: string }> };
			};
			return {
				mensaje: json.error?.message ?? texto,
				codigo: json.error?.errors?.[0]?.reason
			};
		} catch {
			return { mensaje: texto.slice(0, 500) };
		}
	} catch {
		return { mensaje: respuesta.statusText };
	}
}

async function errorDeRespuesta(respuesta: Response, contexto: string): Promise<ErrorDrive> {
	const detalle = await detalleError(respuesta);
	return new ErrorDrive(
		`${contexto}: ${detalle.mensaje || `HTTP ${respuesta.status}`}`,
		respuesta.status,
		'API'
	);
}

/**
 * Crea un cliente para una conexión OAuth concreta.
 *
 * `fetch`, `ahora`, `refrescarToken` y `alRefrescarToken` se inyectan en tests;
 * en producción usan los globales y el refresco real contra Google.
 */
export function crearClienteDrive(
	credencial: CredencialDriveOAuth,
	opciones: OpcionesClienteDrive = {}
): ClienteDrive {
	const fetchImpl = opciones.fetch ?? fetch;
	const ahora = opciones.ahora ?? (() => Date.now());
	const refrescar =
		opciones.refrescarToken ??
		(async () => {
			throw new Error('No hay refresco de token configurado para Drive');
		});
	let accessToken =
		credencial.accessToken &&
		credencial.accessTokenExpiraEn &&
		credencial.accessTokenExpiraEn.getTime() > ahora() + 60_000
			? credencial.accessToken
			: null;

	async function obtenerToken(forzar = false): Promise<string> {
		if (!forzar && accessToken) return accessToken;
		try {
			const tokens = await refrescar(credencial.refreshToken);
			accessToken = tokens.accessToken;
			try {
				await opciones.alRefrescarToken?.(tokens);
			} catch (error) {
				// El token sirve aunque no se haya podido persistir; el próximo
				// request volverá a refrescar.
				console.error('[drive] no se pudo guardar el token renovado:', error);
			}
			return accessToken;
		} catch (error) {
			try {
				await opciones.alFallarToken?.(error);
			} catch (fallo) {
				console.error('[drive] no se pudo guardar el error de renovación:', fallo);
			}
			throw new ErrorDrive(
				`La autorización de Google Drive ya no es válida. Reconectá la cuenta. ${
					error instanceof Error ? error.message : ''
				}`.trim(),
				401,
				'REAUTENTICAR'
			);
		}
	}

	async function notificarError(error: Error): Promise<void> {
		try {
			await opciones.alFallarOperacion?.(error);
		} catch (fallo) {
			console.error('[drive] no se pudo guardar el error de la conexión:', fallo);
		}
	}

	async function notificarExito(): Promise<void> {
		try {
			await opciones.alOperacionExitosa?.();
		} catch (fallo) {
			console.error('[drive] no se pudo limpiar el error de la conexión:', fallo);
		}
	}

	async function pedir(url: string, init: RequestInit = {}, reintentar = true): Promise<Response> {
		const valor = await obtenerToken();
		const headers = new Headers(init.headers);
		headers.set('Authorization', `Bearer ${valor}`);
		let respuesta: Response;
		try {
			respuesta = await fetchImpl(url, { ...init, headers });
		} catch (error) {
			const fallo = new ErrorDrive(
				`No se pudo conectar con Google Drive: ${
					error instanceof Error ? error.message : 'error de red'
				}`,
				undefined,
				'API'
			);
			await notificarError(fallo);
			throw fallo;
		}

		if (respuesta.status === 401 && reintentar) {
			accessToken = null;
			return pedir(url, init, false);
		}
		if (!respuesta.ok) {
			const fallo = await errorDeRespuesta(respuesta, `Drive respondió ${respuesta.status}`);
			await notificarError(fallo);
			throw fallo;
		}
		await notificarExito();
		return respuesta;
	}

	async function json<T>(respuesta: Response): Promise<T> {
		return (await respuesta.json()) as T;
	}

	return {
		async verificar() {
			if (!credencial.rootFolderId) {
				throw new ErrorDrive('La conexión no tiene una carpeta CRM', 400, 'SIN_CARPETA');
			}
			const respuesta = await pedir(
				urlDrive(`/files/${encodeURIComponent(credencial.rootFolderId)}`, {
					supportsAllDrives: 'true',
					fields: 'id,name,mimeType'
				})
			);
			const carpeta = await json<{ id: string; name: string; mimeType?: string }>(respuesta);
			if (carpeta.mimeType !== TIPO_CARPETA) {
				const fallo = new ErrorDrive(
					'La carpeta CRM ya no es una carpeta de Drive',
					400,
					'SIN_CARPETA'
				);
				await notificarError(fallo);
				throw fallo;
			}
			return { unidad: 'Mi unidad', carpetaRaiz: carpeta.name };
		},

		async buscarCarpeta(nombre, padreId) {
			const q = [
				`name = '${escaparQ(nombre)}'`,
				`mimeType = '${TIPO_CARPETA}'`,
				`'${escaparQ(padreId)}' in parents`,
				'trashed = false'
			].join(' and ');

			const respuesta = await pedir(
				urlDrive('/files', {
					q,
					spaces: 'drive',
					supportsAllDrives: 'true',
					fields: 'files(id,name)',
					pageSize: '10'
				})
			);
			const datos = await json<{ files?: CarpetaDrive[] }>(respuesta);
			return datos.files?.[0] ?? null;
		},

		async crearCarpeta(nombre, padreId, appProperties) {
			const respuesta = await pedir(
				urlDrive('/files', { supportsAllDrives: 'true', fields: 'id,name' }),
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						name: nombre,
						mimeType: TIPO_CARPETA,
						parents: [padreId],
						...(appProperties ? { appProperties } : {})
					})
				}
			);
			return json<CarpetaDrive>(respuesta);
		},

		async subirArchivo({ nombre, padreId, contenido, mime }) {
			const limite = `crm-${randomUUID()}`;
			const metadata = JSON.stringify({
				name: nombre,
				mimeType: mime,
				parents: [padreId]
			});
			const cuerpo = Buffer.concat([
				Buffer.from(
					`--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`
				),
				Buffer.from(`--${limite}\r\nContent-Type: ${mime}\r\n\r\n`),
				contenido,
				Buffer.from(`\r\n--${limite}--\r\n`)
			]);

			const respuesta = await pedir(
				`${DRIVE_UPLOAD}/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,size,mimeType`,
				{
					method: 'POST',
					headers: { 'Content-Type': `multipart/related; boundary=${limite}` },
					body: cuerpo
				}
			);
			return json<ArchivoDrive>(respuesta);
		},

		async descargarArchivo(id) {
			const respuesta = await pedir(
				urlDrive(`/files/${encodeURIComponent(id)}`, {
					alt: 'media',
					supportsAllDrives: 'true'
				})
			);
			return {
				contenido: Buffer.from(await respuesta.arrayBuffer()),
				contentType: respuesta.headers.get('content-type') ?? 'application/pdf'
			};
		},

		async obtenerArchivo(id) {
			const respuesta = await pedir(
				urlDrive(`/files/${encodeURIComponent(id)}`, {
					supportsAllDrives: 'true',
					fields: 'id,name,size,mimeType'
				})
			);
			return json<ArchivoDrive>(respuesta);
		},

		async eliminarArchivo(id) {
			await pedir(
				urlDrive(`/files/${encodeURIComponent(id)}`, { supportsAllDrives: 'true' }),
				{ method: 'DELETE' }
			);
		}
	};
}
