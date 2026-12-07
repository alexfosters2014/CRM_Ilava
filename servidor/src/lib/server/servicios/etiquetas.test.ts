import { describe, expect, it } from 'vitest';
import {
	claveEtiqueta,
	etiquetaDuplicada,
	normalizarNombreEtiqueta,
	siguienteOrden,
	validarNombreEtiqueta
} from './etiquetas.ts';

describe('normalizarNombreEtiqueta', () => {
	it('recorta y colapsa espacios conservando mayúsculas', () => {
		expect(normalizarNombreEtiqueta('  MELO   CENTRO ')).toBe('MELO CENTRO');
	});

	it('trata null y undefined como vacío', () => {
		expect(normalizarNombreEtiqueta(null)).toBe('');
		expect(normalizarNombreEtiqueta(undefined)).toBe('');
	});
});

describe('claveEtiqueta', () => {
	it('ignora acentos, mayúsculas y espacios sobrantes', () => {
		expect(claveEtiqueta(' Meló ')).toBe('melo');
		expect(claveEtiqueta('MELO')).toBe(claveEtiqueta('melo'));
	});
});

describe('validarNombreEtiqueta', () => {
	it('exige un nombre', () => {
		expect(validarNombreEtiqueta('   ')).toBe('El nombre de la etiqueta es obligatorio');
	});

	it('limita el largo a 40 caracteres', () => {
		expect(validarNombreEtiqueta('x'.repeat(41))).toMatch(/40/);
		expect(validarNombreEtiqueta('x'.repeat(40))).toBeNull();
	});

	it('rechaza separadores que romperían el destino', () => {
		expect(validarNombreEtiqueta('MELO; RIVERA')).toMatch(/separadores|;/);
		expect(validarNombreEtiqueta('MELO\nRIVERA')).toBeTruthy();
	});
});

describe('etiquetaDuplicada', () => {
	const existentes = [
		{ id: 1, nombre: 'General' },
		{ id: 2, nombre: 'MELO' }
	];

	it('detecta el mismo nombre con otra capitalización', () => {
		expect(etiquetaDuplicada('melo', existentes)).toBe(true);
	});

	it('permite renombrar la propia etiqueta', () => {
		expect(etiquetaDuplicada('Melo', existentes, 2)).toBe(false);
	});

	it('no considera duplicado un nombre distinto', () => {
		expect(etiquetaDuplicada('RIVERA', existentes)).toBe(false);
	});
});

describe('siguienteOrden', () => {
	it('arranca en 10 cuando no hay etiquetas', () => {
		expect(siguienteOrden([])).toBe(10);
	});

	it('suma 10 al máximo existente', () => {
		expect(siguienteOrden([0, 10, 30])).toBe(40);
	});
});
