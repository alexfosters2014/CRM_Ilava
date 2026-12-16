<script lang="ts">
	import ModalPanel from './ModalPanel.svelte';
	import DocumentosEntidad from './DocumentosEntidad.svelte';
	import Boton from './Boton.svelte';

	interface FacturaArchivo {
		facturaId: number;
		referencia: string | null;
	}

	interface Props {
		contacto: string;
		facturas: FacturaArchivo[];
		periodo?: string | null;
		soloLectura?: boolean;
		onCerrar: () => void;
		onCambio?: () => void;
	}

	let {
		contacto,
		facturas,
		periodo = null,
		soloLectura = false,
		onCerrar,
		onCambio
	}: Props = $props();

	let seleccionada = $state<number | null>(null);
	const actual = $derived(
		facturas.find((factura) => factura.facturaId === seleccionada) ?? facturas[0] ?? null
	);
</script>

<ModalPanel
	titulo="Archivos del envío"
	subtitulo={contacto}
	etiqueta="ADJUNTOS EN DRIVE"
	{onCerrar}
>
	<div class="archivos-envio">
		{#if facturas.length > 1}
			<div class="facturas-tabs" role="tablist" aria-label="Comprobantes del envío">
				{#each facturas as factura (factura.facturaId)}
					<button
						type="button"
						role="tab"
						aria-selected={actual?.facturaId === factura.facturaId}
						class="factura-tab"
						class:activo={actual?.facturaId === factura.facturaId}
						onclick={() => (seleccionada = factura.facturaId)}
					>
						{factura.referencia ?? `Factura ${factura.facturaId}`}
					</button>
				{/each}
			</div>
		{/if}

		{#if actual}
			<p class="nota">
				Los archivos se guardan en Drive. Subí más o marcá <strong>Enviar</strong> solo en los que
				quieras adjuntar al correo de esta factura.
			</p>
			{#key actual.facturaId}
				<DocumentosEntidad
					modulo="FACTURACION"
					entidadTipo="FACTURA"
					entidadId={actual.facturaId}
					{periodo}
					{soloLectura}
					mostrarEnvioPorCorreo
					{onCambio}
				/>
			{/key}
		{/if}
	</div>

	{#snippet acciones()}
		<Boton tipo="button" onclick={onCerrar}>Cerrar</Boton>
	{/snippet}
</ModalPanel>

<style>
	.archivos-envio {
		display: grid;
		gap: 0.8rem;
	}

	.facturas-tabs {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}

	.factura-tab {
		border: 1px solid var(--borde);
		border-radius: 999px;
		background: var(--superficie-alta);
		color: var(--texto-suave);
		font: inherit;
		font-size: 0.68rem;
		font-weight: 750;
		padding: 0.32rem 0.65rem;
		cursor: pointer;
	}

	.factura-tab:hover {
		border-color: var(--borde-fuerte);
		color: var(--texto);
	}

	.factura-tab.activo {
		border-color: var(--primario-borde);
		background: var(--primario-tenue);
		color: var(--primario-texto);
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

	.nota strong {
		color: var(--texto);
	}
</style>
