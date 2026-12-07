import { json } from '@sveltejs/kit';
import {
	listarIdentidadesCorreo,
	remitentePredeterminado
} from '#lib/server/repositorios/correo.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/envios-facturacion/identidades
 *
 * Remitentes SMTP disponibles (cuenta + alias) y el default global. Nunca
 * devuelve claves: solo el email visible y el nombre.
 */
export const GET: RequestHandler = async () => {
	const [identidades, predeterminada] = await Promise.all([
		listarIdentidadesCorreo(),
		remitentePredeterminado()
	]);
	return json({ identidades, predeterminada });
};
