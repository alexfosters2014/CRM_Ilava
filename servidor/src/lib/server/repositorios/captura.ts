import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import {
	db,
	documentos,
	emisionFacturas,
	emisiones,
	facturaLineas,
	facturas,
	loteCapturaFilas,
	lotesCaptura,
	tiposComprobantes,
	type EstadoDescarga,
	type EstadoEnvioCaptura,
	type EstadoLoteCaptura
} from '../base-datos/index.ts';
import type { LoteCapturaFilaNueva } from '../base-datos/esquemas/captura.ts';

/**
 * Repositorio: captura de emisión (Fase 2).
 *
 * La cola muestra las emisiones con sus lotes; el job escribe filas del diario
 * y estados. Todas las escrituras de una fase van en UNA transacción
 * multi-fila: nada de updates uno a uno.
 */

export interface LoteCola {
	id: number | null;
	emisionId: number;
	estado: EstadoLoteCaptura;
	fechaDesde: string | null;
	fechaHasta: string | null;
	total: number;
	matched: number;
	revisar: number;
	ok: number;
	error: string | null;
	creadoEn: Date;
	actualizadoEn: Date;
	emision: {
		cantidad: number;
		via: string;
		creadoEn: Date;
	};
	/** true si la emisión ya tiene un lote activo (ESPERA/EN_PROCESO). */
	enCola: boolean;
}

/**
 * Emisiones con su lote más reciente (o sin lote). La cola de captura se
 * alimenta de esto: una emisión sin lote figura en ESPERA implícito.
 */
export async function listarColaCaptura(): Promise<LoteCola[]> {
	const filas = await db
		.select({
			id: lotesCaptura.id,
			// OJO: el id de la emisión sale de `emisiones`, NO del LEFT JOIN
			// (sería null mientras no exista lote y la emisión desaparecería
			// de la cola).
			emisionId: emisiones.id,
			estado: lotesCaptura.estado,
			fechaDesde: lotesCaptura.fechaDesde,
			fechaHasta: lotesCaptura.fechaHasta,
			total: lotesCaptura.total,
			matched: lotesCaptura.matched,
			revisar: lotesCaptura.revisar,
			ok: lotesCaptura.ok,
			error: lotesCaptura.error,
			creadoEn: lotesCaptura.creadoEn,
			actualizadoEn: lotesCaptura.actualizadoEn,
			emisionCantidad: emisiones.cantidad,
			emisionVia: emisiones.via,
			emisionCreadoEn: emisiones.creadoEn
		})
		.from(emisiones)
		.leftJoin(lotesCaptura, eq(lotesCaptura.emisionId, emisiones.id))
		.orderBy(desc(emisiones.id), desc(lotesCaptura.id));

	// Una entrada por emisión: el primer lote (más reciente) gana; sin lote → ESPERA.
	const porEmision = new Map<number, (typeof filas)[number][]>();
	for (const fila of filas) {
		if (fila.emisionId === null) continue;
		const lista = porEmision.get(fila.emisionId) ?? [];
		lista.push(fila);
		porEmision.set(fila.emisionId, lista);
	}

	const resultado: LoteCola[] = [];
	const vistas = new Set<number>();
	for (const fila of filas) {
		if (fila.emisionId === null || vistas.has(fila.emisionId)) continue;
		vistas.add(fila.emisionId);
		const lotes = porEmision.get(fila.emisionId) ?? [];
		const enCola = lotes.some((l) => l.id !== null && ['ESPERA', 'EN_PROCESO'].includes(l.estado ?? 'ESPERA'));

		resultado.push({
			id: fila.id,
			emisionId: fila.emisionId,
			estado: (fila.estado ?? 'ESPERA') as EstadoLoteCaptura,
			fechaDesde: fila.fechaDesde,
			fechaHasta: fila.fechaHasta,
			total: fila.total ?? 0,
			matched: fila.matched ?? 0,
			revisar: fila.revisar ?? 0,
			ok: fila.ok ?? 0,
			error: fila.error,
			creadoEn: fila.creadoEn ?? fila.emisionCreadoEn,
			actualizadoEn: fila.actualizadoEn ?? fila.emisionCreadoEn,
			emision: {
				cantidad: fila.emisionCantidad,
				via: fila.emisionVia,
				creadoEn: fila.emisionCreadoEn
			},
			enCola
		});
	}

	return resultado;
}

