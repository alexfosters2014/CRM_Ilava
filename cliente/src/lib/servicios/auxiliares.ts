/**
 * Capa: Servicios — campos auxiliares de EFactura.
 *
 * `ID Compra`, `UTE vencimiento`, `Detalle` e `Información Adicional` son del
 * documento (plantilla o factura), no de la línea. El marcador del icono de
 * edición se muestra si al menos uno tiene datos.
 */

export interface CamposAuxiliaresDocumento {
	idCompra: string | null;
	detalleAuxiliar: string | null;
	uteVencimiento: string | null;
	informacionAdicional: string | null;
}

export function tieneCamposAuxiliares(documento: CamposAuxiliaresDocumento): boolean {
	return Boolean(
		documento.idCompra?.trim() ||
			documento.detalleAuxiliar?.trim() ||
			documento.uteVencimiento?.trim() ||
			documento.informacionAdicional?.trim()
	);
}
