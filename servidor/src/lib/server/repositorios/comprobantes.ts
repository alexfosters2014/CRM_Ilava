import { and, desc, eq, inArray, isNotNull, isNull, notInArray, sql } from 'drizzle-orm';
import { db, facturas, loteCapturaFilas } from '../base-datos/index.ts';
import {
	claveComprobante,
	normalizarNumeroComprobante,
	normalizarSerieComprobante,
	ventanaPeriodos,
	type ConflictoComprobante
} from '../servicios/captura/comprobantes.ts';

/**
 * Repositorio: control de comprobantes duplicados.
 *
 * La ventana de control es el período de la factura y los dos meses
 * anteriores. Se miran las facturas no eliminadas y las filas de otros lotes
 * (capturas en curso que todavía no volcaron la numeración a `facturas`).
 */

type ConsultaDb = typeof db;
type TransaccionDb = Parameters<Parameters<ConsultaDb['transaction']>[0]>[0];
type Ejecutor = ConsultaDb | TransaccionDb;

export interface DatosConflictoComprobante {
	serie: string;
	numero: string;
	periodo: string;
	/** Facturas a excluir (la misma factura que se está numerando). */
	excluirFacturaIds?: number[];
	/** Filas del lote a excluir (la misma fila que se está resolviendo). */
	excluirFilaIds?: number[];
}

export class ErrorComprobanteDuplicado extends Error {
	readonly conflicto: ConflictoComprobante;

	constructor(mensaje: string, conflicto: ConflictoComprobante) {
		super(mensaje);
		this.name = 'ErrorComprobanteDuplicado';
		this.conflicto = conflicto;
	}
}

/** Bloquea por comprobante dentro de una transacción (evita carreras). */
export async function bloquearComprobante(
	ejecutor: Ejecutor,
	serie: string,
	numero: string
): Promise<void> {
	const clave = claveComprobante(serie, numero);
	if (!clave) return;
	const consultas = ejecutor as unknown as ConsultaDb;
	await consultas.execute(
		sql`select pg_advisory_xact_lock(hashtext(${`comprobante:${clave}`})::bigint)`
	);
}

/** Bloquea varios comprobantes en orden determinista para evitar deadlocks. */
export async function bloquearComprobantes(
	ejecutor: Ejecutor,
	comprobantes: { serie: string | null | undefined; numero: string | null | undefined }[]
): Promise<void> {
	const claves = [
		...new Set(
			comprobantes
				.map((item) => claveComprobante(item.serie, item.numero))
				.filter((clave) => clave !== '')
		)
	].sort();
	for (const clave of claves) {
		const [serie, numero] = clave.split('\u0000');
		await bloquearComprobante(ejecutor, serie, numero);
	}
}

/**
 * Busca si el comprobante ya está asignado a otra factura (o fila de lote) en
 * la ventana de 3 períodos. Devuelve el primer conflicto o `null`.
 */
export async function buscarConflictoComprobante(
	datos: DatosConflictoComprobante,
	ejecutor: Ejecutor = db
): Promise<ConflictoComprobante | null> {
	const serie = normalizarSerieComprobante(datos.serie);
	const numero = normalizarNumeroComprobante(datos.numero);
	const periodos = ventanaPeriodos(datos.periodo);
	if (!serie || !numero || periodos.length === 0) return null;
	const consultas = ejecutor as unknown as ConsultaDb;
	const excluirFacturas = (datos.excluirFacturaIds ?? []).filter(
		(id): id is number => Number.isInteger(id)
	);
	const excluirFilas = (datos.excluirFilaIds ?? []).filter(
		(id): id is number => Number.isInteger(id)
	);

	const condicionesFacturas = [
		isNull(facturas.eliminadoEn),
		inArray(facturas.periodo, periodos),
		isNotNull(facturas.serie),
		isNotNull(facturas.numero),
		sql`upper(trim(${facturas.serie})) = ${serie}`,
		sql`trim(${facturas.numero}) = ${numero}`
	];
	if (excluirFacturas.length > 0) {
		condicionesFacturas.push(notInArray(facturas.id, excluirFacturas));
	}

	const [factura] = await consultas
		.select({
			facturaId: facturas.id,
			contacto: facturas.contactoFacturacion,
			periodo: facturas.periodo,
			estado: facturas.estado
		})
		.from(facturas)
		.where(and(...condicionesFacturas))
		.orderBy(desc(facturas.periodo), desc(facturas.id))
		.limit(1);

	if (factura) {
		return {
			serie,
			numero,
			facturaId: factura.facturaId,
			contacto: factura.contacto,
			periodo: factura.periodo,
			estado: factura.estado,
			origen: 'FACTURA'
		};
	}

	const condicionesLote = [
		isNull(facturas.eliminadoEn),
		inArray(facturas.periodo, periodos),
		isNotNull(loteCapturaFilas.facturaId),
		isNotNull(loteCapturaFilas.serie),
		isNotNull(loteCapturaFilas.numero),
		eq(loteCapturaFilas.esNotaCredito, false),
		sql`upper(trim(${loteCapturaFilas.serie})) = ${serie}`,
		sql`trim(${loteCapturaFilas.numero}) = ${numero}`
	];
	if (excluirFacturas.length > 0) {
		condicionesLote.push(notInArray(loteCapturaFilas.facturaId, excluirFacturas));
	}
	if (excluirFilas.length > 0) {
		condicionesLote.push(notInArray(loteCapturaFilas.id, excluirFilas));
	}

	const [fila] = await consultas
		.select({
			facturaId: loteCapturaFilas.facturaId,
			contacto: facturas.contactoFacturacion,
			periodo: facturas.periodo,
			estado: facturas.estado,
			loteId: loteCapturaFilas.loteId
		})
		.from(loteCapturaFilas)
		.innerJoin(facturas, eq(facturas.id, loteCapturaFilas.facturaId))
		.where(and(...condicionesLote))
		.orderBy(desc(facturas.periodo), desc(loteCapturaFilas.id))
		.limit(1);

	if (fila) {
		return {
			serie,
			numero,
			facturaId: fila.facturaId,
			contacto: fila.contacto,
			periodo: fila.periodo,
			estado: fila.estado,
			origen: 'LOTE',
			loteId: fila.loteId
		};
	}

	return null;
}

