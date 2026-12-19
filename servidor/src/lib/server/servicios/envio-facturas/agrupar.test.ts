import { describe, expect, it } from 'vitest';
import {
	agruparEnvios,
	destinoEfectivo,
	hashDestino,
	normalizarDestinos,
	serviciosDivididos,
	type FacturaEnvio,
	type ServicioEnvio
} from './agrupar.ts';

function servicio(overrides: Partial<ServicioEnvio> = {}): ServicioEnvio {
	return {
		id: 1,
		nombre: 'POLKOF SA',
		mails: ['admin@polakof.com.uy', 'facturas@polakof.com.uy'],
		mailsPorEtiqueta: new Map(),
		mailsGenerales: [],
		...overrides
	};
}

function factura(overrides: Partial<FacturaEnvio> = {}): FacturaEnvio {
	return {
		filaId: 1,
		adjuntos: [],
		facturaId: 1,
		servicioId: 1,
		etiquetaEnvio: null,
		etiquetaId: null,
		correoEnvio: null,
		serie: 'A',
		numero: '41080',
		documentoId: 10,
		pdfDisponible: true,
		esNotaCredito: false,
		envioFactura: 'SIEMPRE',
		...overrides
	};
}

describe('normalizarDestinos', () => {
	it('separa, normaliza, deduplica y descarta vacíos', () => {
		expect(normalizarDestinos(' Admin@X.com;facturas@x.com, ADMIN@x.com ;; ')).toEqual([
			'admin@x.com',
			'facturas@x.com'
		]);
	});

	it('devuelve vacío para null o texto vacío', () => {
		expect(normalizarDestinos(null)).toEqual([]);
		expect(normalizarDestinos('   ')).toEqual([]);
	});
});

describe('hashDestino', () => {
	it('no depende del orden, mayúsculas ni repetidos', () => {
		expect(hashDestino(['B@x.com', 'a@x.com'])).toBe(hashDestino(['A@x.com', 'b@x.com', 'a@x.com']));
	});

	it('distingue destinos distintos', () => {
		expect(hashDestino(['a@x.com'])).not.toBe(hashDestino(['b@x.com']));
	});
});

describe('destinoEfectivo', () => {
	it('usa el correo propio de la plantilla cuando existe', () => {
		expect(destinoEfectivo({ correoEnvio: 'melo@utec.edu.uy', etiquetaId: null }, servicio())).toEqual([
			'melo@utec.edu.uy'
		]);
	});

	it('hereda los mails del servicio cuando la plantilla no tiene', () => {
		expect(destinoEfectivo({ correoEnvio: null, etiquetaId: null }, servicio())).toEqual([
			'admin@polakof.com.uy',
			'facturas@polakof.com.uy'
		]);
	});

	it('sin etiqueta usa los mails de General', () => {
		const cristal = servicio({
			mails: ['general@cristal.com', 'melo@cristal.com', 'rivera@cristal.com'],
			mailsGenerales: ['general@cristal.com'],
			mailsPorEtiqueta: new Map([
				[7, ['melo@cristal.com']],
				[8, ['rivera@cristal.com']]
			])
		});
		expect(destinoEfectivo({ correoEnvio: null, etiquetaId: null }, cristal)).toEqual([
			'general@cristal.com'
		]);
	});

	it('si General está vacío cae a la unión del servicio', () => {
		const cristal = servicio({
			mails: ['melo@cristal.com', 'rivera@cristal.com'],
			mailsGenerales: [],
			mailsPorEtiqueta: new Map([
				[7, ['melo@cristal.com']],
				[8, ['rivera@cristal.com']]
			])
		});
		expect(destinoEfectivo({ correoEnvio: null, etiquetaId: null }, cristal)).toEqual([
			'melo@cristal.com',
			'rivera@cristal.com'
		]);
	});

	it('usa los mails de la etiqueta de la factura', () => {
		const utec = servicio({
			id: 2,
			mails: ['general@utec.edu.uy'],
			mailsPorEtiqueta: new Map([[7, ['melo@utec.edu.uy']]])
		});
		expect(destinoEfectivo({ correoEnvio: null, etiquetaId: 7 }, utec)).toEqual(['melo@utec.edu.uy']);
	});

	it('el correo propio de la plantilla gana sobre la etiqueta', () => {
		const utec = servicio({
			id: 2,
			mails: ['general@utec.edu.uy'],
			mailsPorEtiqueta: new Map([[7, ['melo@utec.edu.uy']]])
		});
		expect(destinoEfectivo({ correoEnvio: 'otro@utec.edu.uy', etiquetaId: 7 }, utec)).toEqual([
			'otro@utec.edu.uy'
		]);
	});

	it('cae a los mails del servicio si la etiqueta no tiene mails', () => {
		const utec = servicio({
			id: 2,
			mails: ['general@utec.edu.uy'],
			mailsPorEtiqueta: new Map([[7, []]])
		});
		expect(destinoEfectivo({ correoEnvio: null, etiquetaId: 7 }, utec)).toEqual(['general@utec.edu.uy']);
	});
});

