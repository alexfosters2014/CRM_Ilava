import { describe, expect, it } from 'vitest';
import { subirDocumentoSchema } from './documentos.ts';

const base = {
	modulo: 'FACTURACION',
	entidadTipo: 'FACTURA',
	entidadId: '12',
	periodo: '2026-12'
};

describe('subirDocumentoSchema', () => {
	it('acepta enviarPorCorreo como texto true/false desde multipart', () => {
		const activo = subirDocumentoSchema.parse({ ...base, enviarPorCorreo: 'true' });
		expect(activo.enviarPorCorreo).toBe(true);

		const inactivo = subirDocumentoSchema.parse({ ...base, enviarPorCorreo: 'false' });
		expect(inactivo.enviarPorCorreo).toBe(false);
	});

	it('acepta booleanos y deja la bandera sin definir si no se envía', () => {
		expect(subirDocumentoSchema.parse({ ...base, enviarPorCorreo: true }).enviarPorCorreo).toBe(
			true
		);
		expect(subirDocumentoSchema.parse({ ...base, enviarPorCorreo: false }).enviarPorCorreo).toBe(
			false
		);
		expect(subirDocumentoSchema.parse(base).enviarPorCorreo).toBeUndefined();
	});

	it('rechaza un valor de bandera inválido', () => {
		expect(
			subirDocumentoSchema.safeParse({ ...base, enviarPorCorreo: 'quizás' }).success
		).toBe(false);
	});
});
