ALTER TABLE "configuracion_visual" ADD COLUMN "preset" varchar(32) DEFAULT 'bonanza' NOT NULL;--> statement-breakpoint
ALTER TABLE "configuracion_visual" DROP COLUMN "fila_par_fondo";--> statement-breakpoint
ALTER TABLE "configuracion_visual" DROP COLUMN "fila_par_texto";--> statement-breakpoint
ALTER TABLE "configuracion_visual" DROP COLUMN "fila_impar_fondo";--> statement-breakpoint
ALTER TABLE "configuracion_visual" DROP COLUMN "fila_impar_texto";--> statement-breakpoint
ALTER TABLE "configuracion_visual" DROP COLUMN "tabla_linea_color";--> statement-breakpoint
ALTER TABLE "configuracion_visual" DROP COLUMN "tabla_linea_grosor";--> statement-breakpoint
ALTER TABLE "configuracion_visual" DROP COLUMN "fila_padding_y";--> statement-breakpoint
ALTER TABLE "configuracion_visual" DROP COLUMN "lista_linea_color";--> statement-breakpoint
ALTER TABLE "configuracion_visual" DROP COLUMN "lista_linea_grosor";
