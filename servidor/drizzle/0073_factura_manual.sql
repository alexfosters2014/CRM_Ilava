-- Facturas manuales: alta desde cero en el Facturador, sin plantilla.
--
-- Una factura manual tiene `plantilla_id = null`, no copia de otra factura y se
-- marca con `facturado_manual = true` (el mismo flag que ya usa el circuito
-- para no exportarla en la planilla de multifacturación). El CHECK de origen
-- asegura que no existan facturas huérfanas: o vienen de plantilla, o son
-- copia de otra factura, o son manuales.

ALTER TABLE "facturas" ALTER COLUMN "plantilla_id" DROP NOT NULL;

DROP INDEX IF EXISTS "facturas_plantilla_periodo_uq";

CREATE UNIQUE INDEX IF NOT EXISTS "facturas_plantilla_periodo_uq"
	ON "facturas" USING btree ("plantilla_id", "periodo")
	WHERE "facturas"."eliminado_en" is null
		AND "facturas"."factura_origen_id" is null
		AND "facturas"."plantilla_id" is not null;

DO $$ BEGIN
	ALTER TABLE "facturas"
		ADD CONSTRAINT "facturas_origen_chk"
		CHECK ("plantilla_id" is not null OR "factura_origen_id" is not null OR "facturado_manual" = true);
EXCEPTION WHEN duplicate_object THEN null; END $$;
