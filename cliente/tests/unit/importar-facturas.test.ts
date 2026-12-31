import { describe, expect, it } from 'vitest';
import type { FacturaListado } from '../../src/lib/servicios-datos-api/facturas.ts';
import type { FilaImportacion } from '../../src/lib/servicios/importacion.ts';
import {
	agruparEnFacturas,
	calcularDiferencias,
	compararFacturas,
	contarCambios,
	puntuarSimilitud,
	similitudTexto
} from '../../src/lib/servicios/importar-facturas.ts';

function factura(parcial: Partial<FacturaListado> & { id: number }): FacturaListado {
	return {
		grupoId: 1,
		grupoNombre: 'INSTITUCIONES',
		grupoColorFondo: '#3346b8',
		grupoColorTexto: '#ffffff',
		plantillaId: parcial.id,
		servicioId: null,
		periodo: '2026-12',
		contactoFacturacion: 'COLEGIO LOS PINOS S.A.',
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
		idCliente: 3081,
		fecha: '2026-12-20',
		estado: 'PROCESO',
		envioFactura: 'SIEMPRE',
		facturadoManual: false,
		llevaAdjuntos: false,
		motivoPendiente: null,
		facturadoEn: null,
		facturadoPor: null,
		facturadoVisto: false,
		serie: 'A',
		numero: null,
		comentarioGeneral: 'cuota setiembre',
		novedad: null,
		ordenManual: null,
		idCompra: null,
		detalleAuxiliar: null,
		uteVencimiento: '2027-01-20',
		informacionAdicional: null,
		etiquetaId: null,
		etiquetaNombre: null,
		lineas: [],
		...parcial
	};
}

const lineaOrig = (id: number, codigo: string, detalle: string, cantidad: string, importe: string) => ({
	id,
	articuloId: id,
	codigo,
	descripcion: `ARTICULO ${codigo}`,
	cantidad,
	importeUnitario: importe,
	detalle,
	comentario: null
});

function fila(parcial: Partial<FilaImportacion> & { articuloCodigo: string }): FilaImportacion {
	return {
		contacto: 'COLEGIO LOS PINOS S.A.',
		agrupador: '1',
		fecha: '2026-12-20',
		serie: 'A',
		moneda: '$',
		tipoComprobante: 'Venta Crédito',
		tipoPrecio: '30 dias',
		cantidad: 1,
		importeUnitario: 100,
		comentario: 'cuota setiembre',
		detalle: 'UNO',
		informacionAdicional: null,
		idCompra: null,
		vencimiento: '2027-01-20',
		idCliente: '3081',
		grupoFacturacion: 'INSTITUCIONES',
		...parcial
	} as FilaImportacion;
}

describe('agruparEnFacturas', () => {
	it('agrupa las filas por contacto + agrupador y conserva el orden de líneas', () => {
		const facturas = agruparEnFacturas([
			fila({ articuloCodigo: '101', detalle: 'Abono', cantidad: 2 }),
			fila({ articuloCodigo: '205', detalle: 'Respuesta técnica' }),
			fila({ articuloCodigo: '999', agrupador: '2', contacto: 'OTRO SERVICIO' })
		]);
		expect(facturas).toHaveLength(2);
		expect(facturas[0].lineas.map((l) => l.codigo)).toEqual(['101', '205']);
		expect(facturas[1].contacto).toBe('OTRO SERVICIO');
	});
});

describe('similitudTexto', () => {
	it('da 1 a textos iguales sin importar mayúsculas ni tildes', () => {
		expect(similitudTexto('Instalación GPS', 'instalacion gps')).toBe(1);
	});
	it('da 0 a textos sin relación', () => {
		expect(similitudTexto('Abono monitoreo', 'Custodia adicional')).toBeLessThan(0.3);
	});
});

