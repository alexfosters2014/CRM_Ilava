import { json } from '@sveltejs/kit';
import { respuestaErrorGmail, respuestaValidacion } from '#lib/server/http/gmail.ts';
import { accessTokenDeCuenta } from '#lib/server/repositorios/gmail.ts';
import { sincronizarIdentidadesCuenta } from '#lib/server/repositorios/gmail-identidades.ts';
import { sincronizarIdentidadesSchema } from '#lib/server/validaciones/gmail.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/gmail/admin/identidades/sincronizar
 *
 * Lee los send-as de la casilla y crea/actualiza las identidades. No modifica
 * la configuración de Gmail: el alias debe existir como "Enviar como".
 */
export const POST: RequestHandler = async ({ request }) => {
	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}
	const validacion = sincronizarIdentidadesSchema.safeParse(cuerpo);
	if (!validacion.success) return respuestaValidacion(validacion.error);

	try {
		const token = await accessTokenDeCuenta(validacion.data.cuentaId);
		const identidades = await sincronizarIdentidadesCuenta(validacion.data.cuentaId, token);
		return json({ ok: true, identidades });
	} catch (error) {
		return respuestaErrorGmail(error);
	}
};
