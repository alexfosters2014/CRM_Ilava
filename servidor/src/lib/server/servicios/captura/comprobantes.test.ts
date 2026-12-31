import { describe, expect, it } from 'vitest';
import type { ResultadoMatch } from './matcher.ts';
import {
	claveComprobante,
	marcarComprobantesDuplicados,
	mensajeConflictoComprobante,
	normalizarNumeroComprobante,
	normalizarSerieComprobante,
	ventanaPeriodos,
	ventanaPeriodosDe,
	type ConflictoComprobante
} from './comprobantes.ts';

function resultado(parcial: Partial<ResultadoMatch> = {}): ResultadoMatch {
	return {
		n: 'A-41136',
		serie: 'A',
		numero: '41136',
		facturaId: 1,
		matchTipo: 'CONTACTO',
		motivo: null,
		tipoVerificado: true,
		esNotaCredito: false,
		facturaAnuladaId: null,
		anuladaPorNota: null,
		tipoZureo: 'eF VCre',
		moneda: '$',
		iva: 220,
		redondeo: 0,
		contacto: 'GALYNER SA',
		...parcial
	};
}

const CONFLICTO: ConflictoComprobante = {
	serie: 'A',
	numero: '41136',
	facturaId: 123,
	contacto: 'CLIENTE UNO',
	periodo: '2026-11',
	estado: 'EMITIDA',
	origen: 'FACTURA'
};

describe('ventanaPeriodos', () => {
	it('incluye el período y los dos meses anteriores', () => {
		expect(ventanaPeriodos('2026-12')).toEqual(['2026-10', '2026-11', '2026-12']);
	});

	it('cruza el cambio de año', () => {
		expect(ventanaPeriodos('2026-01')).toEqual(['2025-11', '2025-12', '2026-01']);
		expect(ventanaPeriodos('2026-02')).toEqual(['2025-12', '2026-01', '2026-02']);
	});

	it('devuelve vacío para períodos inválidos', () => {
		expect(ventanaPeriodos('')).toEqual([]);
		expect(ventanaPeriodos('2026-13')).toEqual([]);
		expect(ventanaPeriodos(null)).toEqual([]);
	});

	it('une las ventanas de varias facturas sin repetir', () => {
		expect(ventanaPeriodosDe(['2026-12', '2026-01'])).toEqual([
			'2025-11',
			'2025-12',
			'2026-01',
			'2026-10',
			'2026-11',
			'2026-12'
		]);
	});
});

describe('normalización y mensaje de conflicto', () => {
	it('normaliza serie a mayúsculas y recorta espacios', () => {
		expect(normalizarSerieComprobante(' a ')).toBe('A');
		expect(normalizarNumeroComprobante(' 41136 ')).toBe('41136');
		expect(claveComprobante(' a ', ' 41136 ')).toBe(claveComprobante('A', '41136'));
		expect(claveComprobante('', '41136')).toBe('');
	});

	it('arma un mensaje con contacto, período y factura', () => {
		expect(mensajeConflictoComprobante('A', '41136', CONFLICTO)).toBe(
			'El comprobante A-41136 ya está asignado a CLIENTE UNO · 2026-11 · factura #123'
		);
	});

	it('agrega captura en curso cuando el conflicto viene de otro lote', () => {
		expect(
			mensajeConflictoComprobante('a', '41136', { ...CONFLICTO, origen: 'LOTE' })
		).toContain('captura en curso');
	});
});

describe('marcarComprobantesDuplicados', () => {
	it('degrada a REVISAR un match cuyo comprobante ya está ocupado, conservando serie y número', () => {
		const resultados = [resultado({ facturaId: 1 })];
		const marcados = marcarComprobantesDuplicados(
			resultados,
			new Map([[claveComprobante('A', '41136'), CONFLICTO]])
		);

		expect(marcados).toBe(1);
		expect(resultados[0].matchTipo).toBe('REVISAR');
		expect(resultados[0].serie).toBe('A');
		expect(resultados[0].numero).toBe('41136');
		expect(resultados[0].tipoVerificado).toBe(false);
		expect(resultados[0].motivo).toContain('CLIENTE UNO');
		expect(resultados[0].motivo).toContain('factura #123');
	});

	it('deja intacto el match cuando el comprobante está libre', () => {
		const resultados = [resultado({ facturaId: 1 })];
		const marcados = marcarComprobantesDuplicados(resultados, new Map());
		expect(marcados).toBe(0);
		expect(resultados[0].matchTipo).toBe('CONTACTO');
		expect(resultados[0].motivo).toBeNull();
	});

	it('marca el segundo resultado si dos facturas del lote reciben el mismo comprobante', () => {
		const resultados = [
			resultado({ facturaId: 1 }),
			resultado({ facturaId: 2 })
		];
		const marcados = marcarComprobantesDuplicados(resultados, new Map());
		expect(marcados).toBe(1);
		expect(resultados[0].matchTipo).toBe('CONTACTO');
		expect(resultados[1].matchTipo).toBe('REVISAR');
		expect(resultados[1].motivo).toContain('factura #1 del mismo lote');
	});

	it('ignora notas de crédito y resultados sin número', () => {
		const resultados = [
			resultado({ facturaId: null, esNotaCredito: true }),
			resultado({ facturaId: 1, serie: '', numero: '', matchTipo: 'REVISAR' })
		];
		expect(marcarComprobantesDuplicados(resultados, new Map())).toBe(0);
	});
});
