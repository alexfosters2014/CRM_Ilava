-- Novedades internas por línea de plantilla y de factura.
-- Es una nota operativa (no se imprime ni se envía al cliente) y se mantiene
-- separada de `comentario`, que es el comentario de facturación.

ALTER TABLE "plantillas_lineas" ADD COLUMN IF NOT EXISTS "novedad" text;--> statement-breakpoint
ALTER TABLE "factura_lineas" ADD COLUMN IF NOT EXISTS "novedad" text;
