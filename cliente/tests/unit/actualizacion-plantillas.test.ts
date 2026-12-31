import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { GrupoPlantillas, PlantillaListado } from '../../src/lib/servicios-datos-api/plantillas.ts';
import {
	construirFilasActualizacionPlantillas,
	construirLibroActualizacionPlantillas,
	ENCABEZADOS_ACTUALIZACION_PLANTILLAS
} from '../../src/lib/servicios/exportacion-plantillas.ts';
import { leerActualizacionPlantillasDesdeExcel } from '../../src/lib/servicios/importacion.ts';
import { HOJA_MULTIFACTURACION } from '../../src/lib/servicios/multifacturacion.ts';

function plantilla(parcial: Partial<PlantillaListado> & { id: number }): PlantillaListado {
	return {
		servicioId: 1,
		contactoFacturacion: 'SERVICIO UNO',
		agrupador: '1',
		fecha: '2026-12-01',
		serie: 'A',
		monedaId: 1,
		tipoComprobanteId: 1,
		tipoPrecioId: 1,
		moneda: '$',
		tipoComprobante: 'Venta Crédito',
		tipoPrecio: '30 dias',
		idCliente: 200,
		comentarioGeneral: null,
		novedad: null,
		idCompra: null,
		detalleAuxiliar: null,
		uteVencimiento: null,
		informacionAdicional: null,
		llevaAdjuntos: false,
		etiquetaEnvio: null,
		etiquetaId: null,
		correoEnvio: null,
		etiquetasServicio: [],
		lineas: [],
		...parcial
	};
}

const linea = (id: number, codigo: string, cantidad: string, importe: string, detalle: string | null) => ({
	id,
	articuloId: id,
	codigo,
	articulo: `ARTICULO ${codigo}`,
	detalle,
	cantidad,
	importeUnitario: importe,
	comentario: null
});

const GRUPOS: GrupoPlantillas[] = [
	{
		id: 1,
		nombre: 'FIJOS',
		colorFondo: '#3346b8',
		colorTexto: '#ffffff',
		plantillas: [
			plantilla({
				id: 7,
				contactoFacturacion: 'SERVICIO UNO',
				comentarioGeneral: 'Comentario del doc',
				idCompra: 'OC-1',
				detalleAuxiliar: 'Detalle auxiliar',
				uteVencimiento: '2026-12-15',
				lineas: [
					linea(1, '1001', '2.000', '385.59', 'HORAS DIURNAS'),
					linea(2, '1002', '1.000', '100.00', null)
				]
			}),
			plantilla({
				id: 9,
				contactoFacturacion: 'OTRO SERVICIO',
				agrupador: '2',
				moneda: 'USD',
				lineas: [linea(3, '1003', '3.000', '50.00', 'SERVICIO USD')]
			})
		]
	}
];

