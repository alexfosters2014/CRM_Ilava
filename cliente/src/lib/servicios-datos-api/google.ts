/**
 * Capa: ServiciosDatosAPI — credenciales OAuth de Google.
 *
 * El backend nunca devuelve el Client secret. El formulario solo envía uno
 * nuevo cuando el admin lo escribe; si queda vacío, se conserva el guardado.
 */

export type OrigenConfiguracionGoogle = 'db' | 'env' | 'ninguno';

export interface ConfiguracionGoogle {
	configurado: boolean;
	origen: OrigenConfiguracionGoogle;
	clientId: string | null;
	secretoConfigurado: boolean;
	actualizadoEn: string | null;
	actualizadoPor: string | null;
	origenJavaScript: string;
	redirectGmail: string;
	redirectDrive: string;
}

async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
	const respuesta = await fetch(url, { cache: 'no-store', ...init });
	const datos = (await respuesta.json().catch(() => ({}))) as Record<string, unknown>;
	if (!respuesta.ok) {
		const detalle = Array.isArray(datos.detalles)
			? `: ${datos.detalles
					.map((item) => (item as { mensaje?: string }).mensaje)
					.filter(Boolean)
					.join('; ')}`
			: '';
		throw new Error(
			typeof datos.error === 'string'
				? `${datos.error}${detalle}`
				: 'No se pudo completar la operación'
		);
	}
	return datos as T;
}

export async function obtenerConfiguracionGoogle(): Promise<ConfiguracionGoogle> {
	return await pedir<ConfiguracionGoogle>('/api/configuracion/google');
}

export async function guardarConfiguracionGoogle(datos: {
	clientId: string;
	clientSecret?: string;
}): Promise<ConfiguracionGoogle> {
	return await pedir<ConfiguracionGoogle>('/api/configuracion/google', {
		method: 'PUT',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(datos)
	});
}