/** Crea un lote ESPERA para una emisión. Rechaza si ya hay uno activo. */
export async function crearLote(
	emisionId: number,
	datos: { fechaDesde: string; fechaHasta: string; creadoPor?: string | null }
): Promise<{ id: number } | { error: 'YA_EXISTE_ACTIVO' | 'SIN_EMISION' }> {
	const [emision] = await db.select({ id: emisiones.id }).from(emisiones).where(eq(emisiones.id, emisionId)).limit(1);
	if (!emision) return { error: 'SIN_EMISION' };

	const [activo] = await db
		.select({ id: lotesCaptura.id })
		.from(lotesCaptura)
		.where(
			and(
				eq(lotesCaptura.emisionId, emisionId),
				inArray(lotesCaptura.estado, ['ESPERA', 'EN_PROCESO'])
			)
		)
		.limit(1);
	if (activo) return { error: 'YA_EXISTE_ACTIVO' };

	const [lote] = await db
		.insert(lotesCaptura)
		.values({
			emisionId,
			fechaDesde: datos.fechaDesde,
			fechaHasta: datos.fechaHasta,
			creadoPor: datos.creadoPor ?? null
		})
		.returning({ id: lotesCaptura.id });

	return { id: lote.id };
}

/** Un lote con sus filas, ordenadas por serie/número. */
export async function obtenerLote(id: number) {
	const [lote] = await db.select().from(lotesCaptura).where(eq(lotesCaptura.id, id)).limit(1);
	if (!lote) return null;

	const filas = await db
		.select()
		.from(loteCapturaFilas)
		.where(eq(loteCapturaFilas.loteId, id))
		.orderBy(asc(loteCapturaFilas.serie), asc(loteCapturaFilas.numero));

	return { lote, filas };
}

/** Agrega una línea al log de actividad del lote (append atómico). */
export async function agregarLog(loteId: number, mensaje: string): Promise<void> {
	const hora = new Date().toLocaleTimeString('es-UY', { hour12: false });
	await db
		.update(lotesCaptura)
		.set({
			log: sql`coalesce(${lotesCaptura.log}, '') || ${`[${hora}] ${mensaje}\n`}`,
			actualizadoEn: new Date()
		})
		.where(eq(lotesCaptura.id, loteId));
}

/** Avanza el estado del lote y sus contadores. */
export async function actualizarLote(
	id: number,
	datos: Partial<{
		estado: EstadoLoteCaptura;
		diarioArchivo: string | null;
		total: number;
		matched: number;
		revisar: number;
		ok: number;
		error: string | null;
	}>
): Promise<void> {
	await db
		.update(lotesCaptura)
		.set({ ...datos, actualizadoEn: new Date() })
		.where(eq(lotesCaptura.id, id));
}

/**
 * Persiste las filas del diario matcheadas: UNA transacción multi-fila
 * (el guardado masivo de la Fase 2). Reemplaza las filas previas del lote
 * para que reprocesar el diario sea idempotente.
 */
export async function reemplazarFilas(
	loteId: number,
	filas: Omit<LoteCapturaFilaNueva, 'loteId'>[]
): Promise<number> {
	return db.transaction(async (tx) => {
		await tx.delete(loteCapturaFilas).where(eq(loteCapturaFilas.loteId, loteId));
		if (filas.length === 0) return 0;
		const insertadas = await tx
			.insert(loteCapturaFilas)
			.values(filas.map((fila) => ({ ...fila, loteId })))
			.returning({ id: loteCapturaFilas.id });
		return insertadas.length;
	});
}

