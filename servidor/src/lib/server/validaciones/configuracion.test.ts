import { describe, expect, it } from 'vitest';
import { PRESETS_APARIENCIA, aparienciaSchema } from './configuracion.ts';

/**
 * Apariencia global: un preset de paleta. La validación es la puerta que evita
 * que un valor arbitrario llegue a la tabla y al CSS del layout.
 */
describe('aparienciaSchema', () => {
	it('acepta los diez presets', () => {
		for (const preset of PRESETS_APARIENCIA) {
			expect(aparienciaSchema.safeParse({ preset }).success, preset).toBe(true);
		}
	});

	it('acepta exactamente los diez nombres acordados', () => {
		expect([...PRESETS_APARIENCIA]).toEqual([
			'bonanza',
			'ambar',
			'turquesa',
			'cielo-estrellado',
			'marfil',
			'cobalto',
			'rubi',
			'esmeralda',
			'grafito',
			'coral'
		]);
	});

	it('rechaza un preset desconocido', () => {
		expect(aparienciaSchema.safeParse({ preset: 'neon' }).success).toBe(false);
	});

	it('rechaza un preset vacío o de otro tipo', () => {
		expect(aparienciaSchema.safeParse({ preset: '' }).success).toBe(false);
		expect(aparienciaSchema.safeParse({ preset: 3 }).success).toBe(false);
	});

	it('rechaza el shape viejo de colores sueltos', () => {
		expect(aparienciaSchema.safeParse({ filaParFondo: '#e2e9f7' }).success).toBe(false);
	});
});
