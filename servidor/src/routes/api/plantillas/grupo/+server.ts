import { json } from '@sveltejs/kit';
import { plantillasRepositorio } from '#lib/server/repositorios/index.ts';
import { asignarGrupoSchema } from '#lib/server/validaciones/plantillas.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/plantillas/grupo
 *
 * Asigna un grupo de facturación propio a un lote de plantillas sin modificar
 * el grupo del servicio. Las facturas ya creadas conservan su snapshot.
 *
 * Body: { ids: number[], grupoId: number }
 */
export const POST: RequestHandler = async ({ request }) => {
	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const validacion = asignarGrupoSchema.safeParse(cuerpo);
	if (!validacion.success) {
		return json(
			{
				error: 'Selección inválida',
				detalles: validacion.error.issues.map((issue) => ({
					campo: issue.path.join('.'),
					mensaje: issue.message
				}))
			},
			{ status: 400 }
		);
	}

	try {
		const actualizadas = await plantillasRepositorio.asignarGrupoPlantillas(
			validacion.data.ids,
			validacion.data.grupoId
		);
		return json({ actualizadas }, { status: 200 });
	} catch (error) {
		return json(
			{
				error:
					error instanceof plantillasRepositorio.ErrorPlantilla
						? error.message
						: 'No se pudo asignar el grupo a las plantillas'
			},
			{ status: 400 }
		);
	}
};
