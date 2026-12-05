-- Captura de emisión (Fase 2): emisiones y sus facturas.
--
-- Cada "Generar Multifacturación" crea una emisión con las facturas que
-- salieron de la Bandeja. La emisión fija el ALCANCE de toda captura
-- posterior: ni una factura más, ni una menos.

CREATE TABLE IF NOT EXISTS "emisiones" (
	"id" serial PRIMARY KEY NOT NULL,
	"cantidad" integer DEFAULT 0 NOT NULL,
	"via" varchar(30) DEFAULT 'MULTIFACTURACION' NOT NULL,
	"creado_por" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
	ALTER TABLE "emisiones"
		ADD CONSTRAINT "emisiones_creado_por_user_id_fk"
		FOREIGN KEY ("creado_por") REFERENCES "user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "emision_facturas" (
	"id" serial PRIMARY KEY NOT NULL,
	"emision_id" integer NOT NULL,
	"factura_id" integer NOT NULL,
	"orden" integer
);

DO $$ BEGIN
	ALTER TABLE "emision_facturas"
		ADD CONSTRAINT "emision_facturas_emision_id_emisiones_id_fk"
		FOREIGN KEY ("emision_id") REFERENCES "emisiones"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "emision_facturas"
		ADD CONSTRAINT "emision_facturas_factura_id_facturas_id_fk"
		FOREIGN KEY ("factura_id") REFERENCES "facturas"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS "emision_facturas_emision_idx" ON "emision_facturas" USING btree ("emision_id");
CREATE INDEX IF NOT EXISTS "emision_facturas_factura_idx" ON "emision_facturas" USING btree ("factura_id");
