import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	date,
	index,
	integer,
	jsonb,
	numeric,
	pgTable,
	serial,
	text,
	timestamp,
	type AnyPgColumn,
	uniqueIndex,
	varchar
} from 'drizzle-orm/pg-core';
import { articulos, gruposFacturacion } from './catalogos.ts';
import { plantillas } from './plantillas.ts';
import { servicios } from './servicios.ts';
import { serviciosEtiquetas } from './cobranzas.ts';
import type { SnapshotVariables } from '../../servicios/variables.ts';

/**
 * Estados por los que pasa una factura del multifacturador.
 *
 * PROCESO → PENDIENTE → BANDEJA → FACTURADO → EMITIDA → COBRADO, con
 * ELIMINADO como salida en cualquier punto y ANULADA cuando una nota de
 * crédito de la captura anula el comprobante. Cuando llega al Facturador ya
 * es una copia: la plantilla original no se toca.
 */
export const ESTADOS_FACTURA = [
	'PROCESO',
	'PENDIENTE',
	'BANDEJA',
	'FACTURADO',
	'EMITIDA',
	'COBRADO',
	'ANULADA',
	'ELIMINADO'
] as const;

export type EstadoFactura = (typeof ESTADOS_FACTURA)[number];

/**
 * Tabla: facturas
 *
 * Copia de la plantilla al enviarla al Facturador. Guarda un snapshot del
 * servicio (contacto, RUT, nombre de fantasía y atributos de gestión) y de la
 * moneda: si mañana cambia el servicio, la factura no se mueve.
 *
 * `serie` y `numero` quedan vacíos: el facturador real es externo y todavía no
 * los provee.
 */
