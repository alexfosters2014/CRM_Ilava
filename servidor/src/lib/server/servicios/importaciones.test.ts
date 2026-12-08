import { describe, expect, it } from 'vitest';
import {
	detectarDuplicadosEnArchivo,
	destinosDeFila,
	emailsDeFila,
	faltantesCatalogosPlantillas,
	faltantesCatalogosServicios,
	normalizarNumeracion,
	validarFilasServicios
} from './importaciones.ts';

/**
 * Reglas puras de las importaciones: catálogos validados (sin auto-crear),
 * servicios sin duplicados y numeración con su tipo.
 */
describe('normalizarNumeracion', () => {
	it('fuerza SIN_NUMERACION cuando no hay numeración, ignorando el tipo', () => {
		expect(normalizarNumeracion('', 'RUT')).toEqual({
			numeracion: null,
			tipo: 'SIN_NUMERACION',
			error: null
		});
	});

	it('acepta RUT, CEDULA y OTROS en cualquier caja', () => {
		expect(normalizarNumeracion('216201790265', 'rut')).toMatchObject({
			numeracion: '216201790265',
			tipo: 'RUT'
		});
		expect(normalizarNumeracion('43631856', 'CEDULA')).toMatchObject({ tipo: 'CEDULA' });
	});

	it('exige el tipo cuando hay numeración', () => {
		expect(normalizarNumeracion('123', '').error).toContain('sin TIPO');
	});

	it('rechaza tipos desconocidos', () => {
		expect(normalizarNumeracion('123', 'DNI').error).toContain('TIPO desconocido');
	});
});

describe('validarFilasServicios', () => {
	it('informa la fila del error de numeración', () => {
		const errores = validarFilasServicios([
			{ contacto: 'A', numeracion: '1', tipo: '' },
			{ contacto: 'B', numeracion: '2', tipo: 'RUT' }
		]);
		expect(errores).toHaveLength(1);
		expect(errores[0].fila).toBe(1);
	});

	it('informa los mails con formato inválido', () => {
		const errores = validarFilasServicios([
			{ contacto: 'A', numeracion: '', tipo: '', emails: 'ok@ejemplo.com; roto-sin-arroba' }
		]);
		expect(errores).toEqual([
			{ fila: 1, mensaje: 'Email inválido en "Mails de cobranza": roto-sin-arroba' }
		]);
	});

	it('informa el error en la columna de facturación y en la compartida', () => {
		const errores = validarFilasServicios([
			{
				contacto: 'A',
				numeracion: '',
				tipo: '',
				emailsFacturacion: 'malo',
				emailsCompartidos: 'otro-malo'
			}
		]);
		expect(errores.map((error) => error.mensaje)).toEqual([
			'Email inválido en "Mails de facturación": malo',
			'Email inválido en "Mails de facturación y cobranza": otro-malo'
		]);
	});

	it('valida el nombre de la etiqueta', () => {
		const errores = validarFilasServicios([
			{ contacto: 'A', numeracion: '', tipo: '', etiqueta: 'MELO; RIVERA' }
		]);
		expect(errores[0].mensaje).toMatch(/Etiqueta/);
	});
});

describe('destinosDeFila', () => {
	it('asigna el uso de cada columna', () => {
		expect(
			destinosDeFila({
				emails: 'cobranza@x.com',
				emailsFacturacion: 'facturas@x.com',
				emailsCompartidos: 'ambos@x.com'
			})
		).toEqual([
			{ email: 'cobranza@x.com', uso: 'COBRANZA' },
			{ email: 'facturas@x.com', uso: 'FACTURACION' },
			{ email: 'ambos@x.com', uso: 'COMPARTIDO' }
		]);
	});

	it('un mail repetido en dos columnas queda COMPARTIDO', () => {
		expect(
			destinosDeFila({
				emails: 'Mismo@X.com',
				emailsFacturacion: 'mismo@x.com'
			})
		).toEqual([{ email: 'mismo@x.com', uso: 'COMPARTIDO' }]);
	});

	it('deduplica dentro de la misma columna', () => {
		expect(destinosDeFila({ emails: 'a@x.com; a@x.com' })).toEqual([
			{ email: 'a@x.com', uso: 'COBRANZA' }
		]);
	});

	it('sin mails devuelve vacío', () => {
		expect(destinosDeFila({})).toEqual([]);
	});
});

describe('emailsDeFila', () => {
	it('separa por ; coma o salto de línea, normaliza y quita repetidos', () => {
		expect(emailsDeFila({ emails: ' Ana@X.com; luis@y.com\nana@x.com ' })).toEqual([
			'ana@x.com',
			'luis@y.com'
		]);
	});

	it('devuelve una lista vacía cuando la celda no trae mails', () => {
		expect(emailsDeFila({ emails: '' })).toEqual([]);
		expect(emailsDeFila({})).toEqual([]);
	});
});

describe('detectarDuplicadosEnArchivo', () => {
	it('detecta contactos repetidos sin distinguir caja ni acentos', () => {
		expect(
			detectarDuplicadosEnArchivo([
				{ contacto: 'EMPRESA EJEMPLO S.A.' },
				{ contacto: ' empresa ejemplo s.a. ' },
				{ contacto: 'OTRO' }
			])
		).toEqual(['EMPRESA EJEMPLO S.A.']);
	});
});

describe('faltantesCatalogosServicios', () => {
	const disponibles = {
		gestion: new Set(['NORMAL']),
		cliente: new Set(['EMPRESA']),
		cobranza: new Set(['TRANSFERENCIA']),
		gestionFacturacion: new Set(['NORMAL']),
		grupo: new Set(['FIJOS'])
	};

	it('no reporta nada cuando todos los valores existen', () => {
		const faltantes = faltantesCatalogosServicios(
			[{ contacto: 'A', tipoGestion: 'NORMAL', tipoCliente: 'EMPRESA', modalidadCobranza: 'TRANSFERENCIA', grupo: 'FIJOS', tipoGestionFacturacion: 'NORMAL' }],
			disponibles
		);
		expect(faltantes).toEqual({});
	});

	it('lista los valores que no están en el catálogo', () => {
		const faltantes = faltantesCatalogosServicios(
			[{ contacto: 'A', tipoGestion: 'LEGAL', tipoCliente: 'EMPRESA', modalidadCobranza: '', grupo: 'FIJOS', tipoGestionFacturacion: 'OC_MENSUAL' }],
			disponibles
		);
		expect(faltantes.TIPO_GESTION).toEqual(['LEGAL']);
		expect(faltantes.MODALIDAD_COBRANZA).toEqual(['(vacío)']);
		expect(faltantes.GESTION_FACTURACION).toEqual(['OC_MENSUAL']);
	});
});

describe('faltantesCatalogosPlantillas', () => {
	const disponibles = {
		moneda: new Set(['$']),
		comprobante: new Set(['Venta Crédito']),
		precio: new Set(['30 dias']),
		articulo: new Set(['1001'])
	};

	it('lista valores faltantes de moneda y artículo', () => {
		const faltantes = faltantesCatalogosPlantillas(
			[{ moneda: 'EUR', tipoComprobante: 'Venta Crédito', tipoPrecio: '30 dias', articuloCodigo: '9999' }],
			disponibles
		);
		expect(faltantes.MONEDA).toEqual(['EUR']);
		expect(faltantes.ARTICULO).toEqual(['9999']);
	});
});
