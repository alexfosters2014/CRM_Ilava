/**
 * Capa: ServiciosDatosAPI — estado de puesta en marcha de Inicio y salud.
 *
 * El backend decide qué devolver según el rol: un ADMIN recibe el detalle de
 * cada punto de configuración; un usuario común recibe solo un aviso escueto.
 */

export type EstadoItemInicio = 'ok' | 'pendiente' | 'error' | 'opcional';

export type IdItemInicio =
	| 'google'
	| 'drive'
	| 'correo'
	| 'facturacion'
	| 'zureo'
	| 'gmail'
	| 'whatsapp';

export interface AccionInicio {
	etiqueta: string;
	href: string;
}

export interface ItemEstadoInicio {
	id: IdItemInicio;
	titulo: string;
	estado: EstadoItemInicio;
	motivo: string;
	detalle: string | null;
	accion: AccionInicio | null;
}

export interface ResumenEstadoInicio {
	total: number;
	listos: number;
	pendientes: number;
	errores: number;
	opcionales: number;
}

export interface EstadoInicioAdmin {
	esAdmin: true;
	actualizadoEn: string;
	items: ItemEstadoInicio[];
	resumen: ResumenEstadoInicio;
}

export interface AvisoEstadoInicio {
	requeridos: number;
	errores: number;
	pendientes: number;
	mensaje: string | null;
}

export interface EstadoInicioUsuario {
	esAdmin: false;
	actualizadoEn: string;
	aviso: AvisoEstadoInicio;
}

export type EstadoInicio = EstadoInicioAdmin | EstadoInicioUsuario;

export interface SaludSistema {
	ok: boolean;
	mensaje: string;
	baseDatos: {
		conectada: boolean;
		version?: string;
		error?: string;
	};
}

async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
	const respuesta = await fetch(url, { cache: 'no-store', ...init });
	const datos = (await respuesta.json().catch(() => ({}))) as Record<string, unknown>;
	if (!respuesta.ok) {
		throw new Error(
			typeof datos.error === 'string' ? datos.error : 'No se pudo consultar el estado'
		);
	}
	return datos as T;
}

export async function obtenerEstadoInicio(): Promise<EstadoInicio> {
	return await pedir<EstadoInicio>('/api/inicio/estado');
}

/**
 * Verificación real y liviana (solo ADMIN): prueba Drive, Gmail y SMTP y
 * devuelve el estado actualizado de Inicio.
 */
export async function verificarEstadoInicio(): Promise<EstadoInicio> {
	return await pedir<EstadoInicio>('/api/inicio/verificar', { method: 'POST' });
}

/**
 * Consulta `/api/salud`. Un 503 con cuerpo JSON (API viva, base caída) es un
 * resultado válido con `ok: false`, no una excepción: el widget debe mostrar
 * el estado real.
 */
export async function obtenerSaludSistema(): Promise<SaludSistema> {
	const respuesta = await fetch('/api/salud', { cache: 'no-store' });
	const datos = (await respuesta.json().catch(() => ({}))) as {
		ok?: unknown;
		mensaje?: unknown;
		base_datos?: { conectada?: unknown; version?: unknown; error?: unknown };
	};
	const conectada = datos.base_datos?.conectada === true;
	return {
		ok: datos.ok === true && conectada,
		mensaje:
			typeof datos.mensaje === 'string'
				? datos.mensaje
				: 'No se pudo verificar el estado del sistema.',
		baseDatos: {
			conectada,
			version: typeof datos.base_datos?.version === 'string' ? datos.base_datos.version : undefined,
			error: typeof datos.base_datos?.error === 'string' ? datos.base_datos.error : undefined
		}
	};
}
