<script lang="ts">
	import { onMount } from 'svelte';
	import { iconos } from '#lib/componentes/iconos.ts';
	import ModalPanel from '#lib/componentes/ModalPanel.svelte';
	import ModalServicio from '#lib/componentes/ModalServicio.svelte';
	import {
		actualizarServicio,
		importarServiciosDesdeArchivo,
		listarCatalogos,
		listarServicios,
		type Catalogos,
		type ResumenImportacionServicios,
		type ServicioListado
	} from '#lib/servicios-datos-api/index.ts';
	import {
		descargarPlantillaServicios,
		type ParametrosPlantillaServicios
	} from '#lib/servicios/importacion.ts';

	/**
	 * Pantalla: Servicios.
	 *
	 * Tabla con los servicios (contactos facturables), switch de
	 * habilitado/deshabilitado, edición por modal e importación desde su propio
	 * Excel. La importación no duplica y no auto-crea catálogos.
	 */

	let busqueda = $state('');
	let servicios = $state<ServicioListado[]>([]);
	let catalogos = $state<Catalogos | null>(null);
	let cargando = $state(true);
	let importando = $state(false);
	let guardando = $state(false);
	let error = $state<string | null>(null);
	let resumen = $state<ResumenImportacionServicios | null>(null);
	let inputArchivo: HTMLInputElement | undefined = $state();
	let modalImportacion = $state(false);
	let limiteFilas = $state(100);

	let editando = $state<ServicioListado | null>(null);

	onMount(() => {
		void cargar();
	});

	/**
	 * Recarga los datos. En modo silencioso mantiene la tabla montada para no
	 * colapsar la página ni perder la posición del scroll (por ejemplo al
	 * alternar el switch de un servicio).
	 */
	async function cargar(silenciosa = false) {
		if (!silenciosa) cargando = true;
		error = null;
		try {
			const [datos, catalogosApi] = await Promise.all([listarServicios(), listarCatalogos()]);
			servicios = datos;
			catalogos = catalogosApi;
		} catch (e) {
			error = (e as Error).message;
		} finally {
			if (!silenciosa) cargando = false;
		}
	}

	let visibles = $derived(
		servicios.filter((servicio) => {
			const texto = `${servicio.contactoFacturacion} ${servicio.nombreFantasia ?? ''} ${servicio.numeracion ?? ''} ${servicio.grupoNombre} ${servicio.tipoGestion} ${servicio.tipoCliente} ${servicio.modalidadCobranza} ${servicio.tipoGestionFacturacion}`.toLowerCase();
			return texto.includes(busqueda.trim().toLowerCase());
		})
	);
	let serviciosMostrados = $derived(visibles.slice(0, limiteFilas));

	async function importar(evento: Event) {
		const entrada = evento.currentTarget as HTMLInputElement;
		const archivo = entrada.files?.[0];
		if (!archivo) return;

		importando = true;
		error = null;
		resumen = null;
		try {
			resumen = await importarServiciosDesdeArchivo(archivo);
			await cargar();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			importando = false;
			entrada.value = '';
		}
	}

	function abrirImportacion() {
		modalImportacion = true;
	}

	function cerrarImportacion() {
		modalImportacion = false;
	}

	/** Cierra el modal y delega en el selector de archivo del sistema. */
	function elegirArchivo() {
		modalImportacion = false;
		inputArchivo?.click();
	}

	function parametrosPlantilla(): ParametrosPlantillaServicios | null {
		if (!catalogos) return null;
		const activos = (lista: { nombre: string; activo?: boolean }[]) =>
			lista.filter((item) => item.activo !== false).map((item) => item.nombre);
		return {
			grupo: activos(catalogos.grupos),
			tipoGestion: activos(catalogos.tiposGestion),
			tipoCliente: activos(catalogos.tiposCliente),
			modalidadCobranza: activos(catalogos.modalidadesCobranza),
			gestionFacturacion: activos(catalogos.tiposGestionFacturacion)
		};
	}

	function descargarModelo() {
		const parametros = parametrosPlantilla();
		if (!parametros) {
			error = 'Los catálogos todavía se están cargando. Intentá de nuevo en un momento.';
			return;
		}
		error = null;
		descargarPlantillaServicios(parametros);
	}

	async function alternarHabilitado(servicio: ServicioListado, habilitado: boolean) {
		guardando = true;
		error = null;
		try {
			await actualizarServicio(servicio.id, { habilitado });
			await cargar(true);
		} catch (e) {
			error = (e as Error).message;
		} finally {
			guardando = false;
		}
	}

	async function alternarEnvioFactura(servicio: ServicioListado, enviar: boolean) {
		guardando = true;
		error = null;
		try {
			await actualizarServicio(servicio.id, {
				envioFactura: enviar ? 'SIEMPRE' : 'NUNCA'
			});
			await cargar(true);
		} catch (e) {
			error = (e as Error).message;
		} finally {
			guardando = false;
		}
	}
