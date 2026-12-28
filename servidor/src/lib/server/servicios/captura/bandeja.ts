/**
 * Capa: Servicios — estado de un lote en la bandeja de emisiones.
 *
 * Regla de cierre estricta: el lote está CERRADO solo cuando la captura
 * terminó sin filas pendientes (numeración + PDF) y todos los envíos salieron
 * como ENVIADO. Cualquier error o pendiente lo deja abierto para continuar.
 *
 * Lógica pura, sin base de datos, para poder testearla.
 */

export type EstadoBandeja =
	| 'PENDIENTE'
	| 'EN_PROCESO'
	| 'ERROR_CAPTURA'
	| 'A_RESOLVER'
	| 'LISTO_PARA_ENVIAR'
	| 'ENVIO_EN_CURSO'
	| 'CERRADO';

export interface DatosEstadoBandeja {
	captura: { estado: string } | null;
	/** Filas de captura sin numeración o sin PDF descargado. */
	capturaPendientes: number;
	envio: {
		estado: string;
		total: number;
		enviados: number;
		fallidos: number;
		inciertos: number;
		pendientes: number;
		sinMail: number;
		incompletos: number;
		omitidos: number;
	} | null;
}

const CAPTURA_CORRIENDO = new Set([
	'EN_PROCESO',
	'MATCHED',
	'DESCARGANDO',
	'ARCHIVANDO'
]);

export function estadoBandeja(datos: DatosEstadoBandeja): EstadoBandeja {
	const captura = datos.captura;
	if (!captura || captura.estado === 'ESPERA') return 'PENDIENTE';
	if (captura.estado === 'ERROR') return 'ERROR_CAPTURA';
	if (CAPTURA_CORRIENDO.has(captura.estado)) return 'EN_PROCESO';
	if (captura.estado !== 'CERRADO') return 'EN_PROCESO';

	const envio = datos.envio;
	const fallidos = (envio?.fallidos ?? 0) + (envio?.inciertos ?? 0);
	const bloqueados = (envio?.sinMail ?? 0) + (envio?.incompletos ?? 0);
	const pendientes = envio?.pendientes ?? 0;

	if (envio?.estado === 'ENVIANDO') return 'ENVIO_EN_CURSO';

	if (datos.capturaPendientes > 0 || fallidos > 0 || bloqueados > 0) {
		return 'A_RESOLVER';
	}

	if (envio && envio.estado === 'CERRADO') {
		if (pendientes === 0 && envio.enviados + envio.omitidos === envio.total) {
			return 'CERRADO';
		}
		return 'A_RESOLVER';
	}

	return 'LISTO_PARA_ENVIAR';
}

/** ¿El lote se puede ver en modo solo lectura? */
export function estaCerrado(estado: EstadoBandeja): boolean {
	return estado === 'CERRADO';
}

/** Ventana de meses para mostrar lotes cerrados cuando se pide "Ver todos". */
export const MESES_CERRADOS_BANDEJA = 3;

/** ¿La fecha de cierre cae dentro de la ventana visible de la bandeja? */
export function cerradoDentroDeVentana(
	cerradoEn: Date | string | null | undefined,
	ahora: Date = new Date(),
	meses: number = MESES_CERRADOS_BANDEJA
): boolean {
	if (!cerradoEn) return false;
	const fecha = cerradoEn instanceof Date ? cerradoEn : new Date(cerradoEn);
	if (Number.isNaN(fecha.getTime())) return false;
	const limite = new Date(ahora);
	limite.setMonth(limite.getMonth() - meses);
	return fecha >= limite;
}

/** Errores o pendientes que el usuario tiene que resolver. */
export function erroresBandeja(datos: DatosEstadoBandeja): number {
	const envio = datos.envio;
	return (
		datos.capturaPendientes +
		(envio?.fallidos ?? 0) +
		(envio?.inciertos ?? 0) +
		(envio?.sinMail ?? 0) +
		(envio?.incompletos ?? 0)
	);
}

/**
 * ¿La fila del lote todavía necesita su PDF archivado?
 *
 * Cuenta la factura propia o la factura anulada por una nota de crédito. Las
 * filas sin ninguna de las dos (notas sueltas) no exigen documento.
 */
export function faltaPdf(fila: {
	facturaId: number | null;
	facturaAnuladaId?: number | null;
	documentoId: number | null;
}): boolean {
	const tieneFactura = fila.facturaId !== null || (fila.facturaAnuladaId ?? null) !== null;
	return tieneFactura && fila.documentoId === null;
}

/** Comprobantes del lote que todavía no tienen su PDF en Drive. */
export function contarFaltantesPdf(
	filas: { facturaId: number | null; facturaAnuladaId?: number | null; documentoId: number | null }[]
): number {
	return filas.filter((fila) => faltaPdf(fila)).length;
}
