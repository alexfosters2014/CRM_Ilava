<script lang="ts">
	import ModalPanel from './ModalPanel.svelte';
	import DocumentosEntidad from './DocumentosEntidad.svelte';
	import Boton from './Boton.svelte';

	interface Props {
		facturaId: number;
		contacto: string;
		referencia?: string | null;
		periodo?: string | null;
		/** La plantilla marcó que esta factura lleva adjuntos obligatorios. */
		obligatorio?: boolean;
		onCerrar: () => void;
		onCambio?: () => void;
	}

	let {
		facturaId,
		contacto,
		referencia = null,
		periodo = null,
		obligatorio = false,
		onCerrar,
		onCambio
	}: Props = $props();
</script>

<ModalPanel
	titulo="Archivos de la factura"
	subtitulo={`${contacto}${referencia ? ` · ${referencia}` : ''}`}
	etiqueta="ADJUNTOS EN DRIVE"
	{onCerrar}
>
	<div class="archivos-factura">
		{#if obligatorio}
			<p class="nota obligatorio">
				Esta factura lleva adjuntos obligatorios. Subí al menos un archivo y marcá
				<strong>Enviar</strong>: ese archivo se adjunta al correo de la factura.
			</p>
		{:else}
			<p class="nota">
				Los archivos se guardan en Drive. Marcá <strong>Enviar</strong> solo en los que
				quieras adjuntar al correo de esta factura.
			</p>
		{/if}

		<DocumentosEntidad
			modulo="FACTURACION"
			entidadTipo="FACTURA"
			entidadId={facturaId}
			{periodo}
			mostrarEnvioPorCorreo
			{onCambio}
		/>
	</div>

	{#snippet acciones()}
		<Boton tipo="button" onclick={onCerrar}>Cerrar</Boton>
	{/snippet}
</ModalPanel>

<style>
	.archivos-factura {
		display: grid;
		gap: 0.8rem;
	}

	.nota {
		margin: 0;
		padding: 0.65rem 0.8rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.65rem;
		background: var(--superficie-alta);
		color: var(--texto-suave);
		font-size: 0.72rem;
		line-height: 1.45;
	}

	.nota.obligatorio {
		border-color: var(--alerta-borde);
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
	}

	.nota strong {
		color: var(--texto);
	}

	.nota.obligatorio strong {
		color: var(--alerta-texto);
	}
</style>
