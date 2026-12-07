import { json } from '@sveltejs/kit';
import { enviosFacturacionRepositorio } from '#lib/server/repositorios/index.ts';
import { buscarIdentidadCorreo } from '#lib/server/repositorios/correo.ts';
import { prepararEnvioSchema } from '#lib/server/validaciones/envios-facturacion.ts';
import type { RequestHandler } from './$types';

/** GET /api/envios-facturacion/lote/:id — lote y grupos para seguimiento. */
export const GET: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) return json({ error: 'Lote inválido' }, { status: 400 });

	const lote = await enviosFacturacionRepositorio.obtenerLote(id);
	if (!lote) return json({ error: 'Lote no encontrado' }, { status: 404 });

	const grupos = await enviosFacturacionRepositorio.gruposDelLote(id);
	return json({ lote, grupos });
};

/** PATCH /api/envios-facturacion/lote/:id — asunto/mensaje global del borrador. */
export const PATCH: RequestHandler = async ({ params, request }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) return json({ error: 'Lote inválido' }, { status: 400 });

	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const validacion = prepararEnvioSchema.safeParse(cuerpo);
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

	let remitente: { cuentaId: number; aliasId: number | null } | null = null;
	if (validacion.data.cuentaId !== undefined || validacion.data.aliasId !== undefined) {
		remitente = await buscarIdentidadCorreo(
			validacion.data.cuentaId ?? 0,
			validacion.data.aliasId ?? null
		);
		if (!remitente) {
			return json(
				{ error: 'Elegí un remitente válido: la cuenta o el alias no están activos' },
				{ status: 400 }
			);
		}
	}

	const actualizado = await enviosFacturacionRepositorio.actualizarMensajeLote(id, {
		...(validacion.data.asunto ? { asunto: validacion.data.asunto } : {}),
		...(validacion.data.mensaje ? { mensaje: validacion.data.mensaje } : {}),
		...(remitente ? { cuentaId: remitente.cuentaId, aliasId: remitente.aliasId } : {})
	});
	if (!actualizado) {
		return json({ error: 'El lote no existe o ya no es un borrador' }, { status: 409 });
	}

	const lote = await enviosFacturacionRepositorio.obtenerLote(id);
	const grupos = await enviosFacturacionRepositorio.gruposDelLote(id);
	return json({ ok: true, lote, grupos });
};
