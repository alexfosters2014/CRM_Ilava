import { describe, expect, it } from 'vitest';
import { cerradoDentroDeVentana } from './bandeja.ts';

describe('cerradoDentroDeVentana', () => {
	const ahora = new Date(2026, 11, 28, 12, 0, 0);

	it('acepta un cierre dentro de los últimos 3 meses', () => {
		expect(cerradoDentroDeVentana(new Date(2026, 8, 28, 12, 0, 0), ahora)).toBe(true);
		expect(cerradoDentroDeVentana(new Date(2026, 10, 15, 9, 0, 0), ahora)).toBe(true);
	});

	it('rechaza un cierre con más de 3 meses', () => {
		expect(cerradoDentroDeVentana(new Date(2026, 8, 27, 12, 0, 0), ahora)).toBe(false);
	});

	it('rechaza fechas nulas o inválidas', () => {
		expect(cerradoDentroDeVentana(null, ahora)).toBe(false);
		expect(cerradoDentroDeVentana('no-es-fecha', ahora)).toBe(false);
	});
});
