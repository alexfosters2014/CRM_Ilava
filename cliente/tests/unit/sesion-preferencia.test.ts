import { describe, expect, it } from 'vitest';
import { pideNoGuardarSesion } from '../../src/lib/server/sesion-preferencia.ts';

describe('pideNoGuardarSesion', () => {
	it('detecta la cookie firmada sin guardar en http', () => {
		expect(
			pideNoGuardarSesion('better-auth.session_token=abc; better-auth.dont_remember=true.sig')
		).toBe(true);
	});

	it('detecta la variante __Secure- en https', () => {
		expect(
			pideNoGuardarSesion('__Secure-better-auth.session_token=abc; __Secure-better-auth.dont_remember=true.sig')
		).toBe(true);
	});

	it('sin la marca devuelve false', () => {
		expect(pideNoGuardarSesion('better-auth.session_token=abc')).toBe(false);
		expect(pideNoGuardarSesion(null)).toBe(false);
		expect(pideNoGuardarSesion('')).toBe(false);
	});

	it('ignora una cookie con valor vacío', () => {
		expect(pideNoGuardarSesion('better-auth.dont_remember=')).toBe(false);
	});
});
