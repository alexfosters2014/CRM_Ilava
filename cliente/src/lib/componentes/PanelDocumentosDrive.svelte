<script lang="ts">
	import { onMount } from 'svelte';
	import { formatearFechaHora } from '#lib/servicios/fechas.ts';
	import {
		actualizarConexionDrive,
		crearConexionDrive,
		listarConexionesDrive,
		verificarConexionDrive,
		type DriveConexionVista
	} from '#lib/servicios-datos-api/index.ts';

	/**
	 * Panel de Configuración → Documentos.
	 *
	 * Carga la conexión con la unidad compartida de Google Drive. La clave
	 * privada se pega una vez y viaja cifrada al backend; nunca se vuelve a
	 * mostrar. El botón de verificación comprueba la unidad y la carpeta raíz.
	 */

	let conexiones = $state<DriveConexionVista[]>([]);
	let cargando = $state(true);
	let guardando = $state(false);
	let verificandoId = $state<number | null>(null);
	let cambiandoId = $state<number | null>(null);
	let error = $state<string | null>(null);
	let aviso = $state<string | null>(null);

	let nombre = $state('CRM Documentos');
	let serviceAccountJson = $state('');
	let sharedDriveId = $state('');
	let rootFolderId = $state('');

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
		void cargar();
	});

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		error = null;
		aviso = null;
		if (!serviceAccountJson.trim()) {
			error = 'Pegá el JSON del service account';
			return;
		}
		if (!sharedDriveId.trim() || !rootFolderId.trim()) {
			error = 'Completá el ID de la unidad compartida y el de la carpeta raíz';
			return;
		}

		guardando = true;
		try {
			const resultado = await crearConexionDrive({
				nombre: nombre.trim(),
				serviceAccountJson,
				sharedDriveId: sharedDriveId.trim(),
				rootFolderId: rootFolderId.trim()
			});
			serviceAccountJson = '';
			sharedDriveId = '';
			rootFolderId = '';
			await cargar();

			if (resultado.verificacion.ok) {
				aviso = `Conexión verificada: ${resultado.verificacion.unidad} / ${resultado.verificacion.carpetaRaiz}`;
			} else {
				error = `La conexión se guardó, pero no se pudo verificar: ${
					resultado.verificacion.error ?? 'revisá los datos'
				}`;
			}
		} catch (e) {
			error = (e as Error).message;
		} finally {
			guardando = false;
		}
	}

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
		if (conexion.verificadoEn) return { texto: 'Verificada', clase: 'ok' };
		if (conexion.ultimoError) return { texto: 'Con error', clase: 'error' };
		return { texto: 'Sin verificar', clase: '' };
	}
</script>

