import { json } from '@sveltejs/kit';
import { capturaRepositorio } from '#lib/server/repositorios/index.ts';
import { obtenerConexionDriveActiva } from '#lib/server/repositorios/drive.ts';
import { obtenerAccesosZureo } from '#lib/server/repositorios/configuracion.ts';
import { crearLoteCapturaSchema } from '#lib/server/validaciones/captura.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/captura/lotes — la cola de captura: emisiones con su lote y el
 * contexto (cuenta de Drive y usuario de Zureo que se usan).
 * POST /api/captura/lotes — crea un lote ESPERA para una emisión con el
 * rango de fechas pedido por el usuario.
 */
export const GET: RequestHandler = async () => {
	const [cola, drive, accesos] = await Promise.all([
		capturaRepositorio.listarColaCaptura(),
		obtenerConexionDriveActiva().catch(() => undefined),
		obtenerAccesosZureo().catch(() => null)
	]);

	return json({
		cola,
		contexto: {
			driveEmail: drive?.email ?? null,
			zureoUsuario: accesos?.usuario ?? null
		}
	});
};

export const POST: RequestHandler = async ({ request, locals }) => {
	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const validacion = crearLoteCapturaSchema.safeParse(cuerpo);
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

	const usuario = locals.usuario;
	const resultado = await capturaRepositorio.crearLote(validacion.data.emisionId, {
		fechaDesde: validacion.data.fechaDesde,
		fechaHasta: validacion.data.fechaHasta,
		creadoPor: usuario?.id ?? null
	});

	if ('error' in resultado) {
		if (resultado.error === 'YA_EXISTE_ACTIVO') {
			return json({ error: 'La emisión ya tiene un lote activo' }, { status: 409 });
		}
		return json({ error: 'Emisión no encontrada' }, { status: 404 });
	}

	return json({ id: resultado.id }, { status: 201 });
};
