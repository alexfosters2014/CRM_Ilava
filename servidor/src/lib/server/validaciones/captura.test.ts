import { describe, expect, it } from 'vitest';
import { unirLotesCapturaSchema } from './captura.ts';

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