<section class="panel">
	<header class="cabecera">
		<div>
			<span class="kicker">GOOGLE DRIVE · SERVICE ACCOUNT</span>
			<h2>Documentos</h2>
			<p>
				Los PDFs de facturas y comprobantes se guardan en una unidad compartida. El CRM es la
				única puerta: nadie entra directo a Drive.
			</p>
		</div>
	</header>

	<div class="guia">
		<strong>Antes de cargar la conexión</strong>
		<ol>
			<li>Habilitar <b>Google Drive API</b> en el proyecto de Google Cloud del Workspace.</li>
			<li>Crear un <b>service account</b> y descargar su clave JSON.</li>
			<li>
				Crear una <b>unidad compartida</b> y agregar el <code>client_email</code> del service
				account como miembro con permiso para administrar contenido.
			</li>
			<li>Copiar el ID de la unidad y el ID de la carpeta raíz donde se crearán los módulos.</li>
		</ol>
		<p>
			La clave privada se guarda cifrada en la base y no se vuelve a mostrar. Si se rota, cargá
			una conexión nueva.
		</p>
	</div>

	{#if error}<div class="aviso error">{error}</div>{/if}
	{#if aviso}<div class="aviso ok">{aviso}</div>{/if}

	<div class="grilla">
		<div class="columna">
			<h3>Nueva conexión</h3>
			<form onsubmit={guardar}>
				<label>
					<span>Nombre</span>
					<input bind:value={nombre} maxlength="120" autocomplete="off" />
				</label>
				<label>
					<span>JSON del service account</span>
					<textarea
						bind:value={serviceAccountJson}
						rows="8"
						spellcheck="false"
						autocomplete="off"
						placeholder={'{\n  "type": "service_account",\n  "client_email": "...",\n  "private_key": "-----BEGIN PRIVATE KEY-----..."\n}'}
					></textarea>
				</label>
				<div class="dos">
					<label>
						<span>ID de la unidad compartida</span>
						<input bind:value={sharedDriveId} autocomplete="off" />
					</label>
					<label>
						<span>ID de la carpeta raíz</span>
						<input bind:value={rootFolderId} autocomplete="off" />
					</label>
				</div>
				<button type="submit" class="btn-primario" disabled={guardando}>
					{guardando ? 'Guardando y verificando…' : 'Guardar y verificar'}
				</button>
			</form>
		</div>

		<div class="columna">
			<h3>Conexiones</h3>
			{#if cargando}
				<p class="estado">Cargando conexiones…</p>
			{:else if conexiones.length === 0}
				<p class="estado">Todavía no hay una conexión configurada.</p>
			{:else}
				<div class="lista">
					{#each conexiones as conexion (conexion.id)}
						{@const situacion = estado(conexion)}
						<article class="conexion" class:inactiva={!conexion.activo}>
							<div class="conexion-cab">
								<strong>{conexion.nombre}</strong>
								<span class="chip" class:ok={situacion.clase === 'ok'} class:error={situacion.clase === 'error'} class:apagada={situacion.clase === 'apagada'}>
									{situacion.texto}
								</span>
							</div>
							<small>{conexion.clientEmail}</small>
							<small>Unidad: {conexion.sharedDriveId}</small>
							<small>Raíz: {conexion.rootFolderId}</small>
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
							</div>
						</article>
					{/each}
				</div>
			{/if}
		</div>
	</div>
</section>

<style>
	.panel {
		display: grid;
		gap: 1rem;
	}

	.cabecera h2 {
		margin: 0.15rem 0;
		color: var(--texto);
		font-size: 1.05rem;
	}

	.cabecera p {
		margin: 0;
		max-width: 60rem;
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

	.guia ol {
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

	.grilla {
		display: grid;
		grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
		gap: 1rem;
		align-items: start;
	}

	.columna {
		display: grid;
		gap: 0.7rem;
		padding: 1rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.8rem;
		background: var(--superficie);
	}

	.columna h3 {
		margin: 0;
		font-size: 0.85rem;
		color: var(--texto);
	}

	form {
		display: grid;
		gap: 0.7rem;
	}

	label {
		display: grid;
		gap: 0.3rem;
		font-size: 0.7rem;
		color: var(--texto-suave);
	}

	input,
	textarea {
		width: 100%;
		box-sizing: border-box;
		border: 1px solid var(--borde);
		border-radius: 0.5rem;
		background: var(--superficie-alta);
		color: var(--texto);
		padding: 0.5rem 0.6rem;
		font: inherit;
		font-family: inherit;
	}

	textarea {
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 0.68rem;
		resize: vertical;
	}

	input:focus,
	textarea:focus {
		outline: none;
		border-color: var(--primario-borde);
	}

	.dos {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.7rem;
	}

	.btn-primario {
		justify-self: start;
		border: 1px solid var(--primario-borde);
		border-radius: 0.5rem;
		background: var(--primario);
		color: var(--texto-inverso);
		padding: 0.45rem 0.9rem;
		font-size: 0.72rem;
		cursor: pointer;
	}

	.btn-primario:disabled {
		opacity: 0.6;
		cursor: wait;
	}

	.btn-secundario {
		border: 1px solid var(--borde-suave);
		border-radius: 0.45rem;
		background: var(--superficie-alta);
		color: var(--texto-suave);
		padding: 0.35rem 0.7rem;
		font-size: 0.68rem;
		cursor: pointer;
	}

	.btn-secundario:disabled {
		opacity: 0.6;
		cursor: wait;
	}

	.lista {
		display: grid;
		gap: 0.6rem;
	}

	.conexion {
		display: grid;
		gap: 0.2rem;
		padding: 0.7rem 0.8rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.6rem;
		background: var(--superficie-alta);
	}

	.conexion.inactiva {
		opacity: 0.65;
	}

	.conexion-cab {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.conexion-cab strong {
		font-size: 0.78rem;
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

	@media (max-width: 900px) {
		.grilla {
			grid-template-columns: 1fr;
		}

		.dos {
			grid-template-columns: 1fr;
		}
	}
</style>
