import { z } from 'zod';

/**
 * Capa: Validaciones — Google Drive.
 *
 * Valida la forma de la conexión y del service account. La verificación real
 * contra Google se hace en `servicios/drive.ts`.
 */

const correo = z
	.string()
	.trim()
	.max(320)
	.regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'El correo del service account no es válido');

export const serviceAccountJsonSchema = z.object({
	client_email: correo,
	private_key: z.string().min(100, 'La clave privada del service account es inválida'),
	private_key_id: z.string().trim().max(120).optional(),
	project_id: z.string().trim().max(120).optional()
});

export const crearConexionDriveSchema = z.object({
	nombre: z.string().trim().min(1, 'El nombre es obligatorio').max(120),
	serviceAccountJson: z
		.string()
		.trim()
		.min(1, 'Pegá el JSON del service account')
		.max(20000),
	sharedDriveId: z.string().trim().min(1, 'Falta el ID de la unidad compartida').max(120),
	rootFolderId: z.string().trim().min(1, 'Falta el ID de la carpeta raíz').max(120)
});

export const actualizarConexionDriveSchema = z
	.object({
		nombre: z.string().trim().min(1).max(120).optional(),
		serviceAccountJson: z.string().trim().min(1).max(20000).optional(),
		sharedDriveId: z.string().trim().min(1).max(120).optional(),
		rootFolderId: z.string().trim().min(1).max(120).optional(),
		activo: z.boolean().optional()
	})
	.refine((datos) => Object.keys(datos).length > 0, 'No hay cambios para aplicar');

export type DatosConexionDrive = z.infer<typeof crearConexionDriveSchema>;
export type CambiosConexionDrive = z.infer<typeof actualizarConexionDriveSchema>;
