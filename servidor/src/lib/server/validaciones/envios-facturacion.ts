import { z } from 'zod';
import { normalizarDestinos } from '../servicios/envio-facturas/agrupar.ts';
import { emailsInvalidos } from '../servicios/emails.ts';

/**
 * Capa: Validaciones — envío de comprobantes por mail (Fase 2b).
 */

/** Preparar el borrador: los tres campos son opcionales (hay defaults). */
export const prepararEnvioSchema = z.object({
	asunto: z.string().trim().max(300, 'El asunto admite hasta 300 caracteres').nullish(),
	mensaje: z.string().trim().max(8000, 'El mensaje admite hasta 8000 caracteres').nullish(),
	cuentaId: z.number().int().positive('La cuenta de correo es inválida').nullish(),
	aliasId: z.number().int().positive('El alias de correo es inválido').nullish()
});

/** Override de un envío: destinatarios, asunto y mensaje. */
export const actualizarEnvioSchema = z
	.object({
		destinatarios: z
			.union([z.string(), z.array(z.string())])
			.optional()
			.transform((valor) => (valor === undefined ? undefined : normalizarDestinos(valor)))
			.refine(
				(mails) => mails === undefined || (mails.length > 0 && emailsInvalidos(mails).length === 0),
				'Ingresá al menos un mail de destino válido'
			),
		/** Vuelve a los mails heredados del servicio/plantilla. */
		resetDestinatarios: z.boolean().optional(),
		/** Excluir o reincorporar el envío a este lote. */
		incluir: z.boolean().optional(),
		asunto: z.string().trim().max(300, 'El asunto admite hasta 300 caracteres').nullish(),
		mensaje: z.string().trim().max(8000, 'El mensaje admite hasta 8000 caracteres').nullish()
	})
	.refine((datos) => Object.keys(datos).length > 0, 'No hay cambios para guardar');

export type PrepararEnvio = z.infer<typeof prepararEnvioSchema>;
export type ActualizarEnvio = z.infer<typeof actualizarEnvioSchema>;
