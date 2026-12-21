<script lang="ts">
	/**
	 * Componente: BotonNovedad.
	 *
	 * Ícono de globo de diálogo para la novedad del documento (plantilla o
	 * factura). Sin novedad se ve como contorno gris; con novedad guardada queda
	 * relleno dorado con un brillo animado. Al hacer clic abre una burbuja
	 * anclada para ver, editar, guardar o eliminar la nota.
	 */
	import { tick } from 'svelte';
	import { notificar } from './notificaciones.svelte.ts';

	interface Props {
		novedad: string | null;
		titulo?: string;
		referencia?: string;
		soloLectura?: boolean;
		onGuardar: (novedad: string | null) => Promise<void> | void;
	}

	let {
		novedad,
		titulo = 'Novedad',
		referencia = '',
		soloLectura = false,
		onGuardar
	}: Props = $props();

	let abierta = $state(false);
	let borrador = $state('');
	let guardando = $state(false);
	let error = $state<string | null>(null);
	let arriba = $state(false);
	let estiloBurbuja = $state('');
	let contenedor: HTMLDivElement | undefined = $state();
	let boton: HTMLButtonElement | undefined = $state();
	let textarea: HTMLTextAreaElement | undefined = $state();

	let tieneNovedad = $derived(Boolean(novedad?.trim()));

	function calcularPosicion() {
		if (!boton) return;
		const rect = boton.getBoundingClientRect();
		const ancho = Math.min(384, window.innerWidth - 24);
		const left = Math.min(Math.max(12, rect.left - 28), Math.max(12, window.innerWidth - ancho - 12));
		const centro = rect.left + rect.width / 2;
		const arrowLeft = Math.min(Math.max(14, centro - left - 6), ancho - 26);
		const colocarArriba = window.innerHeight - rect.bottom < 280 && rect.top > 280;
		arriba = colocarArriba;
		estiloBurbuja = colocarArriba
			? `left:${left}px;bottom:${window.innerHeight - rect.top + 10}px;--arrow-left:${arrowLeft}px;`
			: `left:${left}px;top:${rect.bottom + 10}px;--arrow-left:${arrowLeft}px;`;
	}

	async function abrir() {
		if (abierta) {
			cerrar();
			return;
		}
		borrador = novedad ?? '';
		error = null;
		abierta = true;
		await tick();
		calcularPosicion();
		textarea?.focus();
	}

	function cerrar() {
		if (guardando) return;
		abierta = false;
		error = null;
	}

	async function guardar() {
		if (soloLectura || guardando) return;
		guardando = true;
		error = null;
		const limpio = borrador.trim();
		try {
			await onGuardar(limpio === '' ? null : limpio);
			abierta = false;
			notificar(limpio === '' ? 'Novedad eliminada.' : 'Novedad guardada.', 'exito', 4000);
		} catch (e) {
			error = (e as Error).message || 'No se pudo guardar la novedad';
		} finally {
			guardando = false;
		}
	}

	async function eliminar() {
		if (soloLectura || guardando || !tieneNovedad) return;
		guardando = true;
		error = null;
		try {
			await onGuardar(null);
			borrador = '';
			abierta = false;
			notificar('Novedad eliminada.', 'exito', 4000);
		} catch (e) {
			error = (e as Error).message || 'No se pudo eliminar la novedad';
		} finally {
			guardando = false;
		}
	}
</script>

<svelte:window
	onkeydown={(evento) => {
		if (evento.key === 'Escape' && abierta) {
			evento.preventDefault();
			evento.stopPropagation();
			cerrar();
		}
	}}
	onclick={(evento) => {
		if (abierta && contenedor && !contenedor.contains(evento.target as Node)) cerrar();
	}}
	onscroll={() => {
		if (abierta) calcularPosicion();
	}}
	onresize={() => {
		if (abierta) calcularPosicion();
	}}
/>

