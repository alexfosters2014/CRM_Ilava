-- Copias de facturas del Facturador.
--
-- Una copia mantiene la misma plantilla y el mismo período que su factura de
-- origen, así que la unicidad (plantilla_id, periodo) solo aplica a las
-- facturas creadas desde la plantilla (factura_origen_id null). De esta forma
-- la copia no bloquea futuras multifacturaciones de la plantilla original.

ALTER TABLE "facturas" ADD COLUMN IF NOT EXISTS "factura_origen_id" integer;

DO $$ BEGIN
	ALTER TABLE "facturas"
		ADD CONSTRAINT "facturas_factura_origen_id_facturas_id_fk"
		FOREIGN KEY ("factura_origen_id") REFERENCES "public"."facturas"("id")
		ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS "facturas_factura_origen_idx"
	ON "facturas" USING btree ("factura_origen_id");

DROP INDEX IF EXISTS "facturas_plantilla_periodo_uq";

CREATE UNIQUE INDEX IF NOT EXISTS "facturas_plantilla_periodo_uq"
	ON "facturas" USING btree ("plantilla_id", "periodo")
	WHERE "facturas"."eliminado_en" is null AND "facturas"."factura_origen_id" is null;
