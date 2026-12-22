import { z } from 'zod';
import {
	ENTIDADES_DOCUMENTO,
	MODULOS_DOCUMENTO
} from '../base-datos/esquemas/documentos.ts';

/**
 * Capa: Validaciones — documentos.
 *
 * Solo valida la forma que llega por HTTP. La existencia de la entidad, el
 * permiso del módulo y la subida a Drive se resuelven en los servicios.
 */

/**
 * Llega como texto desde multipart (`true`/`false`). Se acepta también un
 * booleano para llamadas internas/tests. Ojo: no usar `z.coerce.boolean()`
 * porque el string `"false"` se convertiría en `true`.
 */
const booleanoFormulario = z
	.union([z.boolean(), z.enum(['true', 'false'])])
	.transform((valor) => valor === true || valor === 'true');

export const subirDocumentoSchema = z.object({
	modulo: z.enum(MODULOS_DOCUMENTO),
	entidadTipo: z.enum(ENTIDADES_DOCUMENTO),
	entidadId: z.coerce.number().int().positive('La entidad es inválida'),
	periodo: z
		.string()
		.regex(/^\d{4}-\d{2}$/, 'El período debe tener el formato AAAA-MM')
		.nullish(),
	reemplazaA: z.coerce.number().int().positive().nullish(),
	// Bandera "Enviar por mail" del documento. Si no viene, el servicio usa false.
	enviarPorCorreo: booleanoFormulario.optional()
});

export const actualizarEnvioDocumentoSchema = z.object({
	enviarPorCorreo: z.boolean()
});

export const listarDocumentosQuerySchema = z.object({
	modulo: z.enum(MODULOS_DOCUMENTO),
	entidadTipo: z.enum(ENTIDADES_DOCUMENTO),
	entidadId: z.coerce.number().int().positive('La entidad es inválida')
});

export type DatosSubidaDocumento = z.infer<typeof subirDocumentoSchema>;
export type ConsultaDocumentos = z.infer<typeof listarDocumentosQuerySchema>;
