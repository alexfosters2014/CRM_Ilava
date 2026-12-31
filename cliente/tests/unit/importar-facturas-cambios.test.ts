import { describe, expect, it } from 'vitest';
import type {
	DiferenciasFacturaImport,
	FacturaComparadaImport
} from '../../src/lib/servicios-datos-api/facturas.ts';
import {
	contarCambiosImport,
	tieneCambiosImport
} from '../../src/lib/servicios-datos-api/facturas.ts';

function diferencias(parcial: Partial<DiferenciasFacturaImport> = {}): DiferenciasFacturaImport {
	return {
		general: [{ campo: 'Contacto', antes: 'SERVICIO UNO', despues: 'SERVICIO UNO', cambiado: false }],
		anda: { campo: 'Adenda', antes: 'cuota noviembre', despues: 'cuota noviembre', cambiado: false },
		auxiliares: [{ campo: 'Detalle', antes: '', despues: '', cambiado: false }],
		lineas: [
			{
				tipo: 'igual',
				cambios: [],
				antes: { codigo: '101', detalle: 'Abono', cantidad: 1, importeUnitario: 100 },
				despues: { codigo: '101', detalle: 'Abono', cantidad: 1, importeUnitario: 100 },
				lineaOriginalId: 1
			}
		],
		...parcial
	};
}

function comparada(
	parcial: Partial<FacturaComparadaImport> & Pick<FacturaComparadaImport, 'accion'>
): FacturaComparadaImport {
	return {
		importada: {
			clave: 'servicio uno|1',
			contacto: 'SERVICIO UNO',
			agrupador: '1',
			fecha: '2026-12-20',
			serie: 'A',
			numero: null,
			moneda: '$',
			tipoComprobante: 'Venta Crédito',
			tipoPrecio: '30 dias',
			comentario: 'cuota noviembre',
			detalleAuxiliar: null,
			informacionAdicional: null,
			idCompra: null,
			vencimiento: '2027-01-20',
			idCliente: '3081',
			lineas: [{ codigo: '101', detalle: 'Abono', cantidad: 1, importeUnitario: 100 }]
		},
		servicioSugerido: null,
		original: null,
		puntaje: 0,
		nivel: 'baja',
		motivo: null,
		diferencias: diferencias(),
		aplicable: false,
		...parcial
	};
}

describe('contarCambiosImport', () => {
	it('devuelve 0 cuando la planilla es idéntica a la original', () => {
		expect(contarCambiosImport(diferencias())).toBe(0);
	});

	it('suma cabecera, adenda, auxiliares y líneas no iguales', () => {
		const d = diferencias({
			general: [
				{ campo: 'Contacto', antes: 'A', despues: 'B', cambiado: true },
				{ campo: 'Moneda', antes: '$', despues: '$', cambiado: false }
			],
			anda: { campo: 'Adenda', antes: 'cuota noviembre', despues: 'cuota diciembre', cambiado: true },
			auxiliares: [
				{ campo: 'Detalle', antes: '', despues: 'nuevo', cambiado: true },
				{ campo: 'EFactura: ID Compra', antes: '', despues: '', cambiado: false }
			],
			lineas: [
				{
					tipo: 'igual',
					cambios: [],
					antes: { codigo: '101', detalle: 'Abono', cantidad: 1, importeUnitario: 100 },
					despues: { codigo: '101', detalle: 'Abono', cantidad: 1, importeUnitario: 100 },
					lineaOriginalId: 1
				},
				{
					tipo: 'cambio',
					cambios: ['precio'],
					antes: { codigo: '102', detalle: 'Custodia', cantidad: 1, importeUnitario: 100 },
					despues: { codigo: '102', detalle: 'Custodia', cantidad: 1, importeUnitario: 120 },
					lineaOriginalId: 2
				},
				{
					tipo: 'nueva',
					cambios: [],
					antes: null,
					despues: { codigo: '103', detalle: 'Adicional', cantidad: 1, importeUnitario: 50 },
					lineaOriginalId: null
				},
				{
					tipo: 'falta',
					cambios: [],
					antes: { codigo: '104', detalle: 'Viejo', cantidad: 1, importeUnitario: 10 },
					despues: null,
					lineaOriginalId: 3
				}
			]
		});
		// 1 general + 1 adenda + 1 auxiliar + 3 líneas no iguales
		expect(contarCambiosImport(d)).toBe(6);
	});

	it('un cambio de solo adenda cuenta como cambio', () => {
		const d = diferencias({
			anda: { campo: 'Adenda', antes: 'cuota noviembre', despues: 'cuota diciembre', cambiado: true }
		});
		expect(contarCambiosImport(d)).toBe(1);
	});

	it('con desestimarAdenda ignora la adenda general', () => {
		const d = diferencias({
			anda: { campo: 'Adenda', antes: 'cuota {{mes-anio}}', despues: 'cuota diciembre', cambiado: true }
		});
		expect(contarCambiosImport(d)).toBe(1);
		expect(contarCambiosImport(d, { desestimarAdenda: true })).toBe(0);
	});

	it('con desestimarAdenda sigue contando los demás cambios', () => {
		const d = diferencias({
			anda: { campo: 'Adenda', antes: 'cuota {{mes-anio}}', despues: 'cuota diciembre', cambiado: true },
			general: [{ campo: 'Moneda', antes: '$', despues: 'USD', cambiado: true }]
		});
		expect(contarCambiosImport(d, { desestimarAdenda: true })).toBe(1);
	});
});

