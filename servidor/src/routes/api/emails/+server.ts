import { json } from '@sveltejs/kit';
import { emailsServicioRepositorio } from '#lib/server/repositorios/index.ts';
import { usuarioDePeticion } from '#lib/server/autenticacion/usuario.ts';
import { esUsoEmail } from '#lib/server/servicios/emails.ts';
import type { RequestHandler } from './$types';

/** GET /api/emails?servicioId=123 — mails activos con destino y modo derivado. */
export const GET: RequestHandler = async ({ url }) => {
	const servicioId = Number(url.searchParams.get('servicioId'));
	if (!Number.isInteger(servicioId) || servicioId <= 0) {
		return json({ error: 'servicioId inválido' }, { status: 400 });
	}
	return json(await emailsServicioRepositorio.listarEmailsServicio(servicioId));
};

/**
 * POST /api/emails
 * Body: { servicioId, emails: "luis@x.com; marta@y.com", uso?, etiquetaId?, etiquetaIds? }
 *
 * `uso` debe ser COMPARTIDO, FACTURACION o COBRANZA (por defecto COBRANZA).
 * `etiquetaIds` agrega el mismo mail a varias etiquetas del servicio;
 * `etiquetaId` mantiene la compatibilidad con un solo destino. Sin ninguno van
 * a "General". Acepta varios mails separados por `;`, `,` o salto de línea.
 */
export const POST: RequestHandler = async ({ request }) => {
	const cuerpo = await request.json().catch(() => null);
	const servicioId = Number(cuerpo?.servicioId);
	if (!Number.isInteger(servicioId) || servicioId <= 0) {
		return json({ error: 'servicioId inválido' }, { status: 400 });
	}
	const uso = esUsoEmail(cuerpo?.uso) ? cuerpo.uso : 'COBRANZA';
	const etiquetaId =
		cuerpo?.etiquetaId === undefined || cuerpo?.etiquetaId === null
			? undefined
			: Number(cuerpo.etiquetaId);
	if (etiquetaId !== undefined && (!Number.isInteger(etiquetaId) || etiquetaId <= 0)) {
		return json({ error: 'etiquetaId inválido' }, { status: 400 });
	}
	let etiquetaIds: number[] | undefined;
	if (cuerpo?.etiquetaIds !== undefined && cuerpo?.etiquetaIds !== null) {
		if (!Array.isArray(cuerpo.etiquetaIds) || cuerpo.etiquetaIds.length === 0) {
			return json({ error: 'etiquetaIds inválido' }, { status: 400 });
		}
		const ids: number[] = cuerpo.etiquetaIds.map((id: unknown) => Number(id));
		if (ids.some((id) => !Number.isInteger(id) || id <= 0)) {
			return json({ error: 'etiquetaIds inválido' }, { status: 400 });
		}
		etiquetaIds = ids;
	}
	const crudo: string = Array.isArray(cuerpo?.emails)
		? cuerpo.emails.join(';')
		: String(cuerpo?.emails ?? cuerpo?.email ?? '');
	const emails: string[] = crudo
		.split(/[,;\n]/)
		.map((email: string) => email.trim())
		.filter(Boolean);
	try {
		const resultado = await emailsServicioRepositorio.agregarEmailsServicio(
			servicioId,
			emails,
			uso,
			await usuarioDePeticion(request, cuerpo?.usuario),
			etiquetaId,
			etiquetaIds
		);
		return json({ ...resultado, uso }, { status: 201 });
	} catch (error) {
		return json({ error: error instanceof Error ? error.message : 'No se pudo agregar' }, { status: 400 });
	}
};
