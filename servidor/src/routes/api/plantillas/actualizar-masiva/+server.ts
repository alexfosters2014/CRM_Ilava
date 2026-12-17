import { json } from '@sveltejs/kit';
import { plantillasRepositorio } from '#lib/server/repositorios/index.ts';
import { actualizacionMasivaSchema } from '#lib/server/validaciones/plantillas.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/plantillas/actualizar-masiva
 *
 * Actualiza plantillas existentes identificadas por el ID de la planilla
 * exportada desde Plantillas. Con `aplicar: false` (o ausente) solo valida y
 * devuelve el reporte sin escribir nada. Con `aplicar: true` vuelve a validar
 * dentro de la misma transacción y aplica solo si no hay errores: si existe
 * cualquier error o inconsistencia, no se modifica ninguna plantilla.
 *
 * Body: { filas: FilaActualizacion[], aplicar?: boolean }
 */
export const POST: RequestHandler = async ({ request }) => {
	let cuerpo: unknown;

	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const validacion = actualizacionMasivaSchema.safeParse(cuerpo);
	if (!validacion.success) {
		return json(
			{
				error: 'El archivo tiene filas inválidas',
				detalles: validacion.error.issues.map((issue) => ({
					campo: issue.path.join('.'),
					mensaje: issue.message
				}))
			},
			{ status: 400 }
		);
	}

	const resultado = await plantillasRepositorio.actualizarPlantillasMasiva(
		validacion.data.filas,
		validacion.data.aplicar
	);
	return json(resultado, { status: 200 });
};
