import { json } from '@sveltejs/kit';
import { emailsServicioRepositorio } from '#lib/server/repositorios/index.ts';
import { usuarioDePeticion } from '#lib/server/autenticacion/usuario.ts';
import { esUsoEmail } from '#lib/server/servicios/emails.ts';
import type { RequestHandler } from './$types';

/**
 * PATCH /api/emails/:id — cambia el uso y/o las etiquetas de un mail.
 * Body: {
 *   uso?: 'COMPARTIDO' | 'FACTURACION' | 'COBRANZA',
 *   etiquetaId?: number,
 *   etiquetaOrigenId?: number
 * }
 *
 * Con `etiquetaId` suma el mail a esa etiqueta (copia). Si también viene
 * `etiquetaOrigenId`, lo mueve: lo quita solo de la etiqueta de origen.
 */
export const PATCH: RequestHandler = async ({ params, request }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) return json({ error: 'ID inválido' }, { status: 400 });
	const cuerpo = await request.json().catch(() => null);
	const usuario = await usuarioDePeticion(request, cuerpo?.usuario);

	const tocaUso = cuerpo?.uso !== undefined;
	const tocaEtiqueta = cuerpo?.etiquetaId !== undefined;
	if (!tocaUso && !tocaEtiqueta) {
		return json({ error: 'No hay cambios para aplicar' }, { status: 400 });
	}
	if (tocaUso && !esUsoEmail(cuerpo.uso)) {
		return json({ error: 'Destino de email inválido' }, { status: 400 });
	}
	const etiquetaId = tocaEtiqueta ? Number(cuerpo.etiquetaId) : undefined;
	if (tocaEtiqueta && (!Number.isInteger(etiquetaId) || Number(etiquetaId) <= 0)) {
		return json({ error: 'etiquetaId inválido' }, { status: 400 });
	}
	const tocaOrigen = cuerpo?.etiquetaOrigenId !== undefined && cuerpo?.etiquetaOrigenId !== null;
	const etiquetaOrigenId = tocaOrigen ? Number(cuerpo.etiquetaOrigenId) : undefined;
	if (tocaOrigen && (!Number.isInteger(etiquetaOrigenId) || Number(etiquetaOrigenId) <= 0)) {
		return json({ error: 'etiquetaOrigenId inválido' }, { status: 400 });
	}
	if (tocaOrigen && !tocaEtiqueta) {
		return json({ error: 'etiquetaOrigenId requiere etiquetaId' }, { status: 400 });
	}

	try {
		let email: Awaited<ReturnType<typeof emailsServicioRepositorio.cambiarUsoEmail>> | undefined;
		if (tocaUso) {
			email = await emailsServicioRepositorio.cambiarUsoEmail(id, cuerpo.uso, usuario);
		}
		if (tocaEtiqueta) {
			email = await emailsServicioRepositorio.cambiarEtiquetaEmail(
				id,
				Number(etiquetaId),
				usuario,
				etiquetaOrigenId
			);
		}
		if (!email) return json({ error: 'No hay cambios para aplicar' }, { status: 400 });
		return json(email);
	} catch (error) {
		return json({ error: error instanceof Error ? error.message : 'No se pudo cambiar' }, { status: 400 });
	}
};

/**
 * DELETE /api/emails/:id?etiquetaId=7 — quita el mail solo de esa etiqueta.
 * DELETE /api/emails/:id?lista=COBRANZA — quita de un listado (legado).
 *
 * Sin parámetros, da de baja el mail completo. Con `lista`, si era compartido
 * queda en el otro listado (sigue recibiendo el proceso restante).
 */
export const DELETE: RequestHandler = async ({ params, request, url }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) return json({ error: 'ID inválido' }, { status: 400 });
	const etiquetaParam = url.searchParams.get('etiquetaId');
	if (etiquetaParam !== null) {
		const etiquetaId = Number(etiquetaParam);
		if (!Number.isInteger(etiquetaId) || etiquetaId <= 0) {
			return json({ error: 'etiquetaId inválido' }, { status: 400 });
		}
		try {
			const email = await emailsServicioRepositorio.quitarEtiquetaEmail(
				id,
				etiquetaId,
				await usuarioDePeticion(request)
			);
			return json(email);
		} catch (error) {
			return json(
				{ error: error instanceof Error ? error.message : 'No se pudo quitar de la etiqueta' },
				{ status: 400 }
			);
		}
	}
	const listaParam = url.searchParams.get('lista');
	const lista: 'COBRANZA' | 'FACTURACION' | null =
		listaParam === 'COBRANZA' || listaParam === 'FACTURACION' ? listaParam : null;
	if (listaParam && !lista) {
		return json({ error: 'Listado inválido' }, { status: 400 });
	}
	try {
		if (lista) {
			const resultado = await emailsServicioRepositorio.quitarEmailDeLista(
				id,
				lista,
				await usuarioDePeticion(request)
			);
			return json(resultado);
		}
		const eliminado = await emailsServicioRepositorio.eliminarEmailServicio(
			id,
			await usuarioDePeticion(request)
		);
		return eliminado ? json({ eliminado: true }) : json({ error: 'Email no encontrado' }, { status: 404 });
	} catch (error) {
		return json({ error: error instanceof Error ? error.message : 'No se pudo quitar' }, { status: 400 });
	}
};