/** Actualiza estados de descarga en lote (multi-fila, una transacción). */
export async function actualizarDescargas(
	loteId: number,
	cambios: { numero: string; estadoDescarga: EstadoDescarga; error?: string | null }[]
): Promise<void> {
	if (cambios.length === 0) return;
	await db.transaction(async (tx) => {
		for (const cambio of cambios) {
			await tx
				.update(loteCapturaFilas)
				.set({
					estadoDescarga: cambio.estadoDescarga,
					...(cambio.error !== undefined ? { error: cambio.error } : {}),
					actualizadoEn: new Date()
				})
				.where(and(eq(loteCapturaFilas.loteId, loteId), eq(loteCapturaFilas.numero, cambio.numero)));
		}
	});
}

/** Vincula el PDF archivado en Drive con la fila del lote. */
export async function actualizarDocumentoFila(filaId: number, documentoId: number): Promise<void> {
	await db
		.update(loteCapturaFilas)
		.set({ documentoId, actualizadoEn: new Date() })
		.where(eq(loteCapturaFilas.id, filaId));
}

/**
 * Aplica la numeración capturada en lote (multi-fila, UNA transacción):
 * - facturas con numeración → EMITIDA + emitido_en/emitido_por + serie/numero
 * - notas de crédito → la original pasa a ANULADA con anulada_por_nota
 * - filas del lote → serie, numero y estado de envío
 */
export async function aplicarNumeracion(
	loteId: number,
	usuario: string | null,
	cambios: {
		filaId: number;
		facturaId: number | null;
		serie: string;
		numero: string;
		estadoEnvio: EstadoEnvioCaptura;
		esNotaCredito: boolean;
		anuladaPorNota?: string | null;
	}[]
): Promise<void> {
	if (cambios.length === 0) return;
	const ahora = new Date();

	await db.transaction(async (tx) => {
		// Numeración de facturas normales: una sola sentencia multi-fila para el
		// estado, y serie/número por factura (cada una tiene la suya).
		const normales = cambios.filter((c) => c.facturaId !== null && !c.esNotaCredito);
		const facturaIds = normales.map((c) => c.facturaId as number);
		if (facturaIds.length > 0) {
			await tx
				.update(facturas)
				.set({ estado: 'EMITIDA', emitidoEn: ahora, emitidoPor: usuario ?? 'CAPTURA', actualizadoEn: ahora })
				.where(and(inArray(facturas.id, facturaIds), isNull(facturas.eliminadoEn)));
		}
		for (const cambio of normales) {
			await tx
				.update(facturas)
				.set({ serie: cambio.serie, numero: cambio.numero, actualizadoEn: ahora })
				.where(eq(facturas.id, cambio.facturaId as number));
		}

		// Filas del lote: serie, número y estado de envío (multi-fila).
		for (const cambio of cambios) {
			await tx
				.update(loteCapturaFilas)
				.set({
					serie: cambio.serie,
					numero: cambio.numero,
					estadoEnvio: cambio.estadoEnvio,
					actualizadoEn: ahora
				})
				.where(and(eq(loteCapturaFilas.id, cambio.filaId), eq(loteCapturaFilas.loteId, loteId)));
		}

		// Notas de crédito: la factura anulada pasa a ANULADA.
		for (const cambio of cambios) {
			if (!cambio.esNotaCredito || !cambio.anuladaPorNota) continue;
			const [serie, numero] = cambio.anuladaPorNota.split('-');
			await tx
				.update(facturas)
				.set({ estado: 'ANULADA', anuladaPorNota: cambio.anuladaPorNota, actualizadoEn: ahora })
				.where(
					and(
						eq(facturas.serie, serie ?? ''),
						eq(facturas.numero, numero ?? ''),
						isNull(facturas.eliminadoEn)
					)
				);
		}
	});
}

