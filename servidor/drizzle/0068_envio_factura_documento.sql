-- Envío por mail configurable por plantilla y factura.
--
-- El servicio sigue siendo el valor por defecto: las plantillas nuevas nacen
-- con su envio_factura, y las facturas nuevas copian el de la plantilla.
-- Cambiar la plantilla no toca facturas ya generadas; el Facturador puede
-- sobrescribirlo solo para una factura.

ALTER TABLE "plantillas" ADD COLUMN IF NOT EXISTS "envio_factura" varchar(20) NOT NULL DEFAULT 'SIEMPRE';
ALTER TABLE "facturas" ADD COLUMN IF NOT EXISTS "envio_factura" varchar(20) NOT NULL DEFAULT 'SIEMPRE';

DO $$ BEGIN
	ALTER TABLE "plantillas"
		ADD CONSTRAINT "plantillas_envio_factura_chk"
		CHECK ("envio_factura" in ('SIEMPRE', 'NUNCA'));
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "facturas"
		ADD CONSTRAINT "facturas_envio_factura_chk"
		CHECK ("envio_factura" in ('SIEMPRE', 'NUNCA'));
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Backfill: las plantillas existentes heredan la decisión de su servicio.
UPDATE "plantillas" p
SET "envio_factura" = s."envio_factura"
FROM "servicios" s
WHERE s.id = p."servicio_id"
	AND s."envio_factura" = 'NUNCA'
	AND p."envio_factura" = 'SIEMPRE';

-- Backfill: las facturas existentes heredan la decisión de su plantilla.
UPDATE "facturas" f
SET "envio_factura" = p."envio_factura"
FROM "plantillas" p
WHERE p.id = f."plantilla_id"
	AND p."envio_factura" = 'NUNCA'
	AND f."envio_factura" = 'SIEMPRE';
