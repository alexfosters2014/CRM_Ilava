-- Identidades de envío de Gmail.
--
-- Separa el buzón (OAuth) de la dirección From. Un alias pertenece a una sola
-- casilla (la que recibe sus respuestas), pero varios usuarios del CRM pueden
-- usarlo para enviar.

ALTER TABLE "gmail_cuentas" ADD COLUMN IF NOT EXISTS "propietario_usuario_id" text;

DO $$ BEGIN
	ALTER TABLE "gmail_cuentas"
		ADD CONSTRAINT "gmail_cuentas_propietario_usuario_id_user_id_fk"
		FOREIGN KEY ("propietario_usuario_id") REFERENCES "user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "gmail_identidades" (
	"id" serial PRIMARY KEY NOT NULL,
	"cuenta_envio_id" integer NOT NULL,
	"cuenta_recepcion_id" integer NOT NULL,
	"email" text NOT NULL,
	"nombre" text,
	"tipo" text DEFAULT 'ALIAS' NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"verificacion" text DEFAULT 'DESCONOCIDA' NOT NULL,
	"verificado_en" timestamp with time zone,
	"ultimo_error" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
	ALTER TABLE "gmail_identidades"
		ADD CONSTRAINT "gmail_identidades_cuenta_envio_id_gmail_cuentas_id_fk"
		FOREIGN KEY ("cuenta_envio_id") REFERENCES "gmail_cuentas"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "gmail_identidades"
		ADD CONSTRAINT "gmail_identidades_cuenta_recepcion_id_gmail_cuentas_id_fk"
		FOREIGN KEY ("cuenta_recepcion_id") REFERENCES "gmail_cuentas"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "gmail_identidades_email_uq" ON "gmail_identidades" USING btree ("email");
CREATE INDEX IF NOT EXISTS "gmail_identidades_envio_idx" ON "gmail_identidades" USING btree ("cuenta_envio_id");
CREATE INDEX IF NOT EXISTS "gmail_identidades_recepcion_idx" ON "gmail_identidades" USING btree ("cuenta_recepcion_id");
CREATE INDEX IF NOT EXISTS "gmail_identidades_activo_idx" ON "gmail_identidades" USING btree ("activo");

CREATE TABLE IF NOT EXISTS "usuarios_identidades" (
	"usuario_id" text NOT NULL,
	"identidad_id" integer NOT NULL,
	"predeterminada" boolean DEFAULT false NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usuarios_identidades_usuario_id_identidad_id_pk" PRIMARY KEY ("usuario_id", "identidad_id")
);

DO $$ BEGIN
	ALTER TABLE "usuarios_identidades"
		ADD CONSTRAINT "usuarios_identidades_usuario_id_user_id_fk"
		FOREIGN KEY ("usuario_id") REFERENCES "user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "usuarios_identidades"
		ADD CONSTRAINT "usuarios_identidades_identidad_id_gmail_identidades_id_fk"
		FOREIGN KEY ("identidad_id") REFERENCES "gmail_identidades"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "usuarios_identidades_predeterminada_uq"
	ON "usuarios_identidades" USING btree ("usuario_id") WHERE "predeterminada" = true;
CREATE INDEX IF NOT EXISTS "usuarios_identidades_identidad_idx" ON "usuarios_identidades" USING btree ("identidad_id");

ALTER TABLE "seguimientos_correos" ADD COLUMN IF NOT EXISTS "identidad_id" integer;

DO $$ BEGIN
	ALTER TABLE "seguimientos_correos"
		ADD CONSTRAINT "seguimientos_correos_identidad_id_gmail_identidades_id_fk"
		FOREIGN KEY ("identidad_id") REFERENCES "gmail_identidades"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS "seguimientos_correos_identidad_idx" ON "seguimientos_correos" USING btree ("identidad_id");

ALTER TABLE "ticket_correos" ADD COLUMN IF NOT EXISTS "identidad_id" integer;

DO $$ BEGIN
	ALTER TABLE "ticket_correos"
		ADD CONSTRAINT "ticket_correos_identidad_id_gmail_identidades_id_fk"
		FOREIGN KEY ("identidad_id") REFERENCES "gmail_identidades"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS "ticket_correos_identidad_idx" ON "ticket_correos" USING btree ("identidad_id");

-- Backfill: cada casilla existente gana su identidad personal. Si el email de
-- la casilla coincide con un usuario activo, se le asigna como predeterminada.
INSERT INTO "gmail_identidades"
	("cuenta_envio_id", "cuenta_recepcion_id", "email", "nombre", "tipo", "activo", "verificacion")
SELECT "id", "id", "email", "nombre", 'PERSONAL', true, 'ACEPTADA'
FROM "gmail_cuentas"
ON CONFLICT ("email") DO NOTHING;

INSERT INTO "usuarios_identidades" ("usuario_id", "identidad_id", "predeterminada")
SELECT u."id", i."id",
	NOT EXISTS (
		SELECT 1 FROM "usuarios_identidades" ui WHERE ui."usuario_id" = u."id"
	)
FROM "user" u
INNER JOIN "gmail_identidades" i ON lower(i."email") = lower(u."email")
WHERE u."activo" = true AND u."eliminado_en" IS NULL
ON CONFLICT DO NOTHING;
