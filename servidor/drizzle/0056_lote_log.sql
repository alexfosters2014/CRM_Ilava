-- Captura de emisión (Fase 2): log de actividad del lote.
--
-- Cada fase del job agrega líneas de actividad (diario, matcheo, PDFs,
-- envío, cierre) para que la pantalla de la cola muestre qué está pasando
-- aunque el proceso corra en segundo plano.

ALTER TABLE "lotes_captura" ADD COLUMN IF NOT EXISTS "log" text;
