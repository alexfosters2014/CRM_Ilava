-- Adjuntos por factura con marca de envío por correo.
--
-- `enviar_por_correo`: solo los documentos marcados se adjuntan al correo de
-- la factura. `origen` distingue los archivos subidos a mano (MANUAL) del PDF
-- que archiva la captura de Zureo (CAPTURA).
--
-- `lleva_adjuntos` en plantillas se copia a la factura: cuando está en true,
-- la factura exige al menos un documento MANUAL marcado antes de pasar a la
-- Bandeja o de enviarse por correo.

ALTER TABLE "documentos" ADD COLUMN IF NOT EXISTS "enviar_por_correo" boolean NOT NULL DEFAULT false;
ALTER TABLE "documentos" ADD COLUMN IF NOT EXISTS "origen" varchar(20) NOT NULL DEFAULT 'MANUAL';

ALTER TABLE "documentos" DROP CONSTRAINT IF EXISTS "documentos_origen_chk";
ALTER TABLE "documentos" ADD CONSTRAINT "documentos_origen_chk" CHECK ("origen" in ('MANUAL', 'CAPTURA'));

ALTER TABLE "plantillas" ADD COLUMN IF NOT EXISTS "lleva_adjuntos" boolean NOT NULL DEFAULT false;
ALTER TABLE "facturas" ADD COLUMN IF NOT EXISTS "lleva_adjuntos" boolean NOT NULL DEFAULT false;

-- Backfill: el PDF que archivó la captura es el comprobante de la factura.
-- Queda marcado para envío y con origen CAPTURA; los adjuntos manuales
-- existentes conservan origen MANUAL y no se marcan automáticamente.
UPDATE "documentos" d
SET "enviar_por_correo" = true,
    "origen" = 'CAPTURA'
WHERE EXISTS (
  SELECT 1
  FROM "lote_captura_filas" f
  WHERE f."documento_id" = d."id"
);
