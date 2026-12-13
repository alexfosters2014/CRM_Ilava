import { describe, expect, it } from 'vitest';
import {
	contarFaltantesPdf,
	erroresBandeja,
	estadoBandeja,
	faltaPdf,
	type DatosEstadoBandeja
} from './bandeja.ts';

function base(overrides: Partial<DatosEstadoBandeja> = {}): DatosEstadoBandeja {
	return {
		captura: { estado: 'CERRADO' },
		capturaPendientes: 0,
		envio: {
			estado: 'CERRADO',
			total: 4,
			enviados: 4,
			fallidos: 0,
			inciertos: 0,
			pendientes: 0,
			sinMail: 0,
			incompletos: 0,
			omitidos: 0
		},
		...overrides
	};
}

describe('estadoBandeja', () => {
	it('sin lote de captura queda pendiente', () => {
		expect(estadoBandeja(base({ captura: null, envio: null }))).toBe('PENDIENTE');
	});

	it('un lote en ESPERA queda pendiente', () => {
		expect(estadoBandeja(base({ captura: { estado: 'ESPERA' }, envio: null }))).toBe('PENDIENTE');
	});

	it('un lote corriendo queda en proceso', () => {
		for (const estado of ['EN_PROCESO', 'MATCHED', 'DESCARGANDO', 'ARCHIVANDO']) {
			expect(estadoBandeja(base({ captura: { estado }, envio: null }))).toBe('EN_PROCESO');
		}
	});

	it('un error de captura se muestra como error', () => {
		expect(estadoBandeja(base({ captura: { estado: 'ERROR' }, envio: null }))).toBe('ERROR_CAPTURA');
	});

	it('captura cerrada sin envío queda lista para enviar', () => {
		expect(estadoBandeja(base({ envio: null }))).toBe('LISTO_PARA_ENVIAR');
		expect(
			estadoBandeja(
				base({
					envio: {
						estado: 'BORRADOR',
						total: 4,
						enviados: 0,
						fallidos: 0,
						inciertos: 0,
						pendientes: 4,
						sinMail: 0,
						incompletos: 0,
						omitidos: 0
					}
				})
			)
		).toBe('LISTO_PARA_ENVIAR');
	});

	it('captura con filas pendientes queda a resolver', () => {
		expect(estadoBandeja(base({ capturaPendientes: 2 }))).toBe('A_RESOLVER');
	});

	it('envío con fallidos o bloqueados queda a resolver', () => {
		expect(
			estadoBandeja(
				base({
					envio: {
						estado: 'CERRADO',
						total: 4,
						enviados: 3,
						fallidos: 1,
						inciertos: 0,
						pendientes: 0,
						sinMail: 0,
						incompletos: 0,
						omitidos: 0
					}
				})
			)
		).toBe('A_RESOLVER');
		expect(
			estadoBandeja(
				base({
					envio: {
						estado: 'CERRADO',
						total: 4,
						enviados: 3,
						fallidos: 0,
						inciertos: 0,
						pendientes: 0,
						sinMail: 1,
						incompletos: 0,
						omitidos: 0
					}
				})
			)
		).toBe('A_RESOLVER');
	});

	it('un lote cerrado impecable queda cerrado', () => {
		expect(estadoBandeja(base())).toBe('CERRADO');
	});

	it('un cerrado con omitidos por no enviar también cierra', () => {
		expect(
			estadoBandeja(
				base({
					envio: {
						estado: 'CERRADO',
						total: 4,
						enviados: 3,
						fallidos: 0,
						inciertos: 0,
						pendientes: 0,
						sinMail: 0,
						incompletos: 0,
						omitidos: 1
					}
				})
			)
		).toBe('CERRADO');
	});

	it('un envío en curso se muestra en curso', () => {
		expect(
			estadoBandeja(
				base({
					envio: {
						estado: 'ENVIANDO',
						total: 4,
						enviados: 1,
						fallidos: 0,
						inciertos: 0,
						pendientes: 3,
						sinMail: 0,
						incompletos: 0,
						omitidos: 0
					}
				})
			)
		).toBe('ENVIO_EN_CURSO');
	});

	it('un lote cerrado con envíos pendientes no se considera cerrado', () => {
		expect(
			estadoBandeja(
				base({
					envio: {
						estado: 'CERRADO',
						total: 4,
						enviados: 2,
						fallidos: 0,
						inciertos: 0,
						pendientes: 2,
						sinMail: 0,
						incompletos: 0,
						omitidos: 0
					}
				})
			)
		).toBe('A_RESOLVER');
	});
});

describe('erroresBandeja', () => {
	it('suma pendientes de captura y envíos con problemas', () => {
		expect(
			erroresBandeja(
				base({
					capturaPendientes: 2,
					envio: {
						estado: 'CERRADO',
						total: 4,
						enviados: 1,
						fallidos: 1,
						inciertos: 1,
						pendientes: 0,
						sinMail: 1,
						incompletos: 0,
						omitidos: 0
					}
				})
			)
		).toBe(5);
	});

	it('sin problemas devuelve cero', () => {
		expect(erroresBandeja(base())).toBe(0);
	});
});


describe('faltantes de PDF', () => {
	it('cuenta las facturas sin documento', () => {
		expect(
			contarFaltantesPdf([
				{ facturaId: 1, documentoId: 10 },
				{ facturaId: 2, documentoId: null }
			])
		).toBe(1);
	});

	it('una nota de cr�dito con factura anulada tambi�n exige PDF', () => {
		expect(faltaPdf({ facturaId: null, facturaAnuladaId: 3, documentoId: null })).toBe(true);
	});

	it('las filas sin factura no cuentan', () => {
		expect(faltaPdf({ facturaId: null, facturaAnuladaId: null, documentoId: null })).toBe(false);
	});

	it('una factura ya archivada no cuenta', () => {
		expect(faltaPdf({ facturaId: 1, documentoId: 22 })).toBe(false);
	});
});

