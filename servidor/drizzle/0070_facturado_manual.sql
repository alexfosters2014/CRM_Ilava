-- Facturación manual: la factura pasa por la Bandeja para la captura de
-- numeración/PDF, pero no se exporta en la planilla de multifacturación.

ALTER TABLE "facturas" ADD COLUMN IF NOT EXISTS "facturado_manual" boolean NOT NULL DEFAULT false;
