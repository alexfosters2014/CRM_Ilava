import { describe, expect, it } from 'vitest';
import { reprocesarCapturaSchema, unirLotesCapturaSchema } from './captura.ts';

describe('unirLotesCapturaSchema', () => {
	it('ordena y deduplica las emisiones seleccionadas', () => {
		const resultado = unirLotesCapturaSchema.parse({ emisionIds: [12, 4, 12, 7] });
		expect(resultado).toEqual([4, 7, 12]);
	});

	it('exige al menos dos emisiones distintas', () => {
		expect(unirLotesCapturaSchema.safeParse({ emisionIds: [4] }).success).toBe(false);
		expect(unirLotesCapturaSchema.safeParse({ emisionIds: [4, 4] }).success).toBe(false);
	});

	it('rechaza ids inválidos', () => {
		expect(unirLotesCapturaSchema.safeParse({ emisionIds: [0, 4] }).success).toBe(false);
		expect(unirLotesCapturaSchema.safeParse({ emisionIds: [1.5, 4] }).success).toBe(false);
	});
});

describe('reprocesarCapturaSchema', () => {
	it('acepta un rango de fechas válido', () => {
		expect(
			reprocesarCapturaSchema.safeParse({
				fechaDesde: '2026-12-01',
				fechaHasta: '2026-12-24'
			}).success
		).toBe(true);
		expect(
			reprocesarCapturaSchema.safeParse({
				fechaDesde: '2026-11-30',
				fechaHasta: '2026-11-30'
			}).success
		).toBe(true);
	});

	it('rechaza fechas con formato inválido o faltantes', () => {
		expect(
			reprocesarCapturaSchema.safeParse({ fechaDesde: '01/12/2026', fechaHasta: '2026-12-24' })
				.success
		).toBe(false);
		expect(
			reprocesarCapturaSchema.safeParse({ fechaDesde: '2026-12-01', fechaHasta: '' }).success
		).toBe(false);
	});

	it('rechaza un rango invertido', () => {
		expect(
			reprocesarCapturaSchema.safeParse({
				fechaDesde: '2026-12-24',
				fechaHasta: '2026-12-01'
			}).success
		).toBe(false);
	});
});
