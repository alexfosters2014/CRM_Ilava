import { json } from '@sveltejs/kit';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { capturaRepositorio } from '#lib/server/repositorios/index.ts';
import { directorioTrabajo } from '#lib/server/servicios/captura/job.ts';
import { construirResumenLote } from '#lib/server/servicios/captura/resumen.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/captura/lotes/:id
 *
 * Detalle del lote para la pantalla de la cola: cabecera con contadores,
 * filas del diario, ACTIVIDAD en vivo (log del worker + log del CRM),
 * la tabla por factura con serie/número/estado/PDF y el contexto
 * (cuenta de Drive y usuario de Zureo).
 */

async function leerActividadWorker(loteId: number): Promise<string | null> {
	try {
		const ruta = path.join(directorioTrabajo(), `lote-${loteId}`, 'log.txt');
		const contenido = await readFile(ruta, 'utf-8');
		return contenido.length > 60_000 ? contenido.slice(-60_000) : contenido;
	} catch {
		return null;
	}
}

export const GET: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) {
		return json({ error: 'Lote inválido' }, { status: 400 });
	}

	const detalle = await capturaRepositorio.obtenerLote(id);
	if (!detalle) return json({ error: 'Lote no encontrado' }, { status: 404 });

	const [filas, actividad, resumen] = await Promise.all([
		capturaRepositorio.filasDelLote(id),
		leerActividadWorker(id),
		construirResumenLote(id)
	]);

	return json({
		lote: detalle.lote,
		filas,
		actividad,
		facturas: resumen?.facturas ?? [],
		contexto: resumen?.contexto ?? { driveEmail: null, zureoUsuario: null }
	});
};
