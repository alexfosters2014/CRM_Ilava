import { describe, expect, it } from 'vitest';
import { actualizarFacturaSchema } from './facturas.ts';

describe('actualizarFacturaSchema', () => {
	it('acepta llevaAdjuntos booleano', () => {
		expect(actualizarFacturaSchema.safeParse({ llevaAdjuntos: true }).success).toBe(true);
		expect(actualizarFacturaSchema.safeParse({ llevaAdjuntos: false }).success).toBe(true);
	});

	it('rechaza llevaAdjuntos con un valor que no es booleano', () => {
		expect(actualizarFacturaSchema.safeParse({ llevaAdjuntos: 'SI' }).success).toBe(false);
	});

	it('sigue rechazando un body vacío', () => {
		expect(actualizarFacturaSchema.safeParse({}).success).toBe(false);
	});
});
