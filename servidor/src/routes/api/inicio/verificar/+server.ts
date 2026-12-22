import { json } from '@sveltejs/kit';
import { verificarIntegracionesYEstado } from '#lib/server/servicios/inicio-verificacion.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/inicio/verificar
 *
 * Verificación real y liviana de credenciales e integraciones (Drive, Gmail y
 * SMTP) disparada por cualquier usuario al entrar por primera vez en el día
 * (también la usa el botón "Verificar ahora" de Inicio, visible para ADMIN).
 * Devuelve el estado actualizado: detalle completo para ADMIN y aviso escueto
 * para el resto de los usuarios.
 */
export const POST: RequestHandler = async ({ locals }) => {
	const usuario = locals.usuario;
	if (!usuario) {
		return json({ error: 'Sesión inválida o usuario desactivado' }, { status: 401 });
	}

	try {
		return json(await verificarIntegracionesYEstado(usuario.admin));
	} catch (error) {
		console.error('[inicio] no se pudo completar la verificación de credenciales:', error);
		return json(
			{ error: 'No se pudo completar la verificación de credenciales.' },
			{ status: 500 }
		);
	}
};
