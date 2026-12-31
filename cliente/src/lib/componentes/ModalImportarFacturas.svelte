<script lang="ts">
	/**
	 * Componente: ModalImportarFacturas.
	 *
	 * Modal 95vw x 95vh para la importación "a la inversa" de multifactura:
	 * - izquierda: solo el nombre del servicio de cada factura a sustituir, con
	 *   su check individual y el check general;
	 * - derecha: SOLO las diferencias entre la factura del Facturador (original)
	 *   y la que trae la planilla, con las columnas "Nuevo valor" en ámbar.
	 */
	import type {
		CambioImportacionFactura,
		FacturaComparadaImport,
		LineaImportadaFactura
	} from '#lib/servicios-datos-api/index.ts';
	import {
		contarCambiosImport,
		tieneCambiosImport
	} from '#lib/servicios-datos-api/index.ts';
	import { cerrarAlClicFondo } from './cerrar-fondo.ts';

	export interface ServicioOpcion {
		id: number;
		contactoFacturacion: string;
	}

	interface Props {
		comparadas: FacturaComparadaImport[];
		servicios: ServicioOpcion[];
		nombreArchivo: string;
		onCerrar: () => void;
		onAplicar: (cambios: CambioImportacionFactura[]) => Promise<void> | void;
	}

	let { comparadas, servicios, nombreArchivo, onCerrar, onAplicar }: Props = $props();

	let activaClave = $state<string | null>(null);
	let marcadas = $state<Set<string>>(new Set());
	/** Servicio elegido a mano para las altas sin servicio sugerido (por clave). */
	let servicioManual = $state<Record<string, number>>({});
	let aplicando = $state(false);
	let error = $state<string | null>(null);
	/** Filtro de la lista: todas las facturas o solo las que tienen cambios. */
	let soloConCambios = $state(false);
	/** Desestima la adenda general como cambio (no se cuenta ni se pisa). */
	let desestimarAdenda = $state(false);

	/*
	 * Preseleccionar las viables CON CAMBIOS al cargar, UNA sola vez y sin
	 * $effect: un $effect que reescribe `marcadas` hace que cualquier desmarcado
	 * vuelva a "marcar todo" (el check general no podía desmarcar). Las
	 * sustituciones sin diferencias no se marcan solas para no pisar de más.
	 */
	let inicializado = $state(false);
	$effect(() => {
		if (!inicializado && comparadas.length > 0) {
			inicializado = true;
			marcadas = new Set(comparadas.filter((c) => esSeleccionable(c)).map((c) => c.importada.clave));
		}
	});

	function servicioDe(comp: FacturaComparadaImport): number | null {
		if (comp.servicioSugerido) return comp.servicioSugerido.id;
		return servicioManual[comp.importada.clave] || null;
	}

	/** ¿Se puede marcar la factura? Sustituir o alta con servicio resuelto. */
	function esViable(comp: FacturaComparadaImport): boolean {
		if (comp.accion === 'SUSTITUIR') return comp.aplicable && !!comp.original;
		if (comp.accion === 'ALTA') return servicioDe(comp) !== null;
		return false;
	}

	/** Viables que además cambian algo real (las que se preseleccionan). */
	function esSeleccionable(comp: FacturaComparadaImport): boolean {
		return esViable(comp) && tieneCambiosImport(comp, { desestimarAdenda });
	}

	function cambiosDe(comp: FacturaComparadaImport): number {
		return contarCambiosImport(comp.diferencias, { desestimarAdenda });
	}

	const opcionesCambios = $derived({ desestimarAdenda });
	const viables = $derived(comparadas.filter((c) => esViable(c)));
	const conCambios = $derived(comparadas.filter((c) => tieneCambiosImport(c, opcionesCambios)));
	const sinCambios = $derived(comparadas.length - conCambios.length);
	const visibles = $derived(soloConCambios ? conCambios : comparadas);
	const activaComparada = $derived(
		visibles.find((c) => c.importada.clave === activaClave) ?? visibles[0] ?? null
	);
	const claveActiva = $derived(activaComparada?.importada.clave ?? null);
	const seleccionables = $derived(comparadas.filter((c) => esSeleccionable(c)));
	const altasMarcadas = $derived(
		comparadas.filter((c) => c.accion === 'ALTA' && marcadas.has(c.importada.clave)).length
	);
	const marcadasConCambios = $derived(
		comparadas.filter((c) => marcadas.has(c.importada.clave) && tieneCambiosImport(c, opcionesCambios)).length
	);
	const marcadasSinCambios = $derived(marcadas.size - marcadasConCambios);
	/** Cantidad de cambios efectivos que se muestran en el bloque de la factura activa. */
	const totalDiferencias = $derived(
		activaComparada ? contarCambiosImport(activaComparada.diferencias, opcionesCambios) : 0
	);

	function alternar(clave: string) {
		const comp = comparadas.find((c) => c.importada.clave === clave);
		if (!comp || !esViable(comp)) return;
		const siguiente = new Set(marcadas);
		if (siguiente.has(clave)) siguiente.delete(clave);
		else siguiente.add(clave);
		marcadas = siguiente;
	}

	function alternarTodas() {
		const todas = seleccionables.length > 0 && seleccionables.every((c) => marcadas.has(c.importada.clave));
		marcadas = todas ? new Set() : new Set(seleccionables.map((c) => c.importada.clave));
	}

	function alternarDesestimarAdenda() {
		desestimarAdenda = !desestimarAdenda;
		// Recalcular la preselección con el nuevo criterio: viables con cambios.
		marcadas = new Set(comparadas.filter((c) => esSeleccionable(c)).map((c) => c.importada.clave));
	}

	function elegirServicio(clave: string, id: string) {
		const servicioId = Number(id);
		servicioManual = { ...servicioManual, [clave]: servicioId || 0 };
		// Al resolver el servicio, un alta deja de estar bloqueada; si se vuelve
		// al placeholder, deja de estar marcada.
		const comp = comparadas.find((c) => c.importada.clave === clave);
		if (comp && comp.accion === 'ALTA') {
			const siguiente = new Set(marcadas);
			if (servicioId > 0) siguiente.add(clave);
			else siguiente.delete(clave);
			marcadas = siguiente;
		}
	}

	async function aplicar() {
		if (aplicando) return;
		const seleccion = comparadas.filter((c) => esViable(c) && marcadas.has(c.importada.clave));
		if (seleccion.length === 0) return;
		error = null;
		aplicando = true;
		try {
			const cambios: CambioImportacionFactura[] = seleccion.map((c) =>
				c.accion === 'ALTA'
					? { accion: 'ALTA', servicioId: servicioDe(c)!, importada: c.importada }
					: {
							accion: 'SUSTITUIR',
							facturaId: c.original!.id,
							importada: c.importada,
							...(desestimarAdenda ? { desestimarAdenda: true } : {})
						}
			);
			await onAplicar(cambios);
		} catch (e) {
			error = e instanceof Error ? e.message : 'No se pudieron aplicar los cambios';
		} finally {
			aplicando = false;
		}
	}

	function fmtNum(valor: number | string | null | undefined): string {
		const n = Number(valor ?? 0);
		return Number.isFinite(n)
			? n.toLocaleString('es-UY', { maximumFractionDigits: 2 })
			: String(valor ?? '');
	}

	const COLUMNAS: Array<{ key: keyof LineaImportadaFactura; label: string; num?: boolean }> = [
		{ key: 'codigo', label: 'Cód.' },
		{ key: 'detalle', label: 'Detalle' },
		{ key: 'cantidad', label: 'Cant.', num: true },
		{ key: 'importeUnitario', label: 'Precio', num: true }
	];

	function valor(linea: LineaImportadaFactura | null, campo: keyof LineaImportadaFactura): string {
		if (!linea) return '—';
		const v = linea[campo];
		if (campo === 'cantidad' || campo === 'importeUnitario') return fmtNum(v);
		return String(v ?? '').trim() || '—';
	}

	function nombreCorto(comp: FacturaComparadaImport): string {
		return comp.original?.contactoFacturacion ?? comp.importada.contacto;
	}
