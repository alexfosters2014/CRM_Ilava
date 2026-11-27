<script lang="ts">
	import { onMount } from 'svelte';
	import {
		guardarConfiguracionGoogle,
		obtenerConfiguracionGoogle,
		type ConfiguracionGoogle
	} from '#lib/servicios-datos-api/index.ts';
	import { formatearFechaHora } from '#lib/servicios/fechas.ts';

	/**
	 * Panel: configuración de Google OAuth.
	 *
	 * Las credenciales de la app (Client ID/Secret) se guardan cifradas en la
	 * base. El secret nunca se devuelve: después de guardarlo, el campo queda
	 * vacío y solo se reemplaza si el admin escribe uno nuevo.
	 */

	let estado = $state<ConfiguracionGoogle | null>(null);
	let clientId = $state('');
	let clientSecret = $state('');
	let cargando = $state(true);
	let guardando = $state(false);
	let error = $state<string | null>(null);
	let aviso = $state<string | null>(null);

	async function cargar() {
		cargando = true;
		error = null;
		try {
			estado = await obtenerConfiguracionGoogle();
			clientId = estado.clientId ?? '';
			clientSecret = '';
		} catch (e) {
			error = (e as Error).message;
		} finally {
			cargando = false;
		}
	}

	onMount(cargar);

	async function guardar(evento: SubmitEvent) {
		evento.preventDefault();
		error = null;
		aviso = null;

		const id = clientId.trim();
		const secret = clientSecret.trim();
		if (!id) {
			error = 'El Client ID es obligatorio.';
			return;
		}
		if (!secret && (estado?.origen !== 'db' || estado.clientId !== id)) {
			error =
				estado?.origen === 'db'
					? 'Si cambiás el Client ID, ingresá también el nuevo Client secret.'
					: 'Pegá el Client secret para guardarlo en la base.';
			return;
		}

		guardando = true;
		try {
			estado = await guardarConfiguracionGoogle({ clientId: id, clientSecret: secret || undefined });
			clientId = estado.clientId ?? id;
			clientSecret = '';
			aviso =
				'Credenciales guardadas. Si cambiaste de cliente OAuth, reconectá Gmail y Drive.';
		} catch (e) {
			error = (e as Error).message;
		} finally {
			guardando = false;
		}
	}

	async function copiar(texto: string, etiqueta: string) {
		error = null;
		aviso = null;
		try {
			await navigator.clipboard.writeText(texto);
			aviso = `${etiqueta} copiada al portapapeles.`;
		} catch {
			error = 'No se pudo copiar. Seleccioná el texto y copialo manualmente.';
		}
	}
</script>

