/**
 * Capa: Servicios — reglas puras de las etiquetas de destino.
 *
 * Una etiqueta agrupa los mails de un destino de un servicio (MELO, RIVERA).
 * Vive en el servicio, no en la plantilla del mes. Estas reglas no tocan la
 * base: normalizan y validan el nombre para que la unicidad sea predecible.
 */

export const ETIQUETA_GENERAL = 'General';
export const NOMBRE_ETIQUETA_MAX = 40;

/** Nombre para mostrar: trim y espacios colapsados. Conserva mayúsculas. */
export function normalizarNombreEtiqueta(valor: string | null | undefined): string {
	return (valor ?? '').replace(/\s+/g, ' ').trim();
}

/** Clave de comparación: sin acentos, minúsculas y sin espacios sobrantes. */
export function claveEtiqueta(valor: string | null | undefined): string {
	return normalizarNombreEtiqueta(valor)
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase();
}

/** Mensaje de error si el nombre no sirve; `null` si está bien. */
export function validarNombreEtiqueta(valor: string | null | undefined): string | null {
	const nombre = normalizarNombreEtiqueta(valor);
	if (!nombre) return 'El nombre de la etiqueta es obligatorio';
	if (nombre.length > NOMBRE_ETIQUETA_MAX) {
		return `El nombre de la etiqueta no puede superar ${NOMBRE_ETIQUETA_MAX} caracteres`;
	}
	// Se usa como nombre de destino en el mail: nada de saltos ni separadores.
	// Se mira el valor crudo porque normalizar ya colapsó los espacios.
	if (/[;,\n\r]/.test(valor ?? '')) {
		return 'El nombre de la etiqueta no puede incluir ; , ni saltos de línea';
	}
	return null;
}

/**
 * ¿El nombre choca con otra etiqueta del mismo servicio?
 *
 * La comparación es por clave normalizada: "MELO", "Melo " y "meló" son la
 * misma etiqueta. `ignorarId` permite renombrar sin chocar consigo misma.
 */
export function etiquetaDuplicada(
	deseado: string,
	existentes: { id: number; nombre: string }[],
	ignorarId?: number
): boolean {
	const clave = claveEtiqueta(deseado);
	return existentes.some(
		(etiqueta) => etiqueta.id !== ignorarId && claveEtiqueta(etiqueta.nombre) === clave
	);
}

/**
 * Orden para una etiqueta nueva: después de la última.
 * Las etiquetas se muestran por `orden` y luego por nombre.
 */
export function siguienteOrden(ordenes: number[]): number {
	const maximo = ordenes.reduce((max, orden) => (orden > max ? orden : max), 0);
	return maximo + 10;
}
