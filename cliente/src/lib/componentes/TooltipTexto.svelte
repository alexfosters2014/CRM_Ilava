<script lang="ts">
	/**
	 * Tooltip con el texto completo de su contenido.
	 *
	 * Envuelve al disparador sin alterar el layout (display: contents) y muestra
	 * un globo fijo al pasar el mouse o al enfocar. El texto respeta saltos de
	 * línea y espacios; se oculta al salir, desenfocar o presionar Escape.
	 */
	import type { Snippet } from 'svelte';

	interface Props {
		/** Texto completo a mostrar; si está vacío no se abre el tooltip. */
		texto?: string | null;
		/** Ocupa todo el ancho disponible (para celdas con recorte propio). */
		bloque?: boolean;
		children: Snippet;
	}

	let { texto, bloque = false, children }: Props = $props();

	let visible = $state(false);
	let ancla = $state<HTMLSpanElement>();
	let posicion = $state<{ x: number; y: number; arriba: boolean } | null>(null);

	const ANCHO = 416;
	const MARGEN = 8;

	let contenido = $derived((texto ?? '').trim());

	function mostrar(evento: Event) {
		if (!contenido) return;
		const objetivo = (evento.target as HTMLElement | null) ?? ancla;
		if (!objetivo) return;

		const rect = objetivo.getBoundingClientRect();
		const ancho = Math.min(ANCHO, window.innerWidth - MARGEN * 2);
		const x = Math.max(MARGEN, Math.min(rect.left, window.innerWidth - ancho - MARGEN));
		const arriba = rect.bottom + 160 > window.innerHeight;

		posicion = { x, y: arriba ? rect.top - MARGEN : rect.bottom + MARGEN, arriba };
		visible = true;
	}

	function ocultar() {
		visible = false;
	}
</script>

<span
	class="ancla"
	class:bloque
	role="presentation"
	bind:this={ancla}
	onmouseenter={mostrar}
	onmouseleave={ocultar}
	onclick={ocultar}
	onfocusin={mostrar}
	onfocusout={ocultar}
	onkeydown={(evento) => {
		if (evento.key === 'Escape') ocultar();
	}}
>
	{@render children()}
</span>

{#if visible && posicion && contenido}
	<div
		class="globo"
		class:arriba={posicion.arriba}
		style="left: {posicion.x}px; top: {posicion.y}px"
		role="tooltip"
	>{contenido}</div>
{/if}

<style>
	.ancla {
		display: inline;
	}

	.ancla.bloque {
		display: block;
		min-width: 0;
		max-width: 100%;
	}

	.globo {
		position: fixed;
		z-index: 120;
		width: min(26rem, calc(100vw - 16px));
		padding: 0.55rem 0.65rem;
		border: 1px solid var(--borde);
		border-radius: 0.6rem;
		background: var(--superficie);
		color: var(--texto);
		font-size: 0.68rem;
		line-height: 1.45;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		box-shadow: var(--sombra-modal, 0 18px 40px rgba(19, 27, 56, 0.25));
		pointer-events: none;
	}

	.globo.arriba {
		transform: translateY(-100%);
	}
</style>
