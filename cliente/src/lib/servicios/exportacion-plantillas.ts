import * as XLSX from 'xlsx';
import type { GrupoPlantillas, PlantillaListado } from '#lib/servicios-datos-api/plantillas.ts';
import { formatearFecha } from './fechas.ts';
import {
	descargarLibro,
	ENCABEZADOS_MULTIFACTURACION,
	HOJA_MULTIFACTURACION,
	type CeldaMultifacturacion
} from './multifacturacion.ts';

/**
 * Capa: Servicios (frontend) — exportación de plantillas para actualización masiva.
 *
 * Genera un `.xlsx` con la misma estructura de la planilla mensual (una fila
 * por línea) más la columna `ID` de la plantilla como primera columna. El
 * archivo resultante se modifica y se vuelve a subir con "Actualizar plantilla
 * masiva" para actualizar solo esas plantillas.
 */

export const COLUMNA_ID_PLANTILLA = 'ID';
export const ARCHIVO_ACTUALIZACION_PLANTILLAS = 'ACTUALIZACION PLANTILLAS.xlsx';

/** Encabezados del export: ID de plantilla + las 20 columnas de la planilla. */
export const ENCABEZADOS_ACTUALIZACION_PLANTILLAS = [
	COLUMNA_ID_PLANTILLA,
	...ENCABEZADOS_MULTIFACTURACION
] as const;

function numero(valor: string): number {
	const convertido = Number(valor);
	return Number.isFinite(convertido) ? convertido : 0;
}

function texto(valor: string | null | undefined): string {
	return (valor ?? '').trim();
}

function plantillaConFilas(plantilla: PlantillaListado, grupoNombre: string): CeldaMultifacturacion[][] {
	const articuloComentarioPorLinea = plantilla.lineas.map((linea) => texto(linea.detalle));

	return plantilla.lineas.map((linea, indice) => {
		const articuloComentario = articuloComentarioPorLinea[indice];
		return [
			plantilla.id,
			texto(plantilla.contactoFacturacion),
			formatearFecha(plantilla.fecha),
			texto(plantilla.serie),
			texto(plantilla.agrupador),
			texto(plantilla.moneda),
			texto(plantilla.tipoComprobante),
			texto(plantilla.tipoPrecio),
			texto(linea.codigo),
			articuloComentario,
			numero(linea.cantidad),
			numero(linea.importeUnitario),
			texto(plantilla.comentarioGeneral),
			plantilla.idCliente ?? '',
			texto(plantilla.idCompra),
			formatearFecha(plantilla.uteVencimiento),
			texto(plantilla.detalleAuxiliar),
			texto(plantilla.informacionAdicional),
			texto(grupoNombre),
			articuloComentario,
			''
		];
	});
}

/**
 * Arma las filas de las plantillas seleccionadas, en el orden en que aparecen
 * en la pantalla. El ID de la plantilla se repite en cada una de sus líneas.
 */
export function construirFilasActualizacionPlantillas(
	grupos: GrupoPlantillas[],
	ids: number[]
): CeldaMultifacturacion[][] {
	const seleccionadas = new Set(ids);
	const filas: CeldaMultifacturacion[][] = [];
	let sinLineas = 0;

	for (const grupo of grupos) {
		for (const plantilla of grupo.plantillas) {
			if (!seleccionadas.has(plantilla.id)) continue;
			if (plantilla.lineas.length === 0) {
				sinLineas += 1;
				continue;
			}
			filas.push(...plantillaConFilas(plantilla, grupo.nombre));
		}
	}

	if (sinLineas > 0) {
		throw new Error(
			`Hay ${sinLineas} plantilla(s) seleccionada(s) sin líneas para exportar`
		);
	}

	return filas;
}

/** Libro de Excel con la hoja y los anchos del export de actualización. */
export function construirLibroActualizacionPlantillas(
	filas: CeldaMultifacturacion[][]
): XLSX.WorkBook {
	const hoja = XLSX.utils.aoa_to_sheet([[...ENCABEZADOS_ACTUALIZACION_PLANTILLAS], ...filas]);
	hoja['!cols'] = [
		{ wch: 10 },
		{ wch: 34 },
		{ wch: 11 },
		{ wch: 7 },
		{ wch: 9 },
		{ wch: 8 },
		{ wch: 20 },
		{ wch: 16 },
		{ wch: 14 },
		{ wch: 38 },
		{ wch: 10 },
		{ wch: 18 },
		{ wch: 60 },
		{ wch: 11 },
		{ wch: 18 },
		{ wch: 20 },
		{ wch: 26 },
		{ wch: 26 },
		{ wch: 16 },
		{ wch: 38 },
		{ wch: 24 }
	];

	const libro = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(libro, hoja, HOJA_MULTIFACTURACION);
	return libro;
}

/** Descarga el archivo para actualizar las plantillas seleccionadas. */
export function descargarActualizacionPlantillas(
	grupos: GrupoPlantillas[],
	ids: number[],
	archivo = ARCHIVO_ACTUALIZACION_PLANTILLAS
): { filas: number; plantillas: number } {
	if (ids.length === 0) throw new Error('No hay plantillas seleccionadas para exportar');

	const filas = construirFilasActualizacionPlantillas(grupos, ids);
	if (filas.length === 0) throw new Error('No hay líneas para exportar');

	descargarLibro(construirLibroActualizacionPlantillas(filas), archivo);
	return { filas: filas.length, plantillas: new Set(filas.map((fila) => fila[0])).size };
}
