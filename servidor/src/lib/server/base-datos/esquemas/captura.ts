import {
	boolean,
	date,
	index,
	integer,
	jsonb,
	numeric,
	pgTable,
	serial,
	text,
	timestamp,
	uniqueIndex,
	varchar
} from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { cuentasCorreo, cuentasCorreoAlias } from './correo.ts';
import { facturas } from './facturas.ts';
import { documentos } from './documentos.ts';
import { servicios } from './servicios.ts';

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

/** Estado del lote de envío: borrador editable, en curso o terminado. */
export const ESTADOS_LOTE_ENVIO = ['BORRADOR', 'ENVIANDO', 'CERRADO'] as const;
export type EstadoLoteEnvio = (typeof ESTADOS_LOTE_ENVIO)[number];

/**
 * Estado de un envío (un mail = un servicio + un destino).
 *
 * `INCIERTO` marca un envío que quedó en vuelo cuando el servidor se reinició:
 * no se reintenta solo para no duplicar el correo.
 */
export const ESTADOS_ENVIO_FACTURA = [
	'PENDIENTE',
	'CONFECCIONANDO',
	'ENVIANDO',
	'ENVIADO',
	'FALLIDO',
	'INCIERTO',
	'SIN_MAIL',
	'INCOMPLETO',
	'OMITIDO'
] as const;
export type EstadoEnvioFactura = (typeof ESTADOS_ENVIO_FACTURA)[number];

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
 * Tabla: lotes_envio_facturacion
 *
 * Un lote por cada lote de captura cerrado. Guarda el asunto y el mensaje
 * globales (los overrides viven en cada envío) y el estado del proceso.
 */
export const lotesEnvioFacturacion = pgTable(
	'lotes_envio_facturacion',
	{
		id: serial('id').primaryKey(),
		emisionId: integer('emision_id')
			.notNull()
			.references(() => emisiones.id, { onDelete: 'cascade' }),
		loteCapturaId: integer('lote_captura_id').references(() => lotesCaptura.id, {
			onDelete: 'set null'
		}),
		cuentaId: integer('cuenta_id').references(() => cuentasCorreo.id, { onDelete: 'set null' }),
		aliasId: integer('alias_id').references(() => cuentasCorreoAlias.id, { onDelete: 'set null' }),
		asunto: text('asunto').notNull(),
		mensaje: text('mensaje').notNull(),
		estado: varchar('estado', { length: 20 }).$type<EstadoLoteEnvio>().notNull().default('BORRADOR'),
		total: integer('total').notNull().default(0),
		creadoPor: text('creado_por').references(() => user.id, { onDelete: 'set null' }),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
		iniciadoEn: timestamp('iniciado_en', { withTimezone: true }),
		finalizadoEn: timestamp('finalizado_en', { withTimezone: true })
	},
	(t) => [
		index('lotes_envio_facturacion_emision_idx').on(t.emisionId),
		index('lotes_envio_facturacion_estado_idx').on(t.estado),
		index('lotes_envio_facturacion_lote_captura_idx').on(t.loteCapturaId)
	]
);

/**
 * Tabla: envios_facturacion
 *
 * Un mail: un servicio con un destino efectivo y todos sus comprobantes.
 * `asunto`/`mensaje` nulos significan "usa el global"; al enviar se congelan
 * en `asunto_final`/`mensaje_final` para auditar.
 */
