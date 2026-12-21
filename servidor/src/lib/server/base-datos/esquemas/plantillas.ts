import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	date,
	index,
	integer,
	numeric,
	pgTable,
	serial,
	text,
	timestamp,
	uniqueIndex,
	varchar
} from 'drizzle-orm/pg-core';
import {
	articulos,
	gruposFacturacion,
	monedas,
	tiposComprobantes,
	tiposPrecios
} from './catalogos.ts';
import { servicios } from './servicios.ts';
import { serviciosEtiquetas } from './cobranzas.ts';

/**
 * Tabla: plantillas
 *
 * Una plantilla es un conjunto de líneas que se factura mensualmente a un
 * servicio (el cliente facturable). Se identifica por servicio + número
 * agrupador; el grupo se deriva del servicio.
 *
 * La moneda, el tipo de comprobante, el tipo de precio y el ID de cliente son
 * atributos de la plantilla (vienen por fila en la planilla mensual y se editan
 * como chips en la tabla).
 *
 * Los campos auxiliares de EFactura (ID Compra, UTE fecha vencimiento, Detalle
 * e Información Adicional) son del DOCUMENTO, no de la línea: por eso viven acá
 * y se copian a la factura al enviarla al Facturador.
 *
 * OJO: este archivo NO puede importar nada de SvelteKit ($app, #lib).
 */
export const plantillas = pgTable(
	'plantillas',
	{
		id: serial('id').primaryKey(),
		servicioId: integer('servicio_id')
			.notNull()
			.references(() => servicios.id),
		/**
		 * Grupo de facturación propio de la plantilla. Null = hereda el grupo
		 * del servicio. Se asigna desde Plantillas sin mover el servicio.
		 */
		grupoId: integer('grupo_id').references(() => gruposFacturacion.id, {
			onDelete: 'set null'
		}),
		agrupador: varchar('agrupador', { length: 40 }).notNull(),
		fecha: date('fecha'),
		serie: varchar('serie', { length: 20 }),
		monedaId: integer('moneda_id').references(() => monedas.id),
		tipoComprobanteId: integer('tipo_comprobante_id').references(() => tiposComprobantes.id),
		tipoPrecioId: integer('tipo_precio_id').references(() => tiposPrecios.id),
		idCliente: integer('id_cliente'),
		comentarioGeneral: text('comentario_general'),
		/** Nota interna operativa de la plantilla; no se imprime ni se envía. */
		novedad: text('novedad'),
		// --- Campos auxiliares de EFactura (del documento, no de la línea) ---
		idCompra: varchar('id_compra', { length: 80 }),
		detalleAuxiliar: text('detalle_auxiliar'),
		uteVencimiento: date('ute_vencimiento'),
		informacionAdicional: text('informacion_adicional'),
		/** La factura generada exige al menos un adjunto manual marcado. */
		llevaAdjuntos: boolean('lleva_adjuntos').notNull().default(false),
		// --- Destino de envío propio (opcional) ---
		// Permite que un mismo cliente facture a varios mails: cada plantilla
		// lleva su etiqueta y sus destinatarios. Vacío = hereda del servicio.
		/** Nombre corto del destino, ej. "MELO" (UTEC). */
		etiquetaEnvio: varchar('etiqueta_envio', { length: 40 }),
		/** Etiqueta del servicio a la que apunta la plantilla (fuente de los mails). */
		etiquetaId: integer('etiqueta_id').references(() => serviciosEtiquetas.id, {
			onDelete: 'set null'
		}),
		/** Mails separados por `;`. Null = usa los de facturación del servicio. */
		correoEnvio: text('correo_envio'),
		/**
		 * ¿Se envía la factura por mail? Nace con el valor del servicio; se puede
		 * cambiar por plantilla y ese cambio se copia a las facturas nuevas.
		 */
		envioFactura: varchar('envio_factura', { length: 20 })
			.$type<'SIEMPRE' | 'NUNCA'>()
			.notNull()
			.default('SIEMPRE'),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
		actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
		// Borrado lógico: la plantilla deja de listarse pero la fila se conserva
		// (permite auditar y deshacer sin perder las líneas asociadas).
		eliminadoEn: timestamp('eliminado_en', { withTimezone: true })
	},
	(t) => [
		// Identidad de negocio: evita duplicar plantillas al reimportar el mismo archivo.
		uniqueIndex('plantillas_servicio_agrupador_uq').on(t.servicioId, t.agrupador),
		index('plantillas_grupo_idx').on(t.grupoId),
		check('plantillas_envio_factura_chk', sql`${t.envioFactura} in ('SIEMPRE', 'NUNCA')`)
	]
);

/** Línea de una plantilla: un artículo con cantidad e importe unitario. */
export const plantillasLineas = pgTable(
	'plantillas_lineas',
	{
		id: serial('id').primaryKey(),
		plantillaId: integer('plantilla_id')
			.notNull()
			.references(() => plantillas.id, { onDelete: 'cascade' }),
		articuloId: integer('articulo_id')
			.notNull()
			.references(() => articulos.id),
		cantidad: numeric('cantidad', { precision: 14, scale: 3 }).notNull().default('0'),
		importeUnitario: numeric('importe_unitario', { precision: 14, scale: 2 }).notNull().default('0'),
		comentario: text('comentario'),
		detalle: text('detalle'),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('plantillas_lineas_plantilla_idx').on(t.plantillaId)]
);

export type Plantilla = typeof plantillas.$inferSelect;
export type PlantillaNueva = typeof plantillas.$inferInsert;
export type PlantillaLinea = typeof plantillasLineas.$inferSelect;
export type PlantillaLineaNueva = typeof plantillasLineas.$inferInsert;
