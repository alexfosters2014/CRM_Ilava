-- Segunda abreviatura de los tipos de comprobante: la que usa el Diario de
-- ventas de Zureo (captura de emisión, Fase 2).
--
-- Un tipo puede salir con más de una abreviatura según el comprobante
-- (e-Factura / e-Ticket, nota de crédito física / ticket). Se guardan
-- separadas por coma y el matcher acepta cualquiera de ellas.

ALTER TABLE "tipos_comprobantes" ADD COLUMN IF NOT EXISTS "abreviatura_zureo" varchar(120);

-- Asignación según "Abrevitura Diario de ventas.xlsx".
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'NeF NCr, NeT NCr' WHERE "nombre" = 'Nota de Crédito';
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'DeF ND' WHERE "nombre" = 'Nota de débito';
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'eF VCre, eT VCre' WHERE "nombre" = 'Venta Crédito';
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'eF Ventaa' WHERE "nombre" = 'Venta a Credito Exenta';
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'NeF Notade' WHERE "nombre" = 'Nota de Credito Exenta';
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'eT VtaCAp, eF VtaCAp' WHERE "nombre" = 'Venta Crédito Alarma $';
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'NeT NCAla, NeF NCAla' WHERE "nombre" = 'Nota de Crédito Alarma';
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'eT VCrT, eF VCrT' WHERE "nombre" = 'Venta Crédito Tecnología';
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'NeF NCTec' WHERE "nombre" = 'Nota de Crédito Tecnologia';
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'eF VtaCrD, eT VtaCrD, VtaCrD' WHERE "nombre" = 'Venta Crédito Alarma USD';
