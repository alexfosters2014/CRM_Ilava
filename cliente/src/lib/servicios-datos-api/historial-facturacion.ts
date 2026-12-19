/**
 * Capa: ServiciosDatosAPI (historial de facturación)
 *
 * Consulta las facturas emitidas del último período facturado (o del período
 * indicado) y el detalle de solo lectura de una factura con sus envíos por mail.
 */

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

export interface HistorialFacturacion {
	/** Período consultado (`YYYY-MM`), o el último facturado si no se indicó. */
	periodo: string | null;
	/** Períodos con facturas emitidas, del más reciente al más viejo. */
	periodos: string[];
	facturas: FacturaHistorial[];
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

/** Lista las facturas emitidas del período indicado (o del último facturado). */
export async function listarHistorialFacturacion(
	periodo?: string | null
): Promise<HistorialFacturacion> {
	const query = periodo ? `?periodo=${encodeURIComponent(periodo)}` : '';
	const res = await fetch(`/api/historial-facturacion${query}`);
	if (!res.ok) {
		const datos = await res.json().catch(() => ({}));
		throw new Error(datos?.error ?? 'No se pudo cargar el historial de facturación');
	}
	return res.json();
}

/** Detalle de solo lectura de una factura emitida con sus envíos por mail. */
export async function obtenerDetalleFacturaHistorial(
	id: number
): Promise<DetalleFacturaHistorial> {
	const res = await fetch(`/api/historial-facturacion/${id}`);
	if (!res.ok) {
		const datos = await res.json().catch(() => ({}));
		throw new Error(datos?.error ?? 'No se pudo cargar el detalle de la factura');
	}
	return res.json();
}
