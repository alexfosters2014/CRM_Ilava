import type { ResultadoMatch } from './matcher.ts';

/**
 * Servicio: control de comprobantes duplicados en la captura de emisión.
 *
 * Regla de negocio: un comprobante (serie + número) no puede repetirse en la
 * ventana del período de la factura y los DOS meses anteriores. La ventana se
 * ancla al `periodo` de la factura, no a la fecha actual.
 */

export type OrigenConflictoComprobante = 'FACTURA' | 'LOTE';

export interface ConflictoComprobante {
	serie: string;
	numero: string;
	/** Factura que ya tiene el comprobante (la fila del lote siempre tiene una). */
	facturaId: number | null;
	contacto: string | null;
	periodo: string | null;
	estado: string | null;
	origen: OrigenConflictoComprobante;
	loteId?: number | null;
}

/** Normaliza la serie como la usa Zureo: sin espacios sobrantes y en mayúsculas. */
export function normalizarSerieComprobante(serie: string | null | undefined): string {
	return (serie ?? '').trim().toUpperCase();
}

export function normalizarNumeroComprobante(numero: string | null | undefined): string {
	return (numero ?? '').trim();
}

/** Clave estable para comparar comprobantes (serie + número normalizados). */
export function claveComprobante(
	serie: string | null | undefined,
	numero: string | null | undefined
): string {
	const serieNormalizada = normalizarSerieComprobante(serie);
	const numeroNormalizado = normalizarNumeroComprobante(numero);
	if (!serieNormalizada || !numeroNormalizado) return '';
	return `${serieNormalizada}\u0000${numeroNormalizado}`;
}

/**
 * Períodos a controlar: el de la factura y los dos meses anteriores.
 * Ej.: 2026-12 → [2026-10, 2026-11, 2026-12]. Orden ascendente.
 */
export function ventanaPeriodos(periodo: string | null | undefined): string[] {
	const coincidencia = /^(\d{4})-(\d{2})$/.exec((periodo ?? '').trim());
	if (!coincidencia) return [];
	const anio = Number(coincidencia[1]);
	const mes = Number(coincidencia[2]);
	if (mes < 1 || mes > 12) return [];
	const resultado: string[] = [];
	for (let atras = 2; atras >= 0; atras -= 1) {
		const total = anio * 12 + (mes - 1) - atras;
		const anioPeriodo = Math.floor(total / 12);
		const mesPeriodo = (total % 12) + 1;
		resultado.push(`${String(anioPeriodo).padStart(4, '0')}-${String(mesPeriodo).padStart(2, '0')}`);
	}
	return resultado;
}

/** Unión de las ventanas de varios períodos (orden ascendente). */
export function ventanaPeriodosDe(periodos: (string | null | undefined)[]): string[] {
	const conjunto = new Set<string>();
	for (const periodo of periodos) {
		for (const item of ventanaPeriodos(periodo)) conjunto.add(item);
	}
	return [...conjunto].sort();
}

/** Mensaje legible del conflicto para la UI y los errores 409. */
export function mensajeConflictoComprobante(
	serie: string,
	numero: string,
	conflicto: ConflictoComprobante
): string {
	const serieNormalizada = normalizarSerieComprobante(serie);
	const numeroNormalizado = normalizarNumeroComprobante(numero);
	const partes: string[] = [];
	if (conflicto.contacto) partes.push(conflicto.contacto);
	if (conflicto.periodo) partes.push(conflicto.periodo);
	if (conflicto.facturaId !== null) partes.push(`factura #${conflicto.facturaId}`);
	if (conflicto.origen === 'LOTE') partes.push('captura en curso');
	return `El comprobante ${serieNormalizada}-${numeroNormalizado} ya está asignado a ${
		partes.join(' · ') || 'otra factura'
	}`;
}

/**
 * Convierte en REVISAR los resultados del matcher cuyo comprobante ya está
 * ocupado en la ventana (mapa de conflictos) o repetido dentro del mismo lote.
 * Conserva serie y número tentativos para que la UI muestre el conflicto.
 * Devuelve la cantidad de resultados marcados.
 */
export function marcarComprobantesDuplicados(
	resultados: ResultadoMatch[],
	ocupados: Map<string, ConflictoComprobante>
): number {
	const vistos = new Map<string, ResultadoMatch>();
	let marcados = 0;

	for (const resultado of resultados) {
		if (resultado.esNotaCredito || resultado.facturaId === null) continue;
		if (resultado.matchTipo === 'REVISAR') continue;
		if (!resultado.serie || !resultado.numero) continue;
		const clave = claveComprobante(resultado.serie, resultado.numero);
		if (!clave) continue;

		const conflicto = ocupados.get(clave);
		if (conflicto) {
			resultado.matchTipo = 'REVISAR';
			resultado.tipoVerificado = false;
			resultado.motivo = mensajeConflictoComprobante(resultado.serie, resultado.numero, conflicto);
			marcados += 1;
			continue;
		}

		const previo = vistos.get(clave);
		if (previo && previo.facturaId !== null && previo.facturaId !== resultado.facturaId) {
			resultado.matchTipo = 'REVISAR';
			resultado.tipoVerificado = false;
			resultado.motivo = `El comprobante ${normalizarSerieComprobante(resultado.serie)}-${normalizarNumeroComprobante(resultado.numero)} ya está asignado a la factura #${previo.facturaId} del mismo lote`;
			marcados += 1;
			continue;
		}
		vistos.set(clave, resultado);
	}

	return marcados;
}
