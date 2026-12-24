import { z } from 'zod';

/**
 * Creación de un lote de captura desde la cola: la emisión y el rango de
 * fechas que el usuario pide para consultar el diario de ventas.
 */
export const crearLoteCapturaSchema = z
	.object({
		emisionId: z.number().int().positive('La emisión es obligatoria'),
		fechaDesde: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha desde con formato YYYY-MM-DD'),
		fechaHasta: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha hasta con formato YYYY-MM-DD')
	})
	.refine((datos) => datos.fechaDesde <= datos.fechaHasta, 'Desde no puede ser posterior a Hasta');

export type CrearLoteCaptura = z.infer<typeof crearLoteCapturaSchema>;

/**
 * Reproceso de una emisión con error de captura: se vuelve a consultar el
 * diario de Zureo con el rango de fechas elegido por el usuario.
 */
export const reprocesarCapturaSchema = z
	.object({
		fechaDesde: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha desde con formato YYYY-MM-DD'),
		fechaHasta: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha hasta con formato YYYY-MM-DD')
	})
	.refine((datos) => datos.fechaDesde <= datos.fechaHasta, 'Desde no puede ser posterior a Hasta');

export type ReprocesarCaptura = z.infer<typeof reprocesarCapturaSchema>;

/**
 * Unión de lotes de captura: dos o más emisiones que todavía no empezaron el
 * proceso de numeración/PDF se consolidan en una sola emisión y un solo lote.
 */
export const unirLotesCapturaSchema = z
	.object({
		emisionIds: z
			.array(z.number().int().positive('La emisión es obligatoria'))
			.min(2, 'Elegí al menos dos lotes para unir')
	})
	.transform((datos) => [...new Set(datos.emisionIds)].sort((a, b) => a - b))
	.refine((ids) => ids.length >= 2, 'Elegí al menos dos lotes distintos');

export type UnirLotesCaptura = z.infer<typeof unirLotesCapturaSchema>;

/** Intercambio manual de numeración entre dos filas del lote (resolución REVISAR). */
export const intercambioNumeracionSchema = z.object({
	filaA: z.number().int().positive(),
	filaB: z.number().int().positive()
});

export type IntercambioNumeracion = z.infer<typeof intercambioNumeracionSchema>;

/**
 * Resolución manual de una revisión: el usuario escribe la serie y el número
 * que encontró en Zureo (o fuera) y, si hace falta, adjunta el PDF.
 */
export const resolverManualSchema = z.object({
	serie: z
		.string()
		.trim()
		.min(1, 'La serie es obligatoria')
		.max(20, 'La serie admite hasta 20 caracteres'),
	numero: z
		.string()
		.trim()
		.min(1, 'El número es obligatorio')
		.max(40, 'El número admite hasta 40 caracteres')
});

export type ResolverManualCaptura = z.infer<typeof resolverManualSchema>;
