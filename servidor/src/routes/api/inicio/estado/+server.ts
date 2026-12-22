import { json } from '@sveltejs/kit';
import { obtenerEstadoInicio } from '#lib/server/servicios/inicio-estado.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/inicio/estado
 *
 * Estado de puesta en marcha para la pantalla de Inicio:
 * - ADMIN: detalle completo de cada punto (credenciales, Drive, correo,
 *   facturación, Zureo, Gmail y WhatsApp) con la acción recomendada.
 * - Usuarios comunes: solo un aviso escueto con la cantidad de puntos que
 *   requieren a un administrador, sin exponer detalles internos.
 */
export const GET: RequestHandler = async ({ locals }) => {
	const usuario = locals.usuario;
	if (!usuario) {
		return json({ error: 'Sesión inválida o usuario desactivado' }, { status: 401 });
	}

	try {
		return json(await obtenerEstadoInicio(usuario.admin));
	} catch (error) {
		console.error('[inicio] no se pudo leer el estado de configuración:', error);
		return json(
			{ error: 'No se pudo consultar el estado de configuración.' },
			{ status: 500 }
		);
	}
};
