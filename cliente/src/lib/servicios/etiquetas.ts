/**
 * Capa: Servicios (frontend) — utilidades de etiquetas de destino.
 *
 * La etiqueta "General" es la de por omisión: agrupa los mails que recibe el
 * servicio cuando no se dividió el destino.
 */

/** ¿El nombre corresponde a la etiqueta General? (sin acentos ni mayúsculas) */
export function esEtiquetaGeneral(nombre: string | null | undefined): boolean {
	return (nombre ?? '')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.trim()
		.toLowerCase() === 'general';
}

/** Etiquetas propias del servicio: excluye General y respeta la inactiva actual. */
export function etiquetasPropias(
	etiquetas: { id: number; nombre: string; activo: boolean }[],
	actualId: number | null
): { id: number; nombre: string }[] {
	return etiquetas
		.filter((etiqueta) => !esEtiquetaGeneral(etiqueta.nombre))
		.filter((etiqueta) => etiqueta.activo || etiqueta.id === actualId)
		.map((etiqueta) => ({ id: etiqueta.id, nombre: etiqueta.nombre }));
}

/** Nombre del destino si la plantilla/factura usa una etiqueta propia. */
export function nombreDestinoPropio(
	etiquetaId: number | null,
	etiquetas: { id: number; nombre: string }[]
): string | null {
	if (!etiquetaId) return null;
	const etiqueta = etiquetas.find((item) => item.id === etiquetaId);
	if (!etiqueta || esEtiquetaGeneral(etiqueta.nombre)) return null;
	return etiqueta.nombre;
}
