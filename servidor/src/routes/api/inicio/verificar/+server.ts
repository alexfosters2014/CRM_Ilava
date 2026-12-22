import { json } from '@sveltejs/kit';
import { verificarIntegracionesYEstado } from '#lib/server/servicios/inicio-verificacion.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/inicio/verificar
 *
 * Verificación real y liviana de credenciales e integraciones (Drive, Gmail y
 * SMTP) disparada por un ADMIN al entrar por primera vez en el día o desde el
 * botón "Verificar ahora" de Inicio. Devuelve el estado completo actualizado.
 */
export const POST: RequestHandler = async ({ locals }) => {
	const usuario = locals.usuario;
	if (!usuario) {
		return json({ error: 'Sesión inválida o usuario desactivado' }, { status: 401 });
	}
	if (!usuario.admin) {
		return json(
			{ error: 'Solo un administrador puede verificar las credenciales' },
			{ status: 403 }
		);
	}

	try {
		return json(await verificarIntegracionesYEstado());
	} catch (error) {
		console.error('[inicio] no se pudo completar la verificación de credenciales:', error);
		return json(
			{ error: 'No se pudo completar la verificación de credenciales.' },
			{ status: 500 }
		);
	}
};
