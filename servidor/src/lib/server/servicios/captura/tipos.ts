/** Fila del resumen por factura de una emisión (lo que devuelve el repo). */
export interface FacturaEmisionResumen {
	facturaId: number;
	contacto: string;
	moneda: string;
	tipoComprobante: string | null;
	serie: string | null;
	numero: string | null;
	estado: string;
	llevaAdjuntos: boolean;
	fecha: string | null;
	items: number;
	neto: number;
}
