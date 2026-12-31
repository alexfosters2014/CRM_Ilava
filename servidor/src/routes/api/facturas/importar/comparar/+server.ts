import { json } from '@sveltejs/kit';
import { facturasRepositorio, serviciosRepositorio } from '#lib/server/repositorios/index.ts';
import {
	agruparEnFacturas,
	compararFacturas,
	type FilaPlanillaImportada
} from '#lib/server/servicios/importar-facturas.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/facturas/importar/comparar
 *
 * Recibe las filas ya parseadas del Excel (mismo formato que plantillas) y
 * devuelve, por cada factura de la planilla, la factura del Facturador más
 * parecida con su puntaje de similitud y SOLO las diferencias.
 *
 * Body: { filas: FilaPlanillaImportada[] }
 */
export const POST: RequestHandler = async ({ request }) => {
	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const filas = (cuerpo as { filas?: unknown })?.filas;
	if (!Array.isArray(filas) || filas.length === 0) {
		return json({ error: 'El archivo no contiene filas para comparar' }, { status: 400 });
	}

	const validas = filas
		.filter((f): f is FilaPlanillaImportada => {
			if (!f || typeof f !== 'object') return false;
			const fila = f as Record<string, unknown>;
			return typeof fila.contacto === 'string' && fila.contacto.trim() !== '' &&
				typeof fila.articuloCodigo === 'string' && fila.articuloCodigo.trim() !== '';
		})
		.map((fila) => ({
			...fila,
			agrupador: String(fila.agrupador ?? '1').trim() || '1',
			cantidad: typeof fila.cantidad === 'number' ? fila.cantidad : Number(fila.cantidad ?? 0) || 0,
			importeUnitario: typeof fila.importeUnitario === 'number' ? fila.importeUnitario : Number(fila.importeUnitario ?? 0) || 0
		}));

	if (validas.length === 0) {
		return json({ error: 'No se encontraron filas válidas en la planilla' }, { status: 400 });
	}

	const [originales, servicios] = await Promise.all([
		facturasRepositorio.listarFacturas(),
		serviciosRepositorio.listarServicios()
	]);
	const importadas = agruparEnFacturas(validas);
	const comparadas = compararFacturas(
		importadas,
		originales as Parameters<typeof compararFacturas>[1],
		servicios
			.filter((s) => s.habilitado)
			.map((s) => ({
				id: s.id,
				nombre: s.contactoFacturacion,
				contactoFacturacion: s.contactoFacturacion,
				grupoId: s.grupoId
			}))
	);

	return json({ comparadas });
};
