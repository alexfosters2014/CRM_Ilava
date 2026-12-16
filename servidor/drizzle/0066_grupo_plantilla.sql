-- Grupo de facturaci��n propio de la plantilla.
--
-- Null = la plantilla hereda el grupo del servicio (comportamiento hist��rico).
-- Al asignar un grupo desde Plantillas se guarda aqu�� sin modificar el servicio.

ALTER TABLE "plantillas" ADD COLUMN IF NOT EXISTS "grupo_id" integer;--> statement-breakpoint

DO $$ BEGIN
	ALTER TABLE "plantillas"
		ADD CONSTRAINT "plantillas_grupo_id_grupos_facturacion_id_fk"
		FOREIGN KEY ("grupo_id") REFERENCES "public"."grupos_facturacion"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "plantillas_grupo_idx" ON "plantillas" USING btree ("grupo_id");
