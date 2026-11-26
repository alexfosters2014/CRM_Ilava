<script lang="ts">
	import { onMount } from 'svelte';
	import {
		actualizarIdentidadAdmin,
		listarIdentidadesAdmin,
		sincronizarIdentidades,
		type GmailCuentaVista,
		type IdentidadGmail,
		type UsuarioIdentidadAdmin
	} from '#lib/servicios-datos-api/index.ts';

	interface Props {
		cuentas: GmailCuentaVista[];
	}

	let { cuentas }: Props = $props();

	let identidades = $state<IdentidadGmail[]>([]);
	let usuarios = $state<UsuarioIdentidadAdmin[]>([]);
	let cargando = $state(true);
	let sincronizando = $state<number | null>(null);
	let guardando = $state<number | null>(null);
	let error = $state<string | null>(null);
	let aviso = $state<string | null>(null);

	async function cargar() {
		cargando = true;
		try {
			const datos = await listarIdentidadesAdmin();
			identidades = datos.identidades;
			usuarios = datos.usuarios;
		} catch (e) {
			error = (e as Error).message;
		} finally {
			cargando = false;
		}
	}

	onMount(() => {
		void cargar();
	});

	async function sincronizar(cuenta: GmailCuentaVista) {
		sincronizando = cuenta.id;
		error = null;
		aviso = null;
		try {
			await sincronizarIdentidades(cuenta.id);
			await cargar();
			aviso = `Alias de ${cuenta.email} sincronizados`;
		} catch (e) {
			error = (e as Error).message;
		} finally {
			sincronizando = null;
		}
	}

	async function cambiarActivo(identidad: IdentidadGmail) {
		guardando = identidad.id;
		error = null;
		try {
			await actualizarIdentidadAdmin(identidad.id, { activo: !identidad.activo });
			await cargar();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			guardando = null;
		}
	}

	async function cambiarBuzon(identidad: IdentidadGmail, evento: Event) {
		const buzonId = Number((evento.currentTarget as HTMLSelectElement).value);
		if (!Number.isInteger(buzonId) || buzonId <= 0) return;
		guardando = identidad.id;
		error = null;
		try {
			await actualizarIdentidadAdmin(identidad.id, { buzonId });
			await cargar();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			guardando = null;
		}
	}

	async function cambiarUsuario(
		identidad: IdentidadGmail,
		usuarioId: string,
		incluir: boolean
	) {
		const actuales = new Set(identidad.usuariosIds ?? []);
		if (incluir) actuales.add(usuarioId);
		else actuales.delete(usuarioId);
		guardando = identidad.id;
		error = null;
		try {
			await actualizarIdentidadAdmin(identidad.id, { usuarioIds: [...actuales] });
			await cargar();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			guardando = null;
		}
	}

	function identidadesDe(cuentaId: number): IdentidadGmail[] {
		return identidades.filter((identidad) => identidad.cuentaEnvioId === cuentaId);
	}

	function claseVerificacion(estado: string): string {
		if (estado === 'ACEPTADA') return 'ok';
		if (estado === 'PENDIENTE') return 'pendiente';
		return 'desconocida';
	}
</script>