/**
 * Mapa de comprobantes ocupados en los períodos dados (facturas no eliminadas
 * + filas de lotes), excluyendo las facturas indicadas (la emisión actual).
 * Se usa para validar el matcheo automático de un lote de una sola pasada.
 */
export async function comprobantesOcupados(
	periodos: string[],
	excluirFacturaIds: number[] = []
): Promise<Map<string, ConflictoComprobante>> {
	const mapa = new Map<string, ConflictoComprobante>();
	if (periodos.length === 0) return mapa;

	const condicionesFacturas = [
		isNull(facturas.eliminadoEn),
		inArray(facturas.periodo, periodos),
		isNotNull(facturas.serie),
		isNotNull(facturas.numero)
	];
	if (excluirFacturaIds.length > 0) {
		condicionesFacturas.push(notInArray(facturas.id, excluirFacturaIds));
	}

	const filasFacturas = await db
		.select({
			facturaId: facturas.id,
			contacto: facturas.contactoFacturacion,
			periodo: facturas.periodo,
			estado: facturas.estado,
			serie: facturas.serie,
			numero: facturas.numero
		})
		.from(facturas)
		.where(and(...condicionesFacturas))
		.orderBy(desc(facturas.periodo), desc(facturas.id));

	for (const fila of filasFacturas) {
		const clave = claveComprobante(fila.serie, fila.numero);
		if (!clave || mapa.has(clave)) continue;
		mapa.set(clave, {
			serie: normalizarSerieComprobante(fila.serie),
			numero: normalizarNumeroComprobante(fila.numero),
			facturaId: fila.facturaId,
			contacto: fila.contacto,
			periodo: fila.periodo,
			estado: fila.estado,
			origen: 'FACTURA'
		});
	}

	const condicionesLote = [
		isNull(facturas.eliminadoEn),
		inArray(facturas.periodo, periodos),
		isNotNull(loteCapturaFilas.facturaId),
		isNotNull(loteCapturaFilas.serie),
		isNotNull(loteCapturaFilas.numero),
		eq(loteCapturaFilas.esNotaCredito, false)
	];
	if (excluirFacturaIds.length > 0) {
		condicionesLote.push(notInArray(loteCapturaFilas.facturaId, excluirFacturaIds));
	}

	const filasLote = await db
		.select({
			facturaId: loteCapturaFilas.facturaId,
			contacto: facturas.contactoFacturacion,
			periodo: facturas.periodo,
			estado: facturas.estado,
			serie: loteCapturaFilas.serie,
			numero: loteCapturaFilas.numero,
			loteId: loteCapturaFilas.loteId
		})
		.from(loteCapturaFilas)
		.innerJoin(facturas, eq(facturas.id, loteCapturaFilas.facturaId))
		.where(and(...condicionesLote))
		.orderBy(desc(facturas.periodo), desc(loteCapturaFilas.id));

	for (const fila of filasLote) {
		const clave = claveComprobante(fila.serie, fila.numero);
		if (!clave || mapa.has(clave)) continue;
		mapa.set(clave, {
			serie: normalizarSerieComprobante(fila.serie),
			numero: normalizarNumeroComprobante(fila.numero),
			facturaId: fila.facturaId,
			contacto: fila.contacto,
			periodo: fila.periodo,
			estado: fila.estado,
			origen: 'LOTE',
			loteId: fila.loteId
		});
	}

	return mapa;
}
