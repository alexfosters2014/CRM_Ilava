import { z } from 'zod';

/**
 * Capa: Validaciones — Configuración.
 *
 * Catálogos administrables (habilitar/deshabilitar, alta y edición), grupos con
 * sus colores y los colores globales de las filas alternadas.
 */

const colorHex = z
	.string()
	.trim()
	.regex(/^#[0-9a-fA-F]{6}$/, 'El color debe tener formato #RRGGBB');

/** Catálogos que se pueden administrar desde Configuración. */
export const CATALOGOS_ADMIN = [
	'tipos-comprobantes',
	'tipos-precios',
	'monedas',
	'tipos-gestion',
	'tipos-cliente',
	'modalidades-cobranza',
	'tipos-gestion-facturacion',
	'articulos'
] as const;

export type CatalogoAdmin = (typeof CATALOGOS_ADMIN)[number];

export const catalogoSchema = z.enum(CATALOGOS_ADMIN);

/** Alta de un valor de catálogo (los campos dependen del catálogo). */
export const nuevoValorSchema = z.object({
	nombre: z.string().trim().min(1).max(120).optional(),
	codigo: z.string().trim().min(1).max(30).optional(),
	descripcion: z.string().trim().min(1).max(180).optional(),
	abreviatura: z.string().trim().max(8).nullish(),
	// Abreviatura(s) del Diario de ventas de Zureo (una o varias separadas por coma).
	abreviaturaZureo: z.string().trim().max(120).nullish(),
	monedaId: z.number().int().positive().nullish()
});

/** Edición de un valor de catálogo. */
export const valorParcialSchema = nuevoValorSchema.extend({
	activo: z.boolean().optional()
});

/** Alta/edición de grupo de facturación. */
export const grupoSchema = z.object({
	nombre: z.string().trim().min(1, 'El nombre es obligatorio').max(80),
	colorFondo: colorHex,
	colorTexto: colorHex
});

export const grupoParcialSchema = grupoSchema.partial().extend({
	activo: z.boolean().optional()
});

/**
 * Presets visuales globales. El ADMIN elige uno; cada usuario solo decide si lo
 * ve en claro u oscuro. Los tokens de cada preset viven en el frontend
 * (`cliente/src/lib/estilos/presets.ts`); acá solo se valida la clave.
 */
export const PRESETS_APARIENCIA = [
	'bonanza',
	'ambar',
	'turquesa',
	'cielo-estrellado',
	'marfil',
	'cobalto',
	'rubi',
	'esmeralda',
	'grafito',
	'coral'
] as const;

export type PresetApariencia = (typeof PRESETS_APARIENCIA)[number];

const presetSchema = z.enum(PRESETS_APARIENCIA, {
	message: `El preset debe ser uno de: ${PRESETS_APARIENCIA.join(', ')}`
});

/** Apariencia global: un preset de paleta, no colores sueltos. */
export const aparienciaSchema = z.object({
	preset: presetSchema
});

export type Apariencia = z.infer<typeof aparienciaSchema>;

/**
 * Parámetros de facturación. Se pueden guardar por separado: Configuración
 * envía solo la serie y el Facturador solo el período y la fecha general.
 * Los accesos Zureo (Fase 2) viajan en el mismo PUT: `zureoPassword` solo
 * para SETEAR (nunca se devuelve); `null` la borra y ausente la deja igual.
 */
export const configuracionFacturacionSchema = z
	.object({
		serie: z
			.string()
			.trim()
			.min(1, 'La serie es obligatoria')
			.max(10, 'La serie admite hasta 10 caracteres')
			.optional(),
		periodo: z
			.string()
			.trim()
			.regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'El período debe tener formato YYYY-MM')
			.nullish(),
		fechaGeneral: z
			.string()
			.trim()
			.regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD')
			.nullish(),
		zureoUrl: z.string().trim().max(200, 'La URL admite hasta 200 caracteres').nullish(),
		zureoRut: z.string().trim().max(30, 'El RUT admite hasta 30 caracteres').nullish(),
		zureoUsuario: z
			.string()
			.trim()
			.max(120, 'El usuario admite hasta 120 caracteres')
			.nullish(),
		zureoPassword: z
			.string()
			.max(100, 'La contraseña admite hasta 100 caracteres')
			.nullish(),
		correoCuentaId: z.number().int().positive('La cuenta de correo es inválida').nullish(),
		correoAliasId: z.number().int().positive('El alias de correo es inválido').nullish(),
		// Defaults del composer de envío de comprobantes.
		asuntoEnvio: z.string().trim().max(300, 'El asunto admite hasta 300 caracteres').nullish(),
		mensajeEnvio: z.string().trim().max(8000, 'El mensaje admite hasta 8000 caracteres').nullish()
	})
	.refine((datos) => Object.keys(datos).length > 0, 'No hay cambios para guardar');

export type ConfiguracionFacturacion = z.infer<typeof configuracionFacturacionSchema>;
