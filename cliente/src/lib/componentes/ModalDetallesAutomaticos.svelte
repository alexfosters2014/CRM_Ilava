<script lang="ts">
	import ModalPanel from './ModalPanel.svelte';
	import { iconos } from './iconos.ts';
	import {
		asociarArchivos,
		elegirCarpetaLocal,
		soportaSelectorCarpetas,
		validarArchivoAdjunto,
		type ArchivoLocal
	} from '#lib/servicios/detalles-automaticos.ts';
	import {
		subirDocumento,
		type ConteoDocumentos,
		type FacturaListado
	} from '#lib/servicios-datos-api/index.ts';

	interface Props {
		facturas: FacturaListado[];
		conteosDocumentos: Record<number, ConteoDocumentos>;
		onCerrar: () => void;
		onSubido: (resultado: { subidos: number; errores: string[] }) => Promise<void> | void;
	}

	let { facturas, conteosDocumentos, onCerrar, onSubido }: Props = $props();

	interface ArchivoAsignado {
		file: File;
		nombre: string;
		rutaRelativa?: string;
		manual?: boolean;
		/** Bandera "Enviar por mail" del documento; arranca activada. */
		enviarPorCorreo: boolean;
	}

	const ACEPTA_ARCHIVOS =
		'application/pdf,image/jpeg,image/png,image/webp,image/gif,.xlsx,.xls,.docx,.doc,.pdf';

	let paso = $state<'inicio' | 'resultado'>('inicio');
	let carpetaNombre = $state('');
	let asignaciones = $state<Record<number, ArchivoAsignado[]>>({});
	let archivosSinCoincidencia = $state<ArchivoLocal[]>([]);
	let ignorados = $state(0);
	let eligiendo = $state(false);
	let subiendo = $state(false);
	let error = $state<string | null>(null);
	let erroresSubida = $state<string[]>([]);
	let progreso = $state<{ actual: number; total: number; nombre: string } | null>(null);
	let inputArchivo: HTMLInputElement | undefined = $state();
	let facturaObjetivo: number | null = null;

	/** Facturas del Facturador que todavía no tienen ningún archivo subido. */
	let facturasSinAdjunto = $derived(
		facturas.filter((factura) => (conteosDocumentos[factura.id]?.total ?? 0) === 0)
	);

	let reconocidas = $derived.by(() => {
		const conArchivo = facturasSinAdjunto.filter(
			(factura) => (asignaciones[factura.id]?.length ?? 0) > 0
		);
		// Primero las que exigen adjunto obligatorio; después el resto de las reconocidas.
		return [
			...conArchivo.filter((factura) => factura.llevaAdjuntos),
			...conArchivo.filter((factura) => !factura.llevaAdjuntos)
		];
	});

	/** Solo las facturas con adjunto obligatorio que quedaron sin archivo. */
	let noReconocidas = $derived(
		facturasSinAdjunto.filter(
			(factura) => factura.llevaAdjuntos && (asignaciones[factura.id]?.length ?? 0) === 0
		)
	);

	let totalArchivos = $derived(
		reconocidas.reduce((total, factura) => total + (asignaciones[factura.id]?.length ?? 0), 0)
	);

	function cerrar() {
		if (subiendo) return;
		onCerrar();
	}

	async function seleccionarCarpeta() {
		if (eligiendo || subiendo) return;
		error = null;
		erroresSubida = [];
		if (!soportaSelectorCarpetas()) {
			error = 'Este navegador no permite elegir carpetas locales. Usá Chrome o Edge.';
			return;
		}
		eligiendo = true;
		try {
			const elegida = await elegirCarpetaLocal();
			if (!elegida) return;
			if (elegida.archivos.length === 0 && elegida.ignorados === 0) {
				error = 'La carpeta elegida no tiene archivos.';
				return;
			}

			const { asignados, sinCoincidencia } = asociarArchivos(
				facturasSinAdjunto,
				elegida.archivos
			);
			const mapa: Record<number, ArchivoAsignado[]> = {};
			for (const [id, lista] of asignados) {
				mapa[id] = lista.map((archivo) => ({
					file: archivo.file,
					nombre: archivo.nombre,
					rutaRelativa: archivo.rutaRelativa,
					enviarPorCorreo: true
				}));
			}

			carpetaNombre = elegida.nombre;
			asignaciones = mapa;
			archivosSinCoincidencia = sinCoincidencia;
			ignorados = elegida.ignorados;
			paso = 'resultado';
		} catch (e) {
			error = (e as Error).message;
		} finally {
			eligiendo = false;
		}
	}

	function elegirArchivoManual(facturaId: number) {
		if (subiendo) return;
		error = null;
		facturaObjetivo = facturaId;
		if (inputArchivo) {
			inputArchivo.value = '';
			inputArchivo.click();
		}
	}

	function alElegirArchivoManual(evento: Event) {
		const entrada = evento.currentTarget as HTMLInputElement;
		const archivo = entrada.files?.[0];
		entrada.value = '';
		const id = facturaObjetivo;
		facturaObjetivo = null;
		if (!archivo || id === null) return;

		const problema = validarArchivoAdjunto(archivo);
		if (problema) {
			error = problema;
			return;
		}
		error = null;
		asignaciones = {
			...asignaciones,
			[id]: [{ file: archivo, nombre: archivo.name, manual: true, enviarPorCorreo: true }]
		};
	}

	async function subirAsignados() {
		if (subiendo) return;
		const pendientes: { factura: FacturaListado; archivo: ArchivoAsignado }[] = [];
		for (const factura of facturasSinAdjunto) {
			for (const archivo of asignaciones[factura.id] ?? []) {
				pendientes.push({ factura, archivo });
			}
		}
		if (pendientes.length === 0) return;

		subiendo = true;
		error = null;
		erroresSubida = [];
		progreso = { actual: 0, total: pendientes.length, nombre: '' };
		let subidos = 0;
		const errores: string[] = [];

		for (const [indice, item] of pendientes.entries()) {
			progreso = { actual: indice + 1, total: pendientes.length, nombre: item.archivo.nombre };
			const problema = validarArchivoAdjunto(item.archivo.file);
			if (problema) {
				errores.push(`${item.factura.contactoFacturacion}: ${problema}`);
				continue;
			}
			try {
				await subirDocumento({
					archivo: item.archivo.file,
					modulo: 'FACTURACION',
					entidadTipo: 'FACTURA',
					entidadId: item.factura.id,
					periodo: item.factura.periodo,
					enviarPorCorreo: item.archivo.enviarPorCorreo
				});
				subidos += 1;
			} catch (e) {
				errores.push(
					`${item.factura.contactoFacturacion} — ${item.archivo.nombre}: ${(e as Error).message}`
				);
			}
		}

		erroresSubida = errores;
		progreso = null;
		subiendo = false;
		await onSubido({ subidos, errores });
	}
