import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
	db,
	enviosFacturacion,
	enviosFacturacionComprobantes,
	facturaLineas,
	facturas
} from '../base-datos/index.ts';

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
	/** Decisión de envío por mail de esta factura. */
	envioFactura: 'SIEMPRE' | 'NUNCA';
	/** true si existe al menos un envío exitoso que incluyó esta factura. */
	enviadaPorMail: boolean;
	/** Monto total sin IVA: suma de cantidad × importe unitario de las líneas. */
	neto: number;
}

export interface LineaHistorial {
	id: number;
	codigo: string;
	descripcion: string;
	detalle: string | null;
	comentario: string | null;
	cantidad: string;
	importeUnitario: string;
}

export interface EnvioHistorial {
	id: number;
	loteEnvioId: number;
	estado: string;
	destinatarios: string[];
	enviadoEn: string | null;
	creadoEn: string;
	error: string | null;
	/** false si el comprobante quedó fuera de ese envío. */
	incluida: boolean;
	motivoOmision: string | null;
}

export interface DetalleFacturaHistorial {
	factura: {
		id: number;
		fecha: string | null;
		periodo: string;
		contactoFacturacion: string;
		nombreFantasia: string | null;
		numeracion: string | null;
		tipoNumeracion: string;
		serie: string | null;
		numero: string | null;
		moneda: string;
		estado: string;
		tipoComprobante: string | null;
		tipoPrecio: string | null;
		idCliente: number | null;
		comentarioGeneral: string | null;
		idCompra: string | null;
		detalleAuxiliar: string | null;
		uteVencimiento: string | null;
		informacionAdicional: string | null;
		envioFactura: 'SIEMPRE' | 'NUNCA';
		neto: number;
	};
	lineas: LineaHistorial[];
	envios: EnvioHistorial[];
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
			envioFactura: facturas.envioFactura,
			enviadaPorMail: sql<boolean>`exists (
				select 1
				from ${enviosFacturacionComprobantes} c
				inner join ${enviosFacturacion} e on e.id = c.envio_id
				where c.factura_id = ${facturas.id}
					and c.incluida = true
					and e.estado = 'ENVIADO'
			)`.mapWith(Boolean),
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

/**
 * Detalle de solo lectura de una factura emitida: cabecera, líneas y todos sus
 * envíos por mail (destinatarios, fecha/hora y resultado).
 */
export async function obtenerDetalleFactura(
	id: number
): Promise<DetalleFacturaHistorial | null> {
	const [factura] = await db
		.select({
			id: facturas.id,
			fecha: facturas.fecha,
			periodo: facturas.periodo,
			contactoFacturacion: facturas.contactoFacturacion,
			nombreFantasia: facturas.nombreFantasia,
			numeracion: facturas.numeracion,
			tipoNumeracion: facturas.tipoNumeracion,
			serie: facturas.serie,
			numero: facturas.numero,
			moneda: facturas.moneda,
			estado: facturas.estado,
			tipoComprobante: facturas.tipoComprobante,
			tipoPrecio: facturas.tipoPrecio,
			idCliente: facturas.idCliente,
			comentarioGeneral: facturas.comentarioGeneral,
			idCompra: facturas.idCompra,
			detalleAuxiliar: facturas.detalleAuxiliar,
			uteVencimiento: facturas.uteVencimiento,
			informacionAdicional: facturas.informacionAdicional,
			envioFactura: facturas.envioFactura,
			neto: sql<number>`coalesce((select sum(${facturaLineas.cantidad} * ${facturaLineas.importeUnitario}) from ${facturaLineas} where ${facturaLineas.facturaId} = ${facturas.id}), 0)`.mapWith(
				Number
			)
		})
		.from(facturas)
		.where(
			and(
				eq(facturas.id, id),
				inArray(facturas.estado, [...ESTADOS_HISTORIAL]),
				isNull(facturas.eliminadoEn)
			)
		)
		.limit(1);

	if (!factura) return null;

	const [lineas, envios] = await Promise.all([
		db
			.select({
				id: facturaLineas.id,
				codigo: facturaLineas.codigo,
				descripcion: facturaLineas.descripcion,
				detalle: facturaLineas.detalle,
				comentario: facturaLineas.comentario,
				cantidad: facturaLineas.cantidad,
				importeUnitario: facturaLineas.importeUnitario
			})
			.from(facturaLineas)
			.where(eq(facturaLineas.facturaId, id))
			.orderBy(asc(facturaLineas.id)),
		db
			.select({
				id: enviosFacturacion.id,
				loteEnvioId: enviosFacturacion.loteEnvioId,
				estado: enviosFacturacion.estado,
				destinatarios: enviosFacturacion.destinatarios,
				enviadoEn: enviosFacturacion.enviadoEn,
				creadoEn: enviosFacturacion.creadoEn,
				error: enviosFacturacion.error,
				incluida: enviosFacturacionComprobantes.incluida,
				motivoOmision: enviosFacturacionComprobantes.motivoOmision
			})
			.from(enviosFacturacionComprobantes)
			.innerJoin(enviosFacturacion, eq(enviosFacturacionComprobantes.envioId, enviosFacturacion.id))
			.where(eq(enviosFacturacionComprobantes.facturaId, id))
			.orderBy(desc(enviosFacturacion.creadoEn), desc(enviosFacturacion.id))
	]);

	return {
		factura,
		lineas,
		envios: envios.map((envio) => ({
			id: envio.id,
			loteEnvioId: envio.loteEnvioId,
			estado: envio.estado,
			destinatarios: envio.destinatarios ?? [],
			enviadoEn: envio.enviadoEn ? envio.enviadoEn.toISOString() : null,
			creadoEn: envio.creadoEn.toISOString(),
			error: envio.error,
			incluida: envio.incluida,
			motivoOmision: envio.motivoOmision
		}))
	};
}