/** Facturas de una emisión (para el matcher), con su orden de la Bandeja. */
export async function facturasDeEmision(emisionId: number) {
	return db
		.select({
			facturaId: emisionFacturas.facturaId,
			orden: emisionFacturas.orden,
			contactoFacturacion: facturas.contactoFacturacion,
			numeracion: facturas.numeracion,
			// Neto esperado por el matcher: suma de las líneas del snapshot.
			neto: sql<number>`coalesce((select sum(${facturaLineas.cantidad} * ${facturaLineas.importeUnitario}) from ${facturaLineas} where ${facturaLineas.facturaId} = ${facturas.id}), 0)`.mapWith(Number),
			moneda: facturas.moneda,
			tipoComprobante: facturas.tipoComprobante,
			tipoAbreviatura: tiposComprobantes.abreviatura,
			tipoZureoAbreviatura: tiposComprobantes.abreviaturaZureo,
			fecha: facturas.fecha,
			comentarioGeneral: facturas.comentarioGeneral,
			serie: facturas.serie,
			numero: facturas.numero,
			estado: facturas.estado
		})
		.from(emisionFacturas)
		.innerJoin(facturas, eq(facturas.id, emisionFacturas.facturaId))
		.leftJoin(tiposComprobantes, eq(tiposComprobantes.nombre, facturas.tipoComprobante))
		.where(and(eq(emisionFacturas.emisionId, emisionId), isNull(facturas.eliminadoEn)))
		.orderBy(asc(emisionFacturas.orden));
}

/** Resumen por factura de la emisión: cliente, ítems y neto (para la cola). */
export async function resumenFacturasDeEmision(emisionId: number) {
	return db
		.select({
			facturaId: emisionFacturas.facturaId,
			contacto: facturas.contactoFacturacion,
			moneda: facturas.moneda,
			tipoComprobante: facturas.tipoComprobante,
			serie: facturas.serie,
			numero: facturas.numero,
			estado: facturas.estado,
			llevaAdjuntos: facturas.llevaAdjuntos,
			fecha: facturas.fecha,
			items: sql<number>`count(${facturaLineas.id})`.mapWith(Number),
			neto: sql<number>`coalesce(sum(${facturaLineas.cantidad} * ${facturaLineas.importeUnitario}), 0)`.mapWith(Number)
		})
		.from(emisionFacturas)
		.innerJoin(facturas, eq(facturas.id, emisionFacturas.facturaId))
		.leftJoin(facturaLineas, eq(facturaLineas.facturaId, facturas.id))
		.where(and(eq(emisionFacturas.emisionId, emisionId), isNull(facturas.eliminadoEn)))
		.groupBy(emisionFacturas.id, emisionFacturas.orden, facturas.id)
		.orderBy(asc(emisionFacturas.orden));
}

/** Filas del lote con su factura (reporte). */
export async function filasDelLote(loteId: number) {
	return db
		.select({
			id: loteCapturaFilas.id,
			serie: loteCapturaFilas.serie,
			numero: loteCapturaFilas.numero,
			matchTipo: loteCapturaFilas.matchTipo,
			tipoZureo: loteCapturaFilas.tipoZureo,
			tipoVerificado: loteCapturaFilas.tipoVerificado,
			esNotaCredito: loteCapturaFilas.esNotaCredito,
			estadoDescarga: loteCapturaFilas.estadoDescarga,
			estadoEnvio: loteCapturaFilas.estadoEnvio,
			documentoId: loteCapturaFilas.documentoId,
			error: loteCapturaFilas.error,
			facturaId: loteCapturaFilas.facturaId,
			contacto: facturas.contactoFacturacion,
			estadoFactura: facturas.estado,
			llevaAdjuntos: facturas.llevaAdjuntos,
			anuladaPorNota: facturas.anuladaPorNota,
			servicioId: facturas.servicioId,
			nombreFantasia: facturas.nombreFantasia,
			driveFileId: documentos.driveFileId
		})
		.from(loteCapturaFilas)
		.leftJoin(facturas, eq(facturas.id, loteCapturaFilas.facturaId))
		.leftJoin(documentos, eq(documentos.id, loteCapturaFilas.documentoId))
		.where(eq(loteCapturaFilas.loteId, loteId))
		.orderBy(asc(loteCapturaFilas.serie), asc(loteCapturaFilas.numero));
}

