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
	lotesEnvioFacturacion,
	tiposComprobantes,
	type EstadoDescarga,
	type EstadoLoteCaptura
} from '../base-datos/index.ts';
import type { LoteCapturaFilaNueva } from '../base-datos/esquemas/captura.ts';
import {
	cerradoDentroDeVentana,
	estadoBandeja,
	erroresBandeja,
	type EstadoBandeja
} from '../servicios/captura/bandeja.ts';
import {
	mensajeConflictoComprobante,
	normalizarNumeroComprobante,
	normalizarSerieComprobante,
	type ConflictoComprobante
} from '../servicios/captura/comprobantes.ts';
import {
	bloquearComprobante,
	bloquearComprobantes,
	buscarConflictoComprobante,
	ErrorComprobanteDuplicado
} from './comprobantes.ts';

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

export type ResultadoUnirLotes =
	| {
			ok: true;
			emisionId: number;
			cantidad: number;
			emisionesUnidas: number[];
	  }
	| { error: 'SIN_EMISION'; emisiones: number[] }
	| { error: 'CAPTURA_INICIADA'; emisiones: number[] };

/**
 * Une varias emisiones (cada una con su lote) en una sola emisión/lote.
 *
 * Solo permite emisiones cuyo proceso de captura NO arrancó: sin lotes en
 * otro estado que ESPERA, sin filas del diario y sin envío asociado. Conserva
 * la emisión de menor id como destino, renumera las facturas por orden de
 * salida y elimina las emisiones origen dentro de la misma transacción.
 */
export async function unirEmisiones(emisionIds: number[]): Promise<ResultadoUnirLotes> {
	const ids = [...new Set(emisionIds)].sort((a, b) => a - b);
	if (ids.length < 2) return { error: 'SIN_EMISION', emisiones: ids };

	return db.transaction(async (tx) => {
		// Bloquea las emisiones seleccionadas para que no se inicie una captura
		// en paralelo mientras se valida y se consolida.
		const emisionesSel = await tx
			.select({ id: emisiones.id, cantidad: emisiones.cantidad })
			.from(emisiones)
			.where(inArray(emisiones.id, ids))
			.for('update');
		const existentes = new Set(emisionesSel.map((fila) => fila.id));
		const faltantes = ids.filter((id) => !existentes.has(id));
		if (faltantes.length > 0) return { error: 'SIN_EMISION', emisiones: faltantes };

		const lotes = await tx
			.select({ id: lotesCaptura.id, emisionId: lotesCaptura.emisionId, estado: lotesCaptura.estado })
			.from(lotesCaptura)
			.where(inArray(lotesCaptura.emisionId, ids))
			.for('update');
		const loteIds = lotes.map((lote) => lote.id);

		const [filasLote, envios] = await Promise.all([
			loteIds.length > 0
				? tx
						.select({ id: loteCapturaFilas.id, loteId: loteCapturaFilas.loteId })
						.from(loteCapturaFilas)
						.where(inArray(loteCapturaFilas.loteId, loteIds))
						.limit(1)
				: Promise.resolve([]),
			tx
				.select({ id: lotesEnvioFacturacion.id, emisionId: lotesEnvioFacturacion.emisionId })
				.from(lotesEnvioFacturacion)
				.where(inArray(lotesEnvioFacturacion.emisionId, ids))
				.limit(1)
		]);

		const iniciadas = new Set<number>();
		for (const lote of lotes) {
			if (lote.estado !== 'ESPERA') iniciadas.add(lote.emisionId);
		}
		if (filasLote.length > 0) {
			const loteConFilas = new Set(filasLote.map((fila) => fila.loteId));
			for (const lote of lotes) {
				if (loteConFilas.has(lote.id)) iniciadas.add(lote.emisionId);
			}
		}
		for (const envio of envios) iniciadas.add(envio.emisionId);
		if (iniciadas.size > 0) {
			return { error: 'CAPTURA_INICIADA', emisiones: [...iniciadas].sort((a, b) => a - b) };
		}

		// Los lotes ESPERA no arrancaron: se descartan para que el lote unificado
		// nazca limpio y pida el rango de fechas al iniciar.
		if (loteIds.length > 0) {
			await tx.delete(lotesCaptura).where(inArray(lotesCaptura.id, loteIds));
		}

		const objetivo = ids[0];
		const origenes = ids.slice(1);
		const facturasSel = await tx
			.select({
				id: emisionFacturas.id,
				emisionId: emisionFacturas.emisionId,
				orden: emisionFacturas.orden
			})
			.from(emisionFacturas)
			.where(inArray(emisionFacturas.emisionId, ids));

		// Primero las facturas de la emisión destino y después las de las demás,
		// respetando el orden original de cada salida de la Bandeja.
		const ordenadas = [...facturasSel].sort((a, b) => {
			if (a.emisionId === objetivo && b.emisionId !== objetivo) return -1;
			if (a.emisionId !== objetivo && b.emisionId === objetivo) return 1;
			if (a.emisionId !== b.emisionId) return a.emisionId - b.emisionId;
			if ((a.orden ?? 0) !== (b.orden ?? 0)) return (a.orden ?? 0) - (b.orden ?? 0);
			return a.id - b.id;
		});

		for (let indice = 0; indice < ordenadas.length; indice++) {
			const fila = ordenadas[indice];
			if (fila.emisionId === objetivo && fila.orden === indice + 1) continue;
			await tx
				.update(emisionFacturas)
				.set({ emisionId: objetivo, orden: indice + 1 })
				.where(eq(emisionFacturas.id, fila.id));
		}

		await tx.delete(emisiones).where(inArray(emisiones.id, origenes));
		await tx
			.update(emisiones)
			.set({ cantidad: ordenadas.length })
			.where(eq(emisiones.id, objetivo));

		return {
			ok: true as const,
			emisionId: objetivo,
			cantidad: ordenadas.length,
			emisionesUnidas: ids
		};
	});
}