export const enviosFacturacion = pgTable(
	'envios_facturacion',
	{
		id: serial('id').primaryKey(),
		loteEnvioId: integer('lote_envio_id')
			.notNull()
			.references(() => lotesEnvioFacturacion.id, { onDelete: 'cascade' }),
		servicioId: integer('servicio_id')
			.notNull()
			.references(() => servicios.id),
		/** Hash de los mails normalizados y ordenados: identifica el destino. */
		destinoHash: varchar('destino_hash', { length: 64 }).notNull(),
		etiqueta: varchar('etiqueta', { length: 40 }),
		destinatarios: jsonb('destinatarios').$type<string[]>().notNull(),
		/** Destino heredado al preparar: permite "volver al servicio". */
		destinatariosBase: jsonb('destinatarios_base').$type<string[]>().notNull(),
		destinatariosOverride: boolean('destinatarios_override').notNull().default(false),
		/** Excluido a mano de este lote (no toca el maestro del servicio). */
		excluidaManual: boolean('excluida_manual').notNull().default(false),
		asunto: text('asunto'),
		mensaje: text('mensaje'),
		asuntoFinal: text('asunto_final'),
		mensajeFinal: text('mensaje_final'),
		estado: varchar('estado', { length: 20 })
			.$type<EstadoEnvioFactura>()
			.notNull()
			.default('PENDIENTE'),
		mensajeId: text('mensaje_id'),
		intentos: integer('intentos').notNull().default(0),
		error: text('error'),
		errorTipo: text('error_tipo'),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
		actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
		enviadoEn: timestamp('enviado_en', { withTimezone: true })
	},
	(t) => [
		uniqueIndex('envios_facturacion_lote_servicio_destino_uq').on(
			t.loteEnvioId,
			t.servicioId,
			t.destinoHash
		),
		index('envios_facturacion_lote_idx').on(t.loteEnvioId),
		index('envios_facturacion_servicio_idx').on(t.servicioId),
		index('envios_facturacion_estado_idx').on(t.estado)
	]
);

/** Comprobantes incluidos (u omitidos) en un envío. Evidencia y dedupe. */
export const enviosFacturacionComprobantes = pgTable(
	'envios_facturacion_comprobantes',
	{
		id: serial('id').primaryKey(),
		envioId: integer('envio_id')
			.notNull()
			.references(() => enviosFacturacion.id, { onDelete: 'cascade' }),
		facturaId: integer('factura_id').references(() => facturas.id, { onDelete: 'set null' }),
		serie: varchar('serie', { length: 20 }),
		numero: varchar('numero', { length: 40 }),
		documentoId: integer('documento_id').references(() => documentos.id, {
			onDelete: 'set null'
		}),
		incluida: boolean('incluida').notNull().default(true),
		motivoOmision: text('motivo_omision'),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('envios_facturacion_comprobantes_envio_factura_uq').on(t.envioId, t.facturaId),
		index('envios_facturacion_comprobantes_envio_idx').on(t.envioId),
		index('envios_facturacion_comprobantes_serie_numero_idx').on(t.serie, t.numero)
	]
);

/**
 * Tabla: envios_facturacion_adjuntos
 *
 * Archivos que viajan en un envío: el PDF capturado de cada comprobante y los
 * documentos manuales marcados para envío. Se congela al preparar el borrador.
 */
export const enviosFacturacionAdjuntos = pgTable(
	'envios_facturacion_adjuntos',
	{
		id: serial('id').primaryKey(),
		envioId: integer('envio_id')
			.notNull()
			.references(() => enviosFacturacion.id, { onDelete: 'cascade' }),
		documentoId: integer('documento_id').references(() => documentos.id, {
			onDelete: 'set null'
		}),
		nombre: varchar('nombre', { length: 255 }).notNull(),
		mime: varchar('mime', { length: 120 }).notNull().default('application/pdf'),
		bytes: integer('bytes').notNull().default(0),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('envios_facturacion_adjuntos_envio_documento_uq').on(t.envioId, t.documentoId),
		index('envios_facturacion_adjuntos_envio_idx').on(t.envioId)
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
		/** Envío (mail) al que pertenece el comprobante. */
		envioId: integer('envio_id').references(() => enviosFacturacion.id, { onDelete: 'set null' }),
		/** false = el comprobante no viajó en ese mail (servicio NUNCA o NC). */
		incluidaEnvio: boolean('incluida_envio').notNull().default(true),
		estadoDescarga: varchar('estado_descarga', { length: 20 }).notNull().default('PENDIENTE'),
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
export type LoteEnvioFacturacion = typeof lotesEnvioFacturacion.$inferSelect;
export type LoteEnvioFacturacionNuevo = typeof lotesEnvioFacturacion.$inferInsert;
export type EnvioFacturacion = typeof enviosFacturacion.$inferSelect;
export type EnvioFacturacionNuevo = typeof enviosFacturacion.$inferInsert;
export type EnvioFacturacionComprobante = typeof enviosFacturacionComprobantes.$inferSelect;
export type EnvioFacturacionComprobanteNuevo = typeof enviosFacturacionComprobantes.$inferInsert;
export type EnvioFacturacionAdjunto = typeof enviosFacturacionAdjuntos.$inferSelect;
export type EnvioFacturacionAdjuntoNuevo = typeof enviosFacturacionAdjuntos.$inferInsert;
