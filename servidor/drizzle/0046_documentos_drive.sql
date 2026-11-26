-- Documentos en Google Drive: conexiones, caché de carpetas y archivos.
--
-- El CRM es la única puerta: la clave privada del service account se guarda
-- cifrada con la capa de `autenticacion/cifrado.ts` (AES-256-GCM). Los archivos
-- se referencian por ID de Drive; nunca se guardan links públicos.

CREATE TABLE IF NOT EXISTS "drive_conexiones" (
	"id" serial PRIMARY KEY NOT NULL,
	"nombre" varchar(120) NOT NULL,
	"tipo" varchar(30) DEFAULT 'SERVICE_ACCOUNT' NOT NULL,
	"client_email" varchar(320) NOT NULL,
	"private_key_id" varchar(120),
	"private_key_cifrada" text NOT NULL,
	"project_id" varchar(120),
	"shared_drive_id" varchar(120) NOT NULL,
	"root_folder_id" varchar(120) NOT NULL,
	"scope" text DEFAULT 'https://www.googleapis.com/auth/drive' NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"ultimo_error" text,
	"verificado_en" timestamp with time zone,
	"creado_por" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
	ALTER TABLE "drive_conexiones"
		ADD CONSTRAINT "drive_conexiones_creado_por_user_id_fk"
		FOREIGN KEY ("creado_por") REFERENCES "user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "drive_conexiones_nombre_uq" ON "drive_conexiones" USING btree ("nombre");
CREATE INDEX IF NOT EXISTS "drive_conexiones_activo_idx" ON "drive_conexiones" USING btree ("activo");

CREATE TABLE IF NOT EXISTS "drive_carpetas" (
	"id" serial PRIMARY KEY NOT NULL,
	"conexion_id" integer NOT NULL,
	"modulo" varchar(40) NOT NULL,
	"clave" varchar(300) NOT NULL,
	"ruta" text NOT NULL,
	"drive_folder_id" varchar(120) NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
	ALTER TABLE "drive_carpetas"
		ADD CONSTRAINT "drive_carpetas_conexion_id_drive_conexiones_id_fk"
		FOREIGN KEY ("conexion_id") REFERENCES "drive_conexiones"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "drive_carpetas_conexion_clave_uq" ON "drive_carpetas" USING btree ("conexion_id", "clave");
CREATE UNIQUE INDEX IF NOT EXISTS "drive_carpetas_conexion_folder_uq" ON "drive_carpetas" USING btree ("conexion_id", "drive_folder_id");

CREATE TABLE IF NOT EXISTS "documentos" (
	"id" serial PRIMARY KEY NOT NULL,
	"conexion_id" integer NOT NULL,
	"carpeta_id" integer NOT NULL,
	"modulo" varchar(40) NOT NULL,
	"entidad_tipo" varchar(40) NOT NULL,
	"entidad_id" integer NOT NULL,
	"periodo" varchar(7),
	"drive_file_id" varchar(120) NOT NULL,
	"nombre_original" varchar(255) NOT NULL,
	"nombre_drive" varchar(255) NOT NULL,
	"mime" varchar(120) DEFAULT 'application/pdf' NOT NULL,
	"bytes" bigint NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"reemplaza_a" integer,
	"estado" varchar(20) DEFAULT 'ACTIVO' NOT NULL,
	"creado_por" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"eliminado_en" timestamp with time zone,
	"eliminado_por" text,
	CONSTRAINT "documentos_estado_chk" CHECK ("estado" in ('ACTIVO', 'ELIMINADO')),
	CONSTRAINT "documentos_bytes_chk" CHECK ("bytes" > 0)
);

DO $$ BEGIN
	ALTER TABLE "documentos"
		ADD CONSTRAINT "documentos_conexion_id_drive_conexiones_id_fk"
		FOREIGN KEY ("conexion_id") REFERENCES "drive_conexiones"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "documentos"
		ADD CONSTRAINT "documentos_carpeta_id_drive_carpetas_id_fk"
		FOREIGN KEY ("carpeta_id") REFERENCES "drive_carpetas"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "documentos"
		ADD CONSTRAINT "documentos_reemplaza_a_documentos_id_fk"
		FOREIGN KEY ("reemplaza_a") REFERENCES "documentos"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "documentos"
		ADD CONSTRAINT "documentos_creado_por_user_id_fk"
		FOREIGN KEY ("creado_por") REFERENCES "user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "documentos"
		ADD CONSTRAINT "documentos_eliminado_por_user_id_fk"
		FOREIGN KEY ("eliminado_por") REFERENCES "user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "documentos_drive_file_uq" ON "documentos" USING btree ("drive_file_id");
CREATE UNIQUE INDEX IF NOT EXISTS "documentos_entidad_sha_uq" ON "documentos" USING btree ("modulo", "entidad_tipo", "entidad_id", "sha256") WHERE "estado" = 'ACTIVO';
CREATE INDEX IF NOT EXISTS "documentos_entidad_idx" ON "documentos" USING btree ("modulo", "entidad_tipo", "entidad_id", "estado");
CREATE INDEX IF NOT EXISTS "documentos_sha_idx" ON "documentos" USING btree ("sha256");
CREATE INDEX IF NOT EXISTS "documentos_carpeta_idx" ON "documentos" USING btree ("carpeta_id");
