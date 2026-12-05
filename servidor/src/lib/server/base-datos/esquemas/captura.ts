import {
	boolean,
	date,
	index,
	integer,
	numeric,
	pgTable,
	serial,
	text,
	timestamp,
	varchar
} from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { facturas } from './facturas.ts';
import { documentos } from './documentos.ts';

/**
 * Captura de emisión (Fase 2 post-multifacturación).
 *
 * Cuando la Bandeja genera la planilla, las facturas pasan a FACTURADO y se
 * crea una `emision` con sus facturas: esa emisión fija el ALCANCE de toda la
 * captura posterior (ni una factura más, ni una menos).
 *
 * Después, desde la cola de captura, el usuario inicia un `lote_captura`:
 * el worker descarga el diario de ventas de Zureo, el CRM matchea fila por
 * fila (`lote_captura_filas`) y guarda serie/número en `facturas`, los PDFs
 * quedan en `documentos` (modulo FACTURACION) y el envío es selectivo.
 */

export const VIAS_EMISION = ['MULTIFACTURACION', 'API', 'MANUAL'] as const;
export type ViaEmision = (typeof VIAS_EMISION)[number];

export const ESTADOS_LOTE_CAPTURA = [
	'ESPERA',
	'EN_PROCESO',
	'MATCHED',
	'DESCARGANDO',
	'ARCHIVANDO',
	'ENVIANDO',
	'CERRADO',
	'ERROR'
] as const;
export type EstadoLoteCaptura = (typeof ESTADOS_LOTE_CAPTURA)[number];

/** Niveles del matcher contra el diario de ventas. */
export const MATCH_TIPOS = ['RUT', 'CONTACTO', 'COMENTARIO', 'ORDEN', 'REVISAR', 'MANUAL'] as const;
export type MatchTipo = (typeof MATCH_TIPOS)[number];

export const ESTADOS_DESCARGA = ['PENDIENTE', 'DESCARGADO', 'FALLIDO', 'NO_ENCONTRADA'] as const;
export type EstadoDescarga = (typeof ESTADOS_DESCARGA)[number];

export const ESTADOS_ENVIO_CAPTURA = ['NO_ENVIA', 'PENDIENTE', 'ENVIADO', 'FALLIDO'] as const;
export type EstadoEnvioCaptura = (typeof ESTADOS_ENVIO_CAPTURA)[number];

/**
 * Tabla: emisiones
 *
 * Una por cada "Generar Multifacturación" (o salida por API/manual). Nace en
 * el export de la Bandeja y define el alcance de toda captura posterior.
 */
export const emisiones = pgTable('emisiones', {
	id: serial('id').primaryKey(),
	cantidad: integer('cantidad').notNull().default(0),
	via: varchar('via', { length: 30 }).notNull().default('MULTIFACTURACION'),
	creadoPor: text('creado_por').references(() => user.id, { onDelete: 'set null' }),
	creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow()
});

/** Facturas que componen una emisión, con su orden de la Bandeja. */
export const emisionFacturas = pgTable(
	'emision_facturas',
	{
		id: serial('id').primaryKey(),
		emisionId: integer('emision_id')
			.notNull()
			.references(() => emisiones.id, { onDelete: 'cascade' }),
		facturaId: integer('factura_id')
			.notNull()
			.references(() => facturas.id, { onDelete: 'cascade' }),
		orden: integer('orden')
	},
	(t) => [
		index('emision_facturas_emision_idx').on(t.emisionId),
		index('emision_facturas_factura_idx').on(t.facturaId)
	]
);

/**
 * Tabla: lotes_captura
 *
 * El job de captura de una emisión: estado, fechas pedidas por el usuario,
 * archivo del diario y contadores para la cola y el reporte.
 */
export const lotesCaptura = pgTable(
	'lotes_captura',
	{
		id: serial('id').primaryKey(),
		emisionId: integer('emision_id')
			.notNull()
			.references(() => emisiones.id, { onDelete: 'cascade' }),
		estado: varchar('estado', { length: 20 }).notNull().default('ESPERA'),
		fechaDesde: date('fecha_desde'),
		fechaHasta: date('fecha_hasta'),
		diarioArchivo: varchar('diario_archivo', { length: 300 }),
		total: integer('total').notNull().default(0),
		matched: integer('matched').notNull().default(0),
		revisar: integer('revisar').notNull().default(0),
		ok: integer('ok').notNull().default(0),
		/** Actividad del job en texto plano (una línea por evento). */
		log: text('log'),
		error: text('error'),
		creadoPor: text('creado_por').references(() => user.id, { onDelete: 'set null' }),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
		actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('lotes_captura_emision_idx').on(t.emisionId),
		index('lotes_captura_estado_idx').on(t.estado)
	]
);

/**
 * Tabla: lote_captura_filas
 *
 * Una fila por comprobante del diario del lote: evidencia del match, estados
 * de descarga y envío, y el `documento_id` hacia el PDF archivado en Drive.
 * Las notas de crédito del diario no matchean facturas nuevas: `factura_id`
 * queda vacío y `factura_anulada_id` apunta a la factura original anulada.
 */
export const loteCapturaFilas = pgTable(
	'lote_captura_filas',
	{
		id: serial('id').primaryKey(),
		loteId: integer('lote_id')
			.notNull()
			.references(() => lotesCaptura.id, { onDelete: 'cascade' }),
		facturaId: integer('factura_id').references(() => facturas.id, { onDelete: 'set null' }),
		serie: varchar('serie', { length: 20 }),
		numero: varchar('numero', { length: 40 }),
		moneda: varchar('moneda', { length: 3 }),
		iva: numeric('iva', { precision: 14, scale: 2 }),
		redondeo: numeric('redondeo', { precision: 14, scale: 2 }),
		tipoZureo: varchar('tipo_zureo', { length: 40 }),
		tipoVerificado: boolean('tipo_verificado').notNull().default(false),
		matchTipo: varchar('match_tipo', { length: 20 }),
		esNotaCredito: boolean('es_nota_credito').notNull().default(false),
		facturaAnuladaId: integer('factura_anulada_id').references(() => facturas.id, {
			onDelete: 'set null'
		}),
		documentoId: integer('documento_id').references(() => documentos.id, { onDelete: 'set null' }),
		estadoDescarga: varchar('estado_descarga', { length: 20 }).notNull().default('PENDIENTE'),
		estadoEnvio: varchar('estado_envio', { length: 20 }),
		error: text('error'),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
		actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('lote_captura_filas_lote_idx').on(t.loteId),
		index('lote_captura_filas_factura_idx').on(t.facturaId),
		index('lote_captura_filas_serie_numero_idx').on(t.serie, t.numero)
	]
);

export type Emision = typeof emisiones.$inferSelect;
export type EmisionNueva = typeof emisiones.$inferInsert;
export type EmisionFactura = typeof emisionFacturas.$inferSelect;
export type LoteCaptura = typeof lotesCaptura.$inferSelect;
export type LoteCapturaNueva = typeof lotesCaptura.$inferInsert;
export type LoteCapturaFila = typeof loteCapturaFilas.$inferSelect;
export type LoteCapturaFilaNueva = typeof loteCapturaFilas.$inferInsert;
