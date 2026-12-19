<script lang="ts">
	import { onMount } from 'svelte';
	import { iconos } from '#lib/componentes/iconos.ts';
	import ModalPanel from '#lib/componentes/ModalPanel.svelte';
	import { formatearFecha, formatearFechaHora } from '#lib/servicios/fechas.ts';
	import { formatearNumero } from '#lib/servicios/numeros.ts';
	import {
		listarHistorialFacturacion,
		obtenerDetalleFacturaHistorial,
		type DetalleFacturaHistorial,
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
	 * La barra de filtros arranca por el período facturado (mes/año) y al lado
	 * la búsqueda libre por servicio/cliente (cualquier parte del texto).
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

	function etiquetaEstadoFactura(estado: string): string {
		if (estado === 'EMITIDA') return 'Emitida';
		if (estado === 'COBRADO') return 'Cobrado';
		if (estado === 'ANULADA') return 'Anulada';
		return estado;
	}

	const ESTADOS_ENVIO: Record<string, string> = {
		ENVIADO: 'Enviado con éxito',
		FALLIDO: 'Fallido',
		INCIERTO: 'Incierto',
		PENDIENTE: 'Pendiente',
		CONFECCIONANDO: 'Confeccionando',
		ENVIANDO: 'Enviando…',
		SIN_MAIL: 'Sin mail',
		INCOMPLETO: 'Incompleto',
		OMITIDO: 'Omitido'
	};

	function etiquetaEstadoEnvio(estado: string): string {
		return ESTADOS_ENVIO[estado] ?? estado;
	}

	function claseEstadoEnvio(estado: string): string {
		if (estado === 'ENVIADO') return 'ok';
		if (estado === 'FALLIDO' || estado === 'INCIERTO') return 'error';
		if (estado === 'PENDIENTE' || estado === 'CONFECCIONANDO' || estado === 'ENVIANDO') return 'curso';
		return 'neutro';
	}

	let facturas = $state<FacturaHistorial[]>([]);
	let periodos = $state<string[]>([]);
	let periodo = $state<string | null>(null);
	let periodoSeleccionado = $state('');
	let cargando = $state(true);
	let error = $state<string | null>(null);
	let busqueda = $state('');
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

	let visibles = $derived(facturas.filter((factura) => pasaTexto(factura)));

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

	let detalleAbierto = $state<FacturaHistorial | null>(null);
	let detalle = $state<DetalleFacturaHistorial | null>(null);
	let cargandoDetalle = $state(false);
	let errorDetalle = $state<string | null>(null);
	let solicitudDetalle = 0;

	async function abrirDetalle(factura: FacturaHistorial) {
		detalleAbierto = factura;
		detalle = null;
		errorDetalle = null;
		cargandoDetalle = true;
		const id = ++solicitudDetalle;
		try {
			const datos = await obtenerDetalleFacturaHistorial(factura.id);
			if (id !== solicitudDetalle) return;
			detalle = datos;
		} catch (e) {
			if (id !== solicitudDetalle) return;
			errorDetalle = (e as Error).message;
		} finally {
			if (id === solicitudDetalle) cargandoDetalle = false;
		}
	}

	function cerrarDetalle() {
		solicitudDetalle++;
		detalleAbierto = null;
		detalle = null;
		errorDetalle = null;
		cargandoDetalle = false;
	}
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
		</div>
	</header>

	<div class="barra-herramientas">
		<div class="filtros">
			<label class="selector fecha">
				<span class="etiqueta">Fecha (mes/año)</span>
				<select
					bind:value={periodoSeleccionado}
					disabled={cargando || periodos.length === 0}
					aria-label="Filtrar por mes y año"
					onchange={() => void cargar(periodoSeleccionado || null)}
				>
					{#if periodos.length === 0}
						<option value="">Sin facturaciones</option>
					{/if}
					{#each periodos as item (item)}
						<option value={item}>{etiquetaPeriodo(item)}</option>
					{/each}
				</select>
			</label>
			<label class="buscador">
				<span>{@html iconos.buscar}</span>
				<input
					bind:value={busqueda}
					placeholder="Buscar servicio, cliente o RUT/CI..."
					aria-label="Buscar en el historial"
				/>
			</label>
		</div>
		<span class="resumen">
			{visibles.length}
			{visibles.length === 1 ? 'factura' : 'facturas'}
			{periodo ? ` · ${etiquetaPeriodo(periodo)}` : ''}
		</span>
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
				<span role="columnheader" aria-hidden="true"></span>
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
					<span class="celda acciones-agrupadas" role="cell">
						{#if factura.enviadaPorMail}
							<span class="tick-envio" role="img" title="Enviada por mail con éxito" aria-label="Enviada por mail con éxito">
								{@html iconos.checkCirculo}
							</span>
						{:else if factura.envioFactura === 'NUNCA'}
							<span class="no-envio" title="Marcada para no enviar por mail (DGI directo)">No se envía</span>
						{:else}
							<span class="sin-envio" title="Sin envío por mail exitoso">—</span>
						{/if}
						<button
							type="button"
							class="btn-ojo"
							title="Ver detalle de la factura y sus envíos por mail"
							aria-label={`Ver detalle de ${factura.contactoFacturacion}`}
							onclick={() => void abrirDetalle(factura)}
						>
							{@html iconos.ojo}
						</button>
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

{#if detalleAbierto}
	<ModalPanel
		titulo={detalleAbierto.serie || detalleAbierto.numero
			? `${detalleAbierto.contactoFacturacion} · ${detalleAbierto.serie ?? ''}${detalleAbierto.serie && detalleAbierto.numero ? '-' : ''}${detalleAbierto.numero ?? ''}`
			: detalleAbierto.contactoFacturacion}
		subtitulo={detalleAbierto.fecha ? formatearFecha(detalleAbierto.fecha) : 'Sin fecha'}
		etiqueta="DETALLE DE FACTURA"
		amplio
		onCerrar={cerrarDetalle}
	>
		{#if cargandoDetalle}
			<p class="detalle-aviso">Cargando detalle de la factura…</p>
		{:else if errorDetalle}
			<p class="mensaje error-mensaje" role="alert">{errorDetalle}</p>
		{:else if detalle}
			{@const factura = detalle.factura}
			<div class="detalle-grid">
				<div><span>Servicio / Cliente</span><strong>{factura.contactoFacturacion}</strong>{#if factura.nombreFantasia}<small>{factura.nombreFantasia}</small>{/if}</div>
				<div><span>RUT / CI</span><strong>{factura.numeracion ?? '—'}</strong></div>
				<div><span>Período</span><strong>{etiquetaPeriodo(factura.periodo)}</strong></div>
				<div><span>Fecha</span><strong>{factura.fecha ? formatearFecha(factura.fecha) : 'Sin fecha'}</strong></div>
				<div><span>Serie</span><strong>{factura.serie ?? '—'}</strong></div>
				<div><span>Número</span><strong>{factura.numero ?? '—'}</strong></div>
				<div><span>Estado</span><strong>{etiquetaEstadoFactura(factura.estado)}</strong></div>
				<div><span>Moneda</span><strong>{factura.moneda}</strong></div>
				<div><span>Comprobante</span><strong>{factura.tipoComprobante ?? '—'}</strong></div>
				<div><span>Tipo de precio</span><strong>{factura.tipoPrecio ?? '—'}</strong></div>
				<div><span>ID cliente</span><strong>{factura.idCliente ?? '—'}</strong></div>
				<div><span>Envío por mail</span><strong>{factura.envioFactura === 'NUNCA' ? 'No se envía (DGI)' : 'Se envía por mail'}</strong></div>
				{#if factura.idCompra}<div><span>EFactura: ID Compra</span><strong>{factura.idCompra}</strong></div>{/if}
				{#if factura.uteVencimiento}<div><span>UTE vencimiento</span><strong>{formatearFecha(factura.uteVencimiento)}</strong></div>{/if}
				{#if factura.detalleAuxiliar}<div><span>Detalle</span><strong>{factura.detalleAuxiliar}</strong></div>{/if}
				{#if factura.informacionAdicional}<div><span>Información adicional</span><strong>{factura.informacionAdicional}</strong></div>{/if}
			</div>

			{#if factura.comentarioGeneral?.trim()}
				<div class="detalle-bloque">
					<h3>Comentario general</h3>
					<p class="comentario-completo">{factura.comentarioGeneral}</p>
				</div>
			{/if}

			<div class="detalle-bloque">
				<h3>Líneas</h3>
				{#if detalle.lineas.length === 0}
					<p class="detalle-aviso">La factura no tiene líneas.</p>
				{:else}
					<table class="lineas">
						<thead>
							<tr>
								<th>Código</th>
								<th>Descripción / detalle</th>
								<th class="der">Cantidad</th>
								<th class="der">Importe unitario</th>
								<th class="der">Subtotal</th>
							</tr>
						</thead>
						<tbody>
							{#each detalle.lineas as linea (linea.id)}
								<tr>
									<td class="mono">{linea.codigo}</td>
									<td>
										<strong>{linea.descripcion}</strong>
										{#if linea.detalle}<small>{linea.detalle}</small>{/if}
										{#if linea.comentario}<small>{linea.comentario}</small>{/if}
									</td>
									<td class="der">{formatearNumero(linea.cantidad)}</td>
									<td class="der">{formatearMonto(Number(linea.importeUnitario), factura.moneda)}</td>
									<td class="der">
										{formatearMonto(
											Number(linea.cantidad) * Number(linea.importeUnitario),
											factura.moneda
										)}
									</td>
								</tr>
							{/each}
						</tbody>
						<tfoot>
							<tr>
								<td colspan="4" class="der">Total sin IVA</td>
								<td class="der total">{formatearMonto(factura.neto, factura.moneda)}</td>
							</tr>
						</tfoot>
					</table>
				{/if}
			</div>

			<div class="detalle-bloque">
				<h3>Envíos por mail</h3>
				{#if detalle.envios.length === 0}
					<p class="detalle-aviso">
						{factura.envioFactura === 'NUNCA'
							? 'La factura está marcada para no enviarse por mail (DGI directo).'
							: 'Todavía no hay envíos por mail registrados para esta factura.'}
					</p>
				{:else}
					<ul class="envios">
						{#each detalle.envios as envio (envio.id)}
							<li>
								<span class="envio-estado {claseEstadoEnvio(envio.estado)}">
									{etiquetaEstadoEnvio(envio.estado)}
								</span>
								<div class="envio-datos">
									<strong>
										{envio.destinatarios.length
											? envio.destinatarios.join('; ')
											: 'Sin destinatarios'}
									</strong>
									<small>
										{envio.enviadoEn
											? formatearFechaHora(envio.enviadoEn)
											: formatearFechaHora(envio.creadoEn)}
										{#if !envio.incluida} · Comprobante excluido de este envío{/if}
									</small>
									{#if envio.motivoOmision}<small>{envio.motivoOmision}</small>{/if}
									{#if envio.error}<small class="envio-error">{envio.error}</small>{/if}
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		{/if}
	</ModalPanel>
{/if}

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

	.barra-herramientas { display: flex; align-items: flex-end; justify-content: space-between; gap: 1rem; margin-bottom: 1.15rem; padding: 1rem 1.15rem; border: 1px solid var(--borde); border-radius: 1rem; background: var(--superficie-panel); }
	.filtros { display: flex; align-items: flex-end; gap: .75rem; flex-wrap: nowrap; min-width: 0; }
	.selector.fecha { flex: 0 0 auto; min-width: 10.5rem; }
	.buscador { display: flex; align-items: center; gap: .65rem; flex: 0 1 24rem; width: min(24rem, 100%); min-width: 0; height: 2.25rem; padding: 0 .8rem; border: 1px solid var(--borde); border-radius: .7rem; background: var(--superficie-alta); color: var(--texto); }
	.buscador span { display: grid; width: 1rem; place-items: center; font-size: .8rem; }
	.buscador input { width: 100%; border: 0; outline: 0; background: transparent; color: var(--texto); font: inherit; font-size: .75rem; }
	.resumen { color: var(--texto-suave); font-size: .68rem; white-space: nowrap; }

	.mensaje { margin: 0 0 1rem; padding: .7rem .9rem; border-radius: .7rem; font-size: .74rem; }
	.error-mensaje { border: 1px solid var(--peligro-borde); background: var(--peligro-tenue); color: var(--peligro-texto); }

	.estado-vacio { display: grid; place-items: center; gap: .35rem; min-height: 20rem; padding: 2rem; border: 1px solid var(--borde); border-radius: 1rem; background: var(--superficie-panel); text-align: center; }
	.estado-icono { color: var(--primario-texto); font-size: 2rem; }
	.estado-vacio h2 { margin: .5rem 0 0; font-size: 1.4rem; }
	.estado-vacio p { margin: 0; color: var(--texto-suave); font-size: .85rem; }

	.tabla { overflow: visible; border: 1px solid var(--borde); border-radius: 1rem 1rem 0 0; background: var(--superficie-panel); box-shadow: 0 12px 30px rgba(49, 64, 129, .08); }
	.cabecera-tabla, .fila { display: grid; grid-template-columns: 6rem minmax(15rem, 1.5fr) 4.5rem 6.5rem 9.5rem minmax(11rem, 1.4fr) 8.5rem; align-items: center; }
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
	.celda.acciones-agrupadas { display: flex; align-items: center; justify-content: flex-end; gap: 3px; padding-left: .45rem; }
	.tick-envio { display: grid; place-items: center; width: 2rem; height: 2rem; border: 1px solid var(--exito-borde); border-radius: .6rem; background: var(--exito-tenue); color: var(--exito-texto); font-size: 1.05rem; }
	.no-envio { display: inline-flex; align-items: center; height: 2rem; padding: 0 .45rem; border: 1px solid var(--alerta-borde); border-radius: .6rem; background: var(--alerta-tenue); color: var(--alerta-texto); font-size: .58rem; font-weight: 700; white-space: nowrap; }
	.sin-envio { color: var(--texto-suave); }
	.btn-ojo { display: grid; place-items: center; width: 2rem; height: 2rem; border: 1px solid var(--borde); border-radius: .6rem; background: transparent; color: var(--texto-suave); font-size: .95rem; cursor: pointer; }
	.btn-ojo:hover { background: var(--primario-tenue); border-color: var(--borde-fuerte); color: var(--primario-texto); }

	.detalle-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .75rem 1rem; margin-bottom: 1rem; }
	.detalle-grid > div { display: grid; gap: 1px; min-width: 0; }
	.detalle-grid span { color: var(--texto-suave); font-size: .58rem; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; }
	.detalle-grid strong { font-size: .76rem; overflow-wrap: anywhere; }
	.detalle-grid small { color: var(--texto-suave); font-size: .64rem; }
	.detalle-bloque { margin-top: 1rem; padding-top: .85rem; border-top: 1px solid var(--borde-suave); }
	.detalle-bloque h3 { margin: 0 0 .55rem; font-size: .78rem; }
	.detalle-aviso { margin: 0; color: var(--texto-suave); font-size: .72rem; }
	.comentario-completo { margin: 0; white-space: pre-wrap; font-size: .74rem; line-height: 1.45; }
	.lineas { width: 100%; border-collapse: collapse; font-size: .7rem; }
	.lineas th { padding: .45rem .5rem; border-bottom: 1px solid var(--borde); color: var(--texto-suave); font-size: .58rem; font-weight: 800; letter-spacing: .05em; text-align: left; text-transform: uppercase; }
	.lineas td { padding: .45rem .5rem; border-bottom: 1px solid var(--borde-suave); vertical-align: top; }
	.lineas td strong { display: block; font-size: .72rem; }
	.lineas td small { display: block; color: var(--texto-suave); font-size: .62rem; }
	.lineas .der { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
	.lineas .mono { font-family: ui-monospace, Consolas, monospace; font-size: .66rem; }
	.lineas tfoot td { border-bottom: 0; font-weight: 700; }
	.lineas tfoot .total { font-size: .76rem; }
	.envios { display: grid; gap: .45rem; margin: 0; padding: 0; list-style: none; }
	.envios li { display: flex; align-items: flex-start; gap: .6rem; padding: .55rem .65rem; border: 1px solid var(--borde-suave); border-radius: .6rem; background: var(--superficie-alta); }
	.envio-estado { flex: 0 0 auto; padding: .16rem .45rem; border-radius: 999px; border: 1px solid var(--borde); background: var(--superficie); color: var(--texto-suave); font-size: .58rem; font-weight: 800; white-space: nowrap; }
	.envio-estado.ok { border-color: var(--exito-borde); background: var(--exito-tenue); color: var(--exito-texto); }
	.envio-estado.error { border-color: var(--peligro-borde); background: var(--peligro-tenue); color: var(--peligro-texto); }
	.envio-estado.curso { border-color: var(--info-borde); background: var(--info-tenue); color: var(--info-texto); }
	.envio-datos { display: grid; gap: .1rem; min-width: 0; }
	.envio-datos strong { font-size: .72rem; overflow-wrap: anywhere; }
	.envio-datos small { color: var(--texto-suave); font-size: .64rem; }
	.envio-datos .envio-error { color: var(--peligro-texto); }

	.pie-tabla { display: flex; align-items: center; justify-content: space-between; gap: .8rem; flex-wrap: wrap; padding: .8rem 1rem; border: 1px solid var(--borde); border-top: 0; border-radius: 0 0 1rem 1rem; background: var(--superficie-alta); color: var(--texto-suave); font-size: .72rem; }
	.totales { display: inline-flex; align-items: center; flex-wrap: wrap; gap: .55rem; }
	.totales strong { color: var(--texto); }
	.total-monto { font-weight: 700; color: var(--texto); font-variant-numeric: tabular-nums; white-space: nowrap; }

	@media (max-width: 60rem) {
		.encabezado, .barra-herramientas { align-items: stretch; flex-direction: column; }
		.periodo-info { justify-content: flex-start; }
		.ultimo-periodo { text-align: left; }
		.filtros { align-items: flex-end; flex-direction: row; gap: .5rem; flex-wrap: nowrap; }
		.buscador { flex: 1 1 auto; width: auto; max-width: none; }
		.tabla { overflow-x: auto; }
		.cabecera-tabla, .fila { min-width: 70rem; }
		.pie-tabla { min-width: 0; }
		.detalle-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	}
</style>