<section class="panel">
	<header class="cabecera">
		<div>
			<span class="kicker">GOOGLE CLOUD · OAUTH</span>
			<h2>Credenciales de Google</h2>
			<p>
				Client ID y Client secret de la aplicación OAuth que usan Gmail y Google Drive. Se
				guardan cifrados en la base y el secret nunca se vuelve a mostrar.
			</p>
		</div>
		{#if estado}
			<span class="chip" class:ok={estado.configurado} class:base={estado.origen === 'db'}>
				{estado.origen === 'db'
					? 'Guardado en la base'
					: estado.origen === 'env'
						? 'Variables de entorno'
						: 'Sin configurar'}
			</span>
		{/if}
	</header>

	{#if error}<div class="aviso error" role="alert">{error}</div>{/if}
	{#if aviso}<div class="aviso ok" role="status">{aviso}</div>{/if}

	{#if cargando}
		<p class="estado">Cargando configuración…</p>
	{:else if estado}
		{@const config = estado}
		<div class="guia">
			<strong>Antes de conectar</strong>
			<p>
				En <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">
					Google Cloud → Credenciales
				</a> creá un cliente OAuth de tipo <b>Aplicación web</b> y agregá estas
				dos URIs de redireccionamiento exactas:
			</p>
			<div class="uri">
				<span>Gmail</span>
				<code>{config.redirectGmail}</code>
				<button type="button" class="btn-copiar" onclick={() => copiar(config.redirectGmail, 'URI de Gmail')}>
					Copiar
				</button>
			</div>
			<div class="uri">
				<span>Drive</span>
				<code>{config.redirectDrive}</code>
				<button type="button" class="btn-copiar" onclick={() => copiar(config.redirectDrive, 'URI de Drive')}>
					Copiar
				</button>
			</div>
			<p class="nota">
				También tienen que estar habilitadas <b>Gmail API</b> y <b>Google Drive API</b> en el
				mismo proyecto. La guía completa está en <code>GOOGLE-CLOUD.md</code>.
			</p>
		</div>

		<form class="formulario" onsubmit={guardar}>
			<div class="campos">
				<label class="campo">
					<span>Client ID</span>
					<input
						bind:value={clientId}
						placeholder="xxxxx.apps.googleusercontent.com"
						autocomplete="off"
						spellcheck="false"
						required
					/>
				</label>
				<label class="campo">
					<span>Client secret</span>
					<input
						bind:value={clientSecret}
						type="password"
						placeholder={config.origen === 'db' && config.secretoConfigurado
							? 'Dejar vacío para conservar el actual'
							: 'Pegá el Client secret'}
						autocomplete="new-password"
					/>
					<small>
						{config.origen === 'db' && config.secretoConfigurado
							? 'Ya hay un secret guardado. Escribí uno nuevo solo si querés reemplazarlo.'
							: 'El secret del .env no se reutiliza desde acá: pegalo para guardarlo cifrado en la base.'}
					</small>
				</label>
			</div>

			<div class="pie">
				{#if config.actualizadoEn}
					<small>Actualizado: {formatearFechaHora(config.actualizadoEn)}</small>
				{/if}
				<button type="submit" class="btn-primario" disabled={guardando}>
					{guardando ? 'Guardando…' : 'Guardar credenciales'}
				</button>
			</div>
		</form>

		<div class="aviso-importante">
			<strong>Si cambiás de cliente OAuth</strong>
			<p>
				Las cuentas de Gmail y Drive ya conectadas van a pedir reconexión, porque sus tokens
				pertenecen al cliente anterior. El resto de la configuración no se toca.
			</p>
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

	.chip {
		border: 1px solid var(--borde-suave);
		border-radius: 999px;
		background: var(--superficie);
		color: var(--texto-suave);
		padding: 0.3rem 0.65rem;
		font-size: 0.64rem;
		font-weight: 800;
		white-space: nowrap;
	}

	.chip.ok {
		border-color: var(--exito-borde, #86efac);
		background: var(--exito-tenue, #f0fdf4);
		color: var(--exito-texto, #166534);
	}

	.chip.base {
		border-color: var(--primario-borde);
		background: var(--primario-tenue);
		color: var(--primario-texto);
	}

	.guia,
	.aviso-importante {
		border: 1px solid var(--borde-suave);
		border-radius: 0.7rem;
		background: var(--superficie);
		padding: 0.9rem 1rem;
		font-size: 0.75rem;
	}

	.guia p,
	.aviso-importante p {
		margin: 0.35rem 0 0;
		color: var(--texto-suave);
		line-height: 1.5;
	}

	.guia a {
		color: var(--primario-texto);
	}

	.uri {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 0.55rem;
		padding: 0.5rem 0.6rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.5rem;
		background: var(--superficie-alta);
	}

	.uri > span {
		min-width: 3.2rem;
		color: var(--texto-suave);
		font-size: 0.66rem;
		font-weight: 800;
		text-transform: uppercase;
	}

	.uri code {
		flex: 1 1 18rem;
		min-width: 0;
		color: var(--texto);
		font-size: 0.68rem;
		overflow-wrap: anywhere;
	}

	.btn-copiar,
	.btn-primario {
		border: 1px solid var(--primario-borde);
		border-radius: 0.5rem;
		background: var(--primario-tenue);
		color: var(--primario-texto);
		padding: 0.45rem 0.8rem;
		font: inherit;
		font-size: 0.7rem;
		font-weight: 800;
		cursor: pointer;
	}

	.btn-primario {
		background: var(--primario);
		border-color: var(--primario);
		color: var(--texto-inverso);
	}

	.btn-primario:disabled {
		opacity: 0.6;
		cursor: wait;
	}

	.formulario {
		display: grid;
		gap: 0.9rem;
	}

	.campos {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
		gap: 0.9rem;
	}

	.campo {
		display: grid;
		gap: 0.35rem;
	}

	.campo > span {
		color: var(--texto-suave);
		font-size: 0.66rem;
		font-weight: 800;
		letter-spacing: 0.07em;
		text-transform: uppercase;
	}

	.campo input {
		width: 100%;
		min-height: 2.5rem;
		padding: 0.55rem 0.7rem;
		border: 1px solid var(--borde);
		border-radius: 0.7rem;
		background: var(--superficie);
		color: var(--texto);
		font: inherit;
		font-size: 0.75rem;
	}

	.campo input:focus {
		outline: 2px solid var(--foco);
		outline-offset: 1px;
	}

	.campo small,
	.pie small,
	.nota {
		color: var(--texto-suave);
		font-size: 0.68rem;
		line-height: 1.4;
	}

	.pie {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.8rem;
		flex-wrap: wrap;
	}

	.aviso {
		padding: 0.55rem 0.75rem;
		border-radius: 0.5rem;
		font-size: 0.72rem;
	}

	.aviso.error {
		border: 1px solid var(--peligro-borde);
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
	}

	.aviso.ok {
		border: 1px solid var(--exito-borde, #86efac);
		background: var(--exito-tenue, #f0fdf4);
		color: var(--exito-texto, #166534);
	}

	.estado {
		margin: 0;
		padding: 0.8rem;
		border: 1px dashed var(--borde-suave);
		border-radius: 0.6rem;
		color: var(--texto-suave);
		font-size: 0.72rem;
	}
</style>
