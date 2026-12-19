import { describe, expect, it } from 'vitest';
import {
	CLAVES,
	CLAVES_HOJA,
	HOJAS,
	PANTALLAS,
	catalogoDePermisos,
	clavesDeApi,
	hojasDe,
	validarCatalogo
} from './catalogo.ts';

/**
 * Integridad del catálogo de permisos.
 *
 * Estos tests son la red que evita que una pantalla nueva quede sin llave o
 * que un endpoint quede accesible por el padre equivocado.
 */
describe('catálogo de permisos', () => {
	it('no tiene errores estructurales', () => {
		expect(validarCatalogo()).toEqual([]);
	});

	it('no repite claves', () => {
		expect(new Set(CLAVES).size).toBe(CLAVES.length);
	});

	it('toda pantalla de primer nivel tiene ruta', () => {
		for (const pantalla of PANTALLAS) {
			expect(pantalla.ruta, `la pantalla ${pantalla.clave} no tiene ruta`).toBeTruthy();
		}
	});

	it('toda clave es hoja o tiene hijos', () => {
		for (const clave of CLAVES) {
			const hojas = hojasDe(clave);
			expect(hojas.length, `la clave ${clave} no representa ninguna hoja`).toBeGreaterThan(0);
			for (const hoja of hojas) {
				expect(CLAVES_HOJA.has(hoja), `${hoja} no es una hoja declarada`).toBe(true);
			}
		}
	});

	it('las hojas son las únicas asignables', () => {
		expect(HOJAS.length).toBeGreaterThan(0);
		for (const hoja of HOJAS) {
			expect(CLAVES.includes(hoja.clave)).toBe(true);
		}
	});

	it('Configuración agrupa sus nueve opciones', () => {
		expect(hojasDe('configuracion').sort()).toEqual(
			[
				'configuracion.apariencia',
				'configuracion.catalogos',
				'configuracion.correo',
				'configuracion.documentos',
				'configuracion.facturacion',
				'configuracion.google',
				'configuracion.grupos',
				'configuracion.usuarios',
				'configuracion.whatsapp'
			].sort()
		);
	});

	describe('catálogo del modal de usuarios', () => {
		it('lista las nueve opciones de Configuración, no solo las otorgables', () => {
			const configuracion = catalogoDePermisos().find((grupo) => grupo.clave === 'configuracion');
			expect(configuracion).toBeDefined();
			expect(configuracion!.hojas.map((hoja) => hoja.clave)).toEqual([
				'configuracion.catalogos',
				'configuracion.grupos',
				'configuracion.apariencia',
				'configuracion.facturacion',
				'configuracion.documentos',
				'configuracion.correo',
				'configuracion.google',
				'configuracion.whatsapp',
				'configuracion.usuarios'
			]);
		});

		it('marca Usuarios, Documentos, Google y WhatsApp como soloAdmin', () => {
			const hojas = catalogoDePermisos().flatMap((grupo) => grupo.hojas);
			const restringidas = hojas
				.filter((hoja) => hoja.soloAdmin)
				.map((hoja) => hoja.clave)
				.sort();

			expect(restringidas).toEqual([
				'configuracion.documentos',
				'configuracion.google',
				'configuracion.usuarios',
				'configuracion.whatsapp'
			]);
		});

		it('deja otorgables las pantallas de primer nivel', () => {
			const pantallas = catalogoDePermisos().filter((grupo) => grupo.clave !== 'configuracion');
			expect(pantallas.map((grupo) => grupo.clave)).toEqual([
				'inicio',
				'multifacturador',
				'captura',
				'historial-facturacion',
				'cobranza',
				'tickets',
				'seguimientos',
				'servicios'
			]);
			expect(pantallas.every((grupo) => grupo.hojas.every((hoja) => !hoja.soloAdmin))).toBe(true);
		});
	});

	describe('resolución de API', () => {
		it('resuelve una ruta simple', () => {
			expect([...clavesDeApi('/api/servicios')]).toEqual(['servicios']);
			expect([...clavesDeApi('/api/servicios/12')]).toEqual(['servicios']);
		});

		it('los endpoints compartidos aceptan cualquiera de sus pantallas', () => {
			const catalogos = clavesDeApi('/api/catalogos');
			expect(catalogos.has('servicios')).toBe(true);
			expect(catalogos.has('multifacturador')).toBe(true);
			// Cobranza usa los catálogos para la planilla de servicios faltantes.
			expect(catalogos.has('cobranza')).toBe(true);

			const emails = clavesDeApi('/api/emails');
			expect(emails.has('servicios')).toBe(true);
			expect(emails.has('cobranza')).toBe(true);

			const correo = clavesDeApi('/api/correo/cuentas');
			expect(correo.has('configuracion.correo')).toBe(true);
			// Administrar credenciales SMTP NO es parte de Cobranza.
			expect(correo.has('cobranza')).toBe(false);

			// Cobranza lee los remitentes por su propio endpoint de solo lectura.
			expect([...clavesDeApi('/api/cobranza/cuentas')]).toEqual(['cobranza']);
		});

		it('el agregado de Configuración no concede sus opciones', () => {
			// Exacto: solo el padre.
			expect([...clavesDeApi('/api/configuracion')]).toEqual(['configuracion']);
			// Un hijo concede solo el hijo, nunca el padre ni los hermanos.
			expect([...clavesDeApi('/api/configuracion/catalogos')]).toEqual([
				'configuracion.catalogos'
			]);
			expect([...clavesDeApi('/api/configuracion/apariencia')]).toEqual([
				'configuracion.apariencia'
			]);
		});

		it('los grupos de cobranza se comparten entre Configuración, Cobranza y Servicios', () => {
			const claves = clavesDeApi('/api/cobranza/grupos-cobranza');
			expect(claves.has('cobranza')).toBe(true);
			expect(claves.has('servicios')).toBe(true);
			expect(claves.has('configuracion.grupos')).toBe(true);
		});

		it('una ruta desconocida no resuelve ninguna llave (fail-closed)', () => {
			expect(clavesDeApi('/api/inventada').size).toBe(0);
			expect(clavesDeApi('/api/servicios-extra').size).toBe(0);
		});

		it('la configuración de cobranza pertenece a la pantalla Cobranza', () => {
			expect([...clavesDeApi('/api/configuracion/cobranza')]).toEqual(['cobranza']);
		});
	});
});
