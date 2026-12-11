import { date, integer, pgTable, text, timestamp, varchar } from 'drizzle-orm/pg-core';
import { cuentasCorreo, cuentasCorreoAlias } from './correo.ts';

/**
 * Tabla: configuracion_visual
 *
 * Paleta global del CRM. Es una única fila (id = 1) con el preset elegido por
 * un administrador (Bonanza, Ámbar, Turquesa, Cielo Estrellado o Marfil). Cada
 * usuario decide después si lo ve en claro u oscuro, y eso vive en el
 * navegador. Los tokens de cada preset están en el frontend.
 */
export const configuracionVisual = pgTable('configuracion_visual', {
	id: integer('id').primaryKey().default(1),
	preset: varchar('preset', { length: 32 }).notNull().default('bonanza'),
	actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow()
});

export type ConfiguracionVisual = typeof configuracionVisual.$inferSelect;

/**
 * Tabla: configuracion_facturacion
 *
 * Parámetros de la facturación que no son de un documento puntual: la serie
 * que se imprime en la planilla de multifacturación, el período en proceso
 * (`YYYY-MM`) y la fecha general que se aplica a las facturas del envío. Única
 * fila (id = 1), igual que la configuración visual.
 *
 * También guarda los accesos a Zureo para la captura de emisión (Fase 2):
 * la contraseña se cifra con AES-256-GCM usando `CORREO_CLAVE` y nunca se
 * devuelve al navegador (mismo patrón que `google_oauth_configuracion`).
 */
export const configuracionFacturacion = pgTable('configuracion_facturacion', {
	id: integer('id').primaryKey().default(1),
	serie: varchar('serie', { length: 10 }).notNull().default('A'),
	periodo: varchar('periodo', { length: 7 }),
	fechaGeneral: date('fecha_general'),
	zureoUrl: varchar('zureo_url', { length: 200 }),
	zureoRut: varchar('zureo_rut', { length: 30 }),
	zureoUsuario: varchar('zureo_usuario', { length: 120 }),
	zureoPasswordCifrada: text('zureo_password_cifrada'),
	/** Cuenta SMTP para el envío selectivo de comprobantes (Fase 2). */
	correoCuentaId: integer('correo_cuenta_id').references(() => cuentasCorreo.id, {
		onDelete: 'set null'
	}),
	/** Alias opcional del remitente por defecto (null = mail principal). */
	correoAliasId: integer('correo_alias_id').references(() => cuentasCorreoAlias.id, {
		onDelete: 'set null'
	}),
	/** Asunto y mensaje por defecto del envío masivo de comprobantes. */
	asuntoEnvio: text('asunto_envio'),
	mensajeEnvio: text('mensaje_envio'),
	actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow()
});

export type ConfiguracionFacturacion = typeof configuracionFacturacion.$inferSelect;
