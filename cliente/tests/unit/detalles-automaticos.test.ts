import { describe, expect, it } from 'vitest';
import {
	asociarArchivos,
	normalizarNombre,
	puntajeCoincidencia,
	tokensSignificativos,
	type ArchivoParaDetalles,
	type FacturaParaDetalles
} from '../../src/lib/servicios/detalles-automaticos.ts';

const archivo = (nombre: string): ArchivoParaDetalles => ({
	file: new File(['x'], nombre, { type: 'application/pdf' }),
	nombre
});

const facturas: FacturaParaDetalles[] = [
	{ id: 1, contactoFacturacion: 'ANEP CEIP', nombreFantasia: 'Escuelas Públicas' },
	{ id: 2, contactoFacturacion: 'CONSTRUCTORA EJEMPLO S.A.', nombreFantasia: 'Constructora del Sur' },
	{ id: 3, contactoFacturacion: 'MAXIMO PINHEIRO LIMA NETTO', nombreFantasia: null }
];

describe('detalles automáticos: nombres', () => {
	it('normaliza mayúsculas, tildes y signos', () => {
		expect(normalizarNombre('  ANEP   Ceip — Noviembre.pdf ')).toBe('anep ceip noviembre pdf');
	});

	it('descarta palabras genéricas y meses', () => {
		expect(tokensSignificativos('Factura Servicio ANEP Noviembre 2026.pdf')).toEqual([
			'anep',
			'2026'
		]);
	});

	it('da puntaje alto a una coincidencia por nombre completo o fantasía', () => {
		expect(puntajeCoincidencia('ANEP CEIP - Noviembre.pdf', facturas[0])).toBeGreaterThan(500);
		expect(puntajeCoincidencia('Escuelas Publicas noviembre.pdf', facturas[0])).toBeGreaterThan(0);
		expect(puntajeCoincidencia('constructora del sur noviembre.pdf', facturas[1])).toBeGreaterThan(0);
	});

	it('también reconoce una coincidencia parcial por palabra significativa', () => {
		expect(puntajeCoincidencia('Anep escuelas.pdf', facturas[0])).toBeGreaterThan(0);
	});
});

describe('detalles automáticos: asociación', () => {
	it('asigna cada archivo a la factura con mejor coincidencia y deja aparte los desconocidos', () => {
		const { asignados, sinCoincidencia } = asociarArchivos(facturas, [
			archivo('ANEP CEIP - Noviembre.pdf'),
			archivo('Constructora del Sur - factura.pdf'),
			archivo('Maximo Pinheiro Lima Netto noviembre.pdf'),
			archivo('Documento suelto sin cliente.pdf')
		]);

		expect(asignados.get(1)?.map((item) => item.nombre)).toEqual(['ANEP CEIP - Noviembre.pdf']);
		expect(asignados.get(2)?.map((item) => item.nombre)).toEqual([
			'Constructora del Sur - factura.pdf'
		]);
		expect(asignados.get(3)?.map((item) => item.nombre)).toEqual([
			'Maximo Pinheiro Lima Netto noviembre.pdf'
		]);
		expect(sinCoincidencia.map((item) => item.nombre)).toEqual([
			'Documento suelto sin cliente.pdf'
		]);
	});

	it('permite varios archivos para la misma factura', () => {
		const { asignados } = asociarArchivos(facturas, [
			archivo('ANEP CEIP noviembre.pdf'),
			archivo('ANEP CEIP detalle.pdf')
		]);

		expect(asignados.get(1)).toHaveLength(2);
	});

	it('prioriza las facturas obligatorias cuando el archivo coincide con ambas', () => {
		const conPrioridad: FacturaParaDetalles[] = [
			{ id: 1, contactoFacturacion: 'ANEP CEIP', nombreFantasia: null, llevaAdjuntos: false },
			{ id: 2, contactoFacturacion: 'ANEP CEIP', nombreFantasia: null, llevaAdjuntos: true }
		];

		const { asignados } = asociarArchivos(conPrioridad, [archivo('ANEP CEIP.pdf')]);

		expect(asignados.has(1)).toBe(false);
		expect(asignados.get(2)?.map((item) => item.nombre)).toEqual(['ANEP CEIP.pdf']);
	});

	it('asigna a una factura no obligatoria si no hay ninguna obligatoria que coincida', () => {
		const noObligatoria: FacturaParaDetalles[] = [
			{ id: 1, contactoFacturacion: 'ANEP CEIP', nombreFantasia: null, llevaAdjuntos: false }
		];

		const { asignados } = asociarArchivos(noObligatoria, [archivo('ANEP CEIP.pdf')]);

		expect(asignados.get(1)).toHaveLength(1);
	});
});
