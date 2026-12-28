/**
 * Capa: Servicios — reglas puras para cerrar un lote de envío sin mandar mails.
 *
 * Solo se permite cuando todas las filas quedaron OMITIDO (por ejemplo,
 * comprobantes ya enviados manualmente fuera de la app).
 */
export function validarCierreSinEnvios(
	estados: string[]
): { ok: true } | { ok: false; error: string } {
	if (estados.length === 0) {
		return { ok: false, error: 'El lote no tiene envíos para cerrar' };
	}
	if (estados.some((estado) => ['PENDIENTE', 'CONFECCIONANDO', 'ENVIANDO'].includes(estado))) {
		return {
			ok: false,
			error: 'Todavía hay envíos pendientes: excluilos o enviálos antes de cerrar el lote'
		};
	}
	if (estados.some((estado) => estado !== 'OMITIDO')) {
		return {
			ok: false,
			error: 'Hay filas pendientes de resolver (sin mail o incompletas) antes de cerrar el lote'
		};
	}
	return { ok: true };
}
