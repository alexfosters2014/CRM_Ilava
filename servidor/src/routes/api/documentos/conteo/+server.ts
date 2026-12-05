import { json } from '@sveltejs/kit';
import {
	ENTIDADES_DOCUMENTO,
	MODULOS_DOCUMENTO,
	type EntidadDocumento,
	type ModuloDocumento
} from '#lib/server/base-datos/esquemas/documentos.ts';
import { puedeAccederModuloDocumento } from '#lib/server/documentos/acceso.ts';
import { repositorioDocumentosDrizzle } from '#lib/server/repositorios/documentos.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/documentos/conteo?modulo=&entidadTipo=&ids=1,2,3
 *
 * Conteo liviano por entidad para pintar el botón de archivos de cada fila:
 * total de documentos activos, cuántos van por correo y cuántos son manuales
 * marcados (estos últimos son los que satisfacen la obligatoriedad).
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	const usuario = locals.usuario;
	if (!usuario) return json({ error: 'Sesión inválida' }, { status: 401 });

	const modulo = url.searchParams.get('modulo') ?? '';
	const entidadTipo = url.searchParams.get('entidadTipo') ?? '';
	if (!(MODULOS_DOCUMENTO as readonly string[]).includes(modulo)) {
		return json({ error: 'Módulo inválido' }, { status: 400 });
	}
	if (!(ENTIDADES_DOCUMENTO as readonly string[]).includes(entidadTipo)) {
		return json({ error: 'Entidad inválida' }, { status: 400 });
	}
	if (!puedeAccederModuloDocumento(usuario, modulo as ModuloDocumento)) {
		return json({ error: 'No tenés permiso para ver estos documentos' }, { status: 403 });
	}

	const ids = [
		...new Set(
			(url.searchParams.get('ids') ?? '')
				.split(',')
				.map((valor) => Number(valor.trim()))
				.filter((valor) => Number.isInteger(valor) && valor > 0)
		)
	];
	if (ids.length === 0) return json({ conteos: {} });
	if (ids.length > 500) return json({ error: 'Demasiadas entidades' }, { status: 400 });

	const filas = await repositorioDocumentosDrizzle().contarPorEntidades(
		modulo,
		entidadTipo as EntidadDocumento,
		ids
	);
	const conteos = Object.fromEntries(
		filas.map((fila) => [
			fila.entidadId,
			{
				total: fila.total,
				envio: fila.envio,
				manualesEnvio: fila.manualesEnvio
			}
		])
	);
	return json({ conteos });
};
