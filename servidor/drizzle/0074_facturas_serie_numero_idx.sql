CREATE INDEX IF NOT EXISTS "facturas_serie_numero_norm_idx" ON "facturas" USING btree (upper(trim("serie")), trim("numero")) WHERE "eliminado_en" is null;
