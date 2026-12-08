-- Envío de cobranza por etiqueta de destino.
--
-- Un servicio con varios destinos (UTEC: MELO / MONTEVIDEO / RIVERA) manda un
-- estado de cuenta a cada etiqueta, con los mismos comprobantes y los mails
-- propios de ese destino. El ítem de la cola pasa a identificar el destino.
--
-- * `etiqueta_id` queda nullable para los lotes históricos (se crearon sin
--   etiqueta).
-- * La unicidad del ítem pasa de (lote, servicio) a (lote, servicio, etiqueta).
-- * `envios_cobranza.etiqueta` guarda el nombre del destino para el historial.

ALTER TABLE "lotes_envio_cobranza_items" ADD COLUMN IF NOT EXISTS "etiqueta_id" integer;

DO $$ BEGIN
	ALTER TABLE "lotes_envio_cobranza_items"
		ADD CONSTRAINT "lotes_envio_cobranza_items_etiqueta_id_servicios_etiquetas_id_fk"
		FOREIGN KEY ("etiqueta_id") REFERENCES "servicios_etiquetas"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

ALTER TABLE "lotes_envio_cobranza_items"
	DROP CONSTRAINT IF EXISTS "lotes_envio_cobranza_items_lote_servicio_uq";

CREATE UNIQUE INDEX IF NOT EXISTS "lotes_envio_cobranza_items_lote_servicio_etiqueta_uq"
	ON "lotes_envio_cobranza_items" ("lote_id", "servicio_id", "etiqueta_id");

CREATE INDEX IF NOT EXISTS "lotes_envio_cobranza_items_etiqueta_idx"
	ON "lotes_envio_cobranza_items" ("etiqueta_id");

ALTER TABLE "envios_cobranza" ADD COLUMN IF NOT EXISTS "etiqueta" varchar(40);
