-- Un mail puede pertenecer a varias etiquetas del servicio.
--
-- Antes cada fila de `servicios_emails` tenía un único `etiqueta_id`. Ahora la
-- pertenencia vive en la tabla puente `servicios_emails_etiquetas`, así un
-- correo general puede estar en todas las etiquetas y uno específico solo en la
-- suya. El `uso` (facturación / cobranza) sigue siendo del mail, no de la
-- etiqueta. La migración conserva la etiqueta actual de cada mail.

CREATE TABLE IF NOT EXISTS "servicios_emails_etiquetas" (
	"id" serial PRIMARY KEY,
	"email_id" integer NOT NULL,
	"etiqueta_id" integer NOT NULL,
	"creado_en" timestamp with time zone NOT NULL DEFAULT now()
);

DO $$ BEGIN
	ALTER TABLE "servicios_emails_etiquetas"
		ADD CONSTRAINT "servicios_emails_etiquetas_email_id_servicios_emails_id_fk"
		FOREIGN KEY ("email_id") REFERENCES "servicios_emails"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "servicios_emails_etiquetas"
		ADD CONSTRAINT "servicios_emails_etiquetas_etiqueta_id_servicios_etiquetas_id_fk"
		FOREIGN KEY ("etiqueta_id") REFERENCES "servicios_etiquetas"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "servicios_emails_etiquetas_email_etiqueta_uq"
	ON "servicios_emails_etiquetas" ("email_id", "etiqueta_id");

CREATE INDEX IF NOT EXISTS "servicios_emails_etiquetas_etiqueta_idx"
	ON "servicios_emails_etiquetas" ("etiqueta_id");

INSERT INTO "servicios_emails_etiquetas" ("email_id", "etiqueta_id")
SELECT "id", "etiqueta_id"
FROM "servicios_emails"
WHERE "etiqueta_id" IS NOT NULL
ON CONFLICT DO NOTHING;

ALTER TABLE "servicios_emails"
	DROP CONSTRAINT IF EXISTS "servicios_emails_etiqueta_id_servicios_etiquetas_id_fk";

ALTER TABLE "servicios_emails" DROP COLUMN IF EXISTS "etiqueta_id";
