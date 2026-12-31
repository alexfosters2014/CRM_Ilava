import { z } from 'zod';

/**
 * Capa: ServiciosDatosAPI — captura de emisión (Fase 2).
 *
 * La cola de captura: emisiones con su lote, detalle con filas del diario y
 * resolución manual. Todo contra el proxy /api del cliente.
 */

export const loteColaSchema = z.object({
	id: z.number().nullable(),
	emisionId: z.number(),
	estado: z.string(),
	fechaDesde: z.string().nullable(),
	fechaHasta: z.string().nullable(),
	total: z.number(),
	matched: z.number(),
	revisar: z.number(),
	ok: z.number(),
	error: z.string().nullable(),
	creadoEn: z.string(),
	actualizadoEn: z.string(),
	emision: z.object({ cantidad: z.number(), via: z.string(), creadoEn: z.string() }),
	enCola: z.boolean()
});

export type LoteCola = z.infer<typeof loteColaSchema>;

export const filaCapturaSchema = z.object({
	id: z.number(),
	serie: z.string().nullable(),
	numero: z.string().nullable(),
	matchTipo: z.string().nullable(),
	tipoZureo: z.string().nullable(),
	tipoVerificado: z.boolean(),
	esNotaCredito: z.boolean(),
	estadoDescarga: z.string(),
	/** Envío (mail) al que pertenece el comprobante; null si no se preparó. */
	envioId: z.number().nullable().optional(),
	incluidaEnvio: z.boolean().optional(),
	documentoId: z.number().nullable(),
	error: z.string().nullable(),
	facturaId: z.number().nullable(),
	contacto: z.string().nullable(),
	estadoFactura: z.string().nullable(),
	llevaAdjuntos: z.boolean().nullable().optional(),
	anuladaPorNota: z.string().nullable()
});

export type FilaCaptura = z.infer<typeof filaCapturaSchema>;

export interface FacturaLoteVista extends FacturaEmisionResumen {
	filaId: number | null;
	matchTipo: string | null;
	estadoProceso: string;
	detalleEstado: string | null;
	documentoId: number | null;
	/** Id del archivo en Google Drive. */
	driveFileId: string | null;
}

export interface ContextoLote {
	driveEmail: string | null;
	zureoUsuario: string | null;
}

export interface DetalleLote {
	lote: {
		id: number;
		emisionId: number;
		estado: string;
		fechaDesde: string | null;
		fechaHasta: string | null;
		total: number;
		matched: number;
		revisar: number;
		ok: number;
		log: string | null;
		error: string | null;
		creadoEn: string;
		actualizadoEn: string;
	};
	filas: FilaCaptura[];
	/** Log en vivo del worker (login, diario, PDFs) leído del volumen. */
	actividad: string | null;
	/** Tabla por factura: serie/número/estado/PDF. */
	facturas: FacturaLoteVista[];
	contexto: ContextoLote;
}

async function leerError(res: Response, respaldo: string): Promise<string> {
	// Se lee el texto para poder mostrar también respuestas no JSON (páginas de
	// error del servidor), con el status HTTP: sin esto los 500 quedaban como
	// un mensaje genérico imposible de diagnosticar.
	const texto = await res.text().catch(() => '');
	let datos: { error?: string; message?: string } = {};
	try {
		datos = texto ? JSON.parse(texto) : {};
	} catch {
		// respuesta no JSON
	}
	const mensaje =
		datos?.error ??
		datos?.message ??
		(texto ? texto.slice(0, 200).replace(/\s+/g, ' ').trim() : '');
	return `${mensaje || respaldo} (HTTP ${res.status})`;
}

export async function listarColaCaptura(): Promise<{ cola: LoteCola[]; contexto: ContextoLote }> {
	const res = await fetch('/api/captura/lotes', { cache: 'no-store' });
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo cargar la cola de captura'));
	const datos = await res.json();
	return {
		cola: z.array(loteColaSchema).parse(datos.cola),
		contexto: datos.contexto ?? { driveEmail: null, zureoUsuario: null }
	};
}

export async function crearLoteCaptura(datos: {
	emisionId: number;
	fechaDesde: string;
	fechaHasta: string;
}): Promise<{ id: number }> {
	const res = await fetch('/api/captura/lotes', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(datos)
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo crear el lote de captura'));
	return res.json();
}

export async function unirLotesCaptura(emisionIds: number[]): Promise<{
	emisionId: number;
	cantidad: number;
	emisionesUnidas: number[];
}> {
	const res = await fetch('/api/captura/lotes/unir', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ emisionIds })
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudieron unir los lotes'));
	return res.json();
}

export async function obtenerLoteCaptura(id: number): Promise<DetalleLote> {
	const res = await fetch(`/api/captura/lotes/${id}`, { cache: 'no-store' });
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo cargar el lote'));
	const datos = await res.json();
	return {
		lote: datos.lote,
		filas: z.array(filaCapturaSchema).parse(datos.filas),
		actividad: datos.actividad ?? null,
		facturas: (datos.facturas ?? []) as FacturaLoteVista[],
		contexto: datos.contexto ?? { driveEmail: null, zureoUsuario: null }
	};
}

