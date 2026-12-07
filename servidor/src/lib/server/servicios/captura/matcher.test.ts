import { describe, expect, it } from 'vitest';
import {
	matchearDiario,
	tiposZureoAceptados,
	facturasPendientes,
	type FilaDiario,
	type FacturaLote
} from './matcher.ts';

const FACTURA = (
	facturaId: number,
	datos: Partial<FacturaLote> = {}
): FacturaLote => ({
	facturaId,
	orden: facturaId,
	contactoFacturacion: 'GALYNER SA',
	numeracion: '213633280016',
	neto: 1000,
	moneda: '$',
	tipoAbreviatura: 'EFVC',
	comentarioGeneral: 'SERVICIO DE VIGILANCIA PRIVADA CORRESPONDIENTE AL MES DE NOVIEMBRE 2026',
	...datos
});

const FILA = (datos: Partial<FilaDiario> = {}): FilaDiario => ({
	n: 'A-41136',
	t: 'eF VCre',
	c: 'GALYNER SA',
	r: '213633280016',
	m: '$',
	net: 1000,
	iv: 220,
	red: 0,
	co: 'SERVICIO DE VIGILANCIA PRIVADA CORRESPONDIENTE AL MES DE NOVIEMBRE 2026',
	...datos
});

describe('tiposZureoAceptados', () => {
	it('mapea las abreviaturas de catálogo a las de Zureo', () => {
		expect(tiposZureoAceptados('EFVC')).toEqual(['eF VCre']);
		expect(tiposZureoAceptados('VTA CRED')).toEqual(['eF VCre', 'eT VCre']);
		expect(tiposZureoAceptados(null)).toBeNull();
	});

	it('devuelve null cuando no hay mapeo (se acepta cualquiera)', () => {
		expect(tiposZureoAceptados('SIN MAPEO')).toBeNull();
	});

	it('acepta tal cual una abreviatura que ya es un tipo de Zureo', () => {
		expect(tiposZureoAceptados('eF VCre')).toEqual(['eF VCre']);
		expect(tiposZureoAceptados('eT VtaCrD')).toEqual(['eT VtaCrD']);
	});

	it('parte la lista del campo Abreviatura Zureo (varias por coma)', () => {
		expect(tiposZureoAceptados('eF VCre, eT VCre')).toEqual(['eF VCre', 'eT VCre']);
		expect(tiposZureoAceptados('eT VCrT, eF VCrT')).toEqual(['eT VCrT', 'eF VCrT']);
	});
});