</script>

<svelte:window
	onkeydown={(evento) => {
		if (evento.key === 'Escape' && !aplicando) {
			evento.preventDefault();
			onCerrar();
		}
	}}
/>

<div
	class="fondo"
	role="presentation"
	use:cerrarAlClicFondo={onCerrar}
	onclick={(evento) => evento.stopPropagation()}
	onkeydown={(evento) => evento.stopPropagation()}
>
	<div
		class="panel"
		role="dialog"
		aria-modal="true"
		aria-label="Importar multifactura desde Excel"
		tabindex="-1"
		onclick={(evento) => evento.stopPropagation()}
		onkeydown={(evento) => evento.stopPropagation()}
	>
		<!-- cabecera -->
		<header class="cab">
			<div class="tit">
				<h2>Importar multifactura desde Excel</h2>
				<p>Se muestran todos los campos de la factura; lo que cambia va en rojo.</p>
			</div>
			<div class="archivo" title="Archivo importado">
				<span class="xls">XLSX</span>
				<span>{nombreArchivo}</span>
			</div>
			<div class="metricas">
				<span><small>Planilla</small><strong>{comparadas.length}</strong></span>
				<span class="ok"><small>Listas</small><strong>{viables.length}</strong></span>
				<span class="cambios"><small>Con cambios</small><strong>{conCambios.length}</strong></span>
				<span><small>Sin cambios</small><strong>{sinCambios}</strong></span>
				<span class="rev"><small>Revisar</small><strong>{comparadas.length - viables.length}</strong></span>
			</div>
			<button class="cerrar" type="button" onclick={onCerrar} aria-label="Cerrar" disabled={aplicando}>×</button>
		</header>

		<!-- barra de selección -->
		<div class="barra-sel">
			<label class="switch-filtro" title="Mostrar todas las facturas de la planilla o solo las que tienen cambios para aplicar">
				<input type="checkbox" bind:checked={soloConCambios} />
				<span>Solo con cambios</span>
			</label>
			<label class="switch-filtro" title="La adenda general no cuenta como cambio ni se pisa al sustituir la factura">
				<input
					type="checkbox"
					checked={desestimarAdenda}
					onchange={alternarDesestimarAdenda}
				/>
				<span>Desestimar adenda general</span>
			</label>
			<span class="sep"></span>
			<label>
				<input
					type="checkbox"
					checked={seleccionables.length > 0 && seleccionables.every((c) => marcadas.has(c.importada.clave))}
					onchange={alternarTodas}
				/>
				<span>Seleccionar todas las viables con cambios</span>
			</label>
			<span class="sep"></span>
			<span>{marcadas.size} de {comparadas.length} marcadas</span>
			{#if error}<span class="error-msg">{error}</span>{/if}
		</div>

		<!-- cuerpo: lista | diferencias -->
		<main class="cuerpo">
			<aside class="lista" aria-label="Facturas a sustituir">
				{#each visibles as comp (comp.importada.clave)}
					{@const disponible = esViable(comp)}
					{@const cambios = cambiosDe(comp)}
					<div
						class="tarjeta"
						class:activa={comp.importada.clave === claveActiva}
						class:resuelta={!disponible}
						role="button"
						tabindex="0"
						onclick={() => (activaClave = comp.importada.clave)}
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') activaClave = comp.importada.clave;
						}}
						title={comp.motivo ?? comp.nivel}
					>
						<input
							type="checkbox"
							disabled={!disponible}
							checked={marcadas.has(comp.importada.clave)}
							onclick={(e) => e.stopPropagation()}
							onchange={() => alternar(comp.importada.clave)}
							aria-label={`Sustituir ${nombreCorto(comp)}`}
						/>
						<span class="nombre">{nombreCorto(comp)}</span>
						{#if comp.accion === 'ALTA'}
							<span class="pill-alta">Alta</span>
						{:else if cambios === 0}
							<span class="pill-sin-cambios">Sin cambios</span>
						{:else}
							<span class="pill-cambios">{cambios} cambio{cambios === 1 ? '' : 's'}</span>
						{/if}
					</div>
				{:else}
					<p class="lista-vacia">No hay facturas con cambios para mostrar.</p>
				{/each}
			</aside>

			<section class="dif" aria-live="polite">
				{#if activaComparada}
					{@const comp = activaComparada}
					{#if comp.accion === 'ALTA'}
						<div class="aviso naranja">
							Alta nueva: no hay factura parecida en el Facturador, se propone crearla con los valores de la planilla.
							{#if comp.servicioSugerido}
								<b>Servicio sugerido: {comp.servicioSugerido.nombre}</b>
							{:else}
								<div class="alta-servicio">
									<span>Elegí el servicio:</span>
									<select
										value={servicioManual[comp.importada.clave] ?? 0}
										onchange={(e) => elegirServicio(comp.importada.clave, e.currentTarget.value)}
									>
										<option value={0}>— elegir servicio —</option>
										{#each servicios as s (s.id)}
											<option value={s.id}>{s.contactoFacturacion}</option>
										{/each}
									</select>
								</div>
							{/if}
						</div>
					{:else if comp.nivel === 'revisar' || (comp.accion === 'REVISAR')}
						<div class="aviso naranja">Revisar antes de sustituir: <b>{comp.motivo ?? 'coincidencia parcial'}</b></div>
					{:else if totalDiferencias === 0}
						<div class="aviso verde">La planilla es idéntica a la factura del Facturador: no hay diferencias para aplicar.</div>
					{:else}
						<div class="aviso verde">
							Se encontraron <b>{totalDiferencias} cambio{totalDiferencias === 1 ? '' : 's'}</b>.
							Se muestran todos los campos y líneas; <b>lo que cambia va en rojo</b>.
						</div>
					{/if}

					{#if comp.diferencias.general.length > 0}
						<div class="bloque-dif">
							<h3>
								General <span class="hint">— todo el set; lo que cambia va en rojo</span>
								<span class="cuantos">{comp.diferencias.general.filter((c) => c.cambiado).length} de {comp.diferencias.general.length}</span>
							</h3>
							<table class="dif-tabla">
								<thead>
									<tr>
										<th>Campo</th><th>Original</th><th></th>
										<th class="col-nuevo-cab">Nuevo valor</th>
									</tr>
								</thead>
								<tbody>
									{#each comp.diferencias.general as c (c.campo)}
										<tr>
											<td class="nombre">{c.campo}</td>
											<td class="antes">{c.antes || '—'}</td>
											<td class="flecha">→</td>
											<td class="col-nuevo" class:cambio-efectivo={c.cambiado} class:sin-cambio={!c.cambiado}>{c.despues || '—'}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}

					{#if comp.diferencias.lineas.length > 0}
						<div class="bloque-dif">
							<h3>
								Líneas de facturación <span class="hint">— todas; antes tachado / nuevo valor en ámbar (rojo = cambia)</span>
								{#if comp.diferencias.lineas.some((l) => l.tipo !== 'igual')}
									<span class="cuantos">{comp.diferencias.lineas.filter((l) => l.tipo !== 'igual').length} con cambios</span>
								{/if}
							</h3>
							<table class="dif-lineas">
								<colgroup>
									<col class="c-orden" />
									{#each COLUMNAS as col (col.key)}<col class={col.num ? 'c-num' : ''} />{/each}
									{#each COLUMNAS as col (col.key)}<col class={col.num ? 'c-num' : ''} />{/each}
								</colgroup>
								<thead>
									<tr>
										<th></th>
										<th class="grupo antes-g" colspan=4>Original · Facturador</th>
										<th class="grupo ahora-g" colspan=4>Nuevo valor · Planilla</th>
									</tr>
									<tr>
										<th></th>
										{#each COLUMNAS as col (col.key)}<th class:num={col.num}>{col.label}</th>{/each}
										{#each COLUMNAS as col (col.key)}<th class:num={col.num} class="col-nuevo-cab">{col.label}</th>{/each}
									</tr>
								</thead>
								<tbody>
									{#each comp.diferencias.lineas as linea, idx (linea.lineaOriginalId ?? `nueva-${idx}`)}
										<tr class:nueva={linea.tipo === 'nueva'}>
											<td class="idx">
												{linea.tipo === 'nueva' ? '+' : linea.tipo === 'falta' ? '−' : idx + 1}
											</td>
											{#each COLUMNAS as col (col.key)}
												<td class="antes" class:num={col.num}>
													{linea.tipo === 'nueva' ? '' : valor(linea.antes, col.key)}
												</td>
											{/each}
											{#each COLUMNAS as col (col.key)}
												{@const cambio = linea.cambios.includes(col.key as never)}
												<td class="col-nuevo" class:num={col.num} class:ahora={cambio}>{valor(linea.despues, col.key)}</td>
											{/each}
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}

					{#if comp.diferencias.anda}
						{@const adendaCambiada = comp.diferencias.anda.cambiado && !desestimarAdenda}
						<div class="bloque-dif">
							<h3>
								Adenda
								<span class="hint">
									{desestimarAdenda
										? '— desestimada: no cuenta como cambio ni se aplica'
										: '— se muestra siempre; rojo = cambia'}
								</span>
								<span class="cuantos">{adendaCambiada ? '1 de 1' : '0 de 1'}</span>
							</h3>
							<table class="dif-tabla adenda">
								<thead>
									<tr><th>Original</th><th></th><th class="col-nuevo-cab">Nuevo valor</th></tr>
								</thead>
								<tbody>
									<tr>
										<td class="antes">{comp.diferencias.anda.antes || '—'}</td>
										<td class="flecha">→</td>
										<td class="col-nuevo" class:cambio-efectivo={adendaCambiada} class:sin-cambio={!adendaCambiada}>{comp.diferencias.anda.despues || '—'}</td>
									</tr>
								</tbody>
							</table>
						</div>
					{/if}

					{#if comp.diferencias.auxiliares.length > 0}
						<div class="bloque-dif">
							<h3>
								Campos auxiliares <span class="hint">— todo el set; rojo = cambia</span>
								<span class="cuantos">{comp.diferencias.auxiliares.filter((c) => c.cambiado).length} de {comp.diferencias.auxiliares.length}</span>
							</h3>
							<table class="dif-tabla">
								<thead>
									<tr>
										<th>Campo</th><th>Original</th><th></th>
										<th class="col-nuevo-cab">Nuevo valor</th>
									</tr>
								</thead>
								<tbody>
									{#each comp.diferencias.auxiliares as c (c.campo)}
										<tr>
											<td class="nombre">{c.campo}</td>
											<td class="antes">{c.antes || '—'}</td>
											<td class="flecha">→</td>
											<td class="col-nuevo" class:cambio-efectivo={c.cambiado} class:sin-cambio={!c.cambiado}>{c.despues || '—'}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/if}
				{:else}
					<div class="aviso">No hay facturas con cambios para mostrar.</div>
				{/if}
			</section>
		</main>

		<!-- pie -->
		<footer class="pie">
			<div class="resumen">
				<b>{marcadasConCambios}</b> con cambios para aplicar
				{#if marcadasConCambios > 0}
					(<b>{marcadasConCambios - altasMarcadas}</b> sustituir{altasMarcadas > 0 ? `, ${altasMarcadas} de alta` : ''})
				{/if}
				· <b>{sinCambios}</b> sin cambios en la planilla
				{#if marcadasSinCambios > 0}
					· <b>{marcadasSinCambios}</b> marcada{marcadasSinCambios === 1 ? '' : 's'} sin cambios
				{/if}
				{#if comparadas.length - viables.length > 0}
					· <b>{comparadas.length - viables.length}</b> sin marcar
				{/if}
			</div>
			<div class="aviso-pie">Las facturas sin confirmar no se tocan.</div>
			<div class="der">
				<button class="btn" type="button" onclick={onCerrar} disabled={aplicando}>Cancelar</button>
				<button class="btn primario" type="button" onclick={aplicar} disabled={marcadas.size === 0 || aplicando}>
					{aplicando ? 'Aplicando…' : `Aplicar ${marcadas.size} factura${marcadas.size === 1 ? '' : 's'}`}
				</button>
			</div>
		</footer>
	</div>
</div>

<style>
	.fondo {
		position: fixed;
		inset: 0;
		z-index: 95;
		display: grid;
		place-items: center;
		background: var(--velo-modal);
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
	}

	.panel {
		width: 95vw;
		height: 95vh;
		display: grid;
		grid-template-rows: auto auto minmax(0, 1fr) auto;
		border-radius: 1rem;
		background: var(--modal-fondo);
		box-shadow: var(--sombra-modal);
		overflow: hidden;
		min-height: 0;
	}

	.cab {
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: 0.9rem 1.2rem;
		border-bottom: 1px solid var(--borde-suave);
		background: var(--modal-cabecera-fondo);
		min-height: 0;
	}
	.tit h2 { margin: 0; font-size: 1.15rem; }
	.tit p { margin: 0.15rem 0 0; color: var(--texto-suave); font-size: 0.76rem; }
	.archivo {
		display: flex; align-items: center; gap: 0.5rem;
		padding: 0.35rem 0.65rem; border: 1px solid var(--borde); border-radius: 0.55rem;
		background: var(--superficie-suave); font-size: 0.76rem;
	}
	.archivo .xls { color: var(--exito-texto); font-weight: 700; }
	.metricas { display: flex; gap: 1.2rem; margin-left: auto; }
	.metricas span { display: grid; gap: 1px; }
	.metricas small { font-size: 0.62rem; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--texto-tenue); }
	.metricas strong { font-size: 1rem; font-variant-numeric: tabular-nums; }
	.metricas .ok strong { color: var(--exito-texto); }
	.metricas .cambios strong { color: var(--alerta-texto); }
	.metricas .rev strong { color: var(--alerta-texto); }
	.cerrar {
		width: 30px; height: 30px; border-radius: 0.5rem; border: 1px solid var(--borde);
		background: var(--superficie-suave); color: var(--texto-suave); cursor: pointer; font-size: 16px;
	}

	.barra-sel {
		display: flex; align-items: center; flex-wrap: wrap; gap: 0.9rem;
		padding: 0.5rem 1.2rem; border-bottom: 1px solid var(--borde-suave);
		background: var(--superficie-suave); font-size: 0.78rem; color: var(--texto-suave);
	}
	.barra-sel label { display: flex; align-items: center; gap: 0.5rem; cursor: pointer; color: var(--texto); }
	.barra-sel .sep { width: 1px; height: 18px; background: var(--borde); }
	.switch-filtro input {
		appearance: none; -webkit-appearance: none;
		position: relative; width: 2rem; height: 1.1rem; margin: 0; flex-shrink: 0;
		border: 1px solid var(--borde); border-radius: 999px;
		background: var(--superficie-alta); cursor: pointer; transition: background 0.15s, border-color 0.15s;
	}
	.switch-filtro input::after {
		content: ''; position: absolute; top: 50%; left: 2px; width: 0.78rem; height: 0.78rem;
		border-radius: 50%; background: var(--texto-tenue); transform: translateY(-50%);
		transition: transform 0.15s, background 0.15s;
	}
	.switch-filtro input:checked { background: var(--primario); border-color: var(--primario); }
	.switch-filtro input:checked::after { transform: translate(0.86rem, -50%); background: #fff; }
	.switch-filtro input:focus-visible { outline: 2px solid var(--foco); outline-offset: 2px; }
	.error-msg { color: var(--alerta-texto); font-weight: 600; }
	.lista-vacia { margin: 0; padding: 0.75rem 0.5rem; color: var(--texto-tenue); font-size: 0.76rem; text-align: center; }

	.cuerpo { display: grid; grid-template-columns: 310px 1fr; min-height: 0; overflow: hidden; }

	.lista {
		border-right: 1px solid var(--borde-suave);
		overflow-y: auto; overflow-x: hidden; padding: 0.6rem; display: grid; gap: 0.5rem; align-content: start;
		min-height: 0;
	}
	.tarjeta {
		display: flex; align-items: center; gap: 0.55rem;
		border: 1px solid var(--borde); border-radius: 0.6rem; padding: 0.6rem 0.75rem;
		background: var(--superficie-alta); cursor: pointer;
	}
	.tarjeta.activa { border-color: var(--primario); }
	.tarjeta.resuelta { opacity: 0.55; }
	.tarjeta .nombre {
		font-size: 0.84rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
		flex: 1; min-width: 0;
	}
	.pill-alta {
		font-size: 0.62rem; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase;
		padding: 0.1rem 0.45rem; border-radius: 999px;
		background: var(--alerta-tenue); color: var(--alerta-texto); border: 1px solid var(--alerta-borde);
		white-space: nowrap;
	}
	.pill-cambios, .pill-sin-cambios {
		font-size: 0.62rem; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase;
		padding: 0.1rem 0.45rem; border-radius: 999px; white-space: nowrap;
	}
	.pill-cambios {
		background: var(--alerta-tenue); color: var(--alerta-texto); border: 1px solid var(--alerta-borde);
	}
	.pill-sin-cambios {
		background: var(--superficie-suave); color: var(--texto-tenue); border: 1px solid var(--borde);
	}
	.alta-servicio { display: flex; align-items: center; gap: 0.5rem; margin-top: 0.4rem; flex-wrap: wrap; }
	.alta-servicio select { min-width: 16rem; }

	/*
	 * El grupo derecho scrollea entero (vertical y horizontal). Se usa flex en
	 * columna con hijos que NO se encogen (`flex: 0 0 auto`): con grid de altura
	 * fija los bloques se comprimían al alto del modal y `overflow: hidden`
	 * tapaba filas (p. ej. "Tipo de comprobante"). Cada recuadro debe medir lo
	 * que su contenido pide.
	 */
	.dif {
		overflow-y: auto; overflow-x: auto;
		padding: 0.9rem 1rem 1.4rem;
		display: flex; flex-direction: column; gap: 0.9rem;
		min-height: 0;
	}
	.dif > * { flex: 0 0 auto; }

	.aviso {
		padding: 0.6rem 0.9rem; border-radius: 0.6rem; border: 1px solid var(--borde);
		background: var(--superficie-suave); font-size: 0.78rem; color: var(--texto-suave);
	}
	.aviso.verde { border-color: var(--exito-borde); background: var(--exito-tenue); color: var(--exito-texto); }
	.aviso.naranja { border-color: var(--alerta-borde); background: var(--alerta-tenue); color: var(--alerta-texto); }
	.aviso b { color: var(--texto); }

	.bloque-dif { border: 1px solid var(--borde); border-radius: 0.75rem; overflow: hidden; background: var(--superficie-suave); }
	.bloque-dif > h3 {
		margin: 0; padding: 0.5rem 0.9rem; background: var(--superficie-alta);
		font-size: 0.68rem; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: var(--texto-tenue);
		display: flex; align-items: center; gap: 0.6rem; border-bottom: 1px solid var(--borde);
	}
	.bloque-dif > h3 .hint { font-weight: 500; letter-spacing: 0; text-transform: none; }
	.bloque-dif > h3 .cuantos { margin-left: auto; font-size: 0.64rem; color: var(--alerta-texto); }

	table.dif-tabla { width: 100%; border-collapse: collapse; font-size: 0.82rem; table-layout: fixed; }
	table.dif-tabla th:nth-child(1), table.dif-tabla td:nth-child(1) { width: 190px; }
	table.dif-tabla th:nth-child(2), table.dif-tabla td:nth-child(2) { width: 26%; }
	table.dif-tabla th:nth-child(3), table.dif-tabla td:nth-child(3) { width: 28px; }
	table.dif-tabla.adenda th:nth-child(1), table.dif-tabla.adenda td:nth-child(1) { width: 34%; }
	table.dif-tabla.adenda th:nth-child(3), table.dif-tabla.adenda td:nth-child(3) { width: auto; }
	table.dif-tabla th {
		text-align: left; padding: 0.45rem 0.9rem; font-size: 0.63rem; font-weight: 800; letter-spacing: 0.1em;
		text-transform: uppercase; color: var(--texto-tenue); border-bottom: 1px solid var(--borde);
	}
	table.dif-tabla td { padding: 0.5rem 0.9rem; border-bottom: 1px solid var(--borde); vertical-align: top; }
	table.dif-tabla tr:last-child td { border-bottom: 0; }
	table.dif-tabla .nombre { color: var(--texto); font-weight: 600; width: 190px; }
	table.dif-tabla .antes { color: var(--texto-suave); width: 220px; }
	table.dif-tabla .flecha { color: var(--texto-tenue); width: 28px; text-align: center; padding-left: 0; padding-right: 0; }

	.col-nuevo-cab { background: #f59e0b !important; color: #1a1203 !important; }
	table.dif-tabla td.col-nuevo {
		background: rgba(245, 158, 11, 0.18);
		border-left: 1px solid #b45309;
		color: var(--texto);
		font-weight: 500;
	}
	/* Sin cambio: valor neutro; con cambio: rojo */
	table.dif-tabla td.col-nuevo.sin-cambio { color: var(--texto-tenue); font-weight: 400; }

	table.dif-lineas { width: 100%; border-collapse: collapse; font-size: 0.8rem; table-layout: fixed; }
	table.dif-lineas col.c-orden { width: 34px; }
	table.dif-lineas col.c-num { width: 104px; }

	table.dif-lineas th {
		text-align: left; padding: 0.35rem 0.6rem; font-size: 0.6rem; font-weight: 800; letter-spacing: 0.1em;
		text-transform: uppercase; color: var(--texto-tenue); border-bottom: 1px solid var(--borde);
	}
	table.dif-lineas th.num, table.dif-lineas td.num { text-align: right; font-variant-numeric: tabular-nums; }
	table.dif-lineas th.grupo { text-align: center; letter-spacing: 0.08em; border-left: 1px solid var(--borde); }
	table.dif-lineas th.grupo.ahora-g { color: #1a1203; background: #f59e0b; border-bottom-color: #b45309; }
	table.dif-lineas td { padding: 0.45rem 0.6rem; border-bottom: 1px solid var(--borde); }
	table.dif-lineas td.antes { color: var(--texto-suave); }
	table.dif-lineas td.col-nuevo { background: rgba(245, 158, 11, 0.16); border-left: 1px solid #b45309; color: var(--texto-suave); }
	table.dif-lineas td.col-nuevo.ahora { color: #f87171; font-weight: 700; }
	/* Cambios efectivos: lo cambiado en General / Adenda / Auxiliares en rojo */
	table.dif-tabla td.col-nuevo.cambio-efectivo { color: #f87171; font-weight: 700; }
	/* Línea nueva (no existía en la original): todo su lado nuevo es cambio efectivo */
	table.dif-lineas tr.nueva td.col-nuevo { color: #f87171; font-weight: 700; }
	table.dif-lineas .idx { color: var(--texto-tenue); font-size: 0.7rem; font-weight: 700; }

	.pie {
		display: flex; align-items: center; gap: 1rem;
		padding: 0.75rem 1.2rem; border-top: 1px solid var(--borde-suave); background: var(--superficie-suave);
	}
	.pie .resumen { color: var(--texto-suave); font-size: 0.8rem; }
	.pie .resumen b { color: var(--texto); }
	.pie .aviso-pie { color: var(--alerta-texto); font-size: 0.76rem; }
	.pie .der { margin-left: auto; display: flex; gap: 0.6rem; }

	.btn {
		display: inline-flex; align-items: center; justify-content: center; gap: 6px;
		padding: 0.5rem 0.75rem; border-radius: 0.55rem; border: 1px solid var(--borde);
		background: var(--superficie-alta); cursor: pointer; font-size: 0.8rem;
	}
	.btn.primario { background: var(--primario); border-color: transparent; color: #fff; font-weight: 600; }
	.btn:disabled { opacity: 0.4; cursor: not-allowed; }
</style>
