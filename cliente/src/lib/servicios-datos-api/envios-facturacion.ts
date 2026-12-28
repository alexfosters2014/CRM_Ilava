/**
 * Capa: ServiciosDatosAPI — envío de comprobantes por mail (Fase 2b).
 *
 * Un envío = un mail por servicio + destino. El borrador se edita y la cola
 * del servidor lo procesa en segundo plano.
 */

export type EstadoLoteEnvio = 'BORRADOR' | 'ENVIANDO' | 'CERRADO';

export type EstadoEnvioFactura =
	| 'PENDIENTE'
	| 'CONFECCIONANDO'
	| 'ENVIANDO'
	| 'ENVIADO'
	| 'FALLIDO'
	| 'INCIERTO'
	| 'SIN_MAIL'
	| 'INCOMPLETO'
	| 'OMITIDO';

export interface LoteEnvioVista {
	id: number;
	emisionId: number;
	loteCapturaId: number | null;
	cuentaId: number | null;
	aliasId: number | null;
	asunto: string;
	mensaje: string;
	estado: EstadoLoteEnvio;
	total: number;
	creadoEn: string;
	finalizadoEn: string | null;
}

export interface ComprobanteEnvioVista {
	id: number;
	facturaId: number | null;
	serie: string | null;
	numero: string | null;
	documentoId: number | null;
	incluida: boolean;
	motivoOmision: string | null;
}

export interface EnvioVista {
	id: number;
	servicioId: number;
	servicio: string;
	etiqueta: string | null;
	destinatarios: string[];
	destinatariosOverride: boolean;
	excluidaManual: boolean;
	/** false para clientes NUNCA: no se pueden incluir. */
	incluible: boolean;
	periodo: string | null;
	asunto: string | null;
	mensaje: string | null;
	estado: EstadoEnvioFactura;
	intentos: number;
	error: string | null;
	errorTipo: string | null;
	/** Hora del envío (null si todavía no salió). */
	enviadoEn: string | null;
	comprobantes: ComprobanteEnvioVista[];
	adjuntos: { id: number; nombre: string; mime: string; bytes: number }[];
}

export interface DetalleEnvio {
	lote: LoteEnvioVista | null;
	grupos: EnvioVista[];
}

export interface IdentidadEnvio {
	cuentaId: number;
	aliasId: number | null;
	email: string;
	nombre: string;
	cuentaNombre: string;
	/** Casilla que autentica el envío y recibe las respuestas. */
	cuentaEmail: string;
	predeterminadaCuenta: boolean;
}

export interface IdentidadesEnvio {
	identidades: IdentidadEnvio[];
	predeterminada: IdentidadEnvio | null;
}

export interface DatosPrepararEnvio {
	asunto?: string;
	mensaje?: string;
	cuentaId?: number | null;
	aliasId?: number | null;
}

export interface CambiosEnvio {
	destinatarios?: string[];
	resetDestinatarios?: boolean;
	incluir?: boolean;
	asunto?: string | null;
	mensaje?: string | null;
}

async function leerError(res: Response, respaldo: string): Promise<string> {
	const copia = res.clone();
	try {
		const datos = (await res.json()) as { error?: string };
		if (datos?.error) return datos.error;
	} catch {
		// Sin cuerpo JSON: puede ser un 403 del CSRF o del proxy, que responde texto.
	}
	try {
		const texto = (await copia.text()).trim();
		if (texto) return `${respaldo}: ${texto} (HTTP ${res.status})`;
	} catch {
		// Sin cuerpo legible.
	}
	return `${respaldo} (HTTP ${res.status})`;
}

export async function obtenerEnvioDeLote(loteCapturaId: number): Promise<DetalleEnvio> {
	const res = await fetch(`/api/captura/lotes/${loteCapturaId}/envio`, { cache: 'no-store' });
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo cargar el envío'));
	return (await res.json()) as DetalleEnvio;
}

export async function prepararEnvio(
	loteCapturaId: number,
	datos: DatosPrepararEnvio = {}
): Promise<DetalleEnvio & { ok: true; gruposCreados?: number }> {
	const res = await fetch(`/api/captura/lotes/${loteCapturaId}/envio`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(datos)
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo preparar el envío'));
	return (await res.json()) as DetalleEnvio & { ok: true };
}

export async function actualizarEnvio(id: number, cambios: CambiosEnvio): Promise<void> {
	const res = await fetch(`/api/envios-facturacion/${id}`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(cambios)
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo guardar el envío'));
}

/** Remitentes SMTP disponibles y el default global. */
export async function obtenerIdentidadesEnvio(): Promise<IdentidadesEnvio> {
	const res = await fetch('/api/envios-facturacion/identidades', { cache: 'no-store' });
	if (!res.ok) throw new Error(await leerError(res, 'No se pudieron cargar los remitentes'));
	return (await res.json()) as IdentidadesEnvio;
}

/** Cambia el remitente de un lote en borrador. */
export async function guardarRemitenteLote(
	loteId: number,
	datos: { cuentaId: number; aliasId: number | null }
): Promise<DetalleEnvio> {
	const res = await fetch(`/api/envios-facturacion/lote/${loteId}`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(datos)
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo cambiar el remitente'));
	return (await res.json()) as DetalleEnvio;
}

export async function guardarMensajeLote(
	loteId: number,
	datos: { asunto?: string; mensaje?: string }
): Promise<DetalleEnvio> {
	const res = await fetch(`/api/envios-facturacion/lote/${loteId}`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(datos)
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo guardar el mensaje global'));
	const respuesta = (await res.json()) as DetalleEnvio;
	return respuesta;
}

export async function enviarLoteEnvio(loteId: number): Promise<void> {
	const res = await fetch(`/api/envios-facturacion/lote/${loteId}/enviar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo iniciar el envío'));
}

export async function cerrarLoteSinEnvios(loteId: number): Promise<void> {
	const res = await fetch(`/api/envios-facturacion/lote/${loteId}/cerrar-sin-envios`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: '{}'
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo cerrar el lote sin envíos'));
}

export async function reintentarEnvio(id: number): Promise<void> {
	const res = await fetch(`/api/envios-facturacion/${id}/reintentar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo reintentar el envío'));
}

export async function reintentarFallidosLote(loteId: number): Promise<number> {
	const res = await fetch(`/api/envios-facturacion/lote/${loteId}/reintentar-fallidos`, {
		method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudieron reintentar los fallidos'));
	const datos = (await res.json()) as { reintentados?: number };
	return datos.reintentados ?? 0;
}

export async function obtenerLoteEnvio(loteId: number): Promise<DetalleEnvio> {
	const res = await fetch(`/api/envios-facturacion/lote/${loteId}`, { cache: 'no-store' });
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo cargar el lote de envío'));
	return (await res.json()) as DetalleEnvio;
}
