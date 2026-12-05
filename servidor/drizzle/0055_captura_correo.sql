-- Captura de emisión (Fase 2): cuenta SMTP para el envío de comprobantes.
--
-- El envío selectivo (ENVIA/PENDIENTE) sale por una cuenta SMTP guardada en
-- Configuración → Correo; acá se elige cuál usar. Null = envíos deshabilitados
-- (las filas quedan PENDIENTE con error claro).

ALTER TABLE "configuracion_facturacion" ADD COLUMN IF NOT EXISTS "correo_cuenta_id" integer;

DO $$ BEGIN
	ALTER TABLE "configuracion_facturacion"
		ADD CONSTRAINT "configuracion_facturacion_correo_cuenta_id_cuentas_correo_id_fk"
		FOREIGN KEY ("correo_cuenta_id") REFERENCES "cuentas_correo"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
