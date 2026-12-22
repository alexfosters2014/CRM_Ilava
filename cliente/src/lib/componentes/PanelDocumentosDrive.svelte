<script lang="ts">
	import { onMount } from 'svelte';
	import { formatearFechaHora } from '#lib/servicios/fechas.ts';
	import {
		actualizarConexionDrive,
		listarConexionesDrive,
		urlConectarDrive,
		verificarConexionDrive,
		type DriveConexionVista
	} from '#lib/servicios-datos-api/index.ts';

	/**
	 * Panel de Configuración → Documentos.
	 *
	 * La conexión se hace con OAuth: el admin autoriza una cuenta de Google y
	 * la app crea (o encuentra) la carpeta CRM en su My Drive. No se pega JSON
	 * ni claves privadas.
	 */

	let conexiones = $state<DriveConexionVista[]>([]);
	let cargando = $state(true);
	let verificandoId = $state<number | null>(null);
	let cambiandoId = $state<number | null>(null);
	let error = $state<string | null>(null);
	let aviso = $state<string | null>(null);

	async function cargar() {
		cargando = true;
		try {
			conexiones = await listarConexionesDrive();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			cargando = false;
		}
	}

	onMount(() => {
		const params = new URLSearchParams(window.location.search);
		const estado = params.get('drive');
		if (estado === 'ok') aviso = 'Google Drive conectado. La carpeta CRM quedó lista.';
		else if (estado === 'cancelado') aviso = 'La autorización de Google se canceló.';
		else if (estado === 'error') {
			error = 'No se pudo completar la conexión con Google Drive. Revisá los logs o volvé a intentar.';
		}
		void cargar();
	});

	async function verificar(conexion: DriveConexionVista) {
		verificandoId = conexion.id;
		error = null;
		aviso = null;
		try {
			const resultado = await verificarConexionDrive(conexion.id);
			aviso = `Conexión verificada: ${resultado.unidad} / ${resultado.carpetaRaiz}`;
			await cargar();
		} catch (e) {
			error = (e as Error).message;
			await cargar();
		} finally {
			verificandoId = null;
		}
	}

	async function cambiarActivo(conexion: DriveConexionVista) {
		cambiandoId = conexion.id;
		error = null;
		aviso = null;
		try {
			await actualizarConexionDrive(conexion.id, { activo: !conexion.activo });
			await cargar();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			cambiandoId = null;
		}
	}

	function estado(conexion: DriveConexionVista): { texto: string; clase: string } {
		if (!conexion.activo) return { texto: 'Inactiva', clase: 'apagada' };
		// Un error de token/refresh manda aunque la conexión se haya verificado antes.
		if (conexion.ultimoError) return { texto: 'Con error', clase: 'error' };
		if (conexion.verificadoEn) return { texto: 'Verificada', clase: 'ok' };
		return { texto: 'Sin verificar', clase: '' };
	}
</script>