/** Resuelve a mano una fila REVISAR: intercambia la numeración con otra fila. */
export async function intercambiarNumeracion(loteId: number, filaA: number, filaB: number): Promise<void> {	await db.transaction(async (tx) => {
		const [a] = await tx
			.select({ serie: loteCapturaFilas.serie, numero: loteCapturaFilas.numero })
			.from(loteCapturaFilas)
			.where(and(eq(loteCapturaFilas.id, filaA), eq(loteCapturaFilas.loteId, loteId)))
			.limit(1);
		const [b] = await tx
			.select({ serie: loteCapturaFilas.serie, numero: loteCapturaFilas.numero })
			.from(loteCapturaFilas)
			.where(and(eq(loteCapturaFilas.id, filaB), eq(loteCapturaFilas.loteId, loteId)))
			.limit(1);
		if (!a || !b) return;
		await tx.update(loteCapturaFilas).set({ serie: b.serie, numero: b.numero }).where(eq(loteCapturaFilas.id, filaA));
		await tx.update(loteCapturaFilas).set({ serie: a.serie, numero: a.numero }).where(eq(loteCapturaFilas.id, filaB));
	});
}

/** Fila del lote con lo mínimo para resolver una revisión a mano. */
export async function filaDelLote(loteId: number, filaId: number) {
	const [fila] = await db
		.select({
			id: loteCapturaFilas.id,
			facturaId: loteCapturaFilas.facturaId,
			serie: loteCapturaFilas.serie,
			numero: loteCapturaFilas.numero,
			esNotaCredito: loteCapturaFilas.esNotaCredito,
			documentoId: loteCapturaFilas.documentoId
		})
		.from(loteCapturaFilas)
		.where(and(eq(loteCapturaFilas.id, filaId), eq(loteCapturaFilas.loteId, loteId)))
		.limit(1);
	return fila ?? null;
}

export type ResultadoResolucionManual =
	| { ok: true }
	| { error: 'FILA' | 'SIN_FACTURA' | 'DUPLICADO' };

/** ¿Otra fila del lote ya tiene ese mismo comprobante? */
export async function numeroEnUso(
	loteId: number,
	serie: string,
	numero: string,
	exceptoFilaId: number
): Promise<boolean> {
	const [fila] = await db
		.select({ id: loteCapturaFilas.id })
		.from(loteCapturaFilas)
		.where(
			and(
				eq(loteCapturaFilas.loteId, loteId),
				ne(loteCapturaFilas.id, exceptoFilaId),
				eq(loteCapturaFilas.serie, serie),
				eq(loteCapturaFilas.numero, numero)
			)
		)
		.limit(1);
	return Boolean(fila);
}

/**
 * Resuelve a mano una revisión: fija serie/número en la fila del lote y en la
 * factura, adjunta el PDF si se subió y recalcula los contadores del lote.
 * La fila pasa a MANUAL para que deje de contar como "revisar".
 */