/** Último lote de captura de una emisión (el intento más reciente). */
export async function ultimoLoteDeEmision(emisionId: number) {
	const [lote] = await db
		.select()
		.from(lotesCaptura)
		.where(eq(lotesCaptura.emisionId, emisionId))
		.orderBy(desc(lotesCaptura.id))
		.limit(1);
	return lote ?? null;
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
 * - filas del lote → serie y numero (la inclusión en el envío se decide al
 *   preparar el lote de envío, según el flag del servicio)
 */
export async function aplicarNumeracion(
	loteId: number,
	usuario: string | null,
	cambios: {
		filaId: number;
		facturaId: number | null;
		serie: string;
		numero: string;
		esNotaCredito: boolean;
		anuladaPorNota?: string | null;
	}[]
): Promise<void> {
	if (cambios.length === 0) return;
	const ahora = new Date();

	await db.transaction(async (tx) => {
		// Numeración de facturas normales: una sola sentencia multi-fila para el
		// estado, y serie/número por factura (cada una tiene la suya).
		const normales = cambios
			.filter((c) => c.facturaId !== null && !c.esNotaCredito)
			.map((c) => ({
				...c,
				serie: normalizarSerieComprobante(c.serie),
				numero: normalizarNumeroComprobante(c.numero)
			}));
		const facturaIds = normales.map((c) => c.facturaId as number);
		if (facturaIds.length > 0) {
			const filasFactura = await tx
				.select({ id: facturas.id, periodo: facturas.periodo })
				.from(facturas)
				.where(inArray(facturas.id, facturaIds));
			const periodoPorFactura = new Map(filasFactura.map((fila) => [fila.id, fila.periodo]));

			await bloquearComprobantes(
				tx,
				normales.filter((cambio) => cambio.serie && cambio.numero)
			);

			// Todo el lote se aplica junto: las facturas/filas de este mismo lote
			// se excluyen del chequeo (pueden estar reasignándose en un reproceso).
			const excluirFacturaIds = normales.map((cambio) => cambio.facturaId as number);
			const excluirFilaIds = cambios.map((cambio) => cambio.filaId);
			for (const cambio of normales) {
				if (!cambio.serie || !cambio.numero) continue;
				const periodo = periodoPorFactura.get(cambio.facturaId as number);
				if (!periodo) {
					throw new Error(`La factura #${cambio.facturaId} no existe o no tiene período`);
				}
				const conflicto = await buscarConflictoComprobante(
					{
						serie: cambio.serie,
						numero: cambio.numero,
						periodo,
						excluirFacturaIds,
						excluirFilaIds
					},
					tx
				);
				if (conflicto) {
					throw new ErrorComprobanteDuplicado(
						mensajeConflictoComprobante(cambio.serie, cambio.numero, conflicto),
						conflicto
					);
				}
			}

			await tx
				.update(facturas)
				.set({ estado: 'EMITIDA', emitidoEn: ahora, emitidoPor: usuario ?? 'CAPTURA', actualizadoEn: ahora })
				.where(and(inArray(facturas.id, facturaIds), isNull(facturas.eliminadoEn)));
			for (const cambio of normales) {
				await tx
					.update(facturas)
					.set({ serie: cambio.serie, numero: cambio.numero, actualizadoEn: ahora })
					.where(eq(facturas.id, cambio.facturaId as number));
			}
		}

		// Filas del lote: serie y número (multi-fila).
		for (const cambio of cambios) {
			const esNormal = cambio.facturaId !== null && !cambio.esNotaCredito;
			await tx
				.update(loteCapturaFilas)
				.set({
					serie: esNormal ? normalizarSerieComprobante(cambio.serie) : cambio.serie,
					numero: esNormal ? normalizarNumeroComprobante(cambio.numero) : cambio.numero,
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
			periodo: facturas.periodo,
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
			envioFactura: facturas.envioFactura,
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
			envioId: loteCapturaFilas.envioId,
			incluidaEnvio: loteCapturaFilas.incluidaEnvio,
			documentoId: loteCapturaFilas.documentoId,
			error: loteCapturaFilas.error,
			facturaId: loteCapturaFilas.facturaId,
			facturaAnuladaId: loteCapturaFilas.facturaAnuladaId,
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
export async function intercambiarNumeracion(
	loteId: number,
	filaA: number,
	filaB: number
): Promise<void> {
	await db.transaction(async (tx) => {
		const seleccionarFila = async (filaId: number) => {
			const [fila] = await tx
				.select({
					id: loteCapturaFilas.id,
					facturaId: loteCapturaFilas.facturaId,
					serie: loteCapturaFilas.serie,
					numero: loteCapturaFilas.numero,
					periodoFactura: facturas.periodo
				})
				.from(loteCapturaFilas)
				.leftJoin(facturas, eq(facturas.id, loteCapturaFilas.facturaId))
				.where(and(eq(loteCapturaFilas.id, filaId), eq(loteCapturaFilas.loteId, loteId)))
				.limit(1);
			return fila ?? null;
		};

		const a = await seleccionarFila(filaA);
		const b = await seleccionarFila(filaB);
		if (!a || !b) return;

		const nuevaSerieA = normalizarSerieComprobante(b.serie);
		const nuevoNumeroA = normalizarNumeroComprobante(b.numero);
		const nuevaSerieB = normalizarSerieComprobante(a.serie);
		const nuevoNumeroB = normalizarNumeroComprobante(a.numero);
		const excluirFacturaIds = [a.facturaId, b.facturaId].filter(
			(id): id is number => id !== null
		);
		const excluirFilaIds = [filaA, filaB];

		await bloquearComprobantes(tx, [
			{ serie: nuevaSerieA, numero: nuevoNumeroA },
			{ serie: nuevaSerieB, numero: nuevoNumeroB }
		]);

		const validar = async (
			serie: string,
			numero: string,
			periodo: string | null,
			facturaId: number | null
		) => {
			if (!serie || !numero || !periodo || facturaId === null) return;
			const conflicto = await buscarConflictoComprobante(
				{
					serie,
					numero,
					periodo,
					excluirFacturaIds,
					excluirFilaIds
				},
				tx
			);
			if (conflicto) {
				throw new ErrorComprobanteDuplicado(
					mensajeConflictoComprobante(serie, numero, conflicto),
					conflicto
				);
			}
		};

		await validar(nuevaSerieA, nuevoNumeroA, a.periodoFactura, a.facturaId);
		await validar(nuevaSerieB, nuevoNumeroB, b.periodoFactura, b.facturaId);

		const ahora = new Date();
		await tx
			.update(loteCapturaFilas)
			.set({
				serie: nuevaSerieA || null,
				numero: nuevoNumeroA || null,
				actualizadoEn: ahora
			})
			.where(eq(loteCapturaFilas.id, filaA));
		await tx
			.update(loteCapturaFilas)
			.set({
				serie: nuevaSerieB || null,
				numero: nuevoNumeroB || null,
				actualizadoEn: ahora
			})
			.where(eq(loteCapturaFilas.id, filaB));

		// La factura también se mueve con la fila: antes quedaban desalineadas.
		if (a.facturaId !== null) {
			await tx
				.update(facturas)
				.set({
					serie: nuevaSerieA || null,
					numero: nuevoNumeroA || null,
					actualizadoEn: ahora
				})
				.where(eq(facturas.id, a.facturaId));
		}
		if (b.facturaId !== null) {
			await tx
				.update(facturas)
				.set({
					serie: nuevaSerieB || null,
					numero: nuevoNumeroB || null,
					actualizadoEn: ahora
				})
				.where(eq(facturas.id, b.facturaId));
		}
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
			documentoId: loteCapturaFilas.documentoId,
			periodoFactura: facturas.periodo
		})
		.from(loteCapturaFilas)
		.leftJoin(facturas, eq(facturas.id, loteCapturaFilas.facturaId))
		.where(and(eq(loteCapturaFilas.id, filaId), eq(loteCapturaFilas.loteId, loteId)))
		.limit(1);
	return fila ?? null;
}

export type ResultadoResolucionManual =
	| { ok: true }
	| { error: 'FILA' | 'SIN_FACTURA' }
	| { error: 'DUPLICADO'; conflicto: ConflictoComprobante };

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
	const serie = normalizarSerieComprobante(datos.serie);
	const numero = normalizarNumeroComprobante(datos.numero);

	return db.transaction(async (tx) => {
		const [fila] = await tx
			.select({
				id: loteCapturaFilas.id,
				facturaId: loteCapturaFilas.facturaId,
				esNotaCredito: loteCapturaFilas.esNotaCredito,
				periodoFactura: facturas.periodo
			})
			.from(loteCapturaFilas)
			.leftJoin(facturas, eq(facturas.id, loteCapturaFilas.facturaId))
			.where(and(eq(loteCapturaFilas.id, filaId), eq(loteCapturaFilas.loteId, loteId)))
			.limit(1);

		if (!fila) return { error: 'FILA' as const };
		if (fila.facturaId === null || fila.esNotaCredito || !fila.periodoFactura) {
			return { error: 'SIN_FACTURA' as const };
		}

		// El comprobante no puede repetirse en la ventana de 3 períodos: ni en
		// otra factura ni en otra fila de lote (de este u otro lote/emisión).
		await bloquearComprobante(tx, serie, numero);
		const conflicto = await buscarConflictoComprobante(
			{
				serie,
				numero,
				periodo: fila.periodoFactura,
				excluirFacturaIds: [fila.facturaId],
				excluirFilaIds: [filaId]
			},
			tx
		);
		if (conflicto) return { error: 'DUPLICADO' as const, conflicto };

		await tx
			.update(loteCapturaFilas)
			.set({
				serie,
				numero,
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
				serie,
				numero,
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

export interface CapturaBandeja {
	id: number;
	estado: string;
	total: number;
	ok: number;
	revisar: number;
	/** Filas sin numeración o sin PDF descargado. */
	pendientes: number;
	error: string | null;
	actualizadoEn: Date | null;
}

export interface EnvioBandeja {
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
	finalizadoEn: Date | null;
}

export interface LoteBandeja {
	emisionId: number;
	cantidad: number;
	via: string;
	creadoEn: Date;
	captura: CapturaBandeja | null;
	envio: EnvioBandeja | null;
	/** Errores o pendientes que hay que resolver. */
	errores: number;
	/** true si todavía no arrancó la captura y se puede unir con otros lotes. */
	unible: boolean;
	estado: EstadoBandeja;
}

export interface BandejaCaptura {
	lotes: LoteBandeja[];
	conteos: Record<EstadoBandeja | 'TODOS', number>;
}

/**
 * Listado de la bandeja: todas las emisiones con su último lote de captura y
 * de envío. El estado se deriva con la regla estricta de cierre.
 */
export async function listarBandejaCaptura(
	opciones: { incluirCerrados?: boolean } = {}
): Promise<BandejaCaptura> {
	const resultado = await db.execute(sql`
		with ultimo_lote as (
			select distinct on (emision_id)
				id, emision_id, estado, total, ok, revisar, error, actualizado_en
			from lotes_captura
			order by emision_id, id desc
		),
		pendientes_captura as (
			select lote_id, count(*)::int as pendientes
			from lote_captura_filas
			where match_tipo = 'REVISAR' or estado_descarga <> 'DESCARGADO'
			group by lote_id
		),
		ultimo_envio as (
			select distinct on (emision_id) id, emision_id, estado, finalizado_en
			from lotes_envio_facturacion
			order by emision_id, id desc
		),
		conteos_envio as (
			select lote_envio_id,
				count(*)::int as total,
				count(*) filter (where estado = 'ENVIADO')::int as enviados,
				count(*) filter (where estado = 'FALLIDO')::int as fallidos,
				count(*) filter (where estado = 'INCIERTO')::int as inciertos,
				count(*) filter (where estado in ('PENDIENTE', 'CONFECCIONANDO', 'ENVIANDO'))::int as pendientes,
				count(*) filter (where estado = 'SIN_MAIL')::int as sin_mail,
				count(*) filter (where estado = 'INCOMPLETO')::int as incompletos,
				count(*) filter (where estado = 'OMITIDO')::int as omitidos
			from envios_facturacion
			group by lote_envio_id
		)
		select
			e.id as emision_id,
			e.cantidad,
			e.via,
			e.creado_en,
			l.id as lote_id,
			l.estado as captura_estado,
			coalesce(l.total, 0) as captura_total,
			coalesce(l.ok, 0) as captura_ok,
			coalesce(l.revisar, 0) as captura_revisar,
			l.error as captura_error,
			l.actualizado_en as captura_actualizado,
			coalesce(p.pendientes, 0) as captura_pendientes,
			en.id as envio_id,
			en.estado as envio_estado,
			en.finalizado_en as envio_finalizado,
			coalesce(c.total, 0) as envio_total,
			coalesce(c.enviados, 0) as envio_enviados,
			coalesce(c.fallidos, 0) as envio_fallidos,
			coalesce(c.inciertos, 0) as envio_inciertos,
			coalesce(c.pendientes, 0) as envio_pendientes,
			coalesce(c.sin_mail, 0) as envio_sin_mail,
			coalesce(c.incompletos, 0) as envio_incompletos,
			coalesce(c.omitidos, 0) as envio_omitidos,
			(
				not exists (
					select 1
					from lotes_captura lc
					where lc.emision_id = e.id
						and (
							lc.estado <> 'ESPERA'
							or exists (
								select 1 from lote_captura_filas f where f.lote_id = lc.id
							)
						)
				)
				and not exists (
					select 1 from lotes_envio_facturacion le where le.emision_id = e.id
				)
			) as unible
		from emisiones e
		left join ultimo_lote l on l.emision_id = e.id
		left join pendientes_captura p on p.lote_id = l.id
		left join ultimo_envio en on en.emision_id = e.id
		left join conteos_envio c on c.lote_envio_id = en.id
		order by e.id desc
	`);

	const lotes: LoteBandeja[] = [];
	const conteos: Record<EstadoBandeja | 'TODOS', number> = {
		TODOS: 0,
		PENDIENTE: 0,
		EN_PROCESO: 0,
		ERROR_CAPTURA: 0,
		A_RESOLVER: 0,
		LISTO_PARA_ENVIAR: 0,
		ENVIO_EN_CURSO: 0,
		CERRADO: 0
	};

	for (const crudo of resultado.rows as Record<string, unknown>[]) {
		const captura =
			crudo.lote_id === null || crudo.lote_id === undefined
				? null
				: {
						id: Number(crudo.lote_id),
						estado: String(crudo.captura_estado ?? 'ESPERA'),
						total: Number(crudo.captura_total ?? 0),
						ok: Number(crudo.captura_ok ?? 0),
						revisar: Number(crudo.captura_revisar ?? 0),
						pendientes: Number(crudo.captura_pendientes ?? 0),
						error: (crudo.captura_error as string | null) ?? null,
						actualizadoEn: (crudo.captura_actualizado as Date | null) ?? null
					};
		const envio =
			crudo.envio_id === null || crudo.envio_id === undefined
				? null
				: {
						id: Number(crudo.envio_id),
						estado: String(crudo.envio_estado ?? 'BORRADOR'),
						total: Number(crudo.envio_total ?? 0),
						enviados: Number(crudo.envio_enviados ?? 0),
						fallidos: Number(crudo.envio_fallidos ?? 0),
						inciertos: Number(crudo.envio_inciertos ?? 0),
						pendientes: Number(crudo.envio_pendientes ?? 0),
						sinMail: Number(crudo.envio_sin_mail ?? 0),
						incompletos: Number(crudo.envio_incompletos ?? 0),
						omitidos: Number(crudo.envio_omitidos ?? 0),
						finalizadoEn: (crudo.envio_finalizado as Date | null) ?? null
					};

		const datos = {
			captura: captura ? { estado: captura.estado } : null,
			capturaPendientes: captura?.pendientes ?? 0,
			envio
		};
		const estado = estadoBandeja(datos);
		if (estado === 'CERRADO') {
			if (!opciones.incluirCerrados) continue;
			const cerradoEn =
				envio?.finalizadoEn ?? captura?.actualizadoEn ?? (crudo.creado_en as Date | string);
			if (!cerradoDentroDeVentana(cerradoEn)) continue;
		}
		lotes.push({
			emisionId: Number(crudo.emision_id),
			cantidad: Number(crudo.cantidad ?? 0),
			via: String(crudo.via ?? 'MULTIFACTURACION'),
			creadoEn: crudo.creado_en as Date,
			captura,
			envio,
			errores: erroresBandeja(datos),
			unible: Boolean(crudo.unible),
			estado
		});
		conteos[estado] += 1;
		conteos.TODOS += 1;
	}

	return { lotes, conteos };
}
