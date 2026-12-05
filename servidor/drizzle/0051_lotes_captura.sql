-- Captura de emisión (Fase 2): lotes de captura.
--
-- El job de captura de una emisión: estado, fechas pedidas por el usuario,
-- archivo del diario descargado y contadores para la cola y el reporte.
-- Un solo lote activo por emisión se controla desde el servicio.

CREATE TABLE IF NOT EXISTS "lotes_captura" (
	"id" serial PRIMARY KEY NOT NULL,
	"emision_id" integer NOT NULL,
	"estado" varchar(20) DEFAULT 'ESPERA' NOT NULL,
	"fecha_desde" date,
	"fecha_hasta" date,
	"diario_archivo" varchar(300),
	"total" integer DEFAULT 0 NOT NULL,
	"matched" integer DEFAULT 0 NOT NULL,
	"revisar" integer DEFAULT 0 NOT NULL,
	"ok" integer DEFAULT 0 NOT NULL,
	"error" text,
	"creado_por" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
	ALTER TABLE "lotes_captura"
		ADD CONSTRAINT "lotes_captura_emision_id_emisiones_id_fk"
		FOREIGN KEY ("emision_id") REFERENCES "emisiones"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "lotes_captura"
		ADD CONSTRAINT "lotes_captura_creado_por_user_id_fk"
		FOREIGN KEY ("creado_por") REFERENCES "user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS "lotes_captura_emision_idx" ON "lotes_captura" USING btree ("emision_id");
CREATE INDEX IF NOT EXISTS "lotes_captura_estado_idx" ON "lotes_captura" USING btree ("estado");
