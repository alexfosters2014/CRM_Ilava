-- Envío de comprobantes por mail (Fase 2b).
--
-- Separa el envío del job de captura: un lote de envío por lote de captura,
-- un mail por servicio + destino efectivo, y el detalle de cada comprobante.
-- El destino propio de una plantilla (etiqueta + correo) se copia a la factura
-- como snapshot, igual que lleva_adjuntos.

-- ---------- Cliente y plantilla ----------

ALTER TABLE "servicios" ADD COLUMN IF NOT EXISTS "envio_factura" varchar(20) NOT NULL DEFAULT 'SIEMPRE';

DO $$ BEGIN
	ALTER TABLE "servicios"
		ADD CONSTRAINT "servicios_envio_factura_chk"
		CHECK ("envio_factura" in ('SIEMPRE', 'NUNCA'));
EXCEPTION WHEN duplicate_object THEN null; END $$;

ALTER TABLE "plantillas" ADD COLUMN IF NOT EXISTS "etiqueta_envio" varchar(40);
ALTER TABLE "plantillas" ADD COLUMN IF NOT EXISTS "correo_envio" text;

ALTER TABLE "facturas" ADD COLUMN IF NOT EXISTS "etiqueta_envio" varchar(40);
ALTER TABLE "facturas" ADD COLUMN IF NOT EXISTS "correo_envio" text;

ALTER TABLE "configuracion_facturacion" ADD COLUMN IF NOT EXISTS "asunto_envio" text;
ALTER TABLE "configuracion_facturacion" ADD COLUMN IF NOT EXISTS "mensaje_envio" text;

-- ---------- Lote de envío ----------

CREATE TABLE IF NOT EXISTS "lotes_envio_facturacion" (
	"id" serial PRIMARY KEY,
	"emision_id" integer NOT NULL,
	"lote_captura_id" integer,
	"cuenta_id" integer,
	"alias_id" integer,
	"asunto" text NOT NULL,
	"mensaje" text NOT NULL,
	"estado" varchar(20) NOT NULL DEFAULT 'BORRADOR',
	"total" integer NOT NULL DEFAULT 0,
	"creado_por" text,
	"creado_en" timestamp with time zone NOT NULL DEFAULT now(),
	"iniciado_en" timestamp with time zone,
	"finalizado_en" timestamp with time zone
);

DO $$ BEGIN
	ALTER TABLE "lotes_envio_facturacion"
		ADD CONSTRAINT "lotes_envio_facturacion_emision_id_emisiones_id_fk"
		FOREIGN KEY ("emision_id") REFERENCES "emisiones"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "lotes_envio_facturacion"
		ADD CONSTRAINT "lotes_envio_facturacion_lote_captura_id_lotes_captura_id_fk"
		FOREIGN KEY ("lote_captura_id") REFERENCES "lotes_captura"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "lotes_envio_facturacion"
		ADD CONSTRAINT "lotes_envio_facturacion_cuenta_id_cuentas_correo_id_fk"
		FOREIGN KEY ("cuenta_id") REFERENCES "cuentas_correo"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "lotes_envio_facturacion"
		ADD CONSTRAINT "lotes_envio_facturacion_alias_id_cuentas_correo_alias_id_fk"
		FOREIGN KEY ("alias_id") REFERENCES "cuentas_correo_alias"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "lotes_envio_facturacion"
		ADD CONSTRAINT "lotes_envio_facturacion_creado_por_user_id_fk"
		FOREIGN KEY ("creado_por") REFERENCES "user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS "lotes_envio_facturacion_emision_idx" ON "lotes_envio_facturacion" ("emision_id");
CREATE INDEX IF NOT EXISTS "lotes_envio_facturacion_estado_idx" ON "lotes_envio_facturacion" ("estado");
CREATE INDEX IF NOT EXISTS "lotes_envio_facturacion_lote_captura_idx" ON "lotes_envio_facturacion" ("lote_captura_id");

-- ---------- Envíos (un mail por servicio + destino) ----------

CREATE TABLE IF NOT EXISTS "envios_facturacion" (
	"id" serial PRIMARY KEY,
	"lote_envio_id" integer NOT NULL,
	"servicio_id" integer NOT NULL,
	"destino_hash" varchar(64) NOT NULL,
	"etiqueta" varchar(40),
	"destinatarios" jsonb NOT NULL,
	"destinatarios_base" jsonb NOT NULL,
	"destinatarios_override" boolean NOT NULL DEFAULT false,
	"excluida_manual" boolean NOT NULL DEFAULT false,
	"asunto" text,
	"mensaje" text,
	"asunto_final" text,
	"mensaje_final" text,
	"estado" varchar(20) NOT NULL DEFAULT 'PENDIENTE',
	"mensaje_id" text,
	"intentos" integer NOT NULL DEFAULT 0,
	"error" text,
	"error_tipo" text,
	"creado_en" timestamp with time zone NOT NULL DEFAULT now(),
	"actualizado_en" timestamp with time zone NOT NULL DEFAULT now(),
	"enviado_en" timestamp with time zone
);