export const facturas = pgTable(
	'facturas',
	{
		id: serial('id').primaryKey(),
		grupoId: integer('grupo_id')
			.notNull()
			.references(() => gruposFacturacion.id),
		/** Plantilla de origen. Null en facturas manuales creadas desde cero. */
		plantillaId: integer('plantilla_id').references(() => plantillas.id),
		/**
		 * Origen de la factura: copia desde otra factura.
		 * Null cuando nace de una plantilla o es una factura manual.
		 */
		facturaOrigenId: integer('factura_origen_id').references((): AnyPgColumn => facturas.id, {
			onDelete: 'set null'
		}),
		periodo: varchar('periodo', { length: 7 }).notNull(),
		servicioId: integer('servicio_id').references(() => servicios.id),
		contactoFacturacion: varchar('contacto_facturacion', { length: 180 }).notNull(),
		nombreFantasia: varchar('nombre_fantasia', { length: 180 }),
		numeracion: varchar('numeracion', { length: 30 }),
		tipoNumeracion: varchar('tipo_numeracion', { length: 20 }).notNull().default('SIN_NUMERACION'),
		tipoGestion: varchar('tipo_gestion', { length: 60 }).notNull(),
		tipoCliente: varchar('tipo_cliente', { length: 60 }).notNull(),
		modalidadCobranza: varchar('modalidad_cobranza', { length: 80 }).notNull(),
		tipoGestionFacturacion: varchar('tipo_gestion_facturacion', { length: 60 }).notNull(),
		comentarioGestionFacturacion: text('comentario_gestion_facturacion'),
		moneda: varchar('moneda', { length: 3 }).notNull(),
		tipoComprobante: varchar('tipo_comprobante', { length: 120 }),
		tipoPrecio: varchar('tipo_precio', { length: 80 }),
		idCliente: integer('id_cliente'),
		fecha: date('fecha'),
		estado: varchar('estado', { length: 20 }).notNull().default('PROCESO'),
		/** Snapshot de plantillas.lleva_adjuntos: exige un adjunto manual marcado. */
		llevaAdjuntos: boolean('lleva_adjuntos').notNull().default(false),
		/** Snapshot del destino propio de la plantilla (null = hereda del servicio). */
		etiquetaEnvio: varchar('etiqueta_envio', { length: 40 }),
		/**
		 * Etiqueta del servicio que resuelve los mails del envío. Es una
		 * referencia viva hasta que se prepara el lote; ahí queda congelado en
		 * `envios_facturacion.destinatarios`.
		 */
		etiquetaId: integer('etiqueta_id').references(() => serviciosEtiquetas.id, {
			onDelete: 'set null'
		}),
		correoEnvio: text('correo_envio'),
		/**
		 * ¿Se envía esta factura por mail? Snapshot de la plantilla al crear la
		 * factura; editable solo para esta factura desde el Facturador.
		 */
		envioFactura: varchar('envio_factura', { length: 20 })
			.$type<'SIEMPRE' | 'NUNCA'>()
			.notNull()
			.default('SIEMPRE'),
		/**
		 * Facturada manualmente fuera del facturador externo: pasa por la
		 * Bandeja para capturar numeración/PDF, pero no se exporta en la planilla.
		 */
		facturadoManual: boolean('facturado_manual').notNull().default(false),
		motivoPendiente: text('motivo_pendiente'),
		// Cuándo y por qué vía salió a facturar: MULTIFACTURACION | API | MANUAL.
		facturadoEn: timestamp('facturado_en', { withTimezone: true }),
		facturadoPor: varchar('facturado_por', { length: 20 }),
		// Se marca al "Limpiar" el histórico: deja de mostrarse en el modal.
		facturadoVisto: boolean('facturado_visto').notNull().default(false),
		serie: varchar('serie', { length: 20 }),
		numero: varchar('numero', { length: 40 }),
		// --- Captura de emisión (Fase 2) ---
		/** Cuándo y quién capturó la numeración real desde Zureo. */
		emitidoEn: timestamp('emitido_en', { withTimezone: true }),
		emitidoPor: varchar('emitido_por', { length: 64 }),
		/** Nota de crédito que anula el comprobante (ej. `A-3486`). */
		anuladaPorNota: varchar('anulada_por_nota', { length: 30 }),
		comentarioGeneral: text('comentario_general'),
		/** Nota interna operativa de la factura; no se imprime ni se envía. */
		novedad: text('novedad'),
		/** Orden manual SOLO para la Bandeja: null = sin prioridad (va al final,
		 * en el orden natural). Se numera a mano desde la tabla. */
		ordenManual: integer('orden_manual'),
		/**
		 * Textos originales + valores usados al pasar a BANDEJA. Permite que
		 * "Devolver a Facturador" restaure los `{{clave}}` exactos, sin adivinar
		 * buscando el valor sustituido dentro del texto.
		 */
		variablesSnapshot: jsonb('variables_snapshot').$type<SnapshotVariables>(),
		// --- Campos auxiliares de EFactura (del documento) ---
		idCompra: varchar('id_compra', { length: 80 }),
		detalleAuxiliar: text('detalle_auxiliar'),
		uteVencimiento: date('ute_vencimiento'),
		informacionAdicional: text('informacion_adicional'),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
		actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
		eliminadoEn: timestamp('eliminado_en', { withTimezone: true })
	},
	(t) => [
		// Una plantilla no puede copiarse dos veces al mismo período mientras siga viva.
		// Las copias de una factura y las facturas manuales quedan fuera.
		uniqueIndex('facturas_plantilla_periodo_uq')
			.on(t.plantillaId, t.periodo)
			.where(
				sql`${t.eliminadoEn} is null and ${t.facturaOrigenId} is null and ${t.plantillaId} is not null`
			),
		index('facturas_factura_origen_idx').on(t.facturaOrigenId),
		index('facturas_estado_idx').on(t.estado),
		// Apoyo a la búsqueda de comprobantes duplicados por serie + número
		// normalizados (ventana de 3 períodos de la captura de emisión).
		index('facturas_serie_numero_norm_idx')
			.using('btree', sql`upper(trim(${t.serie}))`, sql`trim(${t.numero})`)
			.where(sql`${t.eliminadoEn} is null`),
		// Toda factura viene de una plantilla o de otra factura (copia), salvo la
		// factura manual: se distingue con facturado_manual + plantilla_id null.
		check(
			'facturas_origen_chk',
			sql`${t.plantillaId} is not null or ${t.facturaOrigenId} is not null or ${t.facturadoManual} = true`
		),
		check('facturas_envio_factura_chk', sql`${t.envioFactura} in ('SIEMPRE', 'NUNCA')`)
	]
);

/** Línea de facturación: snapshot del artículo y los valores editables. */
export const facturaLineas = pgTable(
	'factura_lineas',
	{
		id: serial('id').primaryKey(),
		facturaId: integer('factura_id')
			.notNull()
			.references(() => facturas.id, { onDelete: 'cascade' }),
		articuloId: integer('articulo_id')
			.notNull()
			.references(() => articulos.id),
		codigo: varchar('codigo', { length: 30 }).notNull(),
		descripcion: varchar('descripcion', { length: 180 }).notNull(),
		cantidad: numeric('cantidad', { precision: 14, scale: 3 }).notNull().default('0'),
		importeUnitario: numeric('importe_unitario', { precision: 14, scale: 2 }).notNull().default('0'),
		detalle: text('detalle'),
		comentario: text('comentario'),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('factura_lineas_factura_idx').on(t.facturaId)]
);

export type Factura = typeof facturas.$inferSelect;
export type FacturaNueva = typeof facturas.$inferInsert;
export type FacturaLinea = typeof facturaLineas.$inferSelect;
export type FacturaLineaNueva = typeof facturaLineas.$inferInsert;
