<script lang="ts">
	/**
	 * Componente: IndicadorEnvio.
	 *
	 * Ícono de estado del envío por mail de una plantilla o factura: sobre
	 * verde cuando se envía y sobre tachado ámbar cuando no se envía (DGI).
	 */
	import { iconos } from './iconos.ts';

	interface Props {
		envioFactura: 'SIEMPRE' | 'NUNCA';
	}

	let { envioFactura }: Props = $props();

	let envia = $derived(envioFactura !== 'NUNCA');
</script>

<span
	class="indicador-envio"
	class:no={!envia}
	role="img"
	aria-label={envia ? 'Se envía por mail' : 'No se envía por mail (DGI directo)'}
	title={envia
		? 'Se envía por mail a los mails de facturación'
		: 'No se envía por mail: recibe por DGI directo'}
>
	{@html envia ? iconos.correo : iconos.correoNo}
</span>

<style>
	.indicador-envio {
		display: grid;
		place-items: center;
		flex: 0 0 auto;
		width: 2.15rem;
		height: 2.15rem;
		border: 1px solid var(--exito-borde);
		border-radius: 0.65rem;
		background: var(--exito-tenue);
		color: var(--exito-texto);
		font-size: 0.95rem;
	}

	.indicador-envio.no {
		border-color: var(--alerta-borde);
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
	}

	.indicador-envio :global(svg) {
		width: 1rem;
		height: 1rem;
	}
</style>
