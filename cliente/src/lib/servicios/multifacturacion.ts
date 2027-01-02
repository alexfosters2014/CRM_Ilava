import * as XLSX from 'xlsx';
import type { FacturaListado } from '#lib/servicios-datos-api/index.ts';

/**
 * Capa: Servicios (frontend) — planilla de multifacturación.
 *
 * Genera el `.xlsx` que emite Bandeja (19 columnas, una fila por línea) para
 * alimentar al facturador externo. Los datos que son del documento —contacto,
 * fecha, serie, número, moneda, comprobante, precio, adenda, ID cliente y los
 * cuatro auxiliares— se repiten en cada línea de la factura. `Porcentaje de
 * Descuento` y `Artículo: nombre` quedan siempre vacías.
 */

export const HOJA_MULTIFACTURACION = 'VARIABLES PENDIENTE';

/**
 * Encabezados del modelo real de 17 columnas que se entrega para completar
 * (`MULTIFACTURACION MENSUAL - modelo.xlsx`, botón "Descargar modelo" del
 * Facturador). El importador acepta el modelo de 17 o el exportado de 19/20.
 */
export const ENCABEZADOS_MODELO_MULTIFACTURACION = [
	'Contacto: nombre / Mostrar como',
	'Fecha',
	'Serie',
	'Número',
	'Moneda',
	'Tipo de comprobante',
	'Tipo de precio',
	'Artículo: código',
	'Artículo: comentario',
	'Cantidad',
	'Importe unitario (x1)',
	'Comentario',
	'ID Cliente',
	'EFactura: ID Compra',
	'UTE fecha vencimiento:',
	'Detalle',
	'Información Adicional'
] as const;

/**
 * Encabezados exactos de la planilla que emite Bandeja (19 columnas): sin
 * `Grupo Facturación`, con `Información Adicional` después de `Detalle` y las
 * dos columnas vacías al final (`Porcentaje de Descuento`, `Artículo: nombre`).
 */
export const ENCABEZADOS_BANDEJA = [
	'Contacto: nombre / Mostrar como',
	'Fecha',
	'Serie',
	'Número',
	'Moneda',
	'Tipo de comprobante',
	'Tipo de precio',
	'Artículo: código',
	'Artículo: comentario',
	'Cantidad',
	'Importe unitario (x1)',
	'Comentario',
	'EFactura: ID Compra',
	'UTE fecha vencimiento:',
	'Detalle',
	'Información Adicional',
	'ID Cliente',
	'Porcentaje de Descuento',
	'Artículo: nombre'
] as const;

/**
 * Encabezados de la planilla modelo de Plantillas y de la exportación para
 * actualización masiva (20 columnas, incluye `Grupo Facturación`).
 */
export const ENCABEZADOS_MULTIFACTURACION = [
	'Contacto: nombre / Mostrar como',
	'Fecha',
	'Serie',
	'Número',
	'Moneda',
	'Tipo de comprobante',
	'Tipo de precio',
	'Artículo: código',
	'Artículo: comentario',
	'Cantidad',
	'Importe unitario (x1)',
	'Comentario',
	'ID Cliente',
	'EFactura: ID Compra',
	'UTE fecha vencimiento:',
	'Detalle',
	'Información Adicional',
	'Grupo Facturación',
	'Artículo: nombre',
	'Porcentaje de Descuento'
] as const;

export type CeldaMultifacturacion = string | number | Date | undefined | null;

export interface OpcionesMultifacturacion {
	/** Serie configurada en Configuración → Facturación. */
	serie: string;
	/** Primer número simbólico. Por defecto 1. */
	numeroInicial?: number;
}

function numero(valor: string): number {
	const convertido = Number(valor);
	return Number.isFinite(convertido) ? convertido : 0;
}

function texto(valor: string | null | undefined): string {
	return (valor ?? '').trim();
}

/** Fecha ISO (YYYY-MM-DD) como fecha real de Excel (serial con formato fecha). */
function fechaExcel(valor: string | null | undefined): Date | undefined {
	const coincidencia = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto(valor));
	if (!coincidencia) return undefined;
	const anio = Number(coincidencia[1]);
	const mes = Number(coincidencia[2]);
	const dia = Number(coincidencia[3]);
	if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return undefined;
	return new Date(anio, mes - 1, dia);
}

/** Código de artículo como entero; si no es numérico se conserva el texto. */
function enteroCodigo(valor: string): number | string | undefined {
	const limpio = texto(valor);
	if (!limpio) return undefined;
	if (/^-?\d+$/.test(limpio)) return Number.parseInt(limpio, 10);
	return limpio;
}

/**
 * Arma las filas de la planilla. El número es simbólico y agrupa las líneas de
 * una misma factura: 1 para la primera, 2 para la segunda, y así.
 */
