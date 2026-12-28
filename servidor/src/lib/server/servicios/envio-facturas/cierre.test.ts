import { describe, expect, it } from 'vitest';
import { validarCierreSinEnvios } from './cierre.ts';

describe('validarCierreSinEnvios', () => {
	it('permite cerrar cuando todas las filas quedaron omitidas', () => {
		expect(validarCierreSinEnvios(['OMITIDO', 'OMITIDO'])).toEqual({ ok: true });
	});

	it('rechaza lotes con envíos pendientes', () => {
		const resultado = validarCierreSinEnvios(['OMITIDO', 'PENDIENTE']);
		expect(resultado.ok).toBe(false);
		if (!resultado.ok) expect(resultado.error).toContain('pendientes');
	});

	it('rechaza filas bloqueadas o fallidas', () => {
		for (const estado of ['SIN_MAIL', 'INCOMPLETO', 'FALLIDO', 'INCIERTO']) {
			const resultado = validarCierreSinEnvios(['OMITIDO', estado]);
			expect(resultado.ok).toBe(false);
		}
	});

	it('rechaza un lote sin filas', () => {
		expect(validarCierreSinEnvios([]).ok).toBe(false);
	});
});