describe('agruparEnvios', () => {
	it('junta todas las facturas del mismo servicio y destino en un solo envío', () => {
		const grupos = agruparEnvios(
			[1, 2, 3, 4, 5].map((id) => factura({ facturaId: id, numero: String(41079 + id) })),
			new Map([[1, servicio()]])
		);

		expect(grupos).toHaveLength(1);
		expect(grupos[0].facturas).toHaveLength(5);
		expect(grupos[0].estadoInicial).toBe('PENDIENTE');
		expect(grupos[0].destinatarios).toEqual([
			'admin@polakof.com.uy',
			'facturas@polakof.com.uy'
		]);
	});

	it('separa un mismo servicio con destinos distintos (UTEC)', () => {
		const utec = servicio({
			id: 2,
			nombre: 'UTEC SA',
			mails: ['facturas@utec.edu.uy']
		});
		const grupos = agruparEnvios(
			[
				factura({ facturaId: 1, servicioId: 2, etiquetaEnvio: 'MELO', correoEnvio: 'melo@utec.edu.uy' }),
				factura({ facturaId: 2, servicioId: 2, etiquetaEnvio: 'MONTEVIDEO', correoEnvio: 'montevideo@utec.edu.uy' }),
				factura({ facturaId: 3, servicioId: 2, etiquetaEnvio: 'RIVERA', correoEnvio: 'rivera@utec.edu.uy' })
			],
			new Map([[2, utec]])
		);

		expect(grupos).toHaveLength(3);
		expect(grupos.map((grupo) => grupo.etiqueta)).toEqual(['MELO', 'MONTEVIDEO', 'RIVERA']);
		expect(serviciosDivididos(grupos)).toEqual(new Set([2]));
	});

	it('separa por etiqueta aunque la plantilla no tenga correo propio', () => {
		const utec = servicio({
			id: 2,
			nombre: 'UTEC SA',
			mails: ['general@utec.edu.uy'],
			mailsPorEtiqueta: new Map([
				[7, ['melo@utec.edu.uy']],
				[8, ['rivera@utec.edu.uy']]
			])
		});
		const grupos = agruparEnvios(
			[
				factura({ facturaId: 1, servicioId: 2, etiquetaEnvio: 'MELO', etiquetaId: 7 }),
				factura({ facturaId: 2, servicioId: 2, etiquetaEnvio: 'RIVERA', etiquetaId: 8 })
			],
			new Map([[2, utec]])
		);

		expect(grupos).toHaveLength(2);
		expect(grupos.map((grupo) => grupo.destinatarios[0]).sort()).toEqual([
			'melo@utec.edu.uy',
			'rivera@utec.edu.uy'
		]);
	});

	it('dos etiquetas con los mismos mails caen en un solo envío', () => {
		const utec = servicio({
			id: 2,
			mails: ['general@utec.edu.uy'],
			mailsPorEtiqueta: new Map([
				[7, ['melo@utec.edu.uy']],
				[8, ['melo@utec.edu.uy']]
			])
		});
		const grupos = agruparEnvios(
			[
				factura({ facturaId: 1, servicioId: 2, etiquetaEnvio: 'MELO', etiquetaId: 7 }),
				factura({ facturaId: 2, servicioId: 2, etiquetaEnvio: 'MELO 2', etiquetaId: 8 })
			],
			new Map([[2, utec]])
		);

		expect(grupos).toHaveLength(1);
		expect(grupos[0].destinatarios).toEqual(['melo@utec.edu.uy']);
	});

	it('une el destino propio con el heredado si el mail es el mismo', () => {
		const utec = servicio({ id: 2, nombre: 'UTEC SA', mails: ['Facturas@UTEC.edu.uy'] });
		const grupos = agruparEnvios(
			[
				factura({ facturaId: 1, servicioId: 2, correoEnvio: 'facturas@utec.edu.uy' }),
				factura({ facturaId: 2, servicioId: 2, correoEnvio: null })
			],
			new Map([[2, utec]])
		);

		expect(grupos).toHaveLength(1);
		expect(grupos[0].facturas).toHaveLength(2);
	});

	it('marca OMITIDO a la factura NUNCA y no la incluye', () => {
		const grupos = agruparEnvios(
			[factura({ envioFactura: 'NUNCA' })],
			new Map([[1, servicio()]])
		);

		expect(grupos[0].estadoInicial).toBe('OMITIDO');
		expect(grupos[0].incluida).toBe(false);
		expect(grupos[0].motivo).toContain('NO ENVIAR');
	});

	it('separa en grupos distintos las facturas NUNCA y las enviables del mismo servicio', () => {
		const grupos = agruparEnvios(
			[
				factura({ facturaId: 1, numero: '1', envioFactura: 'SIEMPRE' }),
				factura({ facturaId: 2, numero: '2', envioFactura: 'NUNCA' })
			],
			new Map([[1, servicio()]])
		);

		expect(grupos).toHaveLength(2);
		const enviable = grupos.find((grupo) => grupo.incluida)!;
		const omitido = grupos.find((grupo) => !grupo.incluida)!;
		expect(enviable.estadoInicial).toBe('PENDIENTE');
		expect(enviable.facturas.map((item) => item.facturaId)).toEqual([1]);
		expect(omitido.estadoInicial).toBe('OMITIDO');
		expect(omitido.facturas.map((item) => item.facturaId)).toEqual([2]);
	});

	it('marca SIN_MAIL cuando no hay destinatarios', () => {
		const grupos = agruparEnvios([factura()], new Map([[1, servicio({ mails: [] })]]));
		expect(grupos[0].estadoInicial).toBe('SIN_MAIL');
	});

	it('el motivo del SIN_MAIL nombra la etiqueta', () => {
		const grupos = agruparEnvios(
			[factura({ etiquetaEnvio: 'MELO', etiquetaId: 7 })],
			new Map([[1, servicio({ mails: [] })]])
		);
		expect(grupos[0].estadoInicial).toBe('SIN_MAIL');
		expect(grupos[0].motivo).toContain('MELO');
	});

	it('marca INCOMPLETO si falta el PDF de algún comprobante', () => {
		const grupos = agruparEnvios(
			[factura({ facturaId: 1 }), factura({ facturaId: 2, pdfDisponible: false })],
			new Map([[1, servicio()]])
		);
		expect(grupos[0].estadoInicial).toBe('INCOMPLETO');
	});

	it('deja aparte una factura sin servicio válido', () => {
		const grupos = agruparEnvios([factura({ servicioId: 99 })], new Map([[1, servicio()]]));
		expect(grupos).toHaveLength(1);
		expect(grupos[0].estadoInicial).toBe('OMITIDO');
		expect(grupos[0].incluida).toBe(false);
	});

	it('no cuenta como dividido a un servicio con un solo envío', () => {
		const grupos = agruparEnvios([factura()], new Map([[1, servicio()]]));
		expect(serviciosDivididos(grupos).size).toBe(0);
	});
});