describe('matchearDiario', () => {
	it('matchea 1:1 y el nombre de facturación resuelve primero', () => {
		const resultados = matchearDiario([FILA()], [FACTURA(1)]);
		expect(resultados).toHaveLength(1);
		expect(resultados[0].matchTipo).toBe('CONTACTO');
		expect(resultados[0].serie).toBe('A');
		expect(resultados[0].numero).toBe('41136');
		expect(resultados[0].facturaId).toBe(1);
		expect(resultados[0].tipoVerificado).toBe(true);
	});

	it('matchea por CONTACTO cuando no hay RUT', () => {
		const resultados = matchearDiario([FILA({ r: '' })], [FACTURA(1, { numeracion: null })]);
		expect(resultados[0].matchTipo).toBe('CONTACTO');
	});

	it('desempata por COMENTARIO entre dos filas iguales', () => {
		const resultados = matchearDiario(
			[FILA({ n: 'A-41101', co: 'CERTIFICADO 59' }), FILA({ n: 'A-41102', co: 'CERTIFICADO 60' })],
			[
				FACTURA(1, { comentarioGeneral: 'CERTIFICADO 59' }),
				FACTURA(2, { comentarioGeneral: 'CERTIFICADO 60' })
			]
		);
		const porFactura = new Map(resultados.map((r) => [r.facturaId, r]));
		expect(porFactura.get(1)?.n).toBe('A-41101');
		expect(porFactura.get(2)?.n).toBe('A-41102');
		expect(porFactura.get(1)?.matchTipo).toBe('COMENTARIO');
	});

	it('asigna por ORDEN determinista cuando todo es idéntico (caso CRISTAL VIEW x4)', () => {
		const diario = [
			FILA({ n: 'A-22251', c: 'CRISTAL VIEW', r: '', t: 'eT VCre' }),
			FILA({ n: 'A-22252', c: 'CRISTAL VIEW', r: '', t: 'eT VCre' }),
			FILA({ n: 'A-22253', c: 'CRISTAL VIEW', r: '', t: 'eT VCre' }),
			FILA({ n: 'A-22254', c: 'CRISTAL VIEW', r: '', t: 'eT VCre' })
		];
		const facturas = [1, 2, 3, 4].map((id) =>
			FACTURA(id, {
				contactoFacturacion: 'CRISTAL VIEW',
				numeracion: null,
				tipoAbreviatura: 'ETVC',
				comentarioGeneral: 'MIRADOR -'
			})
		);
		const resultados = matchearDiario(diario, facturas);
		const porFactura = [...resultados].sort((a, b) => (a.facturaId ?? 0) - (b.facturaId ?? 0));
		expect(porFactura.map((r) => r.n)).toEqual(['A-22251', 'A-22252', 'A-22253', 'A-22254']);
		expect(porFactura.every((r) => r.facturaId !== null)).toBe(true);
	});

	it('manda a REVISAR cuando el tipo de comprobante no coincide', () => {
		const resultados = matchearDiario([FILA({ t: 'eF VCrT' })], [FACTURA(1)]);
		expect(resultados[0].matchTipo).toBe('REVISAR');
		expect(resultados[0].motivo).toContain('Tipo de comprobante no coincide');
		expect(resultados[0].tipoVerificado).toBe(false);
	});

	it('manda a REVISAR la factura sin fila en el diario (fallida en Zureo)', () => {
		const resultados = matchearDiario([FILA()], [FACTURA(1), FACTURA(2)]);
		const pendientes = facturasPendientes(resultados, [FACTURA(1), FACTURA(2)]);
		expect(pendientes.map((f) => f.facturaId)).toEqual([2]);
	});

	it('procesa notas de crédito y ubica la factura anulada', () => {
		const diario = [
			FILA({ n: 'A-41118', r: '210011120013', co: 'AUTOLIDER SEGUNDO' }),
			FILA({ n: 'A-3486', t: 'NeF NCr', net: -16580.57, co: 'ANULA FACTURA A-41118 - POR REFACTURACION' })
		];
		const resultados = matchearDiario(diario, [FACTURA(1, { contactoFacturacion: 'AUTOLIDER', numeracion: '210011120013', comentarioGeneral: 'AUTOLIDER SEGUNDO' })]);
		const nc = resultados.find((r) => r.esNotaCredito);
		expect(nc).toBeDefined();
		expect(nc?.matchTipo).toBe('NOTA_CREDITO');
		expect(nc?.facturaAnuladaId).toBe(1);
		expect(nc?.serie).toBe('A');
		expect(nc?.numero).toBe('3486');
	});

	it('no genera entradas por filas del diario ajenas al lote', () => {
		const resultados = matchearDiario(
			[FILA({ n: 'A-50001', c: 'OTRO CLIENTE SA', r: '111111111111' })],
			[FACTURA(1)]
		);
		// La única entrada es la REVISAR de la factura del lote sin fila en el diario.
		expect(resultados).toHaveLength(1);
		expect(resultados[0].facturaId).toBe(1);
		expect(resultados[0].matchTipo).toBe('REVISAR');
		expect(resultados.some((r) => r.n === 'A-50001')).toBe(false);
	});
});

