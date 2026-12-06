-- Backfill del catálogo para bases que ya se sembraron antes de completar el
-- seed.
--
-- Las migraciones 0012 y 0057 intentaron cargar estos datos con `UPDATE` e
-- `INSERT ... SELECT`, pero en una base nueva corren cuando los catálogos
-- todavía están vacíos, así que no encontraron filas. El seed ya lo arregla
-- para bases nuevas; esta migración corrige las que ya existen.
--
-- Todo es idempotente y defensivo: no pisa valores que el administrador haya
-- cambiado desde Configuración.

-- 1. Pares moneda → tipo de precio según Importaciones.xlsx.
INSERT INTO "monedas_tipos_precio" ("moneda_id", "tipo_precio_id")
SELECT m."id", p."id"
FROM "monedas" m, "tipos_precios" p
WHERE (m."codigo" = '$' AND p."nombre" IN ('90 días', '30 dias', '45 dias', '60 dias'))
   OR (m."codigo" = 'USD' AND p."nombre" IN ('30 dias.', '45 días'))
ON CONFLICT DO NOTHING;--> statement-breakpoint

-- 2. Abreviaturas del Diario de ventas de Zureo ("Abrevitura Diario de
--    ventas.xlsx"). Solo donde falta: si alguien ya la ajustó, se respeta.
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'NeF NCr, NeT NCr'
WHERE "nombre" = 'Nota de Crédito' AND "abreviatura_zureo" IS NULL;--> statement-breakpoint
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'DeF ND'
WHERE "nombre" = 'Nota de débito' AND "abreviatura_zureo" IS NULL;--> statement-breakpoint
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'eF VCre, eT VCre'
WHERE "nombre" = 'Venta Crédito' AND "abreviatura_zureo" IS NULL;--> statement-breakpoint
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'eF Ventaa'
WHERE "nombre" = 'Venta a Credito Exenta' AND "abreviatura_zureo" IS NULL;--> statement-breakpoint
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'NeF Notade'
WHERE "nombre" = 'Nota de Credito Exenta' AND "abreviatura_zureo" IS NULL;--> statement-breakpoint
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'eT VtaCAp, eF VtaCAp'
WHERE "nombre" = 'Venta Crédito Alarma $' AND "abreviatura_zureo" IS NULL;--> statement-breakpoint
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'NeT NCAla, NeF NCAla'
WHERE "nombre" = 'Nota de Crédito Alarma' AND "abreviatura_zureo" IS NULL;--> statement-breakpoint
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'eT VCrT, eF VCrT'
WHERE "nombre" = 'Venta Crédito Tecnología' AND "abreviatura_zureo" IS NULL;--> statement-breakpoint
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'NeF NCTec'
WHERE "nombre" = 'Nota de Crédito Tecnologia' AND "abreviatura_zureo" IS NULL;--> statement-breakpoint
UPDATE "tipos_comprobantes" SET "abreviatura_zureo" = 'eF VtaCrD, eT VtaCrD, VtaCrD'
WHERE "nombre" = 'Venta Crédito Alarma USD' AND "abreviatura_zureo" IS NULL;--> statement-breakpoint

-- 3. Colores de cabecera de los grupos. Solo si siguen con el color por
--    defecto (#3346b8): un grupo repintado a mano no se toca.
UPDATE "grupos_facturacion" SET "color_fondo" = '#0f7a5a', "color_texto" = '#ffffff'
WHERE "nombre" = 'VARIABLES' AND "color_fondo" = '#3346b8';--> statement-breakpoint
UPDATE "grupos_facturacion" SET "color_fondo" = '#be185d', "color_texto" = '#ffffff'
WHERE "nombre" = 'ALARMAS' AND "color_fondo" = '#3346b8';--> statement-breakpoint
UPDATE "grupos_facturacion" SET "color_fondo" = '#a16207', "color_texto" = '#ffffff'
WHERE "nombre" = 'INDIVIDUAL' AND "color_fondo" = '#3346b8';