DO $$ BEGIN
	ALTER TABLE "envios_facturacion"
		ADD CONSTRAINT "envios_facturacion_lote_envio_id_lotes_envio_facturacion_id_fk"
		FOREIGN KEY ("lote_envio_id") REFERENCES "lotes_envio_facturacion"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "envios_facturacion"
		ADD CONSTRAINT "envios_facturacion_servicio_id_servicios_id_fk"
		FOREIGN KEY ("servicio_id") REFERENCES "servicios"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "envios_facturacion_lote_servicio_destino_uq"
	ON "envios_facturacion" ("lote_envio_id", "servicio_id", "destino_hash");
CREATE INDEX IF NOT EXISTS "envios_facturacion_lote_idx" ON "envios_facturacion" ("lote_envio_id");
CREATE INDEX IF NOT EXISTS "envios_facturacion_servicio_idx" ON "envios_facturacion" ("servicio_id");
CREATE INDEX IF NOT EXISTS "envios_facturacion_estado_idx" ON "envios_facturacion" ("estado");

-- ---------- Comprobantes de cada envío ----------

CREATE TABLE IF NOT EXISTS "envios_facturacion_comprobantes" (
	"id" serial PRIMARY KEY,
	"envio_id" integer NOT NULL,
	"factura_id" integer,
	"serie" varchar(20),
	"numero" varchar(40),
	"documento_id" integer,
	"incluida" boolean NOT NULL DEFAULT true,
	"motivo_omision" text,
	"creado_en" timestamp with time zone NOT NULL DEFAULT now()
);

DO $$ BEGIN
	ALTER TABLE "envios_facturacion_comprobantes"
		ADD CONSTRAINT "envios_facturacion_comprobantes_envio_id_envios_facturacion_id_fk"
		FOREIGN KEY ("envio_id") REFERENCES "envios_facturacion"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "envios_facturacion_comprobantes"
		ADD CONSTRAINT "envios_facturacion_comprobantes_factura_id_facturas_id_fk"
		FOREIGN KEY ("factura_id") REFERENCES "facturas"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "envios_facturacion_comprobantes"
		ADD CONSTRAINT "envios_facturacion_comprobantes_documento_id_documentos_id_fk"
		FOREIGN KEY ("documento_id") REFERENCES "documentos"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "envios_facturacion_comprobantes_envio_factura_uq"
	ON "envios_facturacion_comprobantes" ("envio_id", "factura_id");
CREATE INDEX IF NOT EXISTS "envios_facturacion_comprobantes_envio_idx"
	ON "envios_facturacion_comprobantes" ("envio_id");
CREATE INDEX IF NOT EXISTS "envios_facturacion_comprobantes_serie_numero_idx"
	ON "envios_facturacion_comprobantes" ("serie", "numero");

-- ---------- Adjuntos de cada envío (PDF capturado + manuales marcados) ----------

CREATE TABLE IF NOT EXISTS "envios_facturacion_adjuntos" (
	"id" serial PRIMARY KEY,
	"envio_id" integer NOT NULL,
	"documento_id" integer,
	"nombre" varchar(255) NOT NULL,
	"mime" varchar(120) NOT NULL DEFAULT 'application/pdf',
	"bytes" integer NOT NULL DEFAULT 0,
	"creado_en" timestamp with time zone NOT NULL DEFAULT now()
);

DO $$ BEGIN
	ALTER TABLE "envios_facturacion_adjuntos"
		ADD CONSTRAINT "envios_facturacion_adjuntos_envio_id_envios_facturacion_id_fk"
		FOREIGN KEY ("envio_id") REFERENCES "envios_facturacion"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
	ALTER TABLE "envios_facturacion_adjuntos"
		ADD CONSTRAINT "envios_facturacion_adjuntos_documento_id_documentos_id_fk"
		FOREIGN KEY ("documento_id") REFERENCES "documentos"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "envios_facturacion_adjuntos_envio_documento_uq"
	ON "envios_facturacion_adjuntos" ("envio_id", "documento_id");
CREATE INDEX IF NOT EXISTS "envios_facturacion_adjuntos_envio_idx"
	ON "envios_facturacion_adjuntos" ("envio_id");

-- ---------- Filas del lote: inclusión en vez de estado de transporte ----------
--
-- `estado_envio` mezclaba transporte e inclusión. Ahora cada comprobante
-- apunta a su envío y solo registra si viajó o no.

ALTER TABLE "lote_captura_filas" ADD COLUMN IF NOT EXISTS "envio_id" integer;
ALTER TABLE "lote_captura_filas" ADD COLUMN IF NOT EXISTS "incluida_envio" boolean NOT NULL DEFAULT true;

DO $$ BEGIN
	IF EXISTS (
		SELECT 1 FROM information_schema.columns
		WHERE table_name = 'lote_captura_filas' AND column_name = 'estado_envio'
	) THEN
		UPDATE "lote_captura_filas" SET "incluida_envio" = false WHERE "estado_envio" = 'NO_ENVIA';
		ALTER TABLE "lote_captura_filas" DROP COLUMN "estado_envio";
	END IF;
END $$;

DO $$ BEGIN
	ALTER TABLE "lote_captura_filas"
		ADD CONSTRAINT "lote_captura_filas_envio_id_envios_facturacion_id_fk"
		FOREIGN KEY ("envio_id") REFERENCES "envios_facturacion"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS "lote_captura_filas_envio_idx" ON "lote_captura_filas" ("envio_id");
