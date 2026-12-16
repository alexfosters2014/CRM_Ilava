<script lang="ts">
	import { onMount } from 'svelte';
	import {
		guardarConfiguracionGoogle,
		listarConexionesDrive,
		listarCuentasGmail,
		obtenerConfiguracionGoogle,
		urlConectarDrive,
		urlConectarGmail,
		type ConfiguracionGoogle,
		type DriveConexionVista
	} from '#lib/servicios-datos-api/index.ts';
	import { formatearFechaHora } from '#lib/servicios/fechas.ts';

	/**
	 * Panel: Google (OAuth).
	 *
	 * Tres pasos claros:
	 *   1. Credenciales de la app (Client ID/Secret): solo habilitan el OAuth.
	 *   2. Conectar la cuenta de Drive: ahí se suben los PDFs de la captura.
	 *   3. Conectar Gmail (opcional): envíos y respuestas.
	 */

	let estado = $state<ConfiguracionGoogle | null>(null);
	let clientId = $state('');
	let clientSecret = $state('');
	let cargando = $state(true);
	let guardando = $state(false);
	let error = $state<string | null>(null);
	let aviso = $state<string | null>(null);

	let conexionesDrive = $state<DriveConexionVista[]>([]);
	let cuentasGmail = $state<{ email: string; activo: boolean; ultimoError: string | null }[]>([]);

	// "Conectada" = activa y sin error de token. Si hay error, necesita reconectar.
	let driveConectado = $derived(
		conexionesDrive.some((conexion) => conexion.activo && !conexion.ultimoError)
	);
	let driveConError = $derived(
		conexionesDrive.some((conexion) => conexion.activo && Boolean(conexion.ultimoError))
	);
	let gmailConectado = $derived(
		cuentasGmail.some((cuenta) => cuenta.activo && !cuenta.ultimoError)
	);
	let gmailConError = $derived(
		cuentasGmail.some((cuenta) => cuenta.activo && Boolean(cuenta.ultimoError))
	);

	async function cargar() {
		cargando = true;
		error = null;
		try {
			estado = await obtenerConfiguracionGoogle();
			clientId = estado.clientId ?? '';
			clientSecret = '';
			const [drive, gmail] = await Promise.allSettled([
				listarConexionesDrive(),
				listarCuentasGmail()
			]);
			if (drive.status === 'fulfilled') conexionesDrive = drive.value;
			if (gmail.status === 'fulfilled') {
				cuentasGmail = gmail.value.cuentas.map((cuenta) => ({
					email: cuenta.email,
					activo: cuenta.activo,
					ultimoError: cuenta.ultimoError
				}));
			}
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
			aviso = 'Credenciales guardadas. Ahora conectá las cuentas en los pasos 2 y 3.';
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
			<h2>Google</h2>
			<p>
				Son tres pasos: guardar las credenciales de la aplicación y conectar las cuentas de
				Drive y Gmail. Cada paso muestra si ya está listo.
			</p>
		</div>
		{#if estado}
			<span class="chip" class:ok={estado.configurado}>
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
		<article class="datos-google">
			<header class="datos-cab">
				<div>
					<span class="kicker">GOOGLE CLOUD · DATOS PARA COPIAR</span>
					<h3>URLs para Google Console</h3>
				</div>
				<span class="chip mini">Cliente OAuth · Aplicación web</span>
			</header>
			<p class="explica">
				En
				<a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">
					Google Cloud → Credenciales
				</a>
				abrí tu cliente OAuth y cargá estos valores. Las dos URIs de redireccionamiento son
				obligatorias; el origen de JavaScript se muestra como dato informativo.
			</p>
			<div class="uri">
				<span class="etiqueta">Orígenes de JavaScript autorizados</span>
				<code>{config.origenJavaScript}</code>
				<button
					type="button"
					class="btn-copiar"
					onclick={() => copiar(config.origenJavaScript, 'Origen de JavaScript')}
				>
					Copiar
				</button>
			</div>
			<div class="uri">
				<span class="etiqueta">URI de redireccionamiento · Gmail</span>
				<code>{config.redirectGmail}</code>
				<button type="button" class="btn-copiar" onclick={() => copiar(config.redirectGmail, 'URI de Gmail')}>
					Copiar
				</button>
			</div>
			<div class="uri">
				<span class="etiqueta">URI de redireccionamiento · Drive</span>
				<code>{config.redirectDrive}</code>
				<button type="button" class="btn-copiar" onclick={() => copiar(config.redirectDrive, 'URI de Drive')}>
					Copiar
				</button>
			</div>
			<p class="nota">La guía completa está en <code>GOOGLE-CLOUD.md</code>.</p>
		</article>

		<div class="pasos">
			<!-- PASO 1 -->
			<article class="paso" class:listo={config.configurado}>
				<span class="numero">1</span>
				<div class="cuerpo">
					<header class="paso-cab">
						<h3>Credenciales de la aplicación</h3>
						<span class="chip mini" class:ok={config.configurado}>
							{config.configurado ? 'Listo' : 'Pendiente'}
						</span>
					</header>
					<p class="explica">
						Las genera el administrador en Google Cloud. <b>No conectan ninguna cuenta</b>:
						habilitan los pasos 2 y 3.
					</p>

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
							</label>
						</div>
						<div class="pie">
							{#if config.actualizadoEn}
								<small>Actualizado: {formatearFechaHora(config.actualizadoEn)}</small>
							{:else}
								<small></small>
							{/if}
							<button type="submit" class="btn-primario" disabled={guardando}>
								{guardando ? 'Guardando…' : 'Guardar credenciales'}
							</button>
						</div>
					</form>
				</div>
			</article>

			<!-- PASO 2 -->
			<article class="paso" class:listo={driveConectado}>
				<span class="numero">2</span>
				<div class="cuerpo">
					<header class="paso-cab">
						<h3>Conectar cuenta de Drive</h3>
						<span class="chip mini" class:ok={driveConectado} class:warn={driveConError}>
							{driveConectado ? 'Conectada' : driveConError ? 'Necesita reconectar' : 'Pendiente'}
						</span>
					</header>
					<p class="explica">
						Es la cuenta donde se guardan los PDFs de las facturas y los documentos del CRM.
					</p>
					{#if conexionesDrive.length > 0}
						<div class="cuentas">
							{#each conexionesDrive as conexion (conexion.id)}
								<span
									class="cuenta"
									class:inactiva={!conexion.activo}
									class:con-error={conexion.activo && Boolean(conexion.ultimoError)}
									title={conexion.ultimoError ?? ''}
								>
									{conexion.email ?? conexion.nombre}
									{conexion.activo && conexion.ultimoError
										? ' · necesita reconectar'
										: conexion.activo
											? ''
											: ' (inactiva)'}
								</span>
							{/each}
						</div>
					{/if}
					<div class="acciones-paso">
						<a
							class="btn-primario"
							href={urlConectarDrive()}
							class:deshabilitado={!config.configurado}
							aria-disabled={!config.configurado}
							title={config.configurado ? 'Autorizar una cuenta de Google' : 'Guardá primero las credenciales'}
						>
							{driveConectado || driveConError ? 'Reconectar Drive' : 'Conectar Google Drive'}
						</a>
						<a class="enlace" href="/configuracion?seccion=documentos">ver Documentos</a>
					</div>
				</div>
			</article>

			<!-- PASO 3 -->
			<article class="paso" class:listo={gmailConectado}>
				<span class="numero">3</span>
				<div class="cuerpo">
					<header class="paso-cab">
						<h3>Conectar Gmail <span class="opcional">(opcional)</span></h3>
						<span class="chip mini" class:ok={gmailConectado} class:warn={gmailConError}>
							{gmailConectado ? 'Conectada' : gmailConError ? 'Necesita reconectar' : 'Pendiente'}
						</span>
					</header>
					<p class="explica">
						Se usa para enviar y leer respuestas de seguimientos y tickets. La captura de
						emisión no lo necesita.
					</p>
					{#if cuentasGmail.length > 0}
						<div class="cuentas">
							{#each cuentasGmail as cuenta (cuenta.email)}
								<span
									class="cuenta"
									class:inactiva={!cuenta.activo}
									class:con-error={cuenta.activo && Boolean(cuenta.ultimoError)}
									title={cuenta.ultimoError ?? ''}
								>
									{cuenta.email}
									{cuenta.activo && cuenta.ultimoError
										? ' · necesita reconectar'
										: cuenta.activo
											? ''
											: ' (inactiva)'}
								</span>
							{/each}
						</div>
					{/if}
					<div class="acciones-paso">
						<a
							class="btn-secundario"
							href={urlConectarGmail()}
							class:deshabilitado={!config.configurado}
							aria-disabled={!config.configurado}
							title={config.configurado ? 'Autorizar una cuenta de Gmail' : 'Guardá primero las credenciales'}
						>
							{gmailConectado || gmailConError ? 'Reconectar Gmail' : 'Conectar Gmail'}
						</a>
						<a class="enlace" href="/configuracion?seccion=correo">ver Correo</a>
					</div>
				</div>
			</article>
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

	.chip.mini {
		font-size: 0.6rem;
		padding: 0.18rem 0.5rem;
	}

	.chip.ok {
		border-color: var(--exito-borde, #86efac);
		background: var(--exito-tenue, #f0fdf4);
		color: var(--exito-texto, #166534);
	}

	.chip.warn {
		border-color: #f59e0b;
		background: #fef3c7;
		color: #92400e;
	}

	.pasos {
		display: grid;
		gap: 0.8rem;
	}

	.paso {
		display: flex;
		gap: 0.8rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.7rem;
		background: var(--superficie);
		padding: 0.9rem 1rem;
	}

	.paso.listo {
		border-color: var(--exito-borde, #86efac);
	}

	.numero {
		display: grid;
		place-items: center;
		width: 1.7rem;
		height: 1.7rem;
		flex: 0 0 auto;
		border-radius: 50%;
		background: var(--superficie-alta);
		border: 1px solid var(--borde-suave);
		color: var(--texto-suave);
		font-size: 0.78rem;
		font-weight: 800;
	}

	.paso.listo .numero {
		background: var(--exito-tenue, #f0fdf4);
		border-color: var(--exito-borde, #86efac);
		color: var(--exito-texto, #166534);
	}

	.cuerpo {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 0.5rem;
	}

	.paso-cab {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		flex-wrap: wrap;
	}

	.paso-cab h3 {
		margin: 0;
		font-size: 0.9rem;
		color: var(--texto);
	}

	.opcional {
		color: var(--texto-suave);
		font-size: 0.7rem;
		font-weight: 400;
	}

	.explica {
		margin: 0;
		color: var(--texto-suave);
		font-size: 0.74rem;
		line-height: 1.45;
	}

	.cuentas {
		display: flex;
		gap: 0.4rem;
		flex-wrap: wrap;
	}

	.cuenta {
		border: 1px solid var(--borde-suave);
		border-radius: 999px;
		background: var(--superficie-alta);
		padding: 0.15rem 0.55rem;
		font-size: 0.7rem;
	}

	.cuenta.inactiva {
		opacity: 0.6;
		text-decoration: line-through;
	}

	.cuenta.con-error {
		border-color: #f59e0b;
		background: #fef3c7;
		color: #92400e;
	}

	.acciones-paso {
		display: flex;
		align-items: center;
		gap: 0.8rem;
		flex-wrap: wrap;
	}

	a.enlace {
		color: var(--primario-texto);
		font-size: 0.72rem;
		font-weight: 700;
	}

	.btn-primario,
	.btn-secundario {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		border-radius: 0.5rem;
		padding: 0.5rem 0.9rem;
		font-size: 0.72rem;
		font-weight: 800;
		text-decoration: none;
		cursor: pointer;
	}

	.btn-primario {
		background: var(--primario);
		border: 1px solid var(--primario);
		color: var(--texto-inverso);
	}

	.btn-secundario {
		background: var(--primario-tenue);
		border: 1px solid var(--primario-borde);
		color: var(--primario-texto);
	}

	.btn-primario.deshabilitado,
	.btn-secundario.deshabilitado {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.formulario {
		display: grid;
		gap: 0.7rem;
	}

	.campos {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
		gap: 0.8rem;
	}

	.campo {
		display: grid;
		gap: 0.35rem;
	}

	.campo > span {
		color: var(--texto-suave);
		font-size: 0.64rem;
		font-weight: 800;
		letter-spacing: 0.07em;
		text-transform: uppercase;
	}

	.campo input {
		width: 100%;
		min-height: 2.4rem;
		padding: 0.5rem 0.7rem;
		border: 1px solid var(--borde);
		border-radius: 0.6rem;
		background: var(--superficie);
		color: var(--texto);
		font: inherit;
		font-size: 0.74rem;
	}

	.campo input:focus {
		outline: 2px solid var(--foco);
		outline-offset: 1px;
	}

	.pie {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.8rem;
		flex-wrap: wrap;
	}

	.pie small,
	.nota {
		color: var(--texto-suave);
		font-size: 0.68rem;
	}

	.datos-google {
		display: grid;
		gap: 0.5rem;
		border: 1px solid var(--primario-borde);
		border-radius: 0.7rem;
		background: var(--primario-tenue);
		padding: 0.9rem 1rem;
	}

	.datos-cab {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.8rem;
		flex-wrap: wrap;
	}

	.datos-cab h3 {
		margin: 0.15rem 0 0;
		color: var(--texto);
		font-size: 0.9rem;
	}

	.datos-google .explica a {
		color: var(--primario-texto);
		font-weight: 700;
	}

	.uri {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.5rem;
		padding: 0.5rem 0.6rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.5rem;
		background: var(--superficie);
	}

	.uri > span,
	.uri > span.etiqueta {
		min-width: 13rem;
		max-width: 16rem;
		color: var(--texto-suave);
		font-size: 0.66rem;
		font-weight: 800;
		line-height: 1.3;
		text-transform: uppercase;
	}

	.uri code {
		flex: 1 1 18rem;
		min-width: 0;
		color: var(--texto);
		font-size: 0.68rem;
		overflow-wrap: anywhere;
	}

	.btn-copiar {
		border: 1px solid var(--primario-borde);
		border-radius: 0.5rem;
		background: var(--primario-tenue);
		color: var(--primario-texto);
		padding: 0.35rem 0.7rem;
		font: inherit;
		font-size: 0.68rem;
		font-weight: 800;
		cursor: pointer;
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
