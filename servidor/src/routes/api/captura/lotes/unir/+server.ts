import { json } from '@sveltejs/kit';
import { capturaRepositorio } from '#lib/server/repositorios/index.ts';
import { unirLotesCapturaSchema } from '#lib/server/validaciones/captura.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/captura/lotes/unir
 *
 * Une dos o más lotes de captura (emisiones) en uno solo. Solo se permite si
 * ninguno arrancó el proceso de captura de numeración y PDF.
 */
export const POST: RequestHandler = async ({ request }) => {
	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const validacion = unirLotesCapturaSchema.safeParse(cuerpo);
	if (!validacion.success) {
		return json(
			{
				error: 'Datos inválidos',
				detalles: validacion.error.issues.map((issue) => ({
					campo: issue.path.join('.'),
					mensaje: issue.message
				}))
			},
			{ status: 400 }
		);
	}

	const resultado = await capturaRepositorio.unirEmisiones(validacion.data);

	if ('error' in resultado) {
		if (resultado.error === 'CAPTURA_INICIADA') {
			const detalle = resultado.emisiones.map((id) => `E-${id}`).join(', ');
			return json(
				{
					error: `No se pueden unir lotes que ya iniciaron la captura: ${detalle}`,
					emisiones: resultado.emisiones
				},
				{ status: 409 }
			);
		}
		return json({ error: 'Emisión no encontrada' }, { status: 404 });
	}

	return json(resultado, { status: 200 });
};
