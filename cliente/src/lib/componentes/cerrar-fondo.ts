import type { Action } from 'svelte/action';

/**
 * Cierra un modal solo si el clic nació y terminó en el fondo.
 *
 * Un `click` no siempre apunta al elemento donde se presionó: si el mouse baja
 * dentro de un input y sube en el fondo, el navegador dispara el click en el
 * ancestro común (el fondo). Con un `onclick` directo eso cerraba el modal al
 * terminar de seleccionar texto. Acá se exige que pointerdown, pointerup y
 * click hayan ocurrido sobre el fondo.
 */
export const cerrarAlClicFondo: Action<HTMLElement, () => void> = (nodo, cerrar) => {
	let presionoFondo = false;
	let soltoFondo = false;

	const alPresionar = (evento: PointerEvent) => {
		presionoFondo = evento.target === nodo;
		soltoFondo = false;
	};

	const alSoltar = (evento: PointerEvent) => {
		soltoFondo = evento.target === nodo;
	};

	const alCancelar = () => {
		presionoFondo = false;
		soltoFondo = false;
	};

	const alClic = (evento: MouseEvent) => {
		const debeCerrar = presionoFondo && soltoFondo && evento.target === nodo;
		presionoFondo = false;
		soltoFondo = false;
		if (debeCerrar) cerrar();
	};

	nodo.addEventListener('pointerdown', alPresionar);
	nodo.addEventListener('pointerup', alSoltar);
	nodo.addEventListener('pointercancel', alCancelar);
	nodo.addEventListener('click', alClic);

	return {
		update(nuevoCerrar) {
			cerrar = nuevoCerrar;
		},
		destroy() {
			nodo.removeEventListener('pointerdown', alPresionar);
			nodo.removeEventListener('pointerup', alSoltar);
			nodo.removeEventListener('pointercancel', alCancelar);
			nodo.removeEventListener('click', alClic);
		}
	};
};