<section class="panel">
	<header class="cabecera">
		<div>
			<span class="kicker">GOOGLE DRIVE · OAUTH</span>
			<h2>Documentos</h2>
			<p>
				Los PDFs de facturas y comprobantes se guardan en la carpeta <b>CRM</b> del Google Drive
				de la cuenta que autoriza. Si la carpeta no existe, el CRM la crea.
			</p>
		</div>
		<a class="btn-primario" href={urlConectarDrive()}>Conectar Google Drive</a>
	</header>

	<div class="guia">
		<strong>Qué hace la conexión</strong>
		<ul>
			<li>Autorizás una cuenta de Google con permiso sobre su Drive.</li>
			<li>El CRM busca la carpeta <code>CRM</code> en la raíz; si no existe, la crea.</li>
			<li>Todas las facturas, comprobantes y reportes quedan debajo de esa carpeta.</li>
			<li>La cuenta debe ser la dueña del espacio donde querés centralizar los documentos.</li>
		</ul>
		<p>
			Usá una cuenta dedicada al CRM si es posible. Los archivos quedan en el My Drive de esa
			cuenta; si se desactiva, hay que reconectar o transferir el contenido.
		</p>
	</div>

	{#if error}<div class="aviso error">{error}</div>{/if}
	{#if aviso}<div class="aviso ok">{aviso}</div>{/if}

	{#if cargando}
		<p class="estado">Cargando conexiones…</p>
	{:else if conexiones.length === 0}
		<div class="vacio">
			<h3>Todavía no hay una cuenta conectada</h3>
			<p>Conectá la cuenta de Google que va a guardar los documentos del CRM.</p>
			<a class="btn-primario" href={urlConectarDrive()}>Conectar Google Drive</a>
		</div>
	{:else}
		<div class="lista">
			{#each conexiones as conexion (conexion.id)}
				{@const situacion = estado(conexion)}
				<article class="conexion" class:inactiva={!conexion.activo}>
					<div class="conexion-cab">
						<div>
							<strong>{conexion.nombre}</strong>
							<small>{conexion.email ?? 'Cuenta de Google'}</small>
						</div>
						<span
							class="chip"
							class:ok={situacion.clase === 'ok'}
							class:error={situacion.clase === 'error'}
							class:apagada={situacion.clase === 'apagada'}
						>
							{situacion.texto}
						</span>
					</div>
					<small>Carpeta CRM: {conexion.rootFolderId}</small>
					<small>{conexion.sharedDriveId ? `Unidad: ${conexion.sharedDriveId}` : 'Mi unidad'}</small>
					{#if conexion.verificadoEn}
						<small>Verificada: {formatearFechaHora(conexion.verificadoEn)}</small>
					{/if}
					{#if conexion.ultimoError}
						<small class="error-texto" title={conexion.ultimoError}>{conexion.ultimoError}</small>
					{/if}
					<div class="acciones">
						<button
							type="button"
							class="btn-secundario"
							disabled={verificandoId === conexion.id}
							onclick={() => verificar(conexion)}
						>
							{verificandoId === conexion.id ? 'Verificando…' : 'Verificar'}
						</button>
						<button
							type="button"
							class="btn-secundario"
							disabled={cambiandoId === conexion.id}
							onclick={() => cambiarActivo(conexion)}
						>
							{cambiandoId === conexion.id
								? 'Guardando…'
								: conexion.activo
									? 'Desactivar'
									: 'Activar'}
						</button>
						<a class="btn-secundario" href={urlConectarDrive()}>Reconectar</a>
					</div>
				</article>
			{/each}
		</div>
	{/if}
</section>

<style>
	.panel {
		display: grid;
		gap: 1rem;
	}

	.cabecera {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.cabecera h2 {
		margin: 0.15rem 0;
		color: var(--texto);
		font-size: 1.05rem;
	}

	.cabecera p {
		margin: 0;
		max-width: 55rem;
		color: var(--texto-suave);
		font-size: 0.76rem;
		line-height: 1.45;
	}

	.kicker {
		font-size: 0.62rem;
		letter-spacing: 0.12em;
		color: var(--primario-texto);
	}

	.guia {
		border: 1px solid var(--borde-suave);
		border-radius: 0.7rem;
		background: var(--superficie);
		padding: 0.9rem 1rem;
		font-size: 0.75rem;
		color: var(--texto-suave);
	}

	.guia strong {
		color: var(--texto);
	}

	.guia ul {
		margin: 0.5rem 0;
		padding-left: 1.2rem;
		line-height: 1.6;
	}

	.guia p {
		margin: 0;
	}

	.guia code {
		color: var(--primario-texto);
	}

	.btn-primario {
		border: 1px solid var(--primario-borde);
		border-radius: 0.5rem;
		background: var(--primario);
		color: var(--texto-inverso);
		padding: 0.45rem 0.9rem;
		font-size: 0.72rem;
		text-decoration: none;
		cursor: pointer;
		white-space: nowrap;
	}

	.vacio {
		display: grid;
		gap: 0.6rem;
		justify-items: start;
		padding: 1rem;
		border: 1px dashed var(--borde-suave);
		border-radius: 0.7rem;
	}

	.vacio h3 {
		margin: 0;
		font-size: 0.9rem;
		color: var(--texto);
	}

	.vacio p {
		margin: 0;
		font-size: 0.75rem;
		color: var(--texto-suave);
	}

	.lista {
		display: grid;
		gap: 0.6rem;
	}

	.conexion {
		display: grid;
		gap: 0.2rem;
		padding: 0.8rem 0.9rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.7rem;
		background: var(--superficie);
	}

	.conexion.inactiva {
		opacity: 0.65;
	}

	.conexion-cab {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.7rem;
	}

	.conexion-cab div {
		display: grid;
		gap: 0.1rem;
	}

	.conexion-cab strong {
		font-size: 0.8rem;
		color: var(--texto);
	}

	.conexion small {
		font-size: 0.66rem;
		color: var(--texto-suave);
		overflow-wrap: anywhere;
	}

	.chip {
		border: 1px solid var(--borde-suave);
		border-radius: 999px;
		padding: 0.12rem 0.5rem;
		font-size: 0.6rem;
		color: var(--texto-suave);
		white-space: nowrap;
	}

	.chip.ok {
		border-color: var(--primario-borde);
		color: var(--primario-texto);
	}

	.chip.error {
		border-color: var(--peligro-borde);
		color: var(--peligro-texto);
	}

	.chip.apagada {
		color: var(--texto-tenue);
	}

	.error-texto {
		color: var(--peligro-texto) !important;
	}

	.acciones {
		display: flex;
		gap: 0.4rem;
		margin-top: 0.35rem;
		flex-wrap: wrap;
	}

	.btn-secundario {
		border: 1px solid var(--borde-suave);
		border-radius: 0.45rem;
		background: var(--superficie-alta);
		color: var(--texto-suave);
		padding: 0.35rem 0.7rem;
		font-size: 0.68rem;
		cursor: pointer;
		text-decoration: none;
	}

	.btn-secundario:disabled {
		opacity: 0.6;
		cursor: wait;
	}

	.estado {
		margin: 0;
		padding: 0.8rem;
		border: 1px dashed var(--borde-suave);
		border-radius: 0.6rem;
		font-size: 0.72rem;
		color: var(--texto-suave);
	}

	.aviso {
		padding: 0.55rem 0.7rem;
		border-radius: 0.5rem;
		font-size: 0.72rem;
	}

	.aviso.error {
		border: 1px solid var(--peligro-borde);
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
	}

	.aviso.ok {
		border: 1px solid var(--primario-borde);
		background: var(--primario-tenue);
		color: var(--primario-texto);
	}
</style>