export function construirFilas(
	facturas: FacturaListado[],
	opciones: OpcionesMultifacturacion
): CeldaMultifacturacion[][] {
	const serie = opciones.serie.trim();
	let numeroFactura = opciones.numeroInicial ?? 1;

	const filas: CeldaMultifacturacion[][] = [];

	for (const factura of facturas) {
		// Facturada manualmente: pasa por la Bandeja/captura, pero no se exporta
		// al facturador externo.
		if (factura.facturadoManual) continue;

		const filaBase = {
			contacto: texto(factura.contactoFacturacion),
			fecha: fechaExcel(factura.fecha),
			serie,
			numero: numeroFactura,
			moneda: texto(factura.moneda),
			tipoComprobante: texto(factura.tipoComprobante),
			tipoPrecio: texto(factura.tipoPrecio),
			comentario: texto(factura.comentarioGeneral),
			idCliente: factura.idCliente ?? undefined,
			idCompra: texto(factura.idCompra) || undefined,
			vencimiento: fechaExcel(factura.uteVencimiento),
			detalleAuxiliar: texto(factura.detalleAuxiliar) || undefined,
			informacionAdicional: texto(factura.informacionAdicional) || undefined
		};

		for (const linea of factura.lineas) {
			const articuloComentario = texto(linea.detalle) || texto(linea.descripcion);
			filas.push([
				filaBase.contacto,
				filaBase.fecha,
				filaBase.serie,
				filaBase.numero,
				filaBase.moneda,
				filaBase.tipoComprobante,
				filaBase.tipoPrecio,
				enteroCodigo(linea.codigo),
				articuloComentario,
				numero(linea.cantidad),
				numero(linea.importeUnitario),
				filaBase.comentario,
				filaBase.idCompra,
				filaBase.vencimiento,
				filaBase.detalleAuxiliar,
				filaBase.informacionAdicional,
				filaBase.idCliente,
				undefined,
				undefined
			]);
		}

		numeroFactura += 1;
	}

	return filas;
}

/** Libro de Excel con la hoja y los anchos de la planilla que emite Bandeja. */
export function construirLibro(filas: CeldaMultifacturacion[][]): XLSX.WorkBook {
	const hoja = XLSX.utils.aoa_to_sheet([[...ENCABEZADOS_BANDEJA], ...filas]);
	hoja['!cols'] = [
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
		{ wch: 18 },
		{ wch: 20 },
		{ wch: 26 },
		{ wch: 26 },
		{ wch: 11 },
		{ wch: 24 },
		{ wch: 38 }
	];

	const libro = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(libro, hoja, HOJA_MULTIFACTURACION);
	return libro;
}

export const ARCHIVO_PLANTILLA = 'PLANTILLA MULTIFACTURACION.xlsx';

/**
 * Cuatro filas de ejemplo: tres facturas, y la primera con dos líneas para
 * mostrar que `Número` agrupa las líneas de un mismo comprobante. La última
 * fila completa las columnas opcionales que sobreviven a la importación.
 */
export const FILAS_EJEMPLO_PLANTILLA: CeldaMultifacturacion[][] = [
	[
		'CONTACTO DE EJEMPLO S.A.',
		'01/12/2026',
		'A',
		1,
		'$',
		'Venta Crédito',
		'30 dias',
		'1001',
		'SERVICIO DE EJEMPLO',
		2,
		385.59,
		'Servicio correspondiente a {{mes-anio}}',
		'',
		'',
		'',
		'',
		'',
		'FIJOS',
		'SERVICIO DE EJEMPLO',
		''
	],
	[
		'CONTACTO DE EJEMPLO S.A.',
		'01/12/2026',
		'A',
		1,
		'$',
		'Venta Crédito',
		'30 dias',
		'1002',
		'SEGUNDA LÍNEA DE LA MISMA FACTURA',
		1,
		214.4,
		'Servicio correspondiente a {{mes-anio}}',
		'',
		'',
		'',
		'',
		'',
		'FIJOS',
		'SEGUNDA LÍNEA DE LA MISMA FACTURA',
		''
	],
	[
		'CONTACTO DE EJEMPLO S.A.',
		'01/12/2026',
		'A',
		2,
		'USD',
		'Venta Crédito',
		'30 dias.',
		'1003',
		'SERVICIO DE EJEMPLO EN DÓLARES',
		1,
		250,
		'Servicio del período {{periodo-21-20}}',
		'',
		'',
		'',
		'',
		'',
		'FIJOS',
		'SERVICIO DE EJEMPLO EN DÓLARES',
		''
	],
	[
		'CONTACTO DE EJEMPLO S.A.',
		'01/12/2026',
		'A',
		3,
		'$',
		'Venta Crédito',
		'30 dias',
		'1004',
		'SERVICIO DE EJEMPLO CON COLUMNAS OPCIONALES',
		3,
		100,
		'Comentario del documento',
		2000065,
		'OC-123',
		'15/12/2026',
		'',
		'Información adicional de la factura',
		'FIJOS',
		'SERVICIO DE EJEMPLO CON COLUMNAS OPCIONALES',
		''
	]
];