</script>

<ModalPanel
	titulo="Detalles automáticos"
	etiqueta="ADJUNTOS · ESTE EQUIPO"
	subtitulo={paso === 'inicio'
		? 'Elegí una carpeta para reconocer sus archivos por servicio.'
		: 'Resultado del cruce entre archivos y facturas.'}
	onCerrar={cerrar}
>
	{#if error}
		<div class="aviso error" role="alert">{error}</div>
	{/if}
	{#if erroresSubida.length > 0}
		<div class="aviso error" role="alert">
			<strong>No se pudieron subir algunos archivos:</strong>
			<ul>
				{#each erroresSubida as mensaje (mensaje)}
					<li>{mensaje}</li>
				{/each}
			</ul>
		</div>
	{/if}

	{#if paso === 'inicio'}
		<div class="inicio">
			<div class="icono-carpeta" aria-hidden="true">
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
					<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
				</svg>
			</div>
			<h3>Seleccionar carpeta de archivos</h3>
			<p>
				Se abre el diálogo de carpetas de Windows en tu laptop. Se leerán los archivos de la
				carpeta elegida y se cruzarán con los servicios de las facturas para asociarlos
				automáticamente. Se priorizan las facturas con adjunto obligatorio; las demás también
				se reconocen si coinciden.
			</p>
			<div class="como-reconoce">
				<span class="como-titulo">Cómo reconoce los adjuntos</span>
				<ul>
					<li>
						<strong>Por el nombre del archivo:</strong> se compara con el contacto de
						facturación y el nombre de fantasía de cada servicio.
					</li>
					<li>
						<strong>Palabras completas:</strong> busca las palabras significativas del
						nombre (3 letras o más, sin acentos). Ignora conectores y palabras genéricas
						como <em>de, la, SA, factura, PDF, mes</em> o los nombres de meses.
					</li>
					<li>
						<strong>Sin acentos ni mayúsculas:</strong> da igual escribir
						<code>factura_nutria.pdf</code> o <code>NUTRIA-Enero.pdf</code>.
					</li>
					<li>
						<strong>Puntaje:</strong> pesa más el nombre completo o una porción contigua
						(p. ej. <em>nutria</em> dentro de <code>factura-nutria-cooperativa.pdf</code>);
						si no, cuenta cuántas palabras coinciden y su largo.
					</li>
					<li>
						<strong>Etiqueta del envío:</strong> si el nombre menciona la etiqueta de
						una factura (p. ej. <em>MELO</em> o <em>DURAZNO</em>), esa factura suma y
						gana ante otras del mismo servicio.
					</li>
					<li>
						<strong>Período de la factura:</strong> si el nombre menciona el mes y año
						(<code>diciembre 2026</code>, <code>2026-12</code>, <code>12-2026</code>) se
						prefiere la factura de ese período; primero pesa la etiqueta y después el
						período.
					</li>
					<li>
						<strong>Ejemplo:</strong> con facturas del mismo servicio UTEC, un archivo
						<code>utec melo diciembre 2026.xlsm</code> se asigna a la factura UTEC MELO
						diciembre 2026, y <code>utec durazno diciembre 2026.xlsx</code> a la factura
						UTEC DURAZNO diciembre 2026.
					</li>
					<li>
						<strong>Mejor coincidencia:</strong> cada archivo se asigna a la factura con
						más coincidencias. Primero se prueban las facturas con adjunto obligatorio y
						después el resto. La etiqueta o el período solos no alcanzan: el nombre del
						servicio tiene que coincidir.
					</li>
					<li>
						<strong>Extensiones y tamaño:</strong> se aceptan PDF, imágenes (JPG, PNG,
						WebP, GIF), Excel y Word; hasta 20 MB por archivo y carpetas de hasta 3 niveles
						(500 archivos). Los demás archivos se ignoran.
					</li>
					<li>
						<strong>Revisión manual:</strong> después del cruce se pueden cambiar los
						archivos con el clip o elegir uno para las facturas sin coincidencia; los
						archivos sin reconocer no se suben.
					</li>
				</ul>
			</div>
			<span class="chip alerta">
				{facturasSinAdjunto.length}
				{facturasSinAdjunto.length === 1 ? 'factura sin adjunto' : 'facturas sin adjunto'}
			</span>
			{#if facturasSinAdjunto.length === 0}
				<p class="sin-facturas">No hay facturas sin adjunto en el Facturador.</p>
			{/if}
			<button
				type="button"
				class="btn btn-primario btn-central"
				disabled={eligiendo || facturasSinAdjunto.length === 0}
				onclick={() => void seleccionarCarpeta()}
			>
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
				</svg>
				{eligiendo ? 'Abriendo…' : 'Abrir carpeta'}
			</button>
			<span class="nota-api">Se usa el selector nativo de Chrome/Edge (File System Access API).</span>
		</div>
	{:else}
		<div class="resumen">
			<span class="chip carpeta">Carpeta: {carpetaNombre}</span>
			<span class="chip alerta">
				{facturasSinAdjunto.length}
				{facturasSinAdjunto.length === 1 ? 'sin adjunto' : 'sin adjunto'}
			</span>
			<span class="chip ok">{reconocidas.length} reconocidas</span>
			<span class="chip">{noReconocidas.length} obligatorias sin archivo</span>
			<button
				type="button"
				class="btn-cambiar"
				disabled={eligiendo || subiendo}
				onclick={() => void seleccionarCarpeta()}
			>
				{eligiendo ? 'Abriendo…' : 'Cambiar carpeta'}
			</button>
		</div>

		{#if subiendo && progreso}
			<p class="progreso" role="status">
				Subiendo {progreso.actual} de {progreso.total}: <strong>{progreso.nombre}</strong>
			</p>
		{/if}

		{#if reconocidas.length > 0}
			<section class="bloque">
				<div class="bloque-cab">
					<h4>Reconocidos</h4>
					<span class="cantidad">se suben a Drive como adjunto de la factura</span>
				</div>
				<div class="cards">
					{#each reconocidas as factura (factura.id)}
						{@const archivos = asignaciones[factura.id] ?? []}
						<article class="card reconocido">
							<div class="textos">
								<span class="servicio" title={factura.contactoFacturacion}>{factura.contactoFacturacion}</span>
								{#if factura.nombreFantasia?.trim()}
									<span class="fantasia" title={factura.nombreFantasia}>{factura.nombreFantasia}</span>
								{/if}
								{#each archivos as archivo, indice (archivo.nombre + (archivo.rutaRelativa ?? '') + ':' + indice)}
									<div class="archivo-fila">
										<span class="archivo" title={archivo.rutaRelativa ?? archivo.nombre}>
											{archivo.nombre}{archivo.manual ? ' (elegido)' : ''}
										</span>
										<label class="envio" title="Enviar este archivo por mail junto con la factura">
											<input
												type="checkbox"
												bind:checked={archivo.enviarPorCorreo}
												disabled={subiendo}
											/>
											<span>Enviar por mail</span>
										</label>
									</div>
								{/each}
							</div>
							<button
								type="button"
								class="clip activo"
								disabled={subiendo}
								title="Cambiar archivo asociado"
								aria-label={`Cambiar archivo de ${factura.contactoFacturacion}`}
								onclick={() => elegirArchivoManual(factura.id)}
							>
								{@html iconos.clip}
								<span class="badge">{archivos.length}</span>
							</button>
						</article>
					{/each}
				</div>
			</section>
		{/if}

		{#if noReconocidas.length > 0}
			<section class="bloque">
				<div class="bloque-cab">
					<h4>Sin archivo reconocido</h4>
					<span class="cantidad">solo obligatorias · clic en el clip para elegir otro archivo</span>
				</div>
				<div class="cards">
					{#each noReconocidas as factura (factura.id)}
						<article class="card">
							<div class="textos">
								<span class="servicio" title={factura.contactoFacturacion}>{factura.contactoFacturacion}</span>
								{#if factura.nombreFantasia?.trim()}
									<span class="fantasia" title={factura.nombreFantasia}>{factura.nombreFantasia}</span>
								{/if}
							</div>
							<button
								type="button"
								class="clip"
								disabled={subiendo}
								title="Elegir archivo para esta factura"
								aria-label={`Elegir archivo para ${factura.contactoFacturacion}`}
								onclick={() => elegirArchivoManual(factura.id)}
							>
								{@html iconos.clip}
							</button>
						</article>
					{/each}
				</div>
			</section>
		{/if}

		{#if archivosSinCoincidencia.length > 0}
			<section class="bloque">
				<div class="bloque-cab">
					<h4>Archivos sin reconocer</h4>
					<span class="cantidad">
						{archivosSinCoincidencia.length}
						{archivosSinCoincidencia.length === 1 ? 'archivo' : 'archivos'} · no se
						{archivosSinCoincidencia.length === 1 ? 'va' : 'van'} a subir
					</span>
				</div>
				<ul class="lista-sin-reconocer">
					{#each archivosSinCoincidencia as archivo (archivo.rutaRelativa ?? archivo.nombre)}
						<li>
							<span class="archivo-nombre">{archivo.nombre}</span>
							{#if archivo.rutaRelativa && archivo.rutaRelativa !== archivo.nombre}
								<span class="archivo-ruta" title={archivo.rutaRelativa}>
									{archivo.rutaRelativa}
								</span>
							{/if}
						</li>
					{/each}
				</ul>
			</section>
		{/if}
		{#if ignorados > 0}
			<p class="sin-coincidencia">
				{ignorados} {ignorados === 1 ? 'archivo ignorado' : 'archivos ignorados'} por formato o tamaño.
			</p>
		{/if}
	{/if}

	<input
		bind:this={inputArchivo}
		type="file"
		accept={ACEPTA_ARCHIVOS}
		hidden
		onchange={alElegirArchivoManual}
	/>

	{#snippet acciones()}
		{#if paso === 'resultado'}
			<span class="ayuda-pie">Solo se suben los archivos asignados.</span>
		{/if}
		<button type="button" class="btn btn-secundario" disabled={subiendo} onclick={cerrar}>
			Cancelar
		</button>
		{#if paso === 'resultado'}
			<button
				type="button"
				class="btn btn-primario"
				disabled={subiendo || totalArchivos === 0}
				onclick={() => void subirAsignados()}
			>
				{subiendo ? 'Subiendo…' : `Subir ${totalArchivos} archivo${totalArchivos === 1 ? '' : 's'} a Drive`}
			</button>
		{/if}
	{/snippet}
</ModalPanel>

<style>
	.aviso { margin: 0 0 0.8rem; padding: 0.65rem 0.8rem; border-radius: 0.65rem; font-size: 0.72rem; line-height: 1.45; }
	.aviso.error { border: 1px solid var(--peligro-borde); background: var(--peligro-tenue); color: var(--peligro-texto); }
	.aviso ul { margin: 0.35rem 0 0; padding-left: 1.1rem; }
	.aviso li { margin-top: 0.2rem; }

	.inicio { display: grid; justify-items: center; gap: 10px; padding: 28px 18px 30px; border: 1px dashed var(--borde); border-radius: 0.85rem; background: rgba(255, 255, 255, 0.015); text-align: center; }
	.icono-carpeta { display: grid; place-items: center; width: 56px; height: 56px; border: 1px solid var(--primario-borde); border-radius: 1rem; background: var(--primario-tenue); color: var(--primario-texto); }
	.icono-carpeta svg { width: 28px; height: 28px; }
	.inicio h3 { margin: 0; font-size: 0.95rem; color: var(--texto); }
	.inicio p { max-width: 32rem; margin: 0; color: var(--texto-suave); font-size: 0.75rem; line-height: 1.5; }
	.sin-facturas { color: var(--alerta-texto) !important; font-weight: 700; }
	.nota-api { color: var(--texto-tenue); font-size: 0.66rem; }
	.como-reconoce { width: min(40rem, 100%); margin-top: 4px; padding: 0.7rem 0.85rem; border: 1px solid var(--borde); border-radius: 0.65rem; background: var(--superficie); text-align: left; }
	.como-titulo { display: block; margin-bottom: 0.35rem; color: var(--texto-suave); font-size: 0.6rem; font-weight: 800; letter-spacing: 0.07em; text-transform: uppercase; }
	.como-reconoce ul { display: grid; gap: 0.3rem; margin: 0; padding-left: 1.05rem; color: var(--texto-suave); font-size: 0.68rem; line-height: 1.45; }
	.como-reconoce li strong { color: var(--texto); }
	.como-reconoce code { padding: 0.05rem 0.25rem; border: 1px solid var(--borde-suave); border-radius: 0.25rem; background: var(--superficie-alta); color: var(--texto); font-size: 0.64rem; }
	.btn-central { margin-top: 4px; padding: 0 1rem; min-height: 2.35rem; display: inline-flex; align-items: center; gap: 0.4rem; }
	.btn-central svg { width: 0.95rem; height: 0.95rem; }

	.resumen { display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; margin-bottom: 0.9rem; }
	.chip { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.3rem 0.55rem; border: 1px solid var(--borde); border-radius: 999px; background: var(--superficie); color: var(--texto-suave); font-size: 0.65rem; font-weight: 700; }
	.chip.carpeta { border-color: var(--primario-borde); color: var(--primario-texto); }
	.chip.ok { border-color: var(--exito-borde); background: var(--exito-tenue); color: var(--exito-texto); }
	.chip.alerta { border-color: var(--alerta-borde); background: var(--alerta-tenue); color: var(--alerta-texto); }
	.btn-cambiar { margin-left: auto; border: 0; background: transparent; color: var(--primario-texto); font: inherit; font-size: 0.68rem; font-weight: 800; text-decoration: underline dotted; cursor: pointer; }
	.btn-cambiar:disabled { opacity: 0.5; cursor: default; }

	.progreso { margin: 0 0 0.8rem; padding: 0.55rem 0.7rem; border: 1px solid var(--primario-borde); border-radius: 0.6rem; background: var(--primario-tenue); color: var(--primario-texto); font-size: 0.7rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

	.bloque { margin-top: 1rem; }
	.bloque:first-of-type { margin-top: 0; }
	.bloque-cab { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; margin-bottom: 0.45rem; }
	.bloque-cab h4 { margin: 0; color: var(--texto-suave); font-size: 0.68rem; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; }
	.cantidad { color: var(--texto-tenue); font-size: 0.64rem; font-weight: 700; text-align: right; }
	.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(245px, 1fr)); gap: 0.5rem; }

	.card { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 0.6rem; padding: 0.6rem 0.7rem; border: 1px solid var(--borde); border-radius: 0.65rem; background: var(--superficie); }
	.card.reconocido { border-color: var(--alerta-borde); background: linear-gradient(180deg, rgba(251, 191, 36, 0.06), rgba(18, 28, 49, 0.85)); }
	.card .textos { min-width: 0; display: grid; gap: 2px; }
	.card .servicio { color: var(--texto); font-size: 0.72rem; font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.card .fantasia { color: var(--texto-suave); font-size: 0.63rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.card .archivo { color: #fcd34d; font-size: 0.68rem; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.archivo-fila { min-width: 0; display: grid; gap: 0.3rem; margin-top: 0.1rem; }
	.envio { display: inline-flex; align-items: center; justify-self: start; gap: 0.35rem; padding: 0.18rem 0.45rem 0.18rem 0.3rem; border: 1px solid var(--primario-borde); border-radius: 0.45rem; background: var(--superficie); color: var(--texto); font-size: 0.63rem; font-weight: 700; cursor: pointer; user-select: none; transition: border-color 140ms ease, background 140ms ease, color 140ms ease; }
	.envio:hover { border-color: var(--primario); }
	.envio input { appearance: none; display: grid; place-items: center; width: 0.95rem; height: 0.95rem; margin: 0; border: 1.5px solid var(--primario); border-radius: 0.25rem; background: var(--superficie); cursor: pointer; }
	.envio input::after { content: ''; width: 0.5rem; height: 0.28rem; border-left: 2px solid #ffffff; border-bottom: 2px solid #ffffff; transform: rotate(-45deg) translate(1px, -1px) scale(0); transition: transform 120ms ease; }
	.envio input:checked { background: var(--primario); }
	.envio input:checked::after { transform: rotate(-45deg) translate(1px, -1px) scale(1); }
	.envio:has(input:not(:checked)) { border-color: var(--borde); background: transparent; color: var(--texto-tenue); }
	.envio:has(input:not(:checked)) input { border-color: var(--texto-tenue); }
	.envio input:disabled { opacity: 0.55; cursor: default; }
	.envio:has(input:disabled) { cursor: default; opacity: 0.75; }

	.clip { position: relative; display: grid; place-items: center; width: 2rem; height: 2rem; padding: 0; border: 1px solid var(--borde); border-radius: 0.55rem; background: transparent; color: var(--texto-tenue); cursor: pointer; transition: border-color 150ms ease, background 150ms ease, color 150ms ease; }
	.clip:hover:not(:disabled) { border-color: var(--primario-borde); background: var(--primario-tenue); color: var(--primario-texto); }
	.clip:disabled { opacity: 0.5; cursor: default; }
	.clip :global(svg) { width: 0.95rem; height: 0.95rem; }
	.clip.activo { border-color: var(--alerta-borde); background: var(--alerta-tenue); color: #fbbf24; }
	.clip .badge { position: absolute; top: -0.42rem; right: -0.42rem; display: grid; place-items: center; min-width: 1.05rem; height: 1.05rem; padding: 0 0.25rem; border-radius: 999px; background: #fbbf24; color: #201a04; font-size: 0.58rem; font-weight: 900; }

	.sin-coincidencia { margin: 0.7rem 0 0; padding: 0.5rem 0.65rem; border: 1px dashed var(--borde); border-radius: 0.6rem; color: var(--texto-suave); font-size: 0.68rem; }
	.lista-sin-reconocer { display: grid; gap: 0.35rem; margin: 0; padding: 0; list-style: none; }
	.lista-sin-reconocer li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.3rem 0.75rem; padding: 0.48rem 0.65rem; border: 1px dashed var(--borde); border-radius: 0.55rem; background: rgba(255, 255, 255, 0.015); font-size: 0.68rem; }
	.archivo-nombre { color: var(--texto); font-weight: 700; overflow-wrap: anywhere; }
	.archivo-ruta { color: var(--texto-tenue); font-size: 0.62rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }

	.ayuda-pie { margin-right: auto; color: var(--texto-tenue); font-size: 0.66rem; }
	.btn { display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; min-height: 2.25rem; padding: 0 0.9rem; border: 1px solid var(--borde); border-radius: 0.65rem; background: var(--superficie); color: var(--texto-suave); font: inherit; font-size: 0.72rem; font-weight: 700; cursor: pointer; }
	.btn:disabled { opacity: 0.5; cursor: default; }
	.btn-secundario:hover:not(:disabled) { border-color: var(--borde-fuerte); color: var(--texto); }
	.btn-primario { border-color: var(--primario); background: var(--primario); color: var(--texto-inverso); }
</style>