export async function iniciarLoteCaptura(id: number): Promise<void> {
	// SvelteKit bloquea POST sin Content-Type (CSRF): se manda un JSON vacío.
	const res = await fetch(`/api/captura/lotes/${id}/iniciar`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: '{}'
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo iniciar la captura'));
}

export interface ConflictoComprobanteCaptura {
	serie: string;
	numero: string;
	facturaId: number | null;
	contacto: string | null;
	periodo: string | null;
	estado: string | null;
	origen: 'FACTURA' | 'LOTE';
	loteId?: number | null;
}

export interface VerificacionComprobanteCaptura {
	disponible: boolean;
	conflicto: ConflictoComprobanteCaptura | null;
	mensaje: string | null;
}

/** Verifica en vivo si un comprobante está libre (ventana de 3 períodos). */
export async function verificarComprobanteCaptura(
	loteId: number,
	filaId: number,
	serie: string,
	numero: string
): Promise<VerificacionComprobanteCaptura> {
	const params = new URLSearchParams({
		loteId: String(loteId),
		filaId: String(filaId),
		serie,
		numero
	});
	const res = await fetch(`/api/captura/comprobantes/verificar?${params.toString()}`, {
		cache: 'no-store'
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo verificar el comprobante'));
	return res.json();
}

export async function intercambiarNumeracion(loteId: number, filaA: number, filaB: number): Promise<void> {
	const res = await fetch(`/api/captura/lotes/${loteId}/intercambiar`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ filaA, filaB })
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo intercambiar la numeración'));
}

/**
 * Resuelve a mano una revisión: serie/número escritos por el usuario y,
 * opcionalmente, el PDF del comprobante subido desde la computadora.
 */
export async function resolverFilaManual(
	loteId: number,
	filaId: number,
	datos: { serie: string; numero: string; archivo?: File | null }
): Promise<{ documentoId: number | null }> {
	const form = new FormData();
	form.set('serie', datos.serie);
	form.set('numero', datos.numero);
	if (datos.archivo) form.set('archivo', datos.archivo);
	const res = await fetch(`/api/captura/lotes/${loteId}/filas/${filaId}/manual`, {
		method: 'POST',
		body: form
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo resolver la revisión'));
	return res.json();
}

export interface LoteActivo {
	id: number;
	emisionId: number;
	estado: string;
	total: number;
	matched: number;
	revisar: number;
	ok: number;
}

export interface FacturaEmisionResumen {
	facturaId: number;
	contacto: string;
	moneda: string;
	tipoComprobante: string | null;
	serie: string | null;
	numero: string | null;
	estado: string;
	/** La factura exige un adjunto manual marcado. */
	llevaAdjuntos: boolean;
	/** SIEMPRE = se envía por mail; NUNCA = no se envía (DGI directo). */
	envioFactura: 'SIEMPRE' | 'NUNCA';
	fecha: string | null;
	items: number;
	neto: number;
}

export const facturaEmisionSchema = z.object({
	facturaId: z.number(),
	contacto: z.string(),
	moneda: z.string(),
	tipoComprobante: z.string().nullable(),
	serie: z.string().nullable(),
	numero: z.string().nullable(),
	estado: z.string(),
	llevaAdjuntos: z.boolean().default(false),
	envioFactura: z.enum(['SIEMPRE', 'NUNCA']).default('SIEMPRE'),
	fecha: z.string().nullable(),
	items: z.number(),
	neto: z.number()
});

export async function listarFacturasEmision(emisionId: number): Promise<FacturaEmisionResumen[]> {
	const res = await fetch(`/api/captura/emisiones/${emisionId}/facturas`);
	if (!res.ok) throw new Error(await leerError(res, 'No se pudieron cargar las facturas de la emisión'));
	const datos = await res.json();
	return z.array(facturaEmisionSchema).parse(datos.facturas);
}

export async function loteActivoCaptura(): Promise<LoteActivo | null> {
	const res = await fetch('/api/captura/activo');
	if (!res.ok) return null;
	return res.json();
}

export type EstadoBandeja =
	| 'PENDIENTE'
	| 'EN_PROCESO'
	| 'ERROR_CAPTURA'
	| 'A_RESOLVER'
	| 'LISTO_PARA_ENVIAR'
	| 'ENVIO_EN_CURSO'
	| 'CERRADO';

export interface LoteBandeja {
	emisionId: number;
	cantidad: number;
	via: string;
	creadoEn: string;
	captura: {
		id: number;
		estado: string;
		total: number;
		ok: number;
		revisar: number;
		pendientes: number;
		error: string | null;
		actualizadoEn: string | null;
	} | null;
	envio: {
		id: number;
		estado: string;
		total: number;
		enviados: number;
		fallidos: number;
		inciertos: number;
		pendientes: number;
		sinMail: number;
		incompletos: number;
		omitidos: number;
		finalizadoEn?: string | null;
	} | null;
	errores: number;
	/** true si todavía no arrancó la captura y se puede unir con otros lotes. */
	unible: boolean;
	estado: EstadoBandeja;
}

export interface BandejaCaptura {
	lotes: LoteBandeja[];
	conteos: Record<EstadoBandeja | 'TODOS', number>;
}

export async function listarBandejaCaptura(
	incluirCerrados = false
): Promise<BandejaCaptura> {
	const url = incluirCerrados
		? '/api/captura/bandeja?incluirCerrados=1'
		: '/api/captura/bandeja';
	const res = await fetch(url, { cache: 'no-store' });
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo cargar la bandeja'));
	return res.json();
}

/** Reintenta la captura de una emisión cuyo último lote quedó en ERROR. */
export async function reintentarCaptura(emisionId: number): Promise<void> {
	const res = await fetch(`/api/captura/emisiones/${emisionId}/reintentar`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: '{}'
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo reintentar la captura'));
}

/** Reprocesa una emisión con error usando un rango de fechas nuevo. */
export async function reprocesarCaptura(
	emisionId: number,
	datos: { fechaDesde: string; fechaHasta: string }
): Promise<{ id: number }> {
	const res = await fetch(`/api/captura/emisiones/${emisionId}/reprocesar`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(datos)
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo reprocesar la captura'));
	return res.json();
}