describe('tieneCambiosImport', () => {
	it('una sustitución idéntica no tiene cambios', () => {
		expect(tieneCambiosImport(comparada({ accion: 'SUSTITUIR', aplicable: true }))).toBe(false);
	});

	it('una sustitución con cambio de adenda tiene cambios', () => {
		const comp = comparada({
			accion: 'SUSTITUIR',
			aplicable: true,
			diferencias: diferencias({
				anda: { campo: 'Adenda', antes: 'cuota noviembre', despues: 'cuota diciembre', cambiado: true }
			})
		});
		expect(tieneCambiosImport(comp)).toBe(true);
	});

	it('una sustitución con una línea nueva tiene cambios', () => {
		const comp = comparada({
			accion: 'SUSTITUIR',
			aplicable: true,
			diferencias: diferencias({
				lineas: [
					{
						tipo: 'nueva',
						cambios: [],
						antes: null,
						despues: { codigo: '999', detalle: 'Adicional', cantidad: 1, importeUnitario: 50 },
						lineaOriginalId: null
					}
				]
			})
		});
		expect(tieneCambiosImport(comp)).toBe(true);
	});

	it('un alta siempre cuenta como cambio aunque no traiga diferencias', () => {
		expect(tieneCambiosImport(comparada({ accion: 'ALTA', diferencias: diferencias() }))).toBe(true);
	});

	it('con desestimarAdenda, una sustitución que solo difiere en la adenda no tiene cambios', () => {
		const comp = comparada({
			accion: 'SUSTITUIR',
			aplicable: true,
			diferencias: diferencias({
				anda: { campo: 'Adenda', antes: 'cuota {{mes-anio}}', despues: 'cuota diciembre', cambiado: true }
			})
		});
		expect(tieneCambiosImport(comp)).toBe(true);
		expect(tieneCambiosImport(comp, { desestimarAdenda: true })).toBe(false);
	});

	it('con desestimarAdenda, una sustitución con adenda y otro cambio sigue teniendo cambios', () => {
		const comp = comparada({
			accion: 'SUSTITUIR',
			aplicable: true,
			diferencias: diferencias({
				anda: { campo: 'Adenda', antes: 'cuota {{mes-anio}}', despues: 'cuota diciembre', cambiado: true },
				general: [{ campo: 'Moneda', antes: '$', despues: 'USD', cambiado: true }]
			})
		});
		expect(tieneCambiosImport(comp, { desestimarAdenda: true })).toBe(true);
	});

	it('revisar sin diferencias no cuenta; con diferencias sí', () => {
		expect(tieneCambiosImport(comparada({ accion: 'REVISAR' }))).toBe(false);
		const conCambio = comparada({
			accion: 'REVISAR',
			diferencias: diferencias({
				general: [{ campo: 'Contacto', antes: 'A', despues: 'B', cambiado: true }]
			})
		});
		expect(tieneCambiosImport(conCambio)).toBe(true);
	});
});