function archivoDe(libro: XLSX.WorkBook): File {
	const bytes = XLSX.write(libro, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
	return new File([bytes], 'actualizacion.xlsx', {
		type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
	}) as unknown as File;
}

describe('exportación de plantillas seleccionadas con ID', () => {
	it('antepone la columna ID a los 20 encabezados de la planilla', () => {
		expect(ENCABEZADOS_ACTUALIZACION_PLANTILLAS).toHaveLength(21);
		expect(ENCABEZADOS_ACTUALIZACION_PLANTILLAS[0]).toBe('ID');
		expect(ENCABEZADOS_ACTUALIZACION_PLANTILLAS[1]).toBe('Contacto: nombre / Mostrar como');
		expect(ENCABEZADOS_ACTUALIZACION_PLANTILLAS[20]).toBe('Porcentaje de Descuento');
	});

	it('arma una fila por línea con el ID repetido y el nombre igual al comentario', () => {
		const filas = construirFilasActualizacionPlantillas(GRUPOS, [7, 9]);

		expect(filas).toHaveLength(3);
		expect(filas.map((fila) => fila[0])).toEqual([7, 7, 9]);
		expect(filas[0][1]).toBe('SERVICIO UNO');
		expect(filas[0][2]).toBe('01/12/2026');
		expect(filas[0][4]).toBe('1');
		expect(filas[0][8]).toBe('1001');
		expect(filas[0][9]).toBe('HORAS DIURNAS');
		expect(filas[0][10]).toBe(2);
		expect(filas[0][11]).toBe(385.59);
		expect(filas[0][12]).toBe('Comentario del doc');
		expect(filas[0][13]).toBe(200);
		expect(filas[0][15]).toBe('15/12/2026');
		expect(filas[0][16]).toBe('Detalle auxiliar');
		expect(filas[0][18]).toBe('FIJOS');
		// Artículo: nombre espeja Artículo: comentario; descuento queda vacío.
		expect(filas[0][19]).toBe('HORAS DIURNAS');
		expect(filas[0][20]).toBe('');
		expect(filas[1][9]).toBe('');
		expect(filas[1][19]).toBe('');
	});

	it('solo exporta las plantillas seleccionadas y falla si alguna no tiene líneas', () => {
		expect(construirFilasActualizacionPlantillas(GRUPOS, [9])).toHaveLength(1);
		expect(() => construirFilasActualizacionPlantillas(GRUPOS, [7, 9, 99])).not.toThrow();
		const sinLineas: GrupoPlantillas[] = [
			{ ...GRUPOS[0], plantillas: [plantilla({ id: 10, lineas: [] })] }
		];
		expect(() => construirFilasActualizacionPlantillas(sinLineas, [10])).toThrow(/sin líneas/);
	});

	it('el libro exportado se puede volver a leer con el lector de actualización', async () => {
		const libro = construirLibroActualizacionPlantillas(
			construirFilasActualizacionPlantillas(GRUPOS, [7])
		);
		expect(libro.Sheets[HOJA_MULTIFACTURACION]).toBeDefined();

		const lectura = await leerActualizacionPlantillasDesdeExcel(archivoDe(libro));

		expect(lectura.errores).toEqual([]);
		expect(lectura.filas).toHaveLength(2);
		expect(lectura.filas[0]).toMatchObject({
			fila: 2,
			id: 7,
			contacto: 'SERVICIO UNO',
			agrupador: '1',
			fecha: '2026-12-01',
			serie: 'A',
			moneda: '$',
			tipoComprobante: 'Venta Crédito',
			tipoPrecio: '30 dias',
			articuloCodigo: '1001',
			cantidad: 2,
			importeUnitario: 385.59,
			comentario: 'Comentario del doc',
			idCliente: '200',
			idCompra: 'OC-1',
			vencimiento: '2026-12-15',
			// "Detalle" es el auxiliar del documento.
			detalleAuxiliar: 'Detalle auxiliar',
			grupoFacturacion: 'FIJOS'
		});
		expect(lectura.filas[0].detalle).toBe('HORAS DIURNAS');
		expect(lectura.filas[1].detalle).toBeNull();
		expect(lectura.filas[1].fila).toBe(3);
	});
});

describe('lector de actualización masiva', () => {
	it('rechaza un archivo sin columna ID', async () => {
		const libro = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(
			libro,
			XLSX.utils.json_to_sheet([
				{
					'Contacto: nombre / Mostrar como': 'SERVICIO UNO',
					Número: '1',
					'Artículo: código': '1001',
					Cantidad: 1,
					'Importe unitario (x1)': 10
				}
			]),
			'Hoja1'
		);
		await expect(leerActualizacionPlantillasDesdeExcel(archivoDe(libro))).rejects.toThrow(
			/columna.*ID/i
		);
	});

	it('informa por fila ID, fechas, números e ID Cliente inválidos y excluye esas filas', async () => {
		const libro = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(
			libro,
			XLSX.utils.json_to_sheet([
				{
					ID: 'abc',
					'Contacto: nombre / Mostrar como': 'SERVICIO UNO',
					Número: '1',
					'Artículo: código': '1001',
					Cantidad: 1,
					'Importe unitario (x1)': 10
				},
				{
					ID: 7,
					'Contacto: nombre / Mostrar como': 'SERVICIO UNO',
					Número: '1',
					Fecha: 'no-es-fecha',
					'Artículo: código': '1001',
					Cantidad: 1,
					'Importe unitario (x1)': 10
				},
				{
					ID: 7,
					'Contacto: nombre / Mostrar como': 'SERVICIO UNO',
					Número: '1',
					'Artículo: código': '1001',
					Cantidad: 'mucho',
					'Importe unitario (x1)': 10,
					'ID Cliente': 'ABC'
				},
				{
					ID: 7,
					'Contacto: nombre / Mostrar como': 'SERVICIO UNO',
					Número: '1',
					'Artículo: código': '1001',
					Cantidad: 2,
					'Importe unitario (x1)': 10
				}
			]),
			'Hoja1'
		);

		const lectura = await leerActualizacionPlantillasDesdeExcel(archivoDe(libro));

		expect(lectura.filas).toHaveLength(1);
		expect(lectura.filas[0].id).toBe(7);
		expect(lectura.errores.map((error) => error.fila)).toEqual([2, 3, 4, 4]);
		expect(lectura.errores.map((error) => error.campo)).toEqual([
			'ID',
			'Fecha',
			'ID Cliente',
			'Cantidad'
		]);
	});

	it('sigue aceptando el encabezado viejo Contacto: nombre', async () => {
		const libro = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(
			libro,
			XLSX.utils.json_to_sheet([
				{
					ID: 7,
					'Contacto: nombre': 'SERVICIO UNO',
					Número: '1',
					'Artículo: código': '1001',
					Cantidad: 1,
					'Importe unitario (x1)': 10
				}
			]),
			'Hoja1'
		);
		const lectura = await leerActualizacionPlantillasDesdeExcel(archivoDe(libro));
		expect(lectura.errores).toEqual([]);
		expect(lectura.filas[0]).toMatchObject({
			id: 7,
			contacto: 'SERVICIO UNO',
			articuloCodigo: '1001'
		});
	});
});
