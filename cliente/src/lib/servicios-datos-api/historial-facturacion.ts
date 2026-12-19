/**
 * Capa: ServiciosDatosAPI (historial de facturación)
 *
 * Consulta las facturas emitidas del último período facturado (o del período
 * indicado) para la pantalla Historial de facturación.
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
