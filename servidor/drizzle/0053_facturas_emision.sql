-- Captura de emisión (Fase 2): numeración y anulación en facturas.
--
-- `emitido_en`/`emitido_por` sellan cuándo y quién capturó la numeración real
-- desde Zureo; `anulada_por_nota` guarda la nota de crédito que anula el
-- comprobante (ej. `A-3486`). Los estados EMITIDA y ANULADA son valores del
-- varchar `estado`, sin restricción nueva en la base.

ALTER TABLE "facturas" ADD COLUMN IF NOT EXISTS "emitido_en" timestamp with time zone;
ALTER TABLE "facturas" ADD COLUMN IF NOT EXISTS "emitido_por" varchar(20);
ALTER TABLE "facturas" ADD COLUMN IF NOT EXISTS "anulada_por_nota" varchar(30);

CREATE INDEX IF NOT EXISTS "facturas_emitido_en_idx" ON "facturas" USING btree ("emitido_en");