<div class="novedad-wrap" bind:this={contenedor}>
	<button
		bind:this={boton}
		type="button"
		class="btn-novedad"
		class:con-novedad={tieneNovedad}
		class:abierta
		aria-expanded={abierta}
		aria-label={tieneNovedad
			? `Ver o editar novedad${referencia ? ` de ${referencia}` : ''}`
			: `Agregar novedad${referencia ? ` a ${referencia}` : ''}`}
		title={tieneNovedad ? 'Ver / editar novedad' : 'Agregar novedad'}
		onclick={abrir}
	>
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="1.8"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.9 8.9 0 0 1-3.8-.8L3 21l1.8-5.2A8.5 8.5 0 1 1 21 11.5z" />
		</svg>
	</button>

	{#if abierta}
		<div
			class="burbuja"
			class:arriba
			style={estiloBurbuja}
			role="dialog"
			aria-label={titulo}
		>
			<header class="burbuja-cab">
				<span class="burbuja-kicker">NOTA INTERNA</span>
				<h3>{titulo}</h3>
				{#if referencia}<p class="doc-ref">{referencia}</p>{/if}
			</header>
			<div class="burbuja-cuerpo">
				{#if error}<p class="burbuja-error" role="alert">{error}</p>{/if}
				<textarea
					bind:this={textarea}
					bind:value={borrador}
					rows="4"
					maxlength="1000"
					readonly={soloLectura || guardando}
					placeholder="Ej: comienza el 01/12, atención especial, vence OC, baja del servicio…"
					aria-label={titulo}
				></textarea>
				<p class="ayuda">Uso interno: no se imprime ni se envía al cliente.</p>
			</div>
			<footer class="burbuja-pie">
				{#if soloLectura}
					<button type="button" class="btn btn-cancelar" onclick={cerrar}>Cerrar</button>
				{:else}
					<button
						type="button"
						class="btn btn-eliminar"
						disabled={guardando || !tieneNovedad}
						onclick={() => void eliminar()}
					>
						Eliminar novedad
					</button>
					<span class="espacio"></span>
					<button type="button" class="btn btn-cancelar" disabled={guardando} onclick={cerrar}>
						Cancelar
					</button>
					<button type="button" class="btn btn-guardar" disabled={guardando} onclick={() => void guardar()}>
						{guardando ? 'Guardando…' : 'Guardar'}
					</button>
				{/if}
			</footer>
		</div>
	{/if}
</div>

<style>
	.novedad-wrap {
		display: inline-flex;
		position: relative;
	}

	.btn-novedad {
		position: relative;
		z-index: 1;
		display: grid;
		place-items: center;
		width: 2.15rem;
		height: 2.15rem;
		padding: 0;
		border: 1px solid var(--borde);
		border-radius: 0.65rem;
		background: transparent;
		color: var(--texto-suave);
		cursor: pointer;
		transition: background 150ms ease, border-color 150ms ease, color 150ms ease;
	}

	.btn-novedad:hover,
	.btn-novedad.abierta {
		border-color: var(--borde-fuerte);
		background: var(--primario-tenue);
		color: var(--primario-texto);
	}

	.btn-novedad svg {
		width: 1rem;
		height: 1rem;
	}

	/* Con novedad: sólido dorado + brillo cercano y destello, siempre activo. */
	.btn-novedad.con-novedad {
		border-color: var(--alerta-borde);
		background: var(--alerta-tenue);
		color: #fbbf24;
		animation: brilloNovedad 1.5s ease-in-out infinite;
	}

	.btn-novedad.con-novedad svg {
		fill: currentColor;
		stroke: currentColor;
	}

	.btn-novedad.con-novedad::before {
		content: '✦';
		position: absolute;
		top: -0.12rem;
		right: -0.02rem;
		color: #fff7cc;
		font-size: 0.5rem;
		line-height: 1;
		text-shadow: 0 0 3px #fbbf24, 0 0 6px rgba(245, 158, 11, 0.7);
		animation: destelloNovedad 1.5s ease-in-out infinite;
		pointer-events: none;
	}

	@keyframes brilloNovedad {
		0%, 100% {
			transform: scale(1);
			filter: drop-shadow(0 0 2px rgba(251, 191, 36, 0.75))
				drop-shadow(0 0 4px rgba(251, 191, 36, 0.3));
		}
		50% {
			transform: scale(1.08);
			filter: drop-shadow(0 0 4px rgba(255, 215, 80, 0.95))
				drop-shadow(0 0 8px rgba(251, 191, 36, 0.6));
		}
	}

	@keyframes destelloNovedad {
		0%, 100% { opacity: 0.25; transform: scale(0.7) rotate(0deg); }
		50% { opacity: 1; transform: scale(1) rotate(25deg); }
	}

	.burbuja {
		position: fixed;
		z-index: 120;
		width: min(24rem, calc(100vw - 1.5rem));
		border: 1px solid var(--borde);
		border-radius: 0.85rem;
		background: var(--modal-fondo, #16233c);
		box-shadow: 0 18px 46px rgba(0, 0, 0, 0.45);
		color: var(--texto);
	}

	.burbuja::before {
		content: '';
		position: absolute;
		top: -0.42rem;
		left: var(--arrow-left, 1rem);
		width: 0.8rem;
		height: 0.8rem;
		border-left: 1px solid var(--borde);
		border-top: 1px solid var(--borde);
		background: var(--modal-fondo, #16233c);
		transform: rotate(45deg);
	}

	.burbuja.arriba::before {
		top: auto;
		bottom: -0.42rem;
		border-left: 0;
		border-top: 0;
		border-right: 1px solid var(--borde);
		border-bottom: 1px solid var(--borde);
	}

	.burbuja-cab {
		padding: 0.8rem 0.9rem 0.45rem;
	}

	.burbuja-kicker {
		display: block;
		color: var(--primario-texto);
		font-size: 0.56rem;
		font-weight: 800;
		letter-spacing: 0.08em;
	}

	.burbuja h3 {
		margin: 0.1rem 0 0;
		font-size: 0.86rem;
	}

	.doc-ref {
		margin: 0.15rem 0 0;
		color: var(--texto-suave);
		font-size: 0.66rem;
	}

	.burbuja-cuerpo {
		display: grid;
		gap: 0.55rem;
		padding: 0.35rem 0.9rem 0.75rem;
	}

	.burbuja-cuerpo textarea {
		width: 100%;
		min-height: 5.2rem;
		resize: vertical;
		padding: 0.55rem 0.65rem;
		border: 1px solid var(--borde);
		border-radius: 0.55rem;
		background: var(--superficie);
		color: var(--texto);
		font: inherit;
		font-size: 0.74rem;
		line-height: 1.45;
	}

	.burbuja-cuerpo textarea::placeholder {
		color: var(--texto-tenue);
	}

	.burbuja-cuerpo textarea:focus {
		outline: 2px solid var(--primario);
		outline-offset: 1px;
	}

	.ayuda {
		margin: 0;
		color: var(--texto-suave);
		font-size: 0.64rem;
		line-height: 1.4;
	}

	.burbuja-error {
		margin: 0;
		padding: 0.45rem 0.55rem;
		border: 1px solid var(--peligro-borde);
		border-radius: 0.5rem;
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
		font-size: 0.68rem;
	}

	.burbuja-pie {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		padding: 0.65rem 0.9rem 0.8rem;
		border-top: 1px solid var(--borde-suave);
	}

	.burbuja-pie .espacio {
		margin-left: auto;
	}

	.btn {
		padding: 0.38rem 0.72rem;
		border-radius: 0.5rem;
		font: inherit;
		font-size: 0.68rem;
		font-weight: 700;
		cursor: pointer;
	}

	.btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.btn-guardar {
		border: 1px solid var(--primario);
		background: var(--primario);
		color: var(--texto-inverso);
	}

	.btn-cancelar {
		border: 1px solid var(--borde);
		background: var(--superficie);
		color: var(--texto-suave);
	}

	.btn-eliminar {
		border: 1px solid var(--peligro-borde);
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
	}
</style>
