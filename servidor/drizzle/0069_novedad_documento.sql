-- Novedades internas a nivel documento: por plantilla y por factura.
-- Antes vivían en cada línea; se consolidan en la cabecera (unidas por salto
-- de línea si una plantilla/factura tenía novedades en varias líneas) y se
-- eliminan de las líneas.

ALTER TABLE "plantillas" ADD COLUMN IF NOT EXISTS "novedad" text;--> statement-breakpoint
ALTER TABLE "facturas" ADD COLUMN IF NOT EXISTS "novedad" text;--> statement-breakpoint

UPDATE "plantillas" p
SET "novedad" = sub."novedad"
FROM (
	SELECT
		"plantilla_id",
		array_to_string(array_agg(DISTINCT btrim("novedad") ORDER BY btrim("novedad")), E'\n') AS "novedad"
	FROM "plantillas_lineas"
	WHERE "novedad" IS NOT NULL AND btrim("novedad") <> ''
	GROUP BY "plantilla_id"
) sub
WHERE sub."plantilla_id" = p."id"
	AND p."novedad" IS NULL;--> statement-breakpoint

UPDATE "facturas" f
SET "novedad" = sub."novedad"
FROM (
	SELECT
		"factura_id",
		array_to_string(array_agg(DISTINCT btrim("novedad") ORDER BY btrim("novedad")), E'\n') AS "novedad"
	FROM "factura_lineas"
	WHERE "novedad" IS NOT NULL AND btrim("novedad") <> ''
	GROUP BY "factura_id"
) sub
WHERE sub."factura_id" = f."id"
	AND f."novedad" IS NULL;--> statement-breakpoint

ALTER TABLE "plantillas_lineas" DROP COLUMN IF EXISTS "novedad";--> statement-breakpoint
ALTER TABLE "factura_lineas" DROP COLUMN IF EXISTS "novedad";
