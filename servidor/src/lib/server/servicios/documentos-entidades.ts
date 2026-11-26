import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../base-datos/conexion.ts';
import { comprobantesCobranza } from '../base-datos/esquemas/cobranzas.ts';
import { facturas } from '../base-datos/esquemas/facturas.ts';
import type {
	EntidadDocumento,
	ModuloDocumento
} from '../base-datos/esquemas/documentos.ts';

/**
 * Capa: Servicios — existencia de la entidad dueña del documento.
 *
 * La relación de `documentos` es polimórfica, así que la integridad referencial
 * se valida acá antes de subir. Los módulos que todavía no existen (órdenes de
 * compra, reportes) devuelven `false` hasta que se implementen.
 */
export async function existeEntidadDocumento(
	modulo: ModuloDocumento,
	entidadTipo: EntidadDocumento,
	entidadId: number
): Promise<boolean> {
	if (modulo === 'FACTURACION' && entidadTipo === 'FACTURA') {
		const [fila] = await db
			.select({ id: facturas.id })
			.from(facturas)
			.where(and(eq(facturas.id, entidadId), isNull(facturas.eliminadoEn)))
			.limit(1);
		return Boolean(fila);
	}

	if (modulo === 'COBRANZA' && entidadTipo === 'COMPROBANTE') {
		const [fila] = await db
			.select({ id: comprobantesCobranza.id })
			.from(comprobantesCobranza)
			.where(
				and(eq(comprobantesCobranza.id, entidadId), isNull(comprobantesCobranza.eliminadoEn))
			)
			.limit(1);
		return Boolean(fila);
	}

	return false;
}