/**
 * Filas de ejemplo del modelo real (17 columnas): dos facturas, la primera con
 * dos líneas para mostrar que `Número` agrupa. Se usa para el botón
 * "Descargar modelo" del Facturador.
 */
export const FILAS_EJEMPLO_MODELO_MULTIFACTURACION: CeldaMultifacturacion[][] = [
	[
		'CONTACTO DE EJEMPLO S.A.',
		'01/12/2026',
		'A',
		1,
		'$',
		'Venta Crédito',
		'30 dias',
		1001,
		'SERVICIO DE VIGILANCIA PRIVADA',
		2,
		385.59,
		'Servicio correspondiente a {{mes-anio}}',
		'',
		'',
		'',
		'',
		''
	],
	[
		'CONTACTO DE EJEMPLO S.A.',
		'01/12/2026',
		'A',
		1,
		'$',
		'Venta Crédito',
		'30 dias',
		1002,
		'SEGUNDA LÍNEA DE LA MISMA FACTURA',
		1,
		214.4,
		'Servicio correspondiente a {{mes-anio}}',
		'',
		'',
		'',
		'',
		''
	],
	[
		'OTRO CONTACTO DE EJEMPLO S.A.',
		'01/12/2026',
		'A',
		2,
		'USD',
		'Venta Crédito',
		'30 dias',
		1003,
		'SERVICIO DE EJEMPLO EN DÓLARES',
		1,
		250,
		'Servicio del período {{periodo-21-20}}',
		2000065,
		'OC-123',
		'15/12/2026',
		'',
		'Información adicional de la factura'
	]
];

/** Libro del modelo real: hoja `VARIABLES PENDIENTE` con los 17 encabezados y filas de ejemplo. */
export function construirLibroModelo(): XLSX.WorkBook {
	const hoja = XLSX.utils.aoa_to_sheet([[...ENCABEZADOS_MODELO_MULTIFACTURACION], ...FILAS_EJEMPLO_MODELO_MULTIFACTURACION]);
	hoja['!cols'] = [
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
		{ wch: 26 }
	];
	const libro = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(libro, hoja, HOJA_MULTIFACTURACION);
	return libro;
}

export const ARCHIVO_MODELO = 'MULTIFACTURACION MENSUAL - modelo.xlsx';

/** Descarga el modelo real de 17 columnas para rellenar. */
export function descargarModeloMultifacturacion(archivo = ARCHIVO_MODELO): void {
	descargarLibro(construirLibroModelo(), archivo);
}

/** Libro de plantilla de Plantillas: los 20 encabezados y cuatro filas de ejemplo. */
export function construirLibroPlantilla(): XLSX.WorkBook {
	const hoja = XLSX.utils.aoa_to_sheet([
		[...ENCABEZADOS_MULTIFACTURACION],
		...FILAS_EJEMPLO_PLANTILLA
	]);
	hoja['!cols'] = [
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

/** Descarga un libro en el navegador. */
export function descargarLibro(libro: XLSX.WorkBook, archivo: string): void {
	const contenido = XLSX.write(libro, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
	const blob = new Blob([contenido], {
		type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
	});

	const url = URL.createObjectURL(blob);
	const enlace = document.createElement('a');
	enlace.href = url;
	enlace.download = archivo;
	document.body.appendChild(enlace);
	enlace.click();
	enlace.remove();
	// Se libera en el próximo ciclo: algunos navegadores necesitan el URL vivo.
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Descarga la plantilla vacía con encabezados y ejemplos. */
export function descargarPlantillaModelo(archivo = ARCHIVO_PLANTILLA): void {
	descargarLibro(construirLibroPlantilla(), archivo);
}

/** Nombre de archivo: por período si todas las facturas comparten uno. */
export function nombreArchivo(facturas: FacturaListado[], fecha: string): string {
	const periodos = new Set(facturas.map((factura) => factura.periodo));
	const sufijo = periodos.size === 1 ? [...periodos][0] : fecha;
	return `MULTIFACTURACION ${sufijo}.xlsx`;
}

/**
 * Dispara la descarga en el navegador y devuelve cuántas facturas y filas se
 * exportaron. No cambia estados: eso lo decide la pantalla.
 */
export function descargarPlanilla(
	facturas: FacturaListado[],
	opciones: OpcionesMultifacturacion,
	archivo: string
): { filas: number; facturas: number } {
	const exportables = facturas.filter((factura) => !factura.facturadoManual);
	if (exportables.length === 0) throw new Error('No hay facturas para exportar');

	const filas = construirFilas(exportables, opciones);
	if (filas.length === 0) {
		throw new Error('Las facturas seleccionadas no tienen líneas para exportar');
	}

	const libro = construirLibro(filas);
	descargarLibro(libro, archivo);

	return { filas: filas.length, facturas: exportables.length };
}
