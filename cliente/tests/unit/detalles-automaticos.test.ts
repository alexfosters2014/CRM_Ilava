import { describe, expect, it } from 'vitest';
import {
	asociarArchivos,
	coincideEtiqueta,
	coincidePeriodo,
	normalizarNombre,
	periodoEnNombre,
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

describe('detalles automáticos: etiqueta y período', () => {
	it('detecta el período en distintas formas del nombre', () => {
		expect(periodoEnNombre('utec melo diciembre 2026.xlsm')).toBe('2026-12');
		expect(periodoEnNombre('UTEC DURAZNO Diciembre de 2026.pdf')).toBe('2026-12');
		expect(periodoEnNombre('factura 2026-12 utec.pdf')).toBe('2026-12');
		expect(periodoEnNombre('factura 12-2026 utec.pdf')).toBe('2026-12');
		expect(periodoEnNombre('factura 12_2026 utec.pdf')).toBe('2026-12');
		expect(periodoEnNombre('utec melo.pdf')).toBeNull();
		expect(periodoEnNombre('factura 2026-13 utec.pdf')).toBeNull();
	});

	it('compara etiqueta y período contra la factura', () => {
		const facturaUtec: FacturaParaDetalles = {
			id: 10,
			contactoFacturacion: 'UTEC SA',
			nombreFantasia: 'UTEC',
			etiquetaEnvio: 'MELO',
			periodo: '2026-12'
		};
		expect(coincideEtiqueta('utec melo diciembre 2026.xlsm', facturaUtec)).toBe(true);
		expect(coincideEtiqueta('utec durazno diciembre 2026.xlsx', facturaUtec)).toBe(false);
		expect(coincidePeriodo('utec melo diciembre 2026.xlsm', facturaUtec)).toBe(true);
		expect(coincidePeriodo('utec melo noviembre 2026.xlsm', facturaUtec)).toBe(false);
	});

	it('con 3 facturas UTEC del mismo servicio reparte por etiqueta y período', () => {
		const utec: FacturaParaDetalles[] = [
			{ id: 1, contactoFacturacion: 'UTEC SA', nombreFantasia: 'UTEC', etiquetaEnvio: 'MELO', periodo: '2026-11' },
			{ id: 2, contactoFacturacion: 'UTEC SA', nombreFantasia: 'UTEC', etiquetaEnvio: 'DURAZNO', periodo: '2026-12' },
			{ id: 3, contactoFacturacion: 'UTEC SA', nombreFantasia: 'UTEC', etiquetaEnvio: 'MELO', periodo: '2026-12' }
		];

		const { asignados } = asociarArchivos(utec, [
			archivo('utec melo diciembre 2026.xlsm'),
			archivo('utec durazno diciembre 2026.xlsx'),
			archivo('utec melo noviembre 2026.xlsm')
		]);

		expect(asignados.get(3)?.map((item) => item.nombre)).toEqual(['utec melo diciembre 2026.xlsm']);
		expect(asignados.get(2)?.map((item) => item.nombre)).toEqual(['utec durazno diciembre 2026.xlsx']);
		expect(asignados.get(1)?.map((item) => item.nombre)).toEqual(['utec melo noviembre 2026.xlsm']);
	});

	it('la etiqueta desempata aunque el período no coincida; sin etiqueta gana la obligatoria', () => {
		const utec: FacturaParaDetalles[] = [
			{ id: 1, contactoFacturacion: 'UTEC SA', nombreFantasia: 'UTEC', etiquetaEnvio: 'MELO', periodo: '2026-12' },
			{ id: 2, contactoFacturacion: 'UTEC SA', nombreFantasia: 'UTEC', etiquetaEnvio: 'DURAZNO', periodo: '2026-12' }
		];
		const { asignados } = asociarArchivos(utec, [archivo('utec durazno.pdf')]);
		expect(asignados.get(2)?.map((item) => item.nombre)).toEqual(['utec durazno.pdf']);
		expect(asignados.has(1)).toBe(false);
	});

	it('una etiqueta o período solos no crean coincidencia con un servicio que no aparece', () => {
		const utec: FacturaParaDetalles[] = [
			{ id: 1, contactoFacturacion: 'UTEC SA', nombreFantasia: 'UTEC', etiquetaEnvio: 'MELO', periodo: '2026-12' }
		];
		const { asignados, sinCoincidencia } = asociarArchivos(utec, [archivo('melo diciembre 2026.pdf')]);
		expect(asignados.size).toBe(0);
		expect(sinCoincidencia).toHaveLength(1);
	});

	it('si dos facturas coinciden en etiqueta, el período elige la correcta', () => {
		const utec: FacturaParaDetalles[] = [
			{ id: 1, contactoFacturacion: 'UTEC SA', nombreFantasia: 'UTEC', etiquetaEnvio: 'MELO', periodo: '2026-11' },
			{ id: 2, contactoFacturacion: 'UTEC SA', nombreFantasia: 'UTEC', etiquetaEnvio: 'MELO', periodo: '2026-12' }
		];
		const { asignados } = asociarArchivos(utec, [archivo('utec melo diciembre 2026.xlsm')]);
		expect(asignados.get(2)?.map((item) => item.nombre)).toEqual(['utec melo diciembre 2026.xlsm']);
		expect(asignados.has(1)).toBe(false);
	});
});
