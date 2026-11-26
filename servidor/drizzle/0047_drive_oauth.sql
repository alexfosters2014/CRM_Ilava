-- Google Drive pasa de service account a OAuth 2.0.
--
-- La conexión guarda la cuenta que autorizó y sus tokens cifrados. La carpeta
-- raíz sigue siendo obligatoria porque se crea (o encuentra) antes de insertar
-- la conexión. `shared_drive_id` queda nullable para una futura unidad
-- compartida; el flujo actual usa el My Drive de la cuenta.

ALTER TABLE "drive_conexiones" ADD COLUMN IF NOT EXISTS "email" varchar(320);
ALTER TABLE "drive_conexiones" ADD COLUMN IF NOT EXISTS "refresh_token_cifrado" text;
ALTER TABLE "drive_conexiones" ADD COLUMN IF NOT EXISTS "access_token_cifrado" text;
ALTER TABLE "drive_conexiones" ADD COLUMN IF NOT EXISTS "access_token_expira_en" timestamp with time zone;

ALTER TABLE "drive_conexiones" ALTER COLUMN "tipo" SET DEFAULT 'OAUTH';
ALTER TABLE "drive_conexiones" ALTER COLUMN "shared_drive_id" DROP NOT NULL;
ALTER TABLE "drive_conexiones" ALTER COLUMN "scope" SET DEFAULT 'https://www.googleapis.com/auth/drive';

ALTER TABLE "drive_conexiones" DROP COLUMN IF EXISTS "client_email";
ALTER TABLE "drive_conexiones" DROP COLUMN IF EXISTS "private_key_id";
ALTER TABLE "drive_conexiones" DROP COLUMN IF EXISTS "private_key_cifrada";
ALTER TABLE "drive_conexiones" DROP COLUMN IF EXISTS "project_id";

CREATE UNIQUE INDEX IF NOT EXISTS "drive_conexiones_email_uq" ON "drive_conexiones" USING btree ("email");
