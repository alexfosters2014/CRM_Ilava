import { describe, expect, it } from 'vitest';
import { actualizacionMasivaSchema, eliminacionSchema } from './plantillas.ts';

/**
 * El borrado lógico trabaja por lotes: la validación es la frontera que evita
 * mandar ids inválidos o lotes desmedidos al repositorio.
 */
describe('eliminacionSchema', () => {
	it('acepta un lote de ids válidos', () => {
		const resultado = eliminacionSchema.safeParse({ ids: [1, 2, 3] });
		expect(resultado.success).toBe(true);
	});

	it('rechaza un lote vacío', () => {
		expect(eliminacionSchema.safeParse({ ids: [] }).success).toBe(false);
	});

	it('rechaza ids no enteros o no positivos', () => {
		expect(eliminacionSchema.safeParse({ ids: [0] }).success).toBe(false);
		expect(eliminacionSchema.safeParse({ ids: [1.5] }).success).toBe(false);
		expect(eliminacionSchema.safeParse({ ids: ['3'] }).success).toBe(false);
	});

	it('rechaza lotes de más de 500 plantillas', () => {
		const ids = Array.from({ length: 501 }, (_, i) => i + 1);
		expect(eliminacionSchema.safeParse({ ids }).success).toBe(false);
	});
});

describe('actualizacionMasivaSchema', () => {
	const filaBase = {
		fila: 2,
		id: 7,
		contacto: 'SERVICIO UNO',
		agrupador: '1',
		articuloCodigo: '1001',
		cantidad: 2,
		importeUnitario: 100
	};

	it('acepta filas con ID y datos de importación, con aplicar por defecto en false', () => {
		const resultado = actualizacionMasivaSchema.safeParse({ filas: [filaBase] });
		expect(resultado.success).toBe(true);
		if (resultado.success) {
			expect(resultado.data.aplicar).toBe(false);
			expect(resultado.data.filas[0].id).toBe(7);
			expect(resultado.data.filas[0].fecha).toBeUndefined();
		}
	});

	it('rechaza un archivo vacío o un ID inválido', () => {
		expect(actualizacionMasivaSchema.safeParse({ filas: [] }).success).toBe(false);
		expect(
			actualizacionMasivaSchema.safeParse({ filas: [{ ...filaBase, id: 0 }] }).success
		).toBe(false);
		expect(
			actualizacionMasivaSchema.safeParse({ filas: [{ ...filaBase, fecha: '01/12/2026' }] })
				.success
		).toBe(false);
	});
});
