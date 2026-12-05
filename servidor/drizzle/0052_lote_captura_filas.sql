-- Captura de emisión (Fase 2): filas del lote de captura.
--
-- Una fila por comprobante del diario del lote: evidencia del match, estados
-- de descarga y envío, y el documento_id hacia el PDF archivado en Drive.
-- Las notas de crédito no matchean facturas nuevas: factura_id queda vacío y
-- factura_anulada_id apunta a la factura original anulada.

CREATE TABLE IF NOT EXISTS "lote_captura_filas" (
	"id" serial PRIMARY KEY NOT NULL,
	"lote_id" integer NOT NULL,
	"factura_id" integer,
	"serie" varchar(20),
	"numero" varchar(40),
	"moneda" varchar(3),
	"iva" numeric(14, 2),
	"redondeo" numeric(14, 2),
	"tipo_zureo" varchar(40),
	"tipo_verificado" boolean DEFAULT false NOT NULL,
	"match_tipo" varchar(20),
	"es_nota_credito" boolean DEFAULT false NOT NULL,
	"factura_anulada_id" integer,
	"documento_id" integer,
	"estado_descarga" varchar(20) DEFAULT 'PENDIENTE' NOT NULL,
	"estado_envio" varchar(20),
	"error" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
	ALTER TABLE "lote_captura_filas"
		ADD CONSTRAINT "lote_captura_filas_lote_id_lotes_captura_id_fk"
		FOREIGN KEY ("lote_id") REFERENCES "lotes_captura"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "lote_captura_filas"
		ADD CONSTRAINT "lote_captura_filas_factura_id_facturas_id_fk"
		FOREIGN KEY ("factura_id") REFERENCES "facturas"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "lote_captura_filas"
		ADD CONSTRAINT "lote_captura_filas_factura_anulada_id_facturas_id_fk"
		FOREIGN KEY ("factura_anulada_id") REFERENCES "facturas"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "lote_captura_filas"
		ADD CONSTRAINT "lote_captura_filas_documento_id_documentos_id_fk"
		FOREIGN KEY ("documento_id") REFERENCES "documentos"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS "lote_captura_filas_lote_idx" ON "lote_captura_filas" USING btree ("lote_id");
CREATE INDEX IF NOT EXISTS "lote_captura_filas_factura_idx" ON "lote_captura_filas" USING btree ("factura_id");
CREATE INDEX IF NOT EXISTS "lote_captura_filas_serie_numero_idx" ON "lote_captura_filas" USING btree ("serie", "numero");
