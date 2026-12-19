<script lang="ts">
	/**
	 * Componente: IndicadorEnvio.
	 *
	 * Ícono de estado del envío por mail de una plantilla o factura: sobre
	 * verde cuando se envía y sobre tachado ámbar cuando no se envía (DGI).
	 * Si recibe `onToggle` se comporta como botón toggle; si no, es solo
	 * indicador de lectura.
	 */
	import { iconos } from './iconos.ts';

	interface Props {
		envioFactura: 'SIEMPRE' | 'NUNCA';
		onToggle?: () => void;
		disabled?: boolean;
		/** Texto extra para el tooltip cuando es toggle. */
		alcance?: string;
	}

	let { envioFactura, onToggle, disabled = false, alcance }: Props = $props();

	let envia = $derived(envioFactura !== 'NUNCA');
	let etiqueta = $derived(
		envia ? 'Se envía por mail' : 'No se envía por mail (DGI directo)'
	);
	let tooltip = $derived(
		onToggle
			? `${etiqueta}. Clic para ${envia ? 'no enviar' : 'enviar'}${alcance ? ` (${alcance})` : ''}`
			: envia
				? 'Se envía por mail a los mails de facturación'
				: 'No se envía por mail: recibe por DGI directo'
	);
</script>

{#if onToggle}
	<button
		type="button"
		class="indicador-envio interactivo"
		class:no={!envia}
		disabled={disabled}
		aria-label={`${etiqueta}. Cambiar estado de envío`}
		title={tooltip}
		onclick={onToggle}
	>
		{@html envia ? iconos.correo : iconos.correoNo}
	</button>
{:else}
	<span
		class="indicador-envio"
		class:no={!envia}
		role="img"
		aria-label={etiqueta}
		title={tooltip}
	>
		{@html envia ? iconos.correo : iconos.correoNo}
	</span>
{/if}

<style>
	.indicador-envio {
		display: grid;
		place-items: center;
		flex: 0 0 auto;
		width: 2.15rem;
		height: 2.15rem;
		padding: 0;
		border: 1px solid var(--exito-borde);
		border-radius: 0.65rem;
		background: var(--exito-tenue);
		color: var(--exito-texto);
		font: inherit;
		font-size: 0.95rem;
	}

	.indicador-envio.no {
		border-color: var(--alerta-borde);
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
	}

	.indicador-envio.interactivo {
		cursor: pointer;
		transition: filter 150ms ease, box-shadow 150ms ease;
	}

	.indicador-envio.interactivo:hover:not(:disabled) {
		filter: brightness(1.18);
	}

	.indicador-envio.interactivo:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.indicador-envio:focus-visible {
		outline: 2px solid var(--foco);
		outline-offset: 2px;
	}

	.indicador-envio :global(svg) {
		width: 1rem;
		height: 1rem;
	}
</style>