describe('importe neto y RUT compartido entre sucursales', () => {
	const RUT = '210000000001';

	const sucursal = (n: string, contacto: string, neto: number) =>
		FILA({ n, c: contacto, r: RUT, net: neto, t: 'eF VCre', m: '$', co: '' });

	const facturaSucursal = (id: number, contacto: string, neto: number) =>
		FACTURA(id, {
			contactoFacturacion: contacto,
			numeracion: RUT,
			neto,
			tipoAbreviatura: 'VTA CRED',
			comentarioGeneral: ''
		});

	it('dos sucursales del mismo RUT se resuelven por nombre aunque el neto sea distinto', () => {
		const resultados = matchearDiario(
			[
				sucursal('A-50001', 'TATA MALDONADO', 5000),
				sucursal('A-50002', 'TATA TREINTA Y TRES', 8500)
			],
			[
				facturaSucursal(1, 'TATA MALDONADO', 5000),
				facturaSucursal(2, 'TATA TREINTA Y TRES', 8500)
			],
			{ rutsCompartidos: new Set([RUT]) }
		);
		const porFactura = new Map(resultados.map((r) => [r.facturaId, r]));
		expect(porFactura.get(1)?.n).toBe('A-50001');
		expect(porFactura.get(1)?.matchTipo).toBe('CONTACTO');
		expect(porFactura.get(2)?.n).toBe('A-50002');
	});

	it('con RUT compartido y nombre del diario distinto no adivina', () => {
		const resultados = matchearDiario(
			[sucursal('A-50001', 'TATA MALDONADO', 5000)],
			[facturaSucursal(1, 'TATA', 5000)],
			{ rutsCompartidos: new Set([RUT]) }
		);
		expect(resultados[0].matchTipo).toBe('REVISAR');
		expect(resultados[0].motivo).toContain('RUT compartido');
	});

	it('el neto evita quedarse con el comprobante de otro cliente', () => {
		const resultados = matchearDiario(
			[sucursal('A-50001', 'BETA SA', 4800)],
			[facturaSucursal(1, 'ALFA SA', 5000)]
		);
		expect(resultados[0].matchTipo).toBe('REVISAR');
		expect(resultados[0].motivo).toContain('importe neto');
	});

	it('con RUT compartido y mismo neto, un nombre distinto no alcanza', () => {
		const resultados = matchearDiario(
			[sucursal('A-50001', 'BETA SA', 5000)],
			[facturaSucursal(1, 'ALFA SA', 5000)],
			{ rutsCompartidos: new Set([RUT]) }
		);
		expect(resultados[0].matchTipo).toBe('REVISAR');
		expect(resultados[0].motivo).toContain('RUT compartido');
	});

	it('con dos sucursales del mismo RUT y nombre ajeno no reparte por orden', () => {
		const resultados = matchearDiario(
			[
				sucursal('A-50001', 'TATA MALDONADO', 5000),
				sucursal('A-50002', 'TATA TREINTA Y TRES', 5000)
			],
			[facturaSucursal(1, 'TATA CENTRO', 5000)],
			{ rutsCompartidos: new Set([RUT]) }
		);
		expect(resultados[0].matchTipo).toBe('REVISAR');
		expect(resultados[0].motivo).toContain('RUT compartido');
	});

	it('tolera un centavo de diferencia por redondeo', () => {
		const resultados = matchearDiario(
			[sucursal('A-50001', 'TATA MALDONADO', 5000.01)],
			[facturaSucursal(1, 'TATA MALDONADO', 5000)]
		);
		expect(resultados[0].matchTipo).toBe('CONTACTO');
	});

	it('cae al RUT cuando el nombre del diario difiere y el RUT es único', () => {
		const resultados = matchearDiario(
			[sucursal('A-50001', 'GALYNER SA (SUCURSAL)', 5000)],
			[facturaSucursal(1, 'GALYNER SA', 5000)]
		);
		expect(resultados[0].matchTipo).toBe('RUT');
	});
});
