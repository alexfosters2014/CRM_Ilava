<script lang="ts">
	import { onMount } from 'svelte';
	import { iconos } from '#lib/componentes/iconos.ts';
	import { formatearFecha } from '#lib/servicios/fechas.ts';
	import { formatearNumero } from '#lib/servicios/numeros.ts';
	import {
		listarHistorialFacturacion,
		type FacturaHistorial
	} from '#lib/servicios-datos-api/index.ts';

	/**
	 * Pantalla: Historial de facturación.
	 *
	 * Tabla de solo lectura con las facturas emitidas del último período
	 * facturado (mes/año), ordenadas de forma ascendente por fecha. Muestra
	 * fecha, servicio/cliente, serie, número, monto total sin IVA (neto) y
	 * comentario general.
	 *
	 * Filtros en cascada: la búsqueda libre acota las fechas ofrecidas y el
	 * filtro de fecha acota las filas; ambos se combinan con AND.
	 */

	const MESES = [
		'Enero',
		'Febrero',
		'Marzo',
		'Abril',
		'Mayo',
		'Junio',
		'Julio',
		'Agosto',
		'Septiembre',
		'Octubre',
		'Noviembre',
		'Diciembre'
	];

	function etiquetaPeriodo(periodo: string | null | undefined): string {
		if (!periodo) return '';
		const coincidencia = /^(\d{4})-(\d{2})$/.exec(periodo);
		if (!coincidencia) return periodo;
		const mes = Number(coincidencia[2]);
		if (mes < 1 || mes > 12) return periodo;
		return `${MESES[mes - 1]} ${coincidencia[1]}`;
	}

	function normalizarTexto(valor: string): string {
		return valor
			.normalize('NFD')
			.replace(/\p{Diacritic}/gu, '')
			.toLowerCase();
	}

	function formatearMonto(valor: number, moneda: string): string {
		const simbolo = moneda === 'USD' ? 'US$' : moneda === 'UYU' ? '$' : `${moneda} `;
		return `${simbolo} ${formatearNumero(valor)}`;
	}

	function claveFecha(factura: FacturaHistorial): string {
		return factura.fecha || 'SIN_FECHA';
	}

	let facturas = $state<FacturaHistorial[]>([]);
	let periodos = $state<string[]>([]);
	let periodo = $state<string | null>(null);
	let periodoSeleccionado = $state('');
	let cargando = $state(true);
	let error = $state<string | null>(null);
	let busqueda = $state('');
	let filtroFecha = $state('TODAS');
	let solicitud = 0;

	let ultimoPeriodo = $derived(periodos[0] ?? null);

	onMount(() => {
		void cargar(null);
	});

	async function cargar(periodoPedido: string | null) {
		const id = ++solicitud;
		cargando = true;
		error = null;
		try {
			const datos = await listarHistorialFacturacion(periodoPedido);
			if (id !== solicitud) return;
			facturas = datos.facturas;
			periodos = datos.periodos;
			periodo = datos.periodo;
			periodoSeleccionado = datos.periodo ?? '';
			filtroFecha = 'TODAS';
		} catch (e) {
			if (id !== solicitud) return;
			error = (e as Error).message;
			periodoSeleccionado = periodo ?? '';
		} finally {
			if (id === solicitud) cargando = false;
		}
	}

	function pasaTexto(factura: FacturaHistorial): boolean {
		const consulta = normalizarTexto(busqueda.trim());
		if (!consulta) return true;
		const texto = normalizarTexto(
			`${factura.contactoFacturacion} ${factura.nombreFantasia ?? ''} ${factura.numeracion ?? ''}`
		);
		return texto.includes(consulta);
	}

	let facturasTexto = $derived(facturas.filter((factura) => pasaTexto(factura)));

	/** Fechas ofrecidas en cascada: solo las que tienen filas tras la búsqueda. */
	let opcionesFecha = $derived.by(() => {
		const claves = new Set(facturasTexto.map(claveFecha));
		if (filtroFecha !== 'TODAS') claves.add(filtroFecha);
		return [...claves].sort((a, b) => {
			if (a === 'SIN_FECHA') return 1;
			if (b === 'SIN_FECHA') return -1;
			return a.localeCompare(b);
		});
	});

	let visibles = $derived(
		facturasTexto.filter((factura) => filtroFecha === 'TODAS' || claveFecha(factura) === filtroFecha)
	);

	let totales = $derived.by(() => {
		const porMoneda = new Map<string, number>();
		for (const factura of visibles) {
			const monto = Number(factura.neto);
			const actual = porMoneda.get(factura.moneda) ?? 0;
			porMoneda.set(factura.moneda, actual + (Number.isFinite(monto) ? monto : 0));
		}
		return [...porMoneda.entries()]
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([moneda, total]) => ({ moneda, total }));
	});
