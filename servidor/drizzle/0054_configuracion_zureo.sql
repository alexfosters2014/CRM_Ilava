-- Captura de emisión (Fase 2): accesos a Zureo en configuracion_facturacion.
--
-- URL de la página, RUT de la empresa, usuario y contraseña CIFRADA con
-- AES-256-GCM usando CORREO_CLAVE (misma capa que los secretos OAuth y los
-- tokens de Drive/Gmail). La contraseña nunca se devuelve al navegador ni
-- viaja en claro al worker.

ALTER TABLE "configuracion_facturacion" ADD COLUMN IF NOT EXISTS "zureo_url" varchar(200);
ALTER TABLE "configuracion_facturacion" ADD COLUMN IF NOT EXISTS "zureo_rut" varchar(30);
ALTER TABLE "configuracion_facturacion" ADD COLUMN IF NOT EXISTS "zureo_usuario" varchar(120);
ALTER TABLE "configuracion_facturacion" ADD COLUMN IF NOT EXISTS "zureo_password_cifrada" text;
