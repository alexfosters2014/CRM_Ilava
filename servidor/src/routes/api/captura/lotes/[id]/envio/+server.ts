import { json } from '@sveltejs/kit';
import { enviosFacturacionRepositorio } from '#lib/server/repositorios/index.ts';
import { ErrorEnvioFacturacion } from '#lib/server/repositorios/envios-facturacion.ts';
import {
	prepararEnvio,
	sincronizarBorradorEnvio
} from '#lib/server/servicios/envio-facturas/preparar.ts';
import { prepararEnvioSchema } from '#lib/server/validaciones/envios-facturacion.ts';
import type { RequestHandler } from './$types';

/**
 * GET  /api/captura/lotes/:id/envio — borrador de envío del lote.
 * POST /api/captura/lotes/:id/envio — (re)prepara los grupos y el borrador.
 */

function idValido(valor: string | undefined): number | null {
	const id = Number(valor);
	return Number.isInteger(id) && id > 0 ? id : null;
}

export const GET: RequestHandler = async ({ params }) => {
	const loteCapturaId = idValido(params.id);
	if (!loteCapturaId) return json({ error: 'Lote inválido' }, { status: 400 });

	let lote = await enviosFacturacionRepositorio.obtenerLoteDeCaptura(loteCapturaId);
	if (!lote) return json({ lote: null, grupos: [] });

	let grupos = await enviosFacturacionRepositorio.gruposDelLote(lote.id);
	if (lote.estado === 'BORRADOR') {
		try {
			const actualizado = await sincronizarBorradorEnvio({
				loteCapturaId,
				usuarioId: null
			});
			if (actualizado) {
				lote = (await enviosFacturacionRepositorio.obtenerLoteDeCaptura(loteCapturaId)) ?? lote;
				grupos = await enviosFacturacionRepositorio.gruposDelLote(lote.id);
			}
		} catch (error) {
			console.error(
				'[captura] no se pudo resincronizar el borrador de envío',
				loteCapturaId,
				error
			);
		}
		try {
			const adjuntosCambiaron =
				await enviosFacturacionRepositorio.sincronizarAdjuntosBorrador(
					lote.id,
					loteCapturaId
				);
			if (adjuntosCambiaron) {
				grupos = await enviosFacturacionRepositorio.gruposDelLote(lote.id);
			}
		} catch (error) {
			console.error(
				'[captura] no se pudieron sincronizar los adjuntos del borrador',
				loteCapturaId,
				error
			);
		}
	}

	return json({ lote, grupos });
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const loteCapturaId = idValido(params.id);
	if (!loteCapturaId) return json({ error: 'Lote inválido' }, { status: 400 });

	let cuerpo: unknown = {};
	try {
		cuerpo = await request.json();
	} catch {
		cuerpo = {};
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

	try {
		const resultado = await prepararEnvio({
			loteCapturaId,
			...validacion.data,
			// Rehacer el borrador relee los mails de Servicios sin perder las
			// exclusiones manuales ni los ajustes por fila.
			preservarAjustes: true,
			// `creado_por` referencia user.id: la identidad sale de la sesión, no
			// del mail (usuarioDePeticion devuelve email/nombre para auditoría).
			usuarioId: locals.usuario?.id ?? null
		});

		const lote = await enviosFacturacionRepositorio.obtenerLote(resultado.loteId);
		const grupos = lote
			? await enviosFacturacionRepositorio.gruposDelLote(lote.id)
			: [];

		const { grupos: gruposCreados, ...resto } = resultado;
		return json({ ok: true, ...resto, gruposCreados, lote, grupos });
	} catch (error) {
		if (error instanceof ErrorEnvioFacturacion) {
			return json({ error: error.message }, { status: 409 });
		}
		throw error;
	}
};