export async function resolverManual(
	loteId: number,
	filaId: number,
	datos: {
		serie: string;
		numero: string;
		documentoId: number | null;
		usuario: string | null;
	}
): Promise<ResultadoResolucionManual> {
	const ahora = new Date();

	return db.transaction(async (tx) => {
		const [fila] = await tx
			.select({
				id: loteCapturaFilas.id,
				facturaId: loteCapturaFilas.facturaId,
				esNotaCredito: loteCapturaFilas.esNotaCredito
			})
			.from(loteCapturaFilas)
			.where(and(eq(loteCapturaFilas.id, filaId), eq(loteCapturaFilas.loteId, loteId)))
			.limit(1);

		if (!fila) return { error: 'FILA' as const };
		if (fila.facturaId === null || fila.esNotaCredito) return { error: 'SIN_FACTURA' as const };

		// Dos filas del mismo lote no pueden quedar con el mismo comprobante.
		const [duplicada] = await tx
			.select({ id: loteCapturaFilas.id })
			.from(loteCapturaFilas)
			.where(
				and(
					eq(loteCapturaFilas.loteId, loteId),
					ne(loteCapturaFilas.id, filaId),
					eq(loteCapturaFilas.serie, datos.serie),
					eq(loteCapturaFilas.numero, datos.numero)
				)
			)
			.limit(1);
		if (duplicada) return { error: 'DUPLICADO' as const };

		await tx
			.update(loteCapturaFilas)
			.set({
				serie: datos.serie,
				numero: datos.numero,
				matchTipo: 'MANUAL',
				tipoVerificado: true,
				error: null,
				...(datos.documentoId !== null
					? { documentoId: datos.documentoId, estadoDescarga: 'DESCARGADO' as const }
					: {}),
				actualizadoEn: ahora
			})
			.where(eq(loteCapturaFilas.id, filaId));

		await tx
			.update(facturas)
			.set({
				estado: 'EMITIDA',
				serie: datos.serie,
				numero: datos.numero,
				emitidoEn: ahora,
				emitidoPor: datos.usuario ?? 'CAPTURA',
				actualizadoEn: ahora
			})
			.where(and(eq(facturas.id, fila.facturaId), isNull(facturas.eliminadoEn)));

		// Contadores para la cabecera de la tarjeta (pocas filas por lote).
		const filas = await tx
			.select({
				facturaId: loteCapturaFilas.facturaId,
				matchTipo: loteCapturaFilas.matchTipo,
				estadoDescarga: loteCapturaFilas.estadoDescarga
			})
			.from(loteCapturaFilas)
			.where(eq(loteCapturaFilas.loteId, loteId));

		const revisar = filas.filter((item) => item.matchTipo === 'REVISAR').length;
		const matched = filas.filter(
			(item) => item.facturaId !== null && item.matchTipo !== 'REVISAR'
		).length;
		const ok = filas.filter((item) => item.estadoDescarga === 'DESCARGADO').length;

		await tx
			.update(lotesCaptura)
			.set({ total: filas.length, matched, revisar, ok, actualizadoEn: ahora })
			.where(eq(lotesCaptura.id, loteId));

		return { ok: true } as const;
	});
}

/** Actualiza estados de envío en lote (multi-fila, una transacción). */
export async function actualizarEnvios(
	loteId: number,
	cambios: { filaId: number; estadoEnvio: EstadoEnvioCaptura; error?: string | null }[]
): Promise<void> {
	if (cambios.length === 0) return;
	await db.transaction(async (tx) => {
		for (const cambio of cambios) {
			await tx
				.update(loteCapturaFilas)
				.set({
					estadoEnvio: cambio.estadoEnvio,
					...(cambio.error !== undefined ? { error: cambio.error } : {}),
					actualizadoEn: new Date()
				})
				.where(and(eq(loteCapturaFilas.id, cambio.filaId), eq(loteCapturaFilas.loteId, loteId)));
		}
	});
}

/** El último lote no cerrado que esté corriendo (para el chip del encabezado). */
export async function loteActivo() {
	const [lote] = await db
		.select()
		.from(lotesCaptura)
		.where(and(ne(lotesCaptura.estado, 'CERRADO'), ne(lotesCaptura.estado, 'ERROR')))
		.orderBy(desc(lotesCaptura.id))
		.limit(1);
	return lote ?? null;
}