</script>

<svelte:head>
	<title>CRM — Servicios</title>
</svelte:head>

<section class="pantalla">
	<div class="barra-herramientas">
		<label class="buscador">
			<span>{@html iconos.buscar}</span>
			<input bind:value={busqueda} oninput={() => (limiteFilas = 100)} placeholder="Buscar contacto, RUT/CI o grupo..." aria-label="Buscar servicios" />
		</label>
		<div class="controles">
			<span class="leyenda"><i class="punto punto-activo"></i>Habilitado</span>
			<span class="leyenda"><i class="punto punto-inactivo"></i>Deshabilitado</span>
			<button type="button" class="btn-importar" disabled={importando} onclick={abrirImportacion}>
				{importando ? 'Importando…' : 'Importar Excel'}
			</button>
			<input
				bind:this={inputArchivo}
				type="file"
				accept=".xlsx,.xls"
				class="oculto"
				onchange={importar}
				aria-label="Seleccionar planilla de servicios"
			/>
		</div>
	</div>

	{#if error}
		<p class="mensaje error-mensaje" role="alert">{error}</p>
	{/if}
	{#if resumen}
		<p class="mensaje ok-mensaje" role="status">
			Importación completada: {resumen.creados} {resumen.creados === 1 ? 'servicio creado' : 'servicios creados'} de {resumen.filas} filas.
			{#if resumen.emails > 0}
				· {resumen.emails} {resumen.emails === 1 ? 'mail' : 'mails'}
				({resumen.emailsCobranza} cobranza · {resumen.emailsFacturacion} facturación · {resumen.emailsCompartidos} ambos)
			{/if}
			{#if resumen.duplicados.length > 0}
				· {resumen.duplicados.length} {resumen.duplicados.length === 1 ? 'duplicado omitido' : 'duplicados omitidos'}
			{/if}
		</p>
	{/if}

	{#if cargando}
		<div class="estado-vacio"><p>Cargando servicios…</p></div>
	{:else if visibles.length === 0}
		<div class="estado-vacio">
			<span class="estado-icono">{@html iconos.clientes}</span>
			<h1>{servicios.length === 0 ? 'Sin servicios' : 'Sin resultados'}</h1>
			<p>
				{servicios.length === 0
					? 'Importá el archivo de servicios para dar de alta los contactos facturables.'
					: 'Ajustá la búsqueda.'}
			</p>
			{#if servicios.length === 0}
				<button type="button" class="btn-importar" disabled={importando} onclick={abrirImportacion}>
					Importar Excel
				</button>
			{/if}
		</div>
	{:else}
		<div class="tabla" role="table" aria-label="Servicios">
			<div class="cabecera-tabla" role="row">
				<span>Estado</span>
				<span>Contacto</span>
				<span>RUT/CI</span>
				<span>Grupo</span>
				<span>Gestión</span>
				<span>Cliente</span>
				<span>Cobranza</span>
				<span>Facturación</span>
				<span aria-hidden="true"></span>
			</div>

			{#each serviciosMostrados as servicio, indice (servicio.id)}
				<div class="fila" class:par={indice % 2 === 1} role="row">
					<span class="celda">
						<label class="switch" title={servicio.habilitado ? 'Deshabilitar servicio' : 'Habilitar servicio'}>
							<input
								type="checkbox"
								checked={servicio.habilitado}
								disabled={guardando}
								onchange={(evento) => alternarHabilitado(servicio, evento.currentTarget.checked)}
								aria-label={`Habilitado: ${servicio.contactoFacturacion}`}
							/>
							<span class="pista"></span>
						</label>
					</span>

					<span class="celda">
						<strong class="contacto">{servicio.contactoFacturacion}</strong>
						{#if servicio.nombreFantasia}<span class="meta">{servicio.nombreFantasia}</span>{/if}
					</span>

					<span class="celda">
						{#if servicio.numeracion}
							<span class="numeracion">{servicio.numeracion}</span>
							<span class="meta">{servicio.tipoNumeracion}</span>
						{:else}
							<span class="meta">SIN_NUMERACION</span>
						{/if}
					</span>

					<span class="celda">
						{servicio.grupoNombre}
						{#if servicio.grupoCobranza}<span class="meta">Cobranza: {servicio.grupoCobranza}</span>{/if}
					</span>
					<span class="celda">{servicio.tipoGestion}</span>
					<span class="celda">{servicio.tipoCliente}</span>
					<span class="celda">{servicio.modalidadCobranza}</span>
					<span class="celda">
						{servicio.tipoGestionFacturacion}
						{#if servicio.comentarioGestionFacturacion}
							<span class="meta" title={servicio.comentarioGestionFacturacion}>{servicio.comentarioGestionFacturacion}</span>
						{/if}
						<button
							type="button"
							class="chip-envio"
							class:no={servicio.envioFactura === 'NUNCA'}
							disabled={guardando}
							title={servicio.envioFactura === 'NUNCA'
								? 'No recibe comprobantes por mail (los recibe por DGI). Clic para enviar.'
								: 'Recibe comprobantes por mail. Clic para no enviar (DGI directo).'}
							onclick={() =>
								alternarEnvioFactura(servicio, servicio.envioFactura === 'NUNCA')}
						>
							{servicio.envioFactura === 'NUNCA' ? 'No enviar por mail' : 'Enviar por mail'}
						</button>
					</span>

					<span class="celda acciones-fila">
						<button
							type="button"
							class="btn-icono"
							aria-label={`Editar ${servicio.contactoFacturacion}`}
							title="Editar servicio"
							onclick={() => (editando = servicio)}
						>
							{@html iconos.lapiz}
						</button>
					</span>
				</div>
			{/each}
		</div>
		{#if serviciosMostrados.length < visibles.length}
			<div class="paginacion-servicios">
				<span>Mostrando {serviciosMostrados.length} de {visibles.length} servicios</span>
				<button type="button" class="btn-secundario" onclick={() => (limiteFilas += 100)}>Mostrar 100 más</button>
			</div>
		{/if}
	{/if}

	<!-- Modal de edición del servicio -->
	{#if editando}
		<ModalServicio
			servicio={editando}
			onCerrar={() => (editando = null)}
			onGuardado={async () => {
				editando = null;
				await cargar(true);
			}}
		/>
	{/if}

	<!-- Dos caminos: descargar la plantilla con parámetros o importar la planilla. -->
	{#if modalImportacion}
		<ModalPanel
			titulo="Importar servicios"
			subtitulo="Descargá la plantilla con parámetros o subí tu planilla."
			etiqueta="SERVICIOS"
			compacto
			onCerrar={cerrarImportacion}
		>
			<div class="importar-opciones">
				<button type="button" class="importar-opcion" onclick={descargarModelo}>
					<span class="importar-icono">{@html iconos.descargar}</span>
					<span>
						<strong>Descargar plantilla</strong>
						<small>Datos de ejemplo y hoja Parámetros con los catálogos activos.</small>
					</span>
				</button>
				<button
					type="button"
					class="importar-opcion"
					disabled={importando}
					onclick={elegirArchivo}
				>
					<span class="importar-icono">{@html iconos.clientes}</span>
					<span>
						<strong>Importar planilla</strong>
						<small>Se lee la hoja “Servicios a importar”.</small>
					</span>
				</button>
			</div>
			<p class="importar-nota">
				La hoja <strong>Servicios a importar</strong> es la única que se procesa; <strong>Parámetros</strong>
				es de referencia. Borrá las filas de ejemplo antes de importar.
			</p>
		</ModalPanel>
	{/if}
</section>

<style>
	.pantalla { min-width: 0; color: var(--texto); }
	.barra-herramientas { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-bottom: 1.15rem; padding: 1rem 1.15rem; border: 1px solid var(--borde); border-radius: 1rem; background: var(--superficie-panel); }
	.buscador { display: flex; align-items: center; gap: .65rem; width: min(22rem, 100%); padding: .68rem .8rem; border: 1px solid var(--borde); border-radius: .75rem; background: var(--superficie-alta); color: var(--texto); }
	.buscador span { display: grid; width: 1rem; place-items: center; font-size: .8rem; }
	.buscador input { width: 100%; border: 0; outline: 0; background: transparent; color: var(--texto); font: inherit; font-size: .75rem; }
	.controles { display: flex; align-items: center; gap: 1rem; color: var(--texto-suave); font-size: .68rem; white-space: nowrap; }
	.leyenda { display: inline-flex; align-items: center; gap: .35rem; }
	.punto { width: .62rem; height: .62rem; border-radius: 50%; }
	.punto-activo { background: var(--exito); }
	.punto-inactivo { background: var(--borde-fuerte); }
	.btn-importar { border: 0; border-radius: .7rem; padding: .68rem 1rem; background: var(--primario); color: white; font: inherit; font-size: .72rem; font-weight: 700; cursor: pointer; box-shadow: 0 8px 16px rgba(80,72,245,.25); }
	.btn-importar:disabled { opacity: .6; cursor: progress; }
	.importar-opciones { display: grid; gap: .7rem; }
	.importar-opcion { display: flex; align-items: flex-start; gap: .85rem; width: 100%; padding: .9rem 1rem; border: 1px solid var(--borde); border-radius: .8rem; background: var(--superficie-alta); color: var(--texto); font: inherit; text-align: left; cursor: pointer; transition: border-color 150ms ease, background 150ms ease, box-shadow 150ms ease; }
	.importar-opcion:hover { border-color: var(--primario); background: var(--superficie); box-shadow: 0 8px 18px rgba(80,72,245,.12); }
	.importar-opcion:disabled { opacity: .6; cursor: progress; }
	.importar-icono { display: grid; flex: 0 0 auto; width: 2.2rem; height: 2.2rem; place-items: center; border-radius: .6rem; background: var(--primario-tenue); color: var(--primario-texto); font-size: 1.15rem; }
	.importar-opcion strong { display: block; margin-bottom: .15rem; font-size: .82rem; }
	.importar-opcion small { display: block; color: var(--texto-suave); font-size: .7rem; line-height: 1.4; }
	.importar-nota { margin: .95rem 0 0; padding: .7rem .8rem; border-left: 3px solid var(--primario-borde); border-radius: .45rem; background: var(--superficie-alta); color: var(--texto-suave); font-size: .71rem; line-height: 1.5; }
	.importar-nota strong { color: var(--texto); }
	.oculto { display: none; }
	.mensaje { margin: 0 0 1rem; padding: .7rem .9rem; border-radius: .7rem; font-size: .74rem; }
	.error-mensaje { border: 1px solid var(--peligro-borde); background: var(--peligro-tenue); color: var(--peligro-texto); }
	.ok-mensaje { border: 1px solid var(--exito-borde); background: var(--exito-tenue); color: var(--exito-texto); }
	.tabla { overflow: visible; border: 1px solid var(--borde); border-radius: 1rem 1rem 0 0; background: var(--superficie-panel); box-shadow: 0 12px 30px rgba(49, 64, 129, .08); }
	.paginacion-servicios { display: flex; align-items: center; justify-content: space-between; gap: .8rem; padding: .8rem 1rem; border: 1px solid var(--borde); border-top: 0; border-radius: 0 0 1rem 1rem; background: var(--superficie-alta); color: var(--texto-suave); font-size: .72rem; }
	.cabecera-tabla, .fila { display: grid; grid-template-columns: 4.2rem minmax(15rem, 1.4fr) 9.5rem 7rem 7.5rem 7rem 8.5rem 11rem 3.7rem; align-items: center; }
	.cabecera-tabla { min-height: 3.1rem; padding: 0 .8rem; border-radius: 1rem 1rem 0 0; background: var(--tabla-gradiente); color: white; font-size: .62rem; font-weight: 800; text-transform: uppercase; }
	.cabecera-tabla span:not(:first-child) { padding-left: .45rem; }
	.fila { position: relative; min-height: 3rem; padding: 2px .8rem; border-bottom: 1px solid var(--borde-suave); font-size: .72rem; }
	.fila { background: var(--fila-impar-fondo, var(--superficie)); color: var(--fila-impar-texto, var(--texto)); }
	.fila.par { background: var(--fila-par-fondo, var(--superficie-suave)); color: var(--fila-par-texto, var(--texto)); }
	.fila .celda { padding-left: .45rem; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
	.contacto { display: block; font-weight: 700; font-size: .72rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.numeracion { display: block; font-weight: 600; }
	.meta { display: block; color: var(--texto-suave); font-size: .62rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

	.switch { position: relative; display: inline-block; width: 2.3rem; height: 1.25rem; }
	.switch input { opacity: 0; width: 0; height: 0; }
	.pista { position: absolute; inset: 0; border-radius: 999px; background: var(--borde-fuerte); cursor: pointer; transition: background 150ms ease; }
	.pista::before { content: ''; position: absolute; top: .15rem; left: .18rem; width: .95rem; height: .95rem; border-radius: 50%; background: var(--superficie); box-shadow: 0 1px 3px rgba(15, 23, 42, .35); transition: transform 150ms ease; }
	.switch input:checked + .pista { background: var(--exito); }
	.switch input:checked + .pista::before { transform: translateX(1.05rem); }
	.switch input:focus-visible + .pista { outline: 2px solid var(--foco); outline-offset: 2px; }
	.switch input:disabled + .pista { cursor: progress; opacity: .7; }

	.acciones-fila { position: relative; display: flex; justify-content: center; }
	.btn-icono { display: grid; place-items: center; width: 2.15rem; height: 2.15rem; border: 1px solid var(--borde); border-radius: .65rem; background: transparent; color: var(--texto-suave); font-size: .95rem; cursor: pointer; }
	.btn-icono:hover { background: var(--primario-tenue); border-color: var(--borde-fuerte); color: var(--primario-texto); }

	.estado-vacio { display: grid; place-items: center; gap: .35rem; min-height: 20rem; padding: 2rem; border: 1px solid var(--borde); border-radius: 1rem; background: var(--superficie-panel); text-align: center; }
	.estado-icono { color: var(--primario-texto); font-size: 2rem; } .estado-vacio h1 { margin: .5rem 0 0; font-size: 1.4rem; } .estado-vacio p { color: var(--texto-suave); font-size: .85rem; }

	.btn-secundario { border: 1px solid var(--borde); border-radius: .7rem; padding: .62rem 1rem; background: var(--superficie-alta); color: var(--texto-suave); font: inherit; font-size: .72rem; font-weight: 700; cursor: pointer; }

	/* Envío de comprobantes: SIEMPRE (envía) / NUNCA (recibe por DGI). */
	.chip-envio {
		margin-top: .2rem;
		border: 1px solid var(--primario-borde);
		background: var(--primario-tenue);
		color: var(--primario-fuerte);
		border-radius: 999px;
		padding: .08rem .4rem;
		font: inherit;
		font-size: .58rem;
		font-weight: 700;
		cursor: pointer;
		white-space: nowrap;
	}
	.chip-envio.no {
		border-color: var(--alerta-borde);
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
	}
	.chip-envio:disabled { opacity: .55; cursor: not-allowed; }

	@media (max-width: 60rem) { .barra-herramientas { align-items: stretch; flex-direction: column; } .tabla { overflow-x: auto; } .cabecera-tabla, .fila { min-width: 68rem; } }
</style>
