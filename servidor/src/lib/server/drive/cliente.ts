import { createSign, randomUUID } from 'node:crypto';

/**
 * Capa: Drive — cliente mínimo de Google Drive API.
 *
 * Se autentica con un service account (JWT RS256 + token OAuth) y expone solo
 * las operaciones que el CRM necesita: verificar la unidad compartida, resolver
 * carpetas, subir PDFs, descargarlos y eliminarlos.
 *
 * No se usa `googleapis`: son pocas llamadas y así el contenedor no carga una
 * dependencia enorme. El token se cachea en memoria y se renueva solo.
 */

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const TIPO_CARPETA = 'application/vnd.google-apps.folder';

export class ErrorDrive extends Error {
	constructor(
		message: string,
		readonly estadoHttp?: number,
		readonly codigo?: string
	) {
		super(message);
		this.name = 'ErrorDrive';
	}
}

export interface CredencialDrive {
	clientEmail: string;
	privateKey: string;
	privateKeyId?: string | null;
	scope: string;
	sharedDriveId: string;
	rootFolderId: string;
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
	crearCarpeta(nombre: string, padreId: string): Promise<CarpetaDrive>;
	subirPdf(datos: {
		nombre: string;
		padreId: string;
		contenido: Buffer;
	}): Promise<ArchivoDrive>;
	descargarArchivo(id: string): Promise<{ contenido: Buffer; contentType: string }>;
	obtenerArchivo(id: string): Promise<ArchivoDrive>;
	eliminarArchivo(id: string): Promise<void>;
}

type FetchLike = typeof fetch;

function normalizarClave(clave: string): string {
	// Un JSON de service account trae la clave con \n escapados. Si ya tiene
	// saltos reales, se usa tal cual.
	return clave.includes('\\n') && !clave.includes('\n') ? clave.replace(/\\n/g, '\n') : clave;
}

function base64url(valor: string | Buffer): string {
	return Buffer.from(valor).toString('base64url');
}

/** Firma el JWT que Google exige para el grant `jwt-bearer`. Exportado para tests. */
export function firmarJwt(
	credencial: Pick<CredencialDrive, 'clientEmail' | 'privateKey' | 'privateKeyId' | 'scope'>,
	ahoraSegundos = Math.floor(Date.now() / 1000)
): string {
	const header = {
		alg: 'RS256',
		typ: 'JWT',
		...(credencial.privateKeyId ? { kid: credencial.privateKeyId } : {})
	};
	const payload = {
		iss: credencial.clientEmail,
		scope: credencial.scope,
		aud: TOKEN_URL,
		iat: ahoraSegundos,
		exp: ahoraSegundos + 3600
	};
	const base = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
	const firma = createSign('RSA-SHA256')
		.update(base)
		.sign(normalizarClave(credencial.privateKey));
	return `${base}.${base64url(firma)}`;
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
		detalle.codigo
	);
}

/**
 * Crea un cliente para una conexión concreta.
 *
 * `fetch` y `ahora` se inyectan en tests; en producción usan los globales.
 */
export function crearClienteDrive(
	credencial: CredencialDrive,
	opciones: { fetch?: FetchLike; ahora?: () => number } = {}
): ClienteDrive {
	const fetchImpl = opciones.fetch ?? fetch;
	const ahora = opciones.ahora ?? (() => Date.now());
	let token: { valor: string; expiraEn: number } | null = null;

	async function accessToken(forzar = false): Promise<string> {
		if (!forzar && token && token.expiraEn > ahora() + 60_000) return token.valor;

		const assertion = firmarJwt(credencial, Math.floor(ahora() / 1000));
		const respuesta = await fetchImpl(TOKEN_URL, {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({
				grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
				assertion
			})
		});
		if (!respuesta.ok) throw await errorDeRespuesta(respuesta, 'No se pudo autenticar con Google Drive');

		const datos = (await respuesta.json()) as { access_token?: string; expires_in?: number };
		if (!datos.access_token) throw new ErrorDrive('Google no devolvió un access_token');
		token = {
			valor: datos.access_token,
			expiraEn: ahora() + (datos.expires_in ?? 3600) * 1000
		};
		return token.valor;
	}

	async function pedir(url: string, init: RequestInit = {}, reintentar = true): Promise<Response> {
		const valor = await accessToken();
		const headers = new Headers(init.headers);
		headers.set('Authorization', `Bearer ${valor}`);
		const respuesta = await fetchImpl(url, { ...init, headers });

		if (respuesta.status === 401 && reintentar) {
			token = null;
			return pedir(url, init, false);
		}
		if (!respuesta.ok) throw await errorDeRespuesta(respuesta, `Drive respondió ${respuesta.status}`);
		return respuesta;
	}

	async function json<T>(respuesta: Response): Promise<T> {
		return (await respuesta.json()) as T;
	}

	return {
		async verificar() {
			const unidad = await pedir(
				urlDrive(`/drives/${encodeURIComponent(credencial.sharedDriveId)}`, {
					fields: 'id,name'
				})
			);
			const datosUnidad = await json<{ id: string; name: string }>(unidad);

			const carpeta = await pedir(
				urlDrive(`/files/${encodeURIComponent(credencial.rootFolderId)}`, {
					supportsAllDrives: 'true',
					fields: 'id,name,mimeType'
				})
			);
			const datosCarpeta = await json<{ id: string; name: string; mimeType?: string }>(carpeta);
			if (datosCarpeta.mimeType !== TIPO_CARPETA) {
				throw new ErrorDrive('rootFolderId no apunta a una carpeta de Drive');
			}

			return { unidad: datosUnidad.name, carpetaRaiz: datosCarpeta.name };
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
					corpora: 'drive',
					driveId: credencial.sharedDriveId,
					includeItemsFromAllDrives: 'true',
					supportsAllDrives: 'true',
					fields: 'files(id,name)',
					pageSize: '10'
				})
			);
			const datos = await json<{ files?: CarpetaDrive[] }>(respuesta);
			return datos.files?.[0] ?? null;
		},

		async crearCarpeta(nombre, padreId) {
			const respuesta = await pedir(
				urlDrive('/files', { supportsAllDrives: 'true', fields: 'id,name' }),
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						name: nombre,
						mimeType: TIPO_CARPETA,
						parents: [padreId]
					})
				}
			);
			return json<CarpetaDrive>(respuesta);
		},

		async subirPdf({ nombre, padreId, contenido }) {
			const limite = `crm-${randomUUID()}`;
			const metadata = JSON.stringify({
				name: nombre,
				mimeType: 'application/pdf',
				parents: [padreId]
			});
			const cuerpo = Buffer.concat([
				Buffer.from(
					`--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`
				),
				Buffer.from(`--${limite}\r\nContent-Type: application/pdf\r\n\r\n`),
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
