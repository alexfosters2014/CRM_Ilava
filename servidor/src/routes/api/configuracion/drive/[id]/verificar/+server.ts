import { json } from '@sveltejs/kit';
import { respuestaErrorDocumentos } from '#lib/server/http/documentos.ts';
import { verificarConexionDrive } from '#lib/server/servicios/drive.ts';
import type { RequestHandler } from './$types';

/** POST /api/configuracion/drive/:id/verificar — prueba la unidad y la raíz. */
export const POST: RequestHandler = async ({ params, locals }) => {
	if (locals.usuario?.rol !== 'ADMIN') {
		return json({ error: 'Solo un administrador puede verificar Drive' }, { status: 403 });
	}

	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Conexión inválida' }, { status: 400 });
	}

	try {
		const verificacion = await verificarConexionDrive(id);
		return json({ ok: true, verificacion });
	} catch (error) {
		return respuestaErrorDocumentos(error);
	}
};
