import { json } from '@sveltejs/kit';
import {
	listarIdentidadesAdmin,
	listarUsuariosActivos
} from '#lib/server/repositorios/gmail-identidades.ts';
import type { RequestHandler } from './$types';

/** GET /api/gmail/admin/identidades?cuentaId= — gestión de identidades. */
export const GET: RequestHandler = async ({ url }) => {
	const cuentaId = Number(url.searchParams.get('cuentaId'));
	const filtro = Number.isInteger(cuentaId) && cuentaId > 0 ? cuentaId : undefined;
	const [identidades, usuarios] = await Promise.all([
		listarIdentidadesAdmin(filtro),
		listarUsuariosActivos()
	]);
	return json({ identidades, usuarios });
};
