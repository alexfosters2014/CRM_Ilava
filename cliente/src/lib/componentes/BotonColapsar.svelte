<script lang="ts">
	/**
	 * Componente: BotonColapsar.
	 *
	 * Botón circular moderno para expandir/colapsar grupos o secciones.
	 * Muestra un chevron SVG que rota 90° al abrir. Se adapta al tema claro/oscuro
	 * usando el atributo data-tema del documento.
	 */
	interface Props {
		abierto: boolean;
		/** Texto para aria-label y title: "grupo FIJOS", "copia global", etc. */
		etiqueta: string;
		onclick: () => void;
	}

	let { abierto, etiqueta, onclick }: Props = $props();
</script>

<button
	type="button"
	class="btn-colapsar"
	class:abierto
	aria-expanded={abierto}
	aria-label={`${abierto ? 'Colapsar' : 'Expandir'} ${etiqueta}`}
	title={`${abierto ? 'Colapsar' : 'Expandir'} ${etiqueta}`}
	onclick={onclick}
>
	<svg
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2.4"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	>
		<path d="m9 6 6 6-6 6" />
	</svg>
</button>

<style>
	.btn-colapsar {
		display: grid;
		place-items: center;
		width: 1.75rem;
		height: 1.75rem;
		flex: 0 0 auto;
		padding: 0;
		border: 1px solid rgba(255, 255, 255, 0.36);
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.14);
		color: inherit;
		cursor: pointer;
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.22),
			0 2px 8px rgba(0, 0, 0, 0.18);
		backdrop-filter: blur(8px);
		-webkit-backdrop-filter: blur(8px);
		transition:
			background 160ms ease,
			border-color 160ms ease,
			transform 160ms ease;
	}

	.btn-colapsar:hover {
		border-color: rgba(255, 255, 255, 0.6);
		background: rgba(255, 255, 255, 0.26);
		transform: translateY(-1px);
	}

	.btn-colapsar:active {
		transform: scale(0.93);
	}

	.btn-colapsar:focus-visible {
		outline: 2px solid rgba(255, 255, 255, 0.75);
		outline-offset: 2px;
	}

	.btn-colapsar svg {
		width: 0.95rem;
		height: 0.95rem;
		transition: transform 200ms cubic-bezier(0.4, 0, 0.2, 1);
	}

	.btn-colapsar.abierto svg {
		transform: rotate(90deg);
	}

	:global([data-tema='claro']) .btn-colapsar {
		border-color: rgba(15, 23, 42, 0.18);
		background: rgba(255, 255, 255, 0.65);
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.9),
			0 2px 8px rgba(15, 23, 42, 0.12);
	}

	:global([data-tema='claro']) .btn-colapsar:hover {
		border-color: rgba(15, 23, 42, 0.35);
		background: #ffffff;
	}

	:global([data-tema='claro']) .btn-colapsar:focus-visible {
		outline-color: var(--primario);
	}
</style>
