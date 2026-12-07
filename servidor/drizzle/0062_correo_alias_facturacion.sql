-- Remitente por defecto del envío de comprobantes: cuenta SMTP + alias opcional.
--
-- El alias es solo el destino del encabezado From; el envío sigue saliendo por
-- la cuenta (su credencial). Null = se usa el mail principal de la cuenta.

ALTER TABLE "configuracion_facturacion" ADD COLUMN IF NOT EXISTS "correo_alias_id" integer;

DO $$ BEGIN
	ALTER TABLE "configuracion_facturacion"
		ADD CONSTRAINT "configuracion_facturacion_correo_alias_id_cuentas_correo_alias_id_fk"
		FOREIGN KEY ("correo_alias_id") REFERENCES "cuentas_correo_alias"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