</script>

<svelte:head>
	<title>CRM — Historial de facturación</title>
</svelte:head>

<section class="pantalla">
	<header class="encabezado">
		<div class="titulo">
			<span class="icono-titulo">{@html iconos.historial}</span>
			<div>
				<h1>Historial de facturación</h1>
				<p>Facturas emitidas por período, ordenadas por fecha.</p>
			</div>
		</div>
		<div class="periodo-info">
			<div class="ultimo-periodo">
				<span class="etiqueta">Último período facturado</span>
				<strong>{ultimoPeriodo ? etiquetaPeriodo(ultimoPeriodo) : 'Sin facturaciones'}</strong>
			</div>
			{#if periodos.length > 1}
				<label class="selector">
					<span class="etiqueta">Ver período</span>
					<select
						bind:value={periodoSeleccionado}
						disabled={cargando}
						aria-label="Elegir período"
						onchange={() => void cargar(periodoSeleccionado || null)}
					>
						{#each periodos as item (item)}
							<option value={item}>{etiquetaPeriodo(item)}</option>
						{/each}
					</select>
				</label>
			{/if}
		</div>
	</header>

	<div class="barra-herramientas">
		<label class="buscador">
			<span>{@html iconos.buscar}</span>
			<input
				bind:value={busqueda}
				placeholder="Buscar servicio, cliente o RUT/CI..."
				aria-label="Buscar en el historial"
			/>
		</label>
		<div class="controles">
			<label class="selector fecha">
				<span class="etiqueta">Fecha</span>
				<select bind:value={filtroFecha} aria-label="Filtrar por fecha">
					<option value="TODAS">Todas las fechas</option>
					{#each opcionesFecha as clave (clave)}
						<option value={clave}>
							{clave === 'SIN_FECHA' ? 'Sin fecha' : formatearFecha(clave)}
						</option>
					{/each}
				</select>
			</label>
			<span class="resumen">
				{visibles.length}
				{visibles.length === 1 ? 'factura' : 'facturas'}
				{periodo ? ` · ${etiquetaPeriodo(periodo)}` : ''}
			</span>
		</div>
	</div>

	{#if error}
		<p class="mensaje error-mensaje" role="alert">{error}</p>
	{/if}

	{#if cargando}
		<div class="estado-vacio"><p>Cargando historial de facturación…</p></div>
	{:else if error && facturas.length === 0}
		<div class="estado-vacio">
			<span class="estado-icono">{@html iconos.historial}</span>
			<h2>No se pudo cargar el historial</h2>
			<p>Intentá recargar la página en unos segundos.</p>
		</div>
	{:else if facturas.length === 0}
		<div class="estado-vacio">
			<span class="estado-icono">{@html iconos.historial}</span>
			<h2>Sin facturas emitidas</h2>
			<p>Todavía no hay facturas emitidas para mostrar en el historial.</p>
		</div>
	{:else if visibles.length === 0}
		<div class="estado-vacio">
			<span class="estado-icono">{@html iconos.buscar}</span>
			<h2>Sin resultados</h2>
			<p>Ajustá la búsqueda o el filtro de fecha.</p>
		</div>
	{:else}
		<div class="tabla" role="table" aria-label="Historial de facturación">
			<div class="cabecera-tabla" role="row">
				<span role="columnheader">Fecha</span>
				<span role="columnheader">Servicio / Cliente</span>
				<span role="columnheader">Serie</span>
				<span role="columnheader">Número</span>
				<span role="columnheader" class="der">Monto total sin IVA</span>
				<span role="columnheader">Comentario general</span>
			</div>

			{#each visibles as factura, indice (factura.id)}
				<div class="fila" class:par={indice % 2 === 1} role="row">
					<span class="celda fecha" role="cell">
						{factura.fecha ? formatearFecha(factura.fecha) : 'Sin fecha'}
					</span>
					<span class="celda servicio" role="cell">
						<strong class="contacto">{factura.contactoFacturacion}</strong>
						{#if factura.nombreFantasia}<span class="meta">{factura.nombreFantasia}</span>{/if}
						{#if factura.numeracion}<span class="meta">{factura.numeracion}</span>{/if}
					</span>
					<span class="celda" role="cell">{factura.serie ?? '—'}</span>
					<span class="celda" role="cell">{factura.numero ?? '—'}</span>
					<span class="celda monto" role="cell">{formatearMonto(factura.neto, factura.moneda)}</span>
					<span class="celda comentario" role="cell" title={factura.comentarioGeneral ?? ''}>
						{factura.comentarioGeneral?.trim() || '—'}
					</span>
				</div>
			{/each}
		</div>

		<div class="pie-tabla">
			<span>
				{visibles.length} de {facturas.length}
				{facturas.length === 1 ? 'factura' : 'facturas'}
			</span>
			<span class="totales">
				<strong>Total sin IVA:</strong>
				{#each totales as item (item.moneda)}
					<span class="total-monto">{formatearMonto(item.total, item.moneda)}</span>
				{/each}
			</span>
		</div>
	{/if}
</section>

<style>
	.pantalla { min-width: 0; color: var(--texto); }

	.encabezado { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-bottom: 1rem; padding: 1.1rem 1.25rem; border: 1px solid var(--borde); border-radius: 1rem; background: var(--superficie-panel); }
	.titulo { display: flex; align-items: center; gap: .85rem; min-width: 0; }
	.icono-titulo { display: grid; place-items: center; flex: 0 0 auto; width: 2.6rem; height: 2.6rem; border-radius: .8rem; background: var(--primario-tenue); color: var(--primario-texto); font-size: 1.35rem; }
	.titulo h1 { margin: 0; font-size: 1.15rem; letter-spacing: -0.01em; }
	.titulo p { margin: .15rem 0 0; color: var(--texto-suave); font-size: .72rem; }
	.periodo-info { display: flex; align-items: flex-end; justify-content: flex-end; gap: 1rem; flex-wrap: wrap; }
	.ultimo-periodo { display: grid; gap: 1px; text-align: right; }
	.etiqueta { color: var(--texto-suave); font-size: .6rem; font-weight: 800; letter-spacing: .07em; text-transform: uppercase; white-space: nowrap; }
	.ultimo-periodo strong { color: var(--primario-texto); font-size: .95rem; white-space: nowrap; }
	.selector { display: grid; gap: 1px; min-width: 9rem; }
	.selector select { height: 2.25rem; padding: 0 2rem 0 .65rem; border: 1px solid var(--borde); border-radius: .7rem; background-color: var(--superficie); background-image: var(--chevron-select); background-repeat: no-repeat; background-position: right .65rem center; background-size: .6rem; color: var(--texto); font: inherit; font-size: .72rem; appearance: none; }
	.selector select:focus-visible { outline: 2px solid var(--foco); outline-offset: 2px; }

	.barra-herramientas { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-bottom: 1.15rem; padding: 1rem 1.15rem; border: 1px solid var(--borde); border-radius: 1rem; background: var(--superficie-panel); }
	.buscador { display: flex; align-items: center; gap: .65rem; width: min(24rem, 100%); padding: .68rem .8rem; border: 1px solid var(--borde); border-radius: .75rem; background: var(--superficie-alta); color: var(--texto); }
	.buscador span { display: grid; width: 1rem; place-items: center; font-size: .8rem; }
	.buscador input { width: 100%; border: 0; outline: 0; background: transparent; color: var(--texto); font: inherit; font-size: .75rem; }
	.controles { display: flex; align-items: flex-end; gap: 1rem; }
	.resumen { padding-bottom: .55rem; color: var(--texto-suave); font-size: .68rem; white-space: nowrap; }

	.mensaje { margin: 0 0 1rem; padding: .7rem .9rem; border-radius: .7rem; font-size: .74rem; }
	.error-mensaje { border: 1px solid var(--peligro-borde); background: var(--peligro-tenue); color: var(--peligro-texto); }

	.estado-vacio { display: grid; place-items: center; gap: .35rem; min-height: 20rem; padding: 2rem; border: 1px solid var(--borde); border-radius: 1rem; background: var(--superficie-panel); text-align: center; }
	.estado-icono { color: var(--primario-texto); font-size: 2rem; }
	.estado-vacio h2 { margin: .5rem 0 0; font-size: 1.4rem; }
	.estado-vacio p { margin: 0; color: var(--texto-suave); font-size: .85rem; }

	.tabla { overflow: visible; border: 1px solid var(--borde); border-radius: 1rem 1rem 0 0; background: var(--superficie-panel); box-shadow: 0 12px 30px rgba(49, 64, 129, .08); }
	.cabecera-tabla, .fila { display: grid; grid-template-columns: 6rem minmax(15rem, 1.5fr) 4.5rem 6.5rem 9.5rem minmax(12rem, 1.5fr); align-items: center; }
	.cabecera-tabla { min-height: 3.1rem; padding: 0 .8rem; border-radius: 1rem 1rem 0 0; background: var(--tabla-gradiente); color: white; font-size: .62rem; font-weight: 800; text-transform: uppercase; }
	.cabecera-tabla span { padding-left: .45rem; }
	.cabecera-tabla .der { text-align: right; padding-right: .45rem; }
	.fila { position: relative; min-height: 3rem; padding: 2px .8rem; border-bottom: 1px solid var(--borde-suave); background: var(--fila-impar-fondo, var(--superficie)); color: var(--fila-impar-texto, var(--texto)); font-size: .72rem; }
	.fila.par { background: var(--fila-par-fondo, var(--superficie-suave)); color: var(--fila-par-texto, var(--texto)); }
	.celda { min-width: 0; padding: .3rem 0 .3rem .45rem; overflow: hidden; text-overflow: ellipsis; }
	.fecha { white-space: nowrap; font-variant-numeric: tabular-nums; }
	.contacto { display: block; font-weight: 700; font-size: .72rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.meta { display: block; color: var(--texto-suave); font-size: .62rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.monto { padding-right: .45rem; text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
	.comentario { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; white-space: normal; line-height: 1.35; color: var(--texto-suave); }

	.pie-tabla { display: flex; align-items: center; justify-content: space-between; gap: .8rem; flex-wrap: wrap; padding: .8rem 1rem; border: 1px solid var(--borde); border-top: 0; border-radius: 0 0 1rem 1rem; background: var(--superficie-alta); color: var(--texto-suave); font-size: .72rem; }
	.totales { display: inline-flex; align-items: center; flex-wrap: wrap; gap: .55rem; }
	.totales strong { color: var(--texto); }
	.total-monto { font-weight: 700; color: var(--texto); font-variant-numeric: tabular-nums; white-space: nowrap; }

	@media (max-width: 60rem) {
		.encabezado, .barra-herramientas { align-items: stretch; flex-direction: column; }
		.periodo-info { justify-content: flex-start; }
		.ultimo-periodo { text-align: left; }
		.controles { align-items: stretch; flex-direction: column; gap: .5rem; }
		.resumen { padding-bottom: 0; }
		.tabla { overflow-x: auto; }
		.cabecera-tabla, .fila { min-width: 62rem; }
		.pie-tabla { min-width: 0; }
	}
</style>
