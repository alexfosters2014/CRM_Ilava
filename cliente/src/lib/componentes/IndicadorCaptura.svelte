<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { loteActivoCaptura, type LoteActivo } from '#lib/servicios-datos-api/captura.ts';

	/**
	 * Capa: Componentes — indicador del job de captura en el encabezado.
	 *
	 * Mientras hay un lote corriendo (o en cola), muestra un chip con el
	 * avance, visible en TODAS las pantallas. Si el usuario no tiene permiso
	 * de la pantalla `captura`, la API responde sin permiso y el chip no
	 * aparece (el guard del servidor filtra solo).
	 */

	let lote = $state<LoteActivo | null>(null);
	let timer: ReturnType<typeof setInterval> | null = null;

	const ETIQUETAS: Record<string, string> = {
		ESPERA: 'en cola',
		EN_PROCESO: 'buscando diario…',
		MATCHED: 'descargando PDFs…',
		DESCARGANDO: 'descargando PDFs…',
		ARCHIVANDO: 'archivando en Drive…',
		ENVIANDO: 'enviando…',
		CERRADO: 'cerrado',
		ERROR: 'error'
	};

	async function refrescar() {
		try {
			lote = await loteActivoCaptura();
		} catch {
			lote = null;
		}
	}

	onMount(() => {
		void refrescar();
		timer = setInterval(() => void refrescar(), 5000);
		return () => {
			if (timer) clearInterval(timer);
		};
	});

	onDestroy(() => {
		if (timer) clearInterval(timer);
	});

	function irCola() {
		void goto('/captura');
	}
</script>

{#if lote}
	<button type="button" class="chip-job" onclick={irCola} title="Ver el avance de la captura">
		<span class="punto" aria-hidden="true"></span>
		<span class="texto">
			Captura E-{lote.emisionId} · {ETIQUETAS[lote.estado] ?? lote.estado}
			{#if lote.total > 0}
				· {lote.ok}/{lote.total} PDF
			{/if}
		</span>
		<span class="ver">Ver progreso →</span>
	</button>
{/if}

<style>
	.chip-job {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		border: 1px solid color-mix(in srgb, var(--primario) 45%, transparent);
		background: color-mix(in srgb, var(--primario) 8%, transparent);
		color: var(--primario);
		border-radius: 999px;
		padding: 0.3rem 0.8rem;
		font: inherit;
		font-size: 0.78rem;
		font-weight: 700;
		cursor: pointer;
	}
	.punto {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: var(--primario);
		animation: latido 1.4s ease-in-out infinite;
	}
	.texto { white-space: nowrap; }
	.ver { color: var(--texto-suave); font-weight: 600; }
	@keyframes latido {
		0%,
		100% { opacity: 1; }
		50% { opacity: 0.35; }
	}
</style>
