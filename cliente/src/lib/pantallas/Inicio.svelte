<script lang="ts">
	import { onMount } from 'svelte';
	import { Boton } from '#lib/componentes/index.ts';
	import { iconos } from '#lib/componentes/iconos.ts';
	import {
		obtenerEstadoInicio,
		obtenerSaludSistema,
		verificarEstadoInicio,
		type EstadoInicio,
		type ItemEstadoInicio,
		type SaludSistema
	} from '#lib/servicios-datos-api/index.ts';
	import type { Usuario } from '#lib/servicios/sesion.ts';

	/**
	 * Capa: Pantallas — Inicio (pantalla principal tras el login).
	 *
	 * Tarjeta de bienvenida con fondo navy tecnológico, widget de salud real
	 * (`/api/salud`) y panel de puesta en marcha: los ADMIN ven cards con lo
	 * que falta configurar o reconectar; los demás usuarios solo un aviso
	 * escueto para que lo deriven a un administrador. La primera vez que un
	 * usuario entra en el día se ejecuta una verificación real y liviana.
	 */
	interface Props {
		usuario: Usuario | null;
		admin?: boolean;
	}

	let { usuario, admin = false }: Props = $props();

	// Nombre de pila para el saludo.
	let nombre = $derived(() => {
		const n = (usuario?.name ?? '').trim();
		if (n) return n.split(/\s+/)[0];
		const correo = (usuario?.email ?? '').trim();
		return correo ? correo.split('@')[0] : 'usuario';
	});

	const ICONOS_POR_ITEM: Record<string, string> = {
		google: 'escudo',
		drive: 'capas',
		correo: 'correo',
		facturacion: 'factura',
		zureo: 'rayo',
		gmail: 'arroba',
		whatsapp: 'telefono'
	};

	const PESO_ESTADO: Record<ItemEstadoInicio['estado'], number> = {
		error: 0,
		pendiente: 1,
		ok: 2,
		opcional: 3
	};

	// --- Widget de salud del sistema ---
	let salud = $state<SaludSistema | null>(null);
	let saludError = $state(false);
	let saludCargando = $state(true);

	// --- Panel de estado de configuración ---
	let estado = $state<EstadoInicio | null>(null);
	let estadoCargando = $state(true);
	let estadoError = $state<string | null>(null);
	let verificando = $state(false);
	let verificacionError = $state<string | null>(null);
	let mostrarTodo = $state(false);

	let itemsAdmin = $derived(
		estado && estado.esAdmin
			? [...estado.items].sort((a, b) => PESO_ESTADO[a.estado] - PESO_ESTADO[b.estado])
			: []
	);
	let itemsPendientes = $derived(
		itemsAdmin.filter((item) => item.estado === 'error' || item.estado === 'pendiente')
	);
	let itemsListos = $derived(
		itemsAdmin.filter((item) => item.estado === 'ok' || item.estado === 'opcional')
	);
	let itemsVisibles = $derived(mostrarTodo ? itemsAdmin : itemsPendientes);
	let resumen = $derived(estado && estado.esAdmin ? estado.resumen : null);
	let widgetConError = $derived(saludError || (salud !== null && !salud.ok));

	async function cargarSalud() {
		saludCargando = true;
		saludError = false;
		try {
			salud = await obtenerSaludSistema();
		} catch {
			salud = null;
			saludError = true;
		} finally {
			saludCargando = false;
		}
	}

	async function cargarEstado() {
		estadoCargando = true;
		estadoError = null;
		try {
			estado = await obtenerEstadoInicio();
		} catch (error) {
			estado = null;
			estadoError = (error as Error).message;
		} finally {
			estadoCargando = false;
		}
	}

	/** Clave por usuario y día local: el chequeo automático corre una vez al día. */
	function claveVerificacionHoy(): string {
		const hoy = new Date();
		const fecha = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(
			hoy.getDate()
		).padStart(2, '0')}`;
		const identidad = usuario?.id ?? usuario?.email ?? 'usuario';
		return `crm:inicio:verificado:${identidad}:${fecha}`;
	}

	function yaVerificoHoy(): boolean {
		try {
			return window.localStorage.getItem(claveVerificacionHoy()) === '1';
		} catch {
			return false;
		}
	}

	function marcarVerificadoHoy(): void {
		try {
			window.localStorage.setItem(claveVerificacionHoy(), '1');
		} catch {
			// Sin almacenamiento local el chequeo se repite en la próxima carga.
		}
	}

	async function verificarAhora() {
		if (verificando) return;
		verificando = true;
		verificacionError = null;
		if (!estado) estadoCargando = true;
		try {
			estado = await verificarEstadoInicio();
			estadoError = null;
			marcarVerificadoHoy();
		} catch (error) {
			verificacionError = (error as Error).message;
			if (!estado) {
				// Si la verificación falla, mostrar al menos el último estado guardado.
				try {
					estado = await obtenerEstadoInicio();
					estadoError = null;
				} catch (errorLectura) {
					estadoError = (errorLectura as Error).message;
				}
			}
		} finally {
			verificando = false;
			estadoCargando = false;
		}
	}

	function reintentarCarga() {
		if (!yaVerificoHoy()) void verificarAhora();
		else void cargarEstado();
	}

	onMount(() => {
		void cargarSalud();
		if (!yaVerificoHoy()) void verificarAhora();
		else void cargarEstado();
	});

	function etiquetaEstado(item: ItemEstadoInicio): string {
		if (item.estado === 'error') return 'Error';
		if (item.estado === 'pendiente') return 'Pendiente';
		if (item.estado === 'opcional') return 'Opcional';
		return 'Listo';
	}
</script>

<section class="tarjeta">
	<div class="contenido">
		<p class="cejilla">Tu centro de facturación</p>

		<h1>Bienvenido de nuevo,<br />{nombre()}.</h1>

		<p class="descripcion">
			Todo está listo para que emitas, organices y supervises tus comprobantes desde un único
			espacio.
		</p>

		<div class="acciones">
			<Boton onclick={() => {}}>
				<span class="btn-con-flecha">
					Crear nueva factura
					<span class="flecha">{@html iconos.flecha}</span>
				</span>
			</Boton>
			<button type="button" class="btn-secundario">Ver guía rápida</button>
		</div>
	</div>

	<!-- Widget de estado -->
	<aside class="widget" class:widget-con-error={widgetConError}>
		<header class="widget-cab">
			<span class="widget-titulo">Sistema operativo</span>
			<span class="estado" class:estado-error={widgetConError} class:estado-espera={saludCargando}>
				<span class="punto"></span>
				{saludCargando ? 'Verificando' : widgetConError ? 'Con fallas' : 'Activo'}
			</span>
		</header>

		<div class="orbita" aria-hidden="true">
			<span class="anillo"></span>
			<span class="nodo"></span>
		</div>

		<p class="widget-nota">
			{#if saludCargando}
				Verificando la API y la base de datos…
			{:else if saludError}
				No se pudo consultar la salud del sistema. Recargá la página para reintentar.
			{:else if salud?.ok}
				API y base de datos operativas{salud.baseDatos.version
					? ` (PostgreSQL ${salud.baseDatos.version})`
					: ''}.
			{:else}
				{salud?.mensaje ?? 'El sistema no responde correctamente.'}
			{/if}
		</p>
	</aside>
</section>

{#if estadoCargando}
	<section class="estado-panel estado-cargando" aria-live="polite">
		<p>
			{verificando
				? admin
					? 'Verificando credenciales y autorizaciones…'
					: 'Verificando el estado del sistema…'
				: 'Revisando la configuración del sistema…'}
		</p>
	</section>
{:else if estadoError}
	<section class="estado-panel estado-error-carga">
		<p>No se pudo consultar el estado de configuración.</p>
		<button type="button" class="btn-reintentar" onclick={reintentarCarga}>Reintentar</button>
	</section>
{:else if estado && estado.esAdmin}
	<section class="estado-panel" aria-labelledby="titulo-puesta-en-marcha">
		<header class="estado-cab">
			<div>
				<p class="cejilla-clara">Puesta en marcha</p>
				<h2 id="titulo-puesta-en-marcha">Configuración del sistema</h2>
				<p class="estado-bajada">Lo que falta configurar o reconectar para que todo funcione.</p>
			</div>
			<div class="estado-resumen">
				<div class="estado-resumen-top">
					{#if itemsPendientes.length === 0}
						<span class="chip-estado chip-ok">{@html iconos.checkCirculo} Todo listo</span>
					{:else}
						<span class="chip-estado chip-pendiente">
							{itemsPendientes.length}
							{itemsPendientes.length === 1 ? 'punto por resolver' : 'puntos por resolver'}
						</span>
					{/if}
					<button
						type="button"
						class="btn-verificar"
						onclick={() => void verificarAhora()}
						disabled={verificando}
					>
						<span class="btn-verificar-icono" class:girando={verificando}>
							{@html iconos.recargar}
						</span>
						{verificando ? 'Verificando…' : 'Verificar ahora'}
					</button>
				</div>
				<small>{resumen?.listos ?? 0} de {resumen?.total ?? 0} puntos listos</small>
			</div>
		</header>

		{#if verificacionError}
			<div class="aviso-verificacion" role="alert">
				No se pudo completar la verificación: {verificacionError}
			</div>
		{/if}

		{#if itemsVisibles.length === 0}
			<div class="todo-listo">
				<span class="todo-listo-icono">{@html iconos.checkCirculo}</span>
				<div>
					<strong>Todo listo</strong>
					<p>La configuración está completa. No hay nada pendiente ni para reconectar.</p>
				</div>
			</div>
		{:else}
			<div class="cards">
				{#each itemsVisibles as item (item.id)}
					<article class="card card-{item.estado}">
						<div class="card-top">
							<span class="card-icono">{@html iconos[ICONOS_POR_ITEM[item.id] ?? 'config']}</span>
							<span class="chip-estado chip-{item.estado}">{etiquetaEstado(item)}</span>
						</div>
						<h3>{item.titulo}</h3>
						<p class="card-motivo">{item.motivo}</p>
						{#if item.detalle}
							<p class="card-detalle" title={item.detalle}>{item.detalle}</p>
						{/if}
						{#if item.accion}
							<a class="card-accion" href={item.accion.href}>
								<span>{item.accion.etiqueta}</span>
								<span class="card-accion-flecha">{@html iconos.flecha}</span>
							</a>
						{/if}
					</article>
				{/each}
			</div>
		{/if}

		{#if itemsListos.length > 0}
			<button type="button" class="btn-ver-todo" onclick={() => (mostrarTodo = !mostrarTodo)}>
				{mostrarTodo
					? 'Ver solo lo pendiente'
					: `Ver todo el estado (${itemsListos.length} ${itemsListos.length === 1 ? 'listo u opcional' : 'listos u opcionales'})`}
			</button>
		{/if}
	</section>
{:else if estado && !estado.esAdmin && estado.aviso.mensaje}
	<section class="aviso-admin" role="status">
		<span class="aviso-icono">{@html iconos.alerta}</span>
		<div>
			<strong>Configuración pendiente</strong>
			<p>{estado.aviso.mensaje}</p>
		</div>
	</section>
{/if}

<style>
	.tarjeta {
		position: relative;
		display: grid;
		grid-template-columns: 1.15fr 0.85fr;
		gap: 2rem;
		align-items: center;
		padding: clamp(1.75rem, 4vw, 3rem);
		border-radius: var(--radio-lg, 1.25rem);
		/* Fondo navy tecnológico (réplica), sin asset externo. */
		background:
			radial-gradient(110% 90% at 80% 20%, rgba(34, 211, 238, 0.14), transparent 55%),
			radial-gradient(80% 70% at 8% 95%, rgba(99, 102, 241, 0.2), transparent 60%),
			linear-gradient(150deg, var(--navy-900, #050b1f), var(--navy-700, #101d4a));
		color: var(--texto-inverso);
		overflow: hidden;
		box-shadow: 0 24px 55px rgba(5, 11, 31, 0.35);
	}

	.tarjeta::before {
		content: '';
		position: absolute;
		inset: 0;
		background-image: radial-gradient(rgba(148, 163, 184, 0.12) 1px, transparent 1px);
		background-size: 28px 28px;
		opacity: 0.55;
		pointer-events: none;
	}

	.tarjeta > * {
		position: relative;
		z-index: 1;
	}

	.contenido {
		min-width: 0;
	}

	.cejilla {
		margin: 0 0 1rem;
		font-size: 0.78rem;
		font-weight: 700;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--cyan-400, #22d3ee);
	}

	h1 {
		margin: 0 0 1.1rem;
		font-size: clamp(2rem, 4.5vw, 3.1rem);
		line-height: 1.08;
		letter-spacing: -0.025em;
	}

	.descripcion {
		margin: 0 0 1.9rem;
		max-width: 30rem;
		color: rgba(226, 232, 240, 0.82);
		font-size: clamp(0.95rem, 1.6vw, 1.05rem);
		line-height: 1.6;
	}

	.acciones {
		display: flex;
		flex-wrap: wrap;
		gap: 0.85rem;
	}

	.btn-con-flecha {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
	}

	.flecha {
		display: grid;
		place-items: center;
		font-size: 1.05rem;
	}

	/* Botón primario: fondo claro, texto índigo (como en la maqueta). */
	.acciones :global(button[type='submit']),
	.acciones :global(button:not(.btn-secundario)) {
		background: var(--superficie);
		color: var(--indigo-700, var(--primario-texto));
		font-weight: 600;
	}

	.btn-secundario {
		padding: 0.65rem 1.25rem;
		border: 1px solid rgba(255, 255, 255, 0.28);
		border-radius: 0.5rem;
		background: rgba(255, 255, 255, 0.06);
		color: var(--texto-inverso);
		font: inherit;
		font-weight: 500;
		cursor: pointer;
		transition: background 150ms ease;
	}

	.btn-secundario:hover {
		background: rgba(255, 255, 255, 0.14);
	}

	/* Widget de estado */
	.widget {
		padding: 1.15rem;
		border-radius: 1rem;
		background: rgba(255, 255, 255, 0.07);
		border: 1px solid rgba(255, 255, 255, 0.14);
		backdrop-filter: blur(8px);
	}

	.widget-cab {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin-bottom: 0.9rem;
	}

	.widget-titulo {
		font-size: 0.9rem;
		font-weight: 600;
		color: rgba(226, 232, 240, 0.9);
	}

	.estado {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--verde-500, #22c55e);
	}

	.punto {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: var(--verde-500, var(--exito));
		box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.28);
	}

	.estado.estado-espera {
		color: rgba(203, 213, 225, 0.82);
	}

	.estado.estado-espera .punto {
		background: #94a3b8;
		box-shadow: 0 0 0 3px rgba(148, 163, 184, 0.25);
	}

	.estado.estado-error {
		color: #fca5a5;
	}

	.estado.estado-error .punto {
		background: #ef4444;
		box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.3);
	}

	/* Órbita: elipse con un nodo luminoso al centro (réplica del widget). */
	.orbita {
		position: relative;
		display: grid;
		place-items: center;
		height: clamp(7rem, 16vw, 10rem);
		border-radius: 0.7rem;
		background:
			radial-gradient(circle at 50% 50%, rgba(34, 211, 238, 0.1), transparent 70%),
			linear-gradient(160deg, rgba(6, 14, 38, 0.7), rgba(10, 20, 53, 0.5));
		overflow: hidden;
	}

	.anillo {
		position: absolute;
		width: 78%;
		height: 52%;
		border: 1.5px solid rgba(34, 211, 238, 0.55);
		border-radius: 50%;
		transform: rotate(-18deg);
	}

	.nodo {
		width: 1rem;
		height: 1rem;
		border-radius: 50%;
		background: var(--cyan-400, #22d3ee);
		box-shadow:
			0 0 12px 3px rgba(34, 211, 238, 0.75),
			0 0 26px 8px rgba(34, 211, 238, 0.35);
	}

	.widget-con-error .anillo {
		border-color: rgba(248, 113, 113, 0.6);
	}

	.widget-con-error .nodo {
		background: #f87171;
		box-shadow:
			0 0 12px 3px rgba(248, 113, 113, 0.75),
			0 0 26px 8px rgba(248, 113, 113, 0.35);
	}

	.widget-nota {
		margin: 0.9rem 0 0;
		font-size: 0.82rem;
		line-height: 1.5;
		color: rgba(203, 213, 225, 0.78);
	}

	/* --- Panel de estado de configuración --- */
	.estado-panel {
		margin-top: 1.25rem;
		padding: 1.35rem;
		border: 1px solid var(--borde);
		border-radius: var(--radio-lg, 1.25rem);
		background: var(--superficie);
		box-shadow: var(--sombra-panel);
	}

	.estado-cargando,
	.estado-error-carga {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		color: var(--texto-suave);
		font-size: 0.88rem;
	}

	.estado-cargando p,
	.estado-error-carga p {
		margin: 0;
	}

	.estado-cab {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 1.1rem;
	}

	.cejilla-clara {
		margin: 0 0 0.35rem;
		font-size: 0.68rem;
		font-weight: 700;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--primario-texto);
	}

	.estado-cab h2 {
		margin: 0;
		font-size: 1.15rem;
		color: var(--texto);
	}

	.estado-bajada {
		margin: 0.3rem 0 0;
		font-size: 0.86rem;
		color: var(--texto-suave);
	}

	.estado-resumen {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.35rem;
	}

	.estado-resumen-top {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.estado-resumen small {
		color: var(--texto-suave);
		font-size: 0.75rem;
	}

	.btn-verificar {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.32rem 0.65rem;
		border: 1px solid var(--primario-borde);
		border-radius: 999px;
		background: var(--superficie-alta);
		color: var(--primario-texto);
		font: inherit;
		font-size: 0.72rem;
		font-weight: 700;
		cursor: pointer;
	}

	.btn-verificar:hover:not(:disabled) {
		background: var(--superficie-hover);
	}

	.btn-verificar:disabled {
		opacity: 0.65;
		cursor: default;
	}

	.btn-verificar-icono {
		display: grid;
		place-items: center;
		font-size: 0.85rem;
	}

	.btn-verificar-icono.girando {
		animation: girar 900ms linear infinite;
	}

	@keyframes girar {
		to {
			transform: rotate(360deg);
		}
	}

	.aviso-verificacion {
		margin-bottom: 0.9rem;
		padding: 0.6rem 0.8rem;
		border: 1px solid var(--alerta-borde);
		border-radius: 0.65rem;
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
		font-size: 0.78rem;
		font-weight: 600;
	}

	.chip-estado {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.2rem 0.55rem;
		border: 1px solid transparent;
		border-radius: 999px;
		font-size: 0.68rem;
		font-weight: 700;
		line-height: 1.4;
	}

	.chip-estado :global(svg) {
		font-size: 0.85rem;
	}

	.chip-error {
		background: var(--peligro-tenue);
		border-color: var(--peligro-borde);
		color: var(--peligro-texto);
	}

	.chip-pendiente {
		background: var(--alerta-tenue);
		border-color: var(--alerta-borde);
		color: var(--alerta-texto);
	}

	.chip-ok {
		background: var(--exito-tenue);
		border-color: var(--exito-borde);
		color: var(--exito-texto);
	}

	.chip-opcional {
		background: var(--superficie-suave);
		border-color: var(--borde);
		color: var(--texto-suave);
	}

	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(16.5rem, 1fr));
		gap: 0.9rem;
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		min-width: 0;
		padding: 1rem;
		border: 1px solid var(--borde);
		border-left: 4px solid var(--borde-fuerte);
		border-radius: 0.9rem;
		background: var(--superficie-alta);
	}

	.card-error {
		border-left-color: var(--peligro);
	}

	.card-pendiente {
		border-left-color: var(--alerta);
	}

	.card-ok {
		border-left-color: var(--exito);
	}

	.card-opcional {
		border-left-color: var(--texto-tenue);
	}

	.card-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.card-icono {
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border-radius: 0.6rem;
		background: var(--superficie);
		border: 1px solid var(--borde);
		color: var(--primario-texto);
		font-size: 1rem;
	}

	.card-error .card-icono {
		color: var(--peligro-texto);
		border-color: var(--peligro-borde);
		background: var(--peligro-tenue);
	}

	.card-pendiente .card-icono {
		color: var(--alerta-texto);
		border-color: var(--alerta-borde);
		background: var(--alerta-tenue);
	}

	.card h3 {
		margin: 0.15rem 0 0;
		font-size: 0.95rem;
		font-weight: 700;
		color: var(--texto);
	}

	.card-motivo {
		margin: 0;
		font-size: 0.82rem;
		line-height: 1.45;
		color: var(--texto-suave);
	}

	.card-detalle {
		margin: 0;
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
		padding: 0.5rem 0.6rem;
		border-radius: 0.5rem;
		background: var(--superficie-suave);
		color: var(--texto-suave);
		font-size: 0.73rem;
		line-height: 1.45;
		overflow-wrap: anywhere;
	}

	.card-accion {
		margin-top: auto;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.4rem;
		padding: 0.5rem 0.7rem;
		border-radius: 0.6rem;
		background: var(--accion-gradiente);
		color: var(--texto-inverso);
		font-size: 0.78rem;
		font-weight: 700;
		text-decoration: none;
		transition: filter 150ms ease;
	}

	.card-accion:hover {
		filter: brightness(1.06);
	}

	.card-ok .card-accion,
	.card-opcional .card-accion {
		background: var(--superficie);
		border: 1px solid var(--primario-borde);
		color: var(--primario-texto);
	}

	.card-accion-flecha {
		display: grid;
		place-items: center;
		font-size: 0.9rem;
	}

	.todo-listo {
		display: flex;
		align-items: center;
		gap: 0.85rem;
		padding: 1rem;
		border: 1px solid var(--exito-borde);
		border-radius: 0.9rem;
		background: var(--exito-tenue);
		color: var(--exito-texto);
	}

	.todo-listo-icono {
		display: grid;
		place-items: center;
		flex: 0 0 auto;
		font-size: 1.4rem;
	}

	.todo-listo strong {
		display: block;
		font-size: 0.92rem;
	}

	.todo-listo p {
		margin: 0.15rem 0 0;
		font-size: 0.8rem;
		opacity: 0.9;
	}

	.btn-ver-todo,
	.btn-reintentar {
		margin-top: 1rem;
		padding: 0.45rem 0.8rem;
		border: 1px solid var(--borde);
		border-radius: 0.55rem;
		background: var(--superficie-alta);
		color: var(--primario-texto);
		font: inherit;
		font-size: 0.78rem;
		font-weight: 600;
		cursor: pointer;
	}

	.btn-reintentar {
		margin-top: 0;
	}

	.btn-ver-todo:hover,
	.btn-reintentar:hover {
		background: var(--superficie-hover);
	}

	.aviso-admin {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		margin-top: 1.25rem;
		padding: 0.9rem 1.1rem;
		border: 1px solid var(--alerta-borde);
		border-radius: var(--radio-lg, 1.25rem);
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
	}

	.aviso-icono {
		display: grid;
		place-items: center;
		flex: 0 0 auto;
		font-size: 1.15rem;
	}

	.aviso-admin strong {
		display: block;
		font-size: 0.86rem;
	}

	.aviso-admin p {
		margin: 0.15rem 0 0;
		font-size: 0.8rem;
		line-height: 1.45;
	}

	@media (max-width: 60rem) {
		.tarjeta {
			grid-template-columns: 1fr;
		}

		.widget {
			order: -1;
		}

		.estado-resumen {
			align-items: flex-start;
		}

		.estado-resumen-top {
			justify-content: flex-start;
		}
	}
</style>
