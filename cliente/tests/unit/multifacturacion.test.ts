import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { FacturaListado } from '../../src/lib/servicios-datos-api/facturas.ts';
import {
	ENCABEZADOS_BANDEJA,
	ENCABEZADOS_MODELO_MULTIFACTURACION,
	ENCABEZADOS_MULTIFACTURACION,
	FILAS_EJEMPLO_MODELO_MULTIFACTURACION,
	FILAS_EJEMPLO_PLANTILLA,
	HOJA_MULTIFACTURACION,
	construirFilas,
	construirLibro,
	construirLibroModelo,
	construirLibroPlantilla
} from '../../src/lib/servicios/multifacturacion.ts';
import { leerPlantillasDesdeExcel } from '../../src/lib/servicios/importacion.ts';

/**
 * La planilla de multifacturación es el archivo que se reimporta: los datos del
 * documento (auxiliares, adenda, serie, número) se repiten en cada línea.
 */

function factura(parcial: Partial<FacturaListado> & { id: number }): FacturaListado {
	return {
		grupoId: 1,
		grupoNombre: 'FIJOS',
		grupoColorFondo: '#3346b8',
		grupoColorTexto: '#ffffff',
		plantillaId: parcial.id,
		periodo: '2026-10',
		contactoFacturacion: 'CONSTRUCTORA EJEMPLO S.A.',
		nombreFantasia: null,
		numeracion: null,
		tipoNumeracion: 'SIN_NUMERACION',
		tipoGestion: 'NORMAL',
		tipoCliente: 'EMPRESA',
		modalidadCobranza: 'TRANSFERENCIA',
		tipoGestionFacturacion: 'NORMAL',
		comentarioGestionFacturacion: null,
		moneda: '$',
		tipoComprobante: 'Venta Crédito',
		tipoPrecio: '30 dias',
		idCliente: null,
		fecha: '2026-10-01',
		estado: 'BANDEJA',
		facturadoManual: false,
		motivoPendiente: null,
		serie: null,
		numero: null,
		comentarioGeneral: null,
		ordenManual: null,
		idCompra: null,
		detalleAuxiliar: null,
		uteVencimiento: null,
		informacionAdicional: null,
		lineas: [],
		...parcial
	};
}

const linea = (id: number, codigo: string, detalle: string | null) => ({
	id,
	articuloId: id,
	codigo,
	descripcion: `ARTICULO ${codigo}`,
	cantidad: '2.000',
	importeUnitario: '385.59',
	detalle,
	comentario: null
});

