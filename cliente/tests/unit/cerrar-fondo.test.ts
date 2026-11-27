// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cerrarAlClicFondo } from '../../src/lib/componentes/cerrar-fondo.ts';

function montar() {
	const fondo = document.createElement('div');
	const modal = document.createElement('div');
	const input = document.createElement('input');
	modal.appendChild(input);
	fondo.appendChild(modal);
	document.body.appendChild(fondo);

	const cerrar = vi.fn();
	const accion = cerrarAlClicFondo(fondo, cerrar) as { destroy: () => void };
	return { fondo, modal, input, cerrar, accion };
}

function disparar(elemento: Element, tipo: string) {
	elemento.dispatchEvent(new MouseEvent(tipo, { bubbles: true, cancelable: true }));
}

afterEach(() => {
	document.body.innerHTML = '';
});

describe('cerrarAlClicFondo', () => {
	it('cierra cuando pointerdown, pointerup y click ocurren en el fondo', () => {
		const { fondo, cerrar, accion } = montar();

		disparar(fondo, 'pointerdown');
		disparar(fondo, 'pointerup');
		disparar(fondo, 'click');

		expect(cerrar).toHaveBeenCalledTimes(1);
		accion.destroy();
	});

	it('no cierra si la selección empezó en un input y terminó en el fondo', () => {
		const { fondo, input, cerrar, accion } = montar();

		disparar(input, 'pointerdown');
		disparar(fondo, 'pointerup');
		// El navegador dispara el click en el ancestro común: el fondo.
		disparar(fondo, 'click');

		expect(cerrar).not.toHaveBeenCalled();
		accion.destroy();
	});

	it('no cierra si el gesto empezó en el fondo y terminó dentro del modal', () => {
		const { fondo, modal, cerrar, accion } = montar();

		disparar(fondo, 'pointerdown');
		disparar(modal, 'pointerup');
		disparar(fondo, 'click');

		expect(cerrar).not.toHaveBeenCalled();
		accion.destroy();
	});

	it('no cierra con un click que no nació en el fondo', () => {
		const { fondo, modal, cerrar, accion } = montar();

		disparar(fondo, 'pointerdown');
		disparar(fondo, 'pointerup');
		disparar(modal, 'click');

		expect(cerrar).not.toHaveBeenCalled();
		accion.destroy();
	});

	it('vuelve a cerrar en el siguiente clic limpio sobre el fondo', () => {
		const { fondo, input, cerrar, accion } = montar();

		disparar(input, 'pointerdown');
		disparar(fondo, 'pointerup');
		disparar(fondo, 'click');
		expect(cerrar).not.toHaveBeenCalled();

		disparar(fondo, 'pointerdown');
		disparar(fondo, 'pointerup');
		disparar(fondo, 'click');
		expect(cerrar).toHaveBeenCalledTimes(1);
		accion.destroy();
	});
});
