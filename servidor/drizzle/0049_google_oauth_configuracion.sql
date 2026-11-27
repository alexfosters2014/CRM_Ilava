-- Credenciales OAuth de Google guardadas desde Configuración.
-- Una única fila (id = 1). El Client secret queda cifrado con AES-256-GCM
-- usando CORREO_CLAVE; nunca se devuelve al cliente.

CREATE TABLE IF NOT EXISTS "google_oauth_configuracion" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"client_id" text NOT NULL,
	"client_secret_cifrado" text NOT NULL,
	"actualizado_por" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
	ALTER TABLE "google_oauth_configuracion"
		ADD CONSTRAINT "google_oauth_configuracion_actualizado_por_user_id_fk"
		FOREIGN KEY ("actualizado_por") REFERENCES "user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "google_oauth_configuracion"
		ADD CONSTRAINT "google_oauth_configuracion_singleton" CHECK ("id" = 1);
EXCEPTION WHEN duplicate_object THEN null; END $$;
