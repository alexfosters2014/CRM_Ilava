import { describe, expect, it } from 'vitest';
import { buscarServicios, type ServicioBuscable } from '../../src/lib/servicios/busqueda-servicios.ts';

const servicios: ServicioBuscable[] = [
	{ id: 1, contactoFacturacion: 'TATA MALDONADO', nombreFantasia: 'Tata', habilitado: true },
	{ id: 2, contactoFacturacion: 'TATA TREINTA Y TRES', nombreFantasia: 'Tata', habilitado: true },
	{ id: 3, contactoFacturacion: 'UTEC SA', nombreFantasia: null, habilitado: true },
	{ id: 4, contactoFacturacion: 'POLKOF SA', nombreFantasia: 'Polakof', habilitado: true },
	{ id: 5, contactoFacturacion: 'ÑANDÚ SERVICIOS', nombreFantasia: null, habilitado: false }
];

describe('buscarServicios', () => {
	it('devuelve todos los servicios habilitados con consulta vacía', () => {
		expect(buscarServicios(servicios, '')).toHaveLength(4);
		expect(buscarServicios(servicios, '', 30, true)).toHaveLength(5);
	});

	it('encuentra por cualquier parte del texto sin distinguir mayúsculas', () => {
		const ids = buscarServicios(servicios, 'maldon').map((s) => s.id);
		expect(ids).toEqual([1]);
	});

	it('encuentra por partes en cualquier orden y por nombre de fantasía', () => {
		expect(buscarServicios(servicios, 'treinta tata').map((s) => s.id)).toEqual([2]);
		expect(buscarServicios(servicios, 'polakof').map((s) => s.id)).toEqual([4]);
	});

	it('ignora acentos y admite varias palabras', () => {
		expect(buscarServicios(servicios, 'nandu serv').map((s) => s.id)).toEqual([]);
		expect(buscarServicios(servicios, 'sa polk').map((s) => s.id)).toEqual([4]);
	});

	it('prioriza coincidencia exacta y de inicio sobre coincidencia en medio', () => {
		const lista: ServicioBuscable[] = [
			{ id: 1, contactoFacturacion: 'EXPRESO SA', habilitado: true },
			{ id: 2, contactoFacturacion: 'SA', habilitado: true },
			{ id: 3, contactoFacturacion: 'SAVONAROLA LTDA', habilitado: true }
		];
		expect(buscarServicios(lista, 'sa').map((s) => s.id)).toEqual([2, 3, 1]);
	});

	it('respeta el límite y no devuelve coincidencias parciales de tokens', () => {
		expect(buscarServicios(servicios, 'tata', 1)).toHaveLength(1);
		expect(buscarServicios(servicios, 'tata utec')).toEqual([]);
	});
});