describe('construirFilas (planilla de Bandeja)', () => {
	it('usa los 19 encabezados exactos de la planilla de Bandeja', () => {
		expect(ENCABEZADOS_BANDEJA).toEqual([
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
		]);
		expect(ENCABEZADOS_BANDEJA).toHaveLength(19);
		expect(ENCABEZADOS_BANDEJA).not.toContain('Grupo Facturación');
	});

	it('numera por factura, empezando en 1, y agrupa sus líneas', () => {
		const filas = construirFilas(
			[
				factura({ id: 10, lineas: [linea(1, '1001', 'UNO'), linea(2, '1002', 'DOS')] }),
				factura({ id: 11, lineas: [linea(3, '1003', 'TRES')] })
			],
			{ serie: 'A' }
		);

		expect(filas).toHaveLength(3);
		expect(filas.map((fila) => fila[3])).toEqual([1, 1, 2]);
	});

	it('omite las facturas marcadas como facturadas manualmente', () => {
		const filas = construirFilas(
			[
				factura({ id: 10, lineas: [linea(1, '1001', 'UNO')] }),
				factura({ id: 11, facturadoManual: true, lineas: [linea(2, '1002', 'DOS')] }),
				factura({ id: 12, lineas: [linea(3, '1003', 'TRES')] })
			],
			{ serie: 'A' }
		);

		expect(filas).toHaveLength(2);
		expect(filas.map((fila) => fila[3])).toEqual([1, 2]);
		expect(filas.map((fila) => fila[8])).toEqual(['UNO', 'TRES']);
	});

	it('repite en cada línea los datos del documento con los formatos correctos', () => {
		const filas = construirFilas(
			[
				factura({
					id: 10,
					comentarioGeneral: 'Adenda {{mes-anio}}',
					idCompra: 'OC-1',
					uteVencimiento: '2026-10-15',
					detalleAuxiliar: 'Detalle del documento',
					informacionAdicional: 'Info extra',
					idCliente: 2000065,
					lineas: [linea(1, '1001', 'UNO'), linea(2, '1002', 'DOS')]
				})
			],
			{ serie: 'B' }
		);

		expect(filas).toHaveLength(2);
		for (const fila of filas) {
			expect(fila[0]).toBe('CONSTRUCTORA EJEMPLO S.A.');
			expect(fila[1]).toBeInstanceOf(Date);
			expect((fila[1] as Date).getFullYear()).toBe(2026);
			expect((fila[1] as Date).getMonth()).toBe(9);
			expect((fila[1] as Date).getDate()).toBe(1);
			expect(fila[2]).toBe('B');
			expect(fila[3]).toBe(1);
			expect(Number.isInteger(fila[3])).toBe(true);
			expect(fila[4]).toBe('$');
			expect(fila[5]).toBe('Venta Crédito');
			expect(fila[6]).toBe('30 dias');
			expect(typeof fila[7]).toBe('number');
			expect(Number.isInteger(fila[7])).toBe(true);
			expect(fila[9]).toBe(2);
			expect(fila[10]).toBe(385.59);
			expect(fila[11]).toBe('Adenda {{mes-anio}}');
			expect(fila[12]).toBe('OC-1');
			expect(fila[13]).toBeInstanceOf(Date);
			expect((fila[13] as Date).getMonth()).toBe(9);
			expect((fila[13] as Date).getDate()).toBe(15);
			expect(fila[14]).toBe('Detalle del documento');
			expect(fila[15]).toBe('Info extra');
			expect(fila[16]).toBe(2000065);
			expect(fila[17]).toBeUndefined();
			expect(fila[18]).toBeUndefined();
		}
		expect(filas.map((fila) => fila[7])).toEqual([1001, 1002]);
		expect(filas[0][8]).toBe('UNO');
		expect(filas[1][8]).toBe('DOS');
	});

	it('usa el detalle de la línea y cae a la descripción del artículo', () => {
		const filas = construirFilas(
			[
				factura({
					id: 10,
					lineas: [linea(1, '1001', 'HORAS DIURNAS'), linea(2, '1002', null)]
				})
			],
			{ serie: 'A' }
		);

		expect(filas[0][8]).toBe('HORAS DIURNAS');
		expect(filas[1][8]).toBe('ARTICULO 1002');
		// Artículo: nombre y Porcentaje de Descuento quedan siempre vacíos.
		expect(filas[0][17]).toBeUndefined();
		expect(filas[0][18]).toBeUndefined();
		expect(filas[1][17]).toBeUndefined();
		expect(filas[1][18]).toBeUndefined();
	});

	it('escribe cantidades e importes como números decimales', () => {
		const filas = construirFilas(
			[
				factura({
					id: 10,
					lineas: [
						{ ...linea(1, '1001', 'X'), cantidad: '2.500', importeUnitario: '385.59' }
					]
				})
			],
			{ serie: 'A' }
		);

		expect(filas[0][9]).toBe(2.5);
		expect(filas[0][10]).toBe(385.59);
	});
});

describe('modelo real de 17 columnas', () => {
	it('trae los 17 encabezados exactos y cuatro filas de ejemplo (tres facturas)', () => {
		const libro = construirLibroModelo();
		const hoja = libro.Sheets[HOJA_MULTIFACTURACION];
		const filas = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, defval: '' });
		expect(filas[0]).toEqual([...ENCABEZADOS_MODELO_MULTIFACTURACION]);
		expect(ENCABEZADOS_MODELO_MULTIFACTURACION).toHaveLength(17);
		expect(ENCABEZADOS_MODELO_MULTIFACTURACION[0]).toBe('Contacto: nombre / Mostrar como');
		expect(filas).toHaveLength(4);
		expect(filas.slice(1).map((fila) => fila[3])).toEqual([1, 1, 2]);
		expect(FILAS_EJEMPLO_MODELO_MULTIFACTURACION.flat()).toEqual(
			filas.slice(1).flat()
		);
	});

	it('el modelo de 17 columnas se vuelve a leer con el lector de plantillas', async () => {
		const contenido = XLSX.write(construirLibroModelo(), {
			bookType: 'xlsx',
			type: 'array'
		}) as ArrayBuffer;
		const archivo = new Blob([contenido], {
			type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
		}) as unknown as File;
		const filas = await leerPlantillasDesdeExcel(archivo);
		expect(filas).toHaveLength(3);
		expect(filas[0].contacto).toBe('CONTACTO DE EJEMPLO S.A.');
		expect(filas.map((f) => f.agrupador)).toEqual(['1', '1', '2']);
	});
});

