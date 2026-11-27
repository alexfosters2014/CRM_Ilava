import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Capa: Documentos — enlaces públicos firmados.
 *
 * Google Docs Viewer descarga el archivo desde una URL pública, pero no puede
 * usar la sesión del CRM ni un link privado de Drive. Acá se genera una URL
 * "capability": incluye el id del documento y vence en pocos minutos. La firma
 * HMAC impide alterar el id o estirar el vencimiento.
 *
 * El secreto se pasa explícitamente para que la capa HTTP decida de dónde sale
 * (BETTER_AUTH_SECRET). Así el helper queda puro y testeable.
 */

export const DURACION_TOKEN_DOCUMENTO_MS = 10 * 60 * 1000;

const CONTEXTO_FIRMA = 'crm:documento-publico:v1';
const MAX_TOKEN = 2048;
const MIMES_GOOGLE = new Set([
	'application/pdf',
	'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	'application/vnd.ms-excel',
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	'application/msword'
]);

export type CodigoErrorToken = 'INVALIDO' | 'VENCIDO';

export class ErrorTokenDocumento extends Error {
	constructor(
		message: string,
		readonly codigo: CodigoErrorToken
	) {
		super(message);
		this.name = 'ErrorTokenDocumento';
	}
}

interface CargaToken {
	v: 1;
	d: number;
	exp: number;
}

function firma(payload: string, secreto: string): string {
	if (!secreto) {
		throw new Error('Falta BETTER_AUTH_SECRET para firmar enlaces de documentos');
	}
	return createHmac('sha256', secreto)
		.update(`${CONTEXTO_FIRMA}.${payload}`)
		.digest('base64url');
}

/** Crea un token que autoriza a leer el documento hasta `exp`. */
export function crearTokenDocumento(
	documentoId: number,
	secreto: string,
	ahora = Date.now()
): string {
	if (!Number.isInteger(documentoId) || documentoId <= 0) {
		throw new Error('El id del documento debe ser un entero positivo');
	}
	const carga: CargaToken = {
		v: 1,
		d: documentoId,
		exp: ahora + DURACION_TOKEN_DOCUMENTO_MS
	};
	const payload = Buffer.from(JSON.stringify(carga)).toString('base64url');
	return `${payload}.${firma(payload, secreto)}`;
}

/** Valida firma y vencimiento. Devuelve el id del documento autorizado. */
export function validarTokenDocumento(
	token: string,
	secreto: string,
	ahora = Date.now()
): number {
	if (!token || token.length > MAX_TOKEN) {
		throw new ErrorTokenDocumento('Enlace inválido o vencido', 'INVALIDO');
	}

	const partes = token.split('.');
	if (partes.length !== 2 || !partes[0] || !partes[1]) {
		throw new ErrorTokenDocumento('Enlace inválido o vencido', 'INVALIDO');
	}
	const [payload, recibida] = partes;

	let esperada: string;
	try {
		esperada = firma(payload, secreto);
	} catch {
		throw new ErrorTokenDocumento('Enlace inválido o vencido', 'INVALIDO');
	}

	const firmaEsperada = Buffer.from(esperada);
	const firmaRecibida = Buffer.from(recibida);
	if (
		firmaEsperada.length !== firmaRecibida.length ||
		!timingSafeEqual(firmaEsperada, firmaRecibida)
	) {
		throw new ErrorTokenDocumento('Enlace inválido o vencido', 'INVALIDO');
	}

	let datos: unknown;
	try {
		datos = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
	} catch {
		throw new ErrorTokenDocumento('Enlace inválido o vencido', 'INVALIDO');
	}

	if (
		typeof datos !== 'object' ||
		datos === null ||
		(datos as Partial<CargaToken>).v !== 1 ||
		!Number.isInteger((datos as Partial<CargaToken>).d) ||
		Number((datos as Partial<CargaToken>).d) <= 0 ||
		!Number.isFinite((datos as Partial<CargaToken>).exp)
	) {
		throw new ErrorTokenDocumento('Enlace inválido o vencido', 'INVALIDO');
	}

	const carga = datos as CargaToken;
	if (carga.exp <= ahora) {
		throw new ErrorTokenDocumento('El enlace para abrir el documento expiró', 'VENCIDO');
	}
	return carga.d;
}

/**
 * URL pública que Google descarga sin sesión del CRM.
 *
 * Incluye el nombre con extensión como último segmento: algunos visores usan
 * la extensión de la URL, además del Content-Type, para elegir el renderer.
 */
export function crearUrlPublicaDocumento(
	origen: string,
	documentoId: number,
	token: string,
	nombre: string
): string {
	const base = origen.replace(/\/+$/, '');
	const archivo = encodeURIComponent(nombre || 'documento');
	return `${base}/api/publico/documentos/${documentoId}/archivo/${archivo}?token=${encodeURIComponent(token)}`;
}

/** URL del visor de Google para un archivo accesible por HTTP(S). */
export function crearUrlGoogleDocs(urlPublica: string): string {
	return `https://docs.google.com/viewer?url=${encodeURIComponent(urlPublica)}`;
}

/** Formatos que Google Docs Viewer puede previsualizar de forma confiable. */
export function puedeAbrirEnGoogle(mime: string): boolean {
	return MIMES_GOOGLE.has(mime);
}

/**
 * Origen canónico para armar la URL pública. Se prefiere la URL configurada
 * (BETTER_AUTH_URL / PUBLIC_ORIGIN) porque detrás de un túnel o Cloudflare el
 * request interno puede llegar por http aunque el dominio público sea https.
 */
export function resolverOrigenPublico(
	origenPeticion: string | URL,
	configurado?: string | null
): string {
	const candidato = configurado?.trim();
	if (candidato) {
		try {
			return new URL(candidato).origin;
		} catch {
			// Configuración inválida: se usa el origen real del request.
		}
	}
	const base = typeof origenPeticion === 'string' ? origenPeticion : origenPeticion.toString();
	try {
		return new URL(base).origin;
	} catch {
		return base;
	}
}

/**
 * Google corre en Internet: no puede resolver localhost ni una IP privada. Se
 * detecta antes de generar el enlace para devolver un error claro en la UI.
 */
export function esOrigenLocal(origen: string | URL): boolean {
	let host: string;
	try {
		host = (typeof origen === 'string' ? new URL(origen) : origen).hostname.toLowerCase();
	} catch {
		return true;
	}
	if (!host) return true;
	if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
		return true;
	}
	if (['0.0.0.0', '[::1]', '::1', '[::]', '::'].includes(host)) return true;

	const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
	if (!ipv4) return false;
	const a = Number(ipv4[1]);
	const b = Number(ipv4[2]);
	return (
		a === 0 ||
		a === 10 ||
		a === 127 ||
		(a === 169 && b === 254) ||
		(a === 172 && b >= 16 && b <= 31) ||
		(a === 192 && b === 168)
	);
}
