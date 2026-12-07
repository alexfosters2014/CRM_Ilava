-- Etiquetas de destino por servicio.
--
-- Un servicio puede facturar y cobrar a varios destinos con nombre propio
-- (UTEC: MELO / MONTEVIDEO / RIVERA). La etiqueta vive en el SERVICIO, no en la
-- plantilla del mes: borrar la plantilla no se lleva los destinatarios y
-- reactivar el servicio los conserva.
--
-- Reglas que respeta esta migración:
-- * Todo mail pertenece a una etiqueta. Los servicios existentes quedan con
--   "General", que conserva su comportamiento actual.
-- * Un mail sigue siendo único por servicio (`servicio_id, email`): la
--   etiqueta lo clasifica, no lo duplica. Así nunca se manda dos veces la misma
--   factura a la misma dirección.
-- * Las etiquetas que ya existían como texto en las plantillas se crean y se
--   enlazan por nombre normalizado. Si la etiqueta no tenía mails propios, se
--   siembran desde `correo_envio`; si la dirección ya existía en el servicio,
--   se conserva la fila existente.
-- * Nada se borra: las etiquetas se desactivan.

-- ---------- Tabla ----------

CREATE TABLE IF NOT EXISTS "servicios_etiquetas" (
	"id" serial PRIMARY KEY,
	"servicio_id" integer NOT NULL,
	"nombre" varchar(40) NOT NULL,
	"orden" integer NOT NULL DEFAULT 0,
	"activo" boolean NOT NULL DEFAULT true,
	"creado_en" timestamp with time zone NOT NULL DEFAULT now(),
	"actualizado_en" timestamp with time zone NOT NULL DEFAULT now()
);

DO $$ BEGIN
	ALTER TABLE "servicios_etiquetas"
		ADD CONSTRAINT "servicios_etiquetas_servicio_id_servicios_id_fk"
		FOREIGN KEY ("servicio_id") REFERENCES "servicios"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Unicidad por nombre normalizado: "MELO", " Melo " y "melo" son la misma.
CREATE UNIQUE INDEX IF NOT EXISTS "servicios_etiquetas_servicio_nombre_uq"
	ON "servicios_etiquetas" ("servicio_id", lower(btrim("nombre")));

CREATE INDEX IF NOT EXISTS "servicios_etiquetas_servicio_idx"
	ON "servicios_etiquetas" ("servicio_id");

-- ---------- Etiqueta "General" para todos los servicios ----------

INSERT INTO "servicios_etiquetas" ("servicio_id", "nombre", "orden", "activo")
SELECT s."id", 'General', 0, true
FROM "servicios" s
ON CONFLICT DO NOTHING;

-- ---------- Los mails existentes pasan a "General" ----------

ALTER TABLE "servicios_emails" ADD COLUMN IF NOT EXISTS "etiqueta_id" integer;

UPDATE "servicios_emails" se
SET "etiqueta_id" = e."id"
FROM "servicios_etiquetas" e
WHERE e."servicio_id" = se."servicio_id"
	AND e."nombre" = 'General'
	AND se."etiqueta_id" IS NULL;

ALTER TABLE "servicios_emails" ALTER COLUMN "etiqueta_id" SET NOT NULL;

DO $$ BEGIN
	ALTER TABLE "servicios_emails"
		ADD CONSTRAINT "servicios_emails_etiqueta_id_servicios_etiquetas_id_fk"
		FOREIGN KEY ("etiqueta_id") REFERENCES "servicios_etiquetas"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- ---------- Etiquetas que ya existían como texto en las plantillas ----------

ALTER TABLE "plantillas" ADD COLUMN IF NOT EXISTS "etiqueta_id" integer;

INSERT INTO "servicios_etiquetas" ("servicio_id", "nombre", "orden", "activo")
SELECT DISTINCT p."servicio_id", btrim(p."etiqueta_envio"), 10, true
FROM "plantillas" p
WHERE p."etiqueta_envio" IS NOT NULL
	AND btrim(p."etiqueta_envio") <> ''
ON CONFLICT DO NOTHING;

-- Semilla: si la plantilla traía mails propios y la etiqueta quedó vacía, se
-- copian como mails de facturación. Si la dirección ya existía en el servicio,
-- se respeta la fila existente (la unicidad es por servicio).
INSERT INTO "servicios_emails" ("servicio_id", "etiqueta_id", "email", "uso", "activo")
SELECT DISTINCT e."servicio_id", e."id", lower(btrim(m."mail")), 'FACTURACION', true
FROM "servicios_etiquetas" e
JOIN "plantillas" p
	ON p."servicio_id" = e."servicio_id"
	AND lower(btrim(p."etiqueta_envio")) = lower(btrim(e."nombre"))
CROSS JOIN LATERAL regexp_split_to_table(coalesce(p."correo_envio", ''), '\s*[;,]\s*') AS m("mail")
WHERE btrim(m."mail") <> ''
	AND position('@' in m."mail") > 1
	AND NOT EXISTS (
		SELECT 1 FROM "servicios_emails" x
		WHERE x."servicio_id" = e."servicio_id"
			AND lower(x."email") = lower(btrim(m."mail"))
	)
ON CONFLICT DO NOTHING;

UPDATE "plantillas" p
SET "etiqueta_id" = e."id"
FROM "servicios_etiquetas" e
WHERE e."servicio_id" = p."servicio_id"
	AND lower(btrim(e."nombre")) = lower(btrim(p."etiqueta_envio"))
	AND p."etiqueta_envio" IS NOT NULL
	AND btrim(p."etiqueta_envio") <> ''
	AND p."etiqueta_id" IS NULL;

DO $$ BEGIN
	ALTER TABLE "plantillas"
		ADD CONSTRAINT "plantillas_etiqueta_id_servicios_etiquetas_id_fk"
		FOREIGN KEY ("etiqueta_id") REFERENCES "servicios_etiquetas"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS "plantillas_etiqueta_idx" ON "plantillas" ("etiqueta_id");

-- ---------- Facturas ya generadas: enlazar por nombre ----------

ALTER TABLE "facturas" ADD COLUMN IF NOT EXISTS "etiqueta_id" integer;

UPDATE "facturas" f
SET "etiqueta_id" = e."id"
FROM "servicios_etiquetas" e
WHERE e."servicio_id" = f."servicio_id"
	AND lower(btrim(e."nombre")) = lower(btrim(f."etiqueta_envio"))
	AND f."etiqueta_envio" IS NOT NULL
	AND btrim(f."etiqueta_envio") <> ''
	AND f."etiqueta_id" IS NULL;

DO $$ BEGIN
	ALTER TABLE "facturas"
		ADD CONSTRAINT "facturas_etiqueta_id_servicios_etiquetas_id_fk"
		FOREIGN KEY ("etiqueta_id") REFERENCES "servicios_etiquetas"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS "facturas_etiqueta_idx" ON "facturas" ("etiqueta_id");
