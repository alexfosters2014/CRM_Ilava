import { z } from 'zod';

/**
 * Capa: Validaciones — Google Drive.
 *
 * La conexión ya no recibe JSON ni IDs: se crea con OAuth. Solo se valida la
 * edición del nombre y el estado desde el panel.
 */

export const actualizarConexionDriveSchema = z
	.object({
		nombre: z.string().trim().min(1).max(120).optional(),
		activo: z.boolean().optional()
	})
	.refine((datos) => Object.keys(datos).length > 0, 'No hay cambios para aplicar');

export type CambiosConexionDrive = z.infer<typeof actualizarConexionDriveSchema>;
