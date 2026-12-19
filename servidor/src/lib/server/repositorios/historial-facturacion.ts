import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db, facturaLineas, facturas } from '../base-datos/index.ts';

/**
 * Repositorio: historial de facturación.
 *
 * Lista las facturas ya emitidas de un período (mes) para consulta: fecha,
 * servicio/cliente, serie, número, neto sin IVA y comentario general.
 * El neto se calcula como suma de las líneas (cantidad × importe unitario),
 * igual que en la captura de emisión.
 */

/** Estados que cuentan como facturación emitida. */
const ESTADOS_HISTORIAL = ['EMITIDA', 'COBRADO'] as const;

export interface FacturaHistorial {
	id: number;
	fecha: string | null;
	periodo: string;
	contactoFacturacion: string;
	nombreFantasia: string | null;
	numeracion: string | null;
	serie: string | null;
	numero: string | null;
	moneda: string;
	comentarioGeneral: string | null;
	estado: string;
	/** Monto total sin IVA: suma de cantidad × importe unitario de las líneas. */
	neto: number;
}

export interface HistorialFacturacion {
	/** Período consultado (`YYYY-MM`), o el último facturado si no se indicó. */
	periodo: string | null;
	/** Períodos con facturas emitidas, del más reciente al más viejo. */
	periodos: string[];
	facturas: FacturaHistorial[];
}

/** Períodos (`YYYY-MM`) con al menos una factura emitida, más reciente primero. */
export async function listarPeriodosFacturados(): Promise<string[]> {
	const filas = await db
		.selectDistinct({ periodo: facturas.periodo })
		.from(facturas)
		.where(
			and(inArray(facturas.estado, [...ESTADOS_HISTORIAL]), isNull(facturas.eliminadoEn))
		)
		.orderBy(desc(facturas.periodo));

	return filas.map((fila) => fila.periodo);
}

/**
 * Facturas emitidas del período pedido (o del último período facturado),
 * ordenadas de forma ascendente por fecha.
 */
export async function listarHistorialFacturacion(
	periodoPedido?: string | null
): Promise<HistorialFacturacion> {
	const periodos = await listarPeriodosFacturados();
	const periodo = periodoPedido?.trim() || periodos[0] || null;

	if (!periodo) {
		return { periodo: null, periodos, facturas: [] };
	}

	const filas = await db
		.select({
			id: facturas.id,
			fecha: facturas.fecha,
			periodo: facturas.periodo,
			contactoFacturacion: facturas.contactoFacturacion,
			nombreFantasia: facturas.nombreFantasia,
			numeracion: facturas.numeracion,
			serie: facturas.serie,
			numero: facturas.numero,
			moneda: facturas.moneda,
			comentarioGeneral: facturas.comentarioGeneral,
			estado: facturas.estado,
			neto: sql<number>`coalesce((select sum(${facturaLineas.cantidad} * ${facturaLineas.importeUnitario}) from ${facturaLineas} where ${facturaLineas.facturaId} = ${facturas.id}), 0)`.mapWith(
				Number
			)
		})
		.from(facturas)
		.where(
			and(
				eq(facturas.periodo, periodo),
				inArray(facturas.estado, [...ESTADOS_HISTORIAL]),
				isNull(facturas.eliminadoEn)
			)
		)
		.orderBy(
			sql`${facturas.fecha} asc nulls last`,
			asc(facturas.serie),
			asc(facturas.numero),
			asc(facturas.id)
		);

	return { periodo, periodos, facturas: filas };
}
