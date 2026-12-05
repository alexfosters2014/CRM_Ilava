import { and, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../base-datos/conexion.ts';
import { documentos, facturas } from '../base-datos/index.ts';

/**
 * Capa: Servicios — obligatoriedad de adjuntos por factura.
 *
 * Una factura nacida de una plantilla con `llevaAdjuntos` debe tener al menos
 * un documento MANUAL activo y marcado para enviar por correo. El PDF que
 * archiva la captura es CAPTURA y no satisface por sí solo el requisito: el
 * adjunto obligatorio es el detalle de horas u otro documento del usuario.
 */
export interface FacturaSinAdjunto {
	id: number;
	contacto: string;
}

export async function facturasSinAdjuntoObligatorio(
	ids: number[]
): Promise<FacturaSinAdjunto[]> {
	if (ids.length === 0) return [];

	const obligatorias = await db
		.select({ id: facturas.id, contacto: facturas.contactoFacturacion })
		.from(facturas)
		.where(
			and(
				inArray(facturas.id, ids),
				eq(facturas.llevaAdjuntos, true),
				isNull(facturas.eliminadoEn)
			)
		);
	if (obligatorias.length === 0) return [];

	const conAdjunto = await db
		.select({ entidadId: documentos.entidadId })
		.from(documentos)
		.where(
			and(
				eq(documentos.modulo, 'FACTURACION'),
				eq(documentos.entidadTipo, 'FACTURA'),
				eq(documentos.estado, 'ACTIVO'),
				eq(documentos.enviarPorCorreo, true),
				eq(documentos.origen, 'MANUAL'),
				inArray(
					documentos.entidadId,
					obligatorias.map((factura) => factura.id)
				)
			)
		);

	const conAdjuntoIds = new Set(conAdjunto.map((fila) => fila.entidadId));
	return obligatorias.filter((factura) => !conAdjuntoIds.has(factura.id));
}

/** Mensaje uniforme para la UI y los endpoints. */
export function mensajeAdjuntosObligatorios(faltantes: FacturaSinAdjunto[]): string {
	if (faltantes.length === 0) return '';
	const nombres = faltantes.map((factura) => factura.contacto).join(', ');
	return `Estas facturas llevan adjuntos obligatorios y no tienen un archivo manual marcado para enviar: ${nombres}`;
}