<section class="panel-identidades">
	<header>
		<div>
			<span class="kicker">GMAIL · IDENTIDADES DE ENVÍO</span>
			<h2>Alias y remitentes</h2>
			<p>
				Cada buzón conectado expone su email principal y los alias que tenga configurados como
				<strong>Enviar como</strong> en Gmail. Asigná a qué usuarios del CRM se les ofrece cada
				identidad. El alias se crea en Google Workspace; el CRM solo lo detecta.
			</p>
		</div>
	</header>

	{#if error}<div class="aviso error">{error}</div>{/if}
	{#if aviso}<div class="aviso ok">{aviso}</div>{/if}

	{#if cargando}
		<p class="estado">Cargando identidades…</p>
	{:else if cuentas.length === 0}
		<p class="estado">Primero conectá una casilla de Gmail.</p>
	{:else}
		<div class="buzones">
			{#each cuentas as cuenta (cuenta.id)}
				<article class="buzon">
					<div class="buzon-cab">
						<div>
							<strong>{cuenta.email}</strong>
							<small>{cuenta.activo ? 'Casilla conectada' : 'Casilla desconectada'}</small>
						</div>
						<button
							type="button"
							class="btn-secundario"
							disabled={sincronizando === cuenta.id || !cuenta.activo}
							onclick={() => sincronizar(cuenta)}
						>
							{sincronizando === cuenta.id ? 'Sincronizando…' : 'Sincronizar alias'}
						</button>
					</div>

					{#if identidadesDe(cuenta.id).length === 0}
						<p class="nota">
							No hay alias detectados. Agregá el alias como <strong>Enviar como</strong> en Gmail y
							tocá “Sincronizar alias”.
						</p>
					{:else}
						<div class="lista-identidades">
							{#each identidadesDe(cuenta.id) as identidad (identidad.id)}
								<div class="identidad" class:inactiva={!identidad.activo}>
									<div class="identidad-cab">
										<div>
											<strong>{identidad.email}</strong>
											<small>
												{identidad.tipo === 'PERSONAL' ? 'Principal' : 'Alias'}
												{#if identidad.nombre} · {identidad.nombre}{/if}
											</small>
										</div>
										<div class="identidad-estado">
											<span class="chip {claseVerificacion(identidad.verificacion)}">
												{identidad.verificacion === 'ACEPTADA'
													? 'Verificada'
													: identidad.verificacion === 'PENDIENTE'
														? 'Pendiente'
														: 'Sin verificar'}
											</span>
											<button
												type="button"
												class="btn-secundario"
												disabled={guardando === identidad.id}
												onclick={() => cambiarActivo(identidad)}
											>
												{guardando === identidad.id
													? 'Guardando…'
													: identidad.activo
														? 'Desactivar'
														: 'Activar'}
											</button>
										</div>
									</div>

									{#if identidad.tipo !== 'PERSONAL'}
										<label class="buzon-dueno">
											Buzón dueño (envía y recibe)
											<select
												value={identidad.cuentaEnvioId}
												disabled={guardando === identidad.id}
												onchange={(evento) => cambiarBuzon(identidad, evento)}
											>
												{#each cuentas as cuenta (cuenta.id)}
													<option value={cuenta.id}>{cuenta.email}</option>
												{/each}
											</select>
										</label>
									{/if}

									<details>
										<summary>
											Usuarios asignados ({identidad.usuariosIds?.length ?? 0})
										</summary>
										<div class="usuarios">
											{#each usuarios as usuario (usuario.id)}
												<label>
													<input
														type="checkbox"
														checked={(identidad.usuariosIds ?? []).includes(usuario.id)}
														disabled={guardando === identidad.id}
														onchange={(evento) =>
															cambiarUsuario(
																identidad,
																usuario.id,
																evento.currentTarget.checked
															)}
													/>
													<span>{usuario.nombre}</span>
													<small>{usuario.email}</small>
												</label>
											{/each}
										</div>
									</details>
								</div>
							{/each}
						</div>
					{/if}
				</article>
			{/each}
		</div>
	{/if}
</section>

<style>
	.panel-identidades {
		display: grid;
		gap: 0.8rem;
		margin-top: 1rem;
		padding: 1rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.8rem;
		background: var(--superficie);
	}

	.panel-identidades h2 {
		margin: 0.15rem 0;
		font-size: 0.95rem;
		color: var(--texto);
	}

	.panel-identidades p {
		margin: 0;
		font-size: 0.74rem;
		line-height: 1.45;
		color: var(--texto-suave);
	}

	.kicker {
		font-size: 0.6rem;
		letter-spacing: 0.12em;
		color: var(--primario-texto);
	}

	.buzones {
		display: grid;
		gap: 0.7rem;
	}

	.buzon {
		display: grid;
		gap: 0.6rem;
		padding: 0.8rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.65rem;
		background: var(--superficie-alta);
	}

	.buzon-cab,
	.identidad-cab {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.7rem;
	}

	.buzon-cab div,
	.identidad-cab div:first-child {
		display: grid;
		gap: 0.1rem;
	}

	.buzon-cab strong,
	.identidad-cab strong {
		font-size: 0.78rem;
		color: var(--texto);
	}

	small {
		font-size: 0.65rem;
		color: var(--texto-suave);
	}

	.lista-identidades {
		display: grid;
		gap: 0.45rem;
	}

	.identidad {
		display: grid;
		gap: 0.35rem;
		padding: 0.55rem 0.65rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.5rem;
		background: var(--superficie);
	}

	.identidad.inactiva {
		opacity: 0.62;
	}

	.identidad-estado {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}

	.chip {
		border: 1px solid var(--borde-suave);
		border-radius: 999px;
		padding: 0.12rem 0.5rem;
		font-size: 0.6rem;
		white-space: nowrap;
		color: var(--texto-suave);
	}

	.chip.ok {
		border-color: var(--primario-borde);
		color: var(--primario-texto);
	}

	.chip.pendiente {
		border-color: #a16207;
		color: #facc15;
	}

	.chip.desconocida {
		color: var(--texto-tenue);
	}

	.buzon-dueno {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.68rem;
		color: var(--texto-suave);
	}

	.buzon-dueno select {
		flex: 1;
		min-width: 10rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.4rem;
		background: var(--superficie-alta);
		color: var(--texto);
		padding: 0.3rem 0.4rem;
		font-size: 0.68rem;
	}

	details {
		border-top: 1px solid var(--borde-suave);
		padding-top: 0.35rem;
	}

	summary {
		cursor: pointer;
		font-size: 0.68rem;
		color: var(--texto-suave);
	}

	.usuarios {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: 0.25rem 0.8rem;
		margin-top: 0.4rem;
	}

	.usuarios label {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		font-size: 0.68rem;
		color: var(--texto);
	}

	.usuarios small {
		margin-left: auto;
	}

	.btn-secundario {
		border: 1px solid var(--borde-suave);
		border-radius: 0.45rem;
		background: var(--superficie);
		color: var(--texto-suave);
		padding: 0.3rem 0.6rem;
		font-size: 0.66rem;
		cursor: pointer;
	}

	.btn-secundario:disabled {
		opacity: 0.55;
		cursor: wait;
	}

	.nota,
	.estado {
		padding: 0.6rem;
		border: 1px dashed var(--borde-suave);
		border-radius: 0.5rem;
	}

	.aviso {
		padding: 0.5rem 0.7rem;
		border-radius: 0.5rem;
		font-size: 0.7rem;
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