describe('plantilla de importación', () => {
	it('trae los 20 encabezados y cuatro filas de ejemplo', () => {
		const libro = construirLibroPlantilla();
		const hoja = libro.Sheets[HOJA_MULTIFACTURACION];
		expect(hoja).toBeDefined();

		const filas = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, defval: '' });
		expect(filas[0]).toEqual([...ENCABEZADOS_MULTIFACTURACION]);
		expect(FILAS_EJEMPLO_PLANTILLA).toHaveLength(4);
		expect(filas).toHaveLength(5);
		// Tres facturas: la primera con dos líneas.
		expect(filas.slice(1).map((fila) => fila[3])).toEqual([1, 1, 2, 3]);
	});

	it('se puede volver a leer con el importador de planillas', async () => {
		const contenido = XLSX.write(construirLibroPlantilla(), {
			bookType: 'xlsx',
			type: 'array'
		}) as ArrayBuffer;
		const archivo = new Blob([contenido], {
			type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
		}) as unknown as File;

		const filas = await leerPlantillasDesdeExcel(archivo);

		expect(filas).toHaveLength(4);
		expect(filas.map((fila) => fila.agrupador)).toEqual(['1', '1', '2', '3']);
		expect(filas[0].contacto).toBe('CONTACTO DE EJEMPLO S.A.');
		expect(filas[0].fecha).toBe('2026-12-01');
		expect(filas[0].detalle).toBe('SERVICIO DE EJEMPLO');
		expect(filas[0].grupoFacturacion).toBe('FIJOS');
		expect(filas[0].cantidad).toBe(2);
		expect(filas[0].importeUnitario).toBeCloseTo(385.59, 2);
		expect(filas[3].idCliente).toBe('2000065');
		expect(filas[3].idCompra).toBe('OC-123');
		expect(filas[3].vencimiento).toBe('2026-12-15');
		expect(filas[3].informacionAdicional).toBe('Información adicional de la factura');
	});
});

describe('export de la planilla (Bandeja)', () => {
	it('emite los 19 encabezados y los tipos de celda correctos', () => {
		const libro = construirLibro(
			construirFilas(
				[
					factura({
						id: 10,
						fecha: '2026-10-01',
						informacionAdicional: 'Info extra',
						idCliente: 3081,
						lineas: [linea(1, '1001', 'UNO')]
					})
				],
				{ serie: 'A' }
			)
		);
		const hoja = libro.Sheets[HOJA_MULTIFACTURACION];
		const crudas = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, defval: '' });
		expect(crudas[0]).toEqual([...ENCABEZADOS_BANDEJA]);
		expect(crudas[0]).toHaveLength(19);
		expect(hoja['!ref']).toBe('A1:S2');

		expect(hoja.B2?.t).toBe('n');
		expect(hoja.B2?.z).toBe('m/d/yy');
		expect(hoja.D2?.t).toBe('n');
		expect(hoja.D2?.v).toBe(1);
		expect(hoja.H2?.t).toBe('n');
		expect(hoja.H2?.v).toBe(1001);
		expect(hoja.J2?.t).toBe('n');
		expect(hoja.K2?.t).toBe('n');
		expect(hoja.Q2?.t).toBe('n');
		expect(hoja.Q2?.v).toBe(3081);
		expect(hoja.R2).toBeUndefined();
		expect(hoja.S2).toBeUndefined();
	});

	it('se puede reimportar con el lector de plantillas', async () => {
		const libro = construirLibro(
			construirFilas(
				[
					factura({
						id: 10,
						fecha: '2026-10-01',
						uteVencimiento: '2026-10-15',
						detalleAuxiliar: 'Detalle auxiliar',
						informacionAdicional: 'Info extra',
						idCliente: 3081,
						idCompra: 'OC-9',
						lineas: [linea(1, '1001', 'UNO')]
					})
				],
				{ serie: 'A' }
			)
		);
		const contenido = XLSX.write(libro, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
		const archivo = new Blob([contenido], {
			type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
		}) as unknown as File;
		const leidas = await leerPlantillasDesdeExcel(archivo);
		expect(leidas).toHaveLength(1);
		expect(leidas[0].contacto).toBe('CONSTRUCTORA EJEMPLO S.A.');
		expect(leidas[0].fecha).toBe('2026-10-01');
		expect(leidas[0].agrupador).toBe('1');
		expect(leidas[0].articuloCodigo).toBe('1001');
		expect(leidas[0].detalle).toBe('UNO');
		expect(leidas[0].cantidad).toBe(2);
		expect(leidas[0].importeUnitario).toBeCloseTo(385.59, 2);
		expect(leidas[0].idCompra).toBe('OC-9');
		expect(leidas[0].vencimiento).toBe('2026-10-15');
		expect(leidas[0].informacionAdicional).toBe('Info extra');
		expect(leidas[0].idCliente).toBe('3081');
		// La planilla de Bandeja ya no trae Grupo Facturación.
		expect(leidas[0].grupoFacturacion).toBeNull();
	});
});