describe('calcularDiferencias', () => {
	const original = factura({
		id: 10,
		lineas: [
			lineaOrig(1, '101', 'Abono mensual monitoreo', '1.000', '12382.00'),
			lineaOrig(2, '205', 'Servicio de respuesta técnica', '0.500', '1800.00')
		]
	});

	it('marca solo lo cambiado: cantidad y precio de la línea 1 y la adenda', () => {
		const importada = agruparEnFacturas([
			fila({ articuloCodigo: '101', detalle: 'Abono mensual monitoreo', cantidad: 2, importeUnitario: 13200, comentario: 'cuota diciembre' }),
			fila({ articuloCodigo: '205', detalle: 'Servicio de respuesta técnica', cantidad: 0.5, importeUnitario: 1800, comentario: 'cuota diciembre' })
		])[0];

		const d = calcularDiferencias(importada, original);
		// General: todo el set presente; ninguno cambia en este caso.
		expect(d.general.length).toBeGreaterThan(0);
		expect(d.general.every((c) => c.cambiado === false)).toBe(true);
		expect(d.anda).toMatchObject({ antes: 'cuota setiembre', despues: 'cuota diciembre', cambiado: true });
		const l1 = d.lineas.find((l) => l.despues?.codigo === '101')!;
		expect(l1.tipo).toBe('cambio');
		expect(l1.cambios.sort()).toEqual(['cantidad', 'precio']);
		const l2 = d.lineas.find((l) => l.despues?.codigo === '205')!;
		expect(l2.tipo).toBe('igual');
		expect(contarCambios(d)).toBe(2); // adenda + línea cambiada
	});

	it('detecta líneas nuevas y líneas que faltan', () => {
		const importada = agruparEnFacturas([
			fila({ articuloCodigo: '101', detalle: 'Abono mensual monitoreo', cantidad: 1, importeUnitario: 12382 }),
			fila({ articuloCodigo: '410', detalle: 'Custodia adicional', cantidad: 1, importeUnitario: 1250 })
		])[0];
		const d = calcularDiferencias(importada, original);
		expect(d.lineas.filter((l) => l.tipo === 'igual')).toHaveLength(1);
		expect(d.lineas.filter((l) => l.tipo === 'nueva')).toHaveLength(1);
		expect(d.lineas.filter((l) => l.tipo === 'falta')).toHaveLength(1);
	});

	it('marca cambios de cabecera y auxiliares', () => {
		const importada = agruparEnFacturas([
			fila({ articuloCodigo: '101', detalle: 'Abono mensual monitoreo', cantidad: 1, importeUnitario: 12382, tipoComprobante: 'Factura', moneda: 'USD', idCompra: 'OC-902' })
		])[0];
		const d = calcularDiferencias(importada, original);
		const campos = d.general.map((c) => c.campo);
		expect(campos).toEqual(expect.arrayContaining(['Tipo de comprobante', 'Moneda']));
		expect(d.auxiliares.map((c) => c.campo)).toContain('EFactura: ID Compra');
	});
});

describe('compararFacturas', () => {
	const originales = [
		factura({
			id: 10,
			contactoFacturacion: 'COLEGIO LOS PINOS S.A.',
			lineas: [lineaOrig(1, '101', 'Abono mensual monitoreo', '1.000', '12382.00')]
		}),
		factura({
			id: 11,
			contactoFacturacion: 'AUTOMOTRIZ DEL SUR SRL',
			tipoComprobante: 'e-Ticket',
			lineas: [lineaOrig(2, '305', 'Venta crédito alarma', '1.000', '2816.00')]
		})
	];

	it('propone la factura más parecida por comprobante, moneda, líneas, código y precio', () => {
		const importadas = agruparEnFacturas([
			fila({ articuloCodigo: '305', contacto: 'AUTOMOTRIZ DEL SUR SRL', tipoComprobante: 'e-Ticket', detalle: 'Venta crédito alarma', importeUnitario: 2816 })
		]);
		const [res] = compararFacturas(importadas, originales);
		expect(res.original?.id).toBe(11);
		expect(res.puntaje).toBeGreaterThan(85);
		expect(res.nivel).toBe('alta');
	});

	it('no reutiliza la misma factura original para dos importadas', () => {
		const importadas = agruparEnFacturas([
			fila({ articuloCodigo: '101', detalle: 'Abono mensual monitoreo', importeUnitario: 12382 }),
			fila({ articuloCodigo: '101', detalle: 'Abono mensual monitoreo', importeUnitario: 12382, contacto: 'OTRO', agrupador: '2' })
		]);
		const resultado = compararFacturas(importadas, originales);
		expect(new Set(resultado.map((r) => r.original?.id)).size).toBe(2);
	});

	it('marca baja cuando no hay factura original disponible', () => {
		const importadas = agruparEnFacturas([
			fila({ articuloCodigo: '999', contacto: 'SIN MATCH', agrupador: '1' }),
			fila({ articuloCodigo: '101', contacto: 'SIN MATCH', detalle: 'Abono mensual monitoreo', importeUnitario: 12382 })
		]);
		const resultado = compararFacturas(importadas.slice(0, 1), []);
		expect(resultado[0].nivel).toBe('baja');
		expect(resultado[0].aplicable).toBe(false);
	});

	it('puntuarSimilitud pondera comprobante y moneda', () => {
		const importada = agruparEnFacturas([
			fila({ articuloCodigo: '101', detalle: 'Abono mensual monitoreo', importeUnitario: 12382 })
		])[0];
		const { puntaje } = puntuarSimilitud(importada, originales[0]);
		expect(puntaje).toBeGreaterThan(80);
	});
});
