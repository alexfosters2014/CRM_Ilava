<script lang="ts">
	import { cerrarAlClicFondo } from './cerrar-fondo.ts';
	import { confirmar } from './confirmacion.svelte.ts';
	import { iconos } from './iconos.ts';
	import { formatearFechaHora } from '#lib/servicios/fechas.ts';
	import {
		actualizarEnvioDocumento,
		eliminarDocumento,
		listarDocumentos,
		obtenerUrlGoogleDocumento,
		subirDocumento,
		urlDescargarDocumento,
		urlVerDocumento,
		type DocumentoVista,
		type EntidadDocumento,
		type ModuloDocumento
	} from '#lib/servicios-datos-api/index.ts';

	interface Props {
		modulo: ModuloDocumento;
		entidadTipo: EntidadDocumento;
		entidadId: number;
		periodo?: string | null;
		soloLectura?: boolean;
		/** Muestra el check para incluir cada archivo en el correo de la factura. */
		mostrarEnvioPorCorreo?: boolean;
		/** Avisa al contenedor para refrescar contadores. */
		onCambio?: () => void;
	}

	let {
		modulo,
		entidadTipo,
		entidadId,
		periodo = null,
		soloLectura = false,
		mostrarEnvioPorCorreo = false,
		onCambio
	}: Props = $props();

	const MAX_BYTES = 20 * 1024 * 1024;
	const MIMES_PERMITIDOS = new Set([
		'application/pdf',
		'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
		'application/vnd.ms-excel',
		'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		'application/msword',
		'image/jpeg',
		'image/png',
		'image/webp',
		'image/gif'
	]);
	const EXTENSIONES_PERMITIDAS = new Set([
		'.pdf',
		'.xlsx',
		'.xls',
		'.docx',
		'.doc',
		'.jpg',
		'.jpeg',
		'.png',
		'.webp',
		'.gif'
	]);

	let documentos = $state<DocumentoVista[]>([]);
	let cargando = $state(true);
	let subiendo = $state(false);
	let error = $state<string | null>(null);
	let aviso = $state<string | null>(null);
	let visor = $state<DocumentoVista | null>(null);
	let abriendoGoogle = $state<number | null>(null);
	let cambiandoEnvio = $state<number | null>(null);
	let inputArchivo = $state<HTMLInputElement | null>(null);
	let ultimaClave = '';

	function formatearBytes(bytes: number): string {
		if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}

	function tipoDocumento(mime: string): string {
		if (mime === 'application/pdf') return 'PDF';
		if (mime.includes('spreadsheet') || mime === 'application/vnd.ms-excel') return 'Excel';
		if (mime.includes('word') || mime === 'application/msword') return 'Word';
		if (mime.startsWith('image/')) return 'Imagen';
		return 'Archivo';
	}

	function puedeVerseInline(mime: string): boolean {
		return mime === 'application/pdf' || mime.startsWith('image/');
	}

	function puedeAbrirEnGoogle(mime: string): boolean {
		return (
			mime === 'application/pdf' ||
			mime.includes('spreadsheet') ||
			mime === 'application/vnd.ms-excel' ||
			mime.includes('word') ||
			mime === 'application/msword'
		);
	}

	async function abrirEnGoogle(documento: DocumentoVista) {
		error = null;
		aviso = null;

		// Se abre la pestaña en el mismo gesto del usuario; si se espera al
		// fetch, el navegador puede bloquearla. Si falla, se cierra.
		const ventana = window.open('', '_blank');
		if (!ventana) {
			error = 'El navegador bloqueó la pestaña nueva. Permití ventanas emergentes para este sitio.';
			return;
		}
		ventana.opener = null;
		abriendoGoogle = documento.id;
		try {
			const url = await obtenerUrlGoogleDocumento(documento.id);
			ventana.location.replace(url);
		} catch (e) {
			ventana.close();
			error = (e as Error).message;
		} finally {
			abriendoGoogle = null;
		}
	}

	async function cargar() {
		cargando = true;
		error = null;
		try {
			documentos = await listarDocumentos({ modulo, entidadTipo, entidadId });
		} catch (e) {
			error = (e as Error).message;
		} finally {
			cargando = false;
		}
	}

	$effect(() => {
		const clave = `${modulo}:${entidadTipo}:${entidadId}`;
		if (clave === ultimaClave) return;
		ultimaClave = clave;
		void cargar();
	});

	async function alElegirArchivo(evento: Event) {
		const entrada = evento.currentTarget as HTMLInputElement;
		const archivos = Array.from(entrada.files ?? []);
		entrada.value = '';
		if (archivos.length === 0) return;

		subiendo = true;
		error = null;
		aviso = null;
		const subidos: DocumentoVista[] = [];
		const fallidos: string[] = [];

		for (const [indice, archivo] of archivos.entries()) {
			if (archivos.length > 1) {
				aviso = `Subiendo ${indice + 1} de ${archivos.length}…`;
			}

			const extension = archivo.name.toLowerCase().match(/\.[a-z0-9]{2,6}$/)?.[0] ?? '';
			const permitido = MIMES_PERMITIDOS.has(archivo.type) || EXTENSIONES_PERMITIDAS.has(extension);
			if (!permitido) {
				fallidos.push(`${archivo.name}: formato no permitido`);
				continue;
			}
			if (archivo.size > MAX_BYTES) {
				fallidos.push(`${archivo.name}: supera el máximo de 20 MB`);
				continue;
			}

			try {
				const documento = await subirDocumento({
					archivo,
					modulo,
					entidadTipo,
					entidadId,
					periodo
				});
				subidos.push(documento);
			} catch (e) {
				fallidos.push(`${archivo.name}: ${(e as Error).message}`);
			}
		}

		if (subidos.length > 0) {
			documentos = [
				...subidos,
				...documentos.filter((item) => !subidos.some((nuevo) => nuevo.id === item.id))
			];
			onCambio?.();
		}

		aviso =
			subidos.length === 1
				? subidos[0].version > 1
					? `Documento subido como versión ${subidos[0].version}`
					: 'Documento subido'
				: subidos.length > 1
					? `${subidos.length} documentos subidos`
					: null;
		error = fallidos.length > 0 ? fallidos.join(' · ') : null;
		subiendo = false;
	}

	async function cambiarEnvio(documento: DocumentoVista, enviarPorCorreo: boolean) {
		cambiandoEnvio = documento.id;
		error = null;
		aviso = null;
		try {
			const actualizado = await actualizarEnvioDocumento(documento.id, enviarPorCorreo);
			documentos = documentos.map((item) =>
				item.id === actualizado.id ? actualizado : item
			);
			aviso = enviarPorCorreo
				? 'El archivo se enviará por correo'
				: 'El archivo ya no se enviará por correo';
			onCambio?.();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			cambiandoEnvio = null;
		}
	}

	async function borrar(documento: DocumentoVista) {
		const confirmado = await confirmar({
			titulo: 'Eliminar documento',
			mensaje: `El documento “${documento.nombreOriginal}” dejará de mostrarse en el CRM.`,
			detalle: 'El archivo se conserva en Drive para el historial.',
			etiquetaConfirmar: 'Eliminar',
			tono: 'peligro'
		});
		if (!confirmado) return;

		error = null;
		aviso = null;
		try {
			await eliminarDocumento(documento.id);
			documentos = documentos.filter((item) => item.id !== documento.id);
			if (visor?.id === documento.id) visor = null;
			aviso = 'Documento eliminado del CRM';
			onCambio?.();
		} catch (e) {
			error = (e as Error).message;
		}
	}
</script>

<svelte:window
	onkeydown={(evento) => {
		if (evento.key === 'Escape' && visor) visor = null;
	}}
/>

<div class="documentos">
	<div class="barra">
		{#if !soloLectura}
			<button
				type="button"
				class="btn-subir"
				disabled={subiendo}
				onclick={() => inputArchivo?.click()}
			>
				{subiendo ? 'Subiendo…' : 'Subir archivo'}
			</button>
			<input
				bind:this={inputArchivo}
				type="file"
				multiple
				accept="application/pdf,image/jpeg,image/png,image/webp,image/gif,.xlsx,.xls,.docx,.doc,.pdf"
				hidden
				onchange={alElegirArchivo}
			/>
		{/if}
		<span class="ayuda">
			PDF, Excel, Word o imágenes de hasta 20 MB cada uno. Podés elegir varios. Se guardan en
			la carpeta del módulo.
		</span>
	</div>

	{#if error}<div class="aviso error">{error}</div>{/if}
	{#if aviso}<div class="aviso ok">{aviso}</div>{/if}

	{#if cargando}
		<p class="estado">Cargando documentos…</p>
	{:else if documentos.length === 0}
		<p class="estado">Todavía no hay documentos asociados.</p>
	{:else}
		<ul class="lista">
			{#each documentos as documento (documento.id)}
				<li>
					<div class="info">
						<strong title={documento.nombreOriginal}>{documento.nombreOriginal}</strong>
						<small>
							{tipoDocumento(documento.mime)} · v{documento.version} · {formatearBytes(
								documento.bytes
							)} · {formatearFechaHora(documento.creadoEn)}
							{#if documento.origen === 'CAPTURA'} · Comprobante capturado{/if}
						</small>
					</div>
					<div class="acciones">
						{#if mostrarEnvioPorCorreo}
							<label
								class="envio-check"
								title="Incluir este archivo en el correo de la factura"
							>
								<input
									type="checkbox"
									checked={documento.enviarPorCorreo}
									disabled={soloLectura || cambiandoEnvio === documento.id}
									onchange={(evento) =>
										cambiarEnvio(documento, evento.currentTarget.checked)}
								/>
								<span>Enviar</span>
							</label>
						{/if}
						{#if puedeVerseInline(documento.mime)}
							<button
								type="button"
								class="btn-icono"
								title="Ver"
								aria-label={`Ver ${documento.nombreOriginal}`}
								onclick={() => (visor = documento)}
							>
								{@html iconos.ojo}
							</button>
						{/if}
						{#if puedeAbrirEnGoogle(documento.mime)}
							<button
								type="button"
								class="btn-icono"
								title="Abrir en Google"
								aria-label={`Abrir ${documento.nombreOriginal} en Google`}
								disabled={abriendoGoogle === documento.id}
								onclick={() => abrirEnGoogle(documento)}
							>
								{@html iconos.exterior}
							</button>
						{/if}
						<a
							class="btn-icono"
							href={urlDescargarDocumento(documento.id)}
							title="Descargar"
							aria-label={`Descargar ${documento.nombreOriginal}`}
						>
							{@html iconos.descargar}
						</a>
						{#if !soloLectura}
							<button
								type="button"
								class="btn-icono peligro"
								title="Eliminar del CRM"
								aria-label={`Eliminar ${documento.nombreOriginal}`}
								onclick={() => borrar(documento)}
							>
								{@html iconos.papelera}
							</button>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</div>

{#if visor}
	<div
		class="fondo-visor"
		role="presentation"
		tabindex="-1"
		use:cerrarAlClicFondo={() => (visor = null)}
		onkeydown={(evento) => {
			if (evento.key === 'Escape') visor = null;
		}}
	>
		<div
			class="visor"
			role="dialog"
			aria-modal="true"
			aria-label={visor.nombreOriginal}
			tabindex="-1"
			onclick={(evento) => evento.stopPropagation()}
			onkeydown={(evento) => evento.stopPropagation()}
		>
			<header>
				<strong>{visor.nombreOriginal}</strong>
				<div class="visor-acciones">
					<a class="btn-visor" href={urlDescargarDocumento(visor.id)}>Descargar</a>
					<button type="button" class="btn-visor" onclick={() => (visor = null)}>Cerrar</button>
				</div>
			</header>
			{#if visor.mime.startsWith('image/')}
				<img src={urlVerDocumento(visor.id)} alt={visor.nombreOriginal} />
			{:else}
				<iframe src={urlVerDocumento(visor.id)} title={visor.nombreOriginal}></iframe>
			{/if}
		</div>
	</div>
{/if}

<style>
	.documentos {
		display: grid;
		gap: 0.7rem;
	}

	.barra {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.7rem;
	}

	.btn-subir {
		border: 1px solid var(--primario-borde);
		border-radius: 0.5rem;
		background: var(--primario-tenue);
		color: var(--primario-texto);
		padding: 0.45rem 0.85rem;
		font-size: 0.75rem;
		cursor: pointer;
	}

	.btn-subir:disabled {
		opacity: 0.6;
		cursor: wait;
	}

	.ayuda,
	.estado {
		font-size: 0.7rem;
		color: var(--texto-suave);
	}

	.estado {
		margin: 0;
		padding: 0.8rem;
		border: 1px dashed var(--borde-suave);
		border-radius: 0.6rem;
	}

	.lista {
		display: grid;
		gap: 0.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.lista li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.6rem 0.75rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.6rem;
		background: var(--superficie-alta);
	}

	.info {
		display: grid;
		gap: 0.15rem;
		min-width: 0;
	}

	.info strong {
		font-size: 0.76rem;
		color: var(--texto);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.info small {
		font-size: 0.66rem;
		color: var(--texto-suave);
	}

	.acciones {
		display: flex;
		align-items: center;
		gap: 0.35rem;
	}

	.envio-check {
		display: inline-flex;
		align-items: center;
		gap: 0.28rem;
		color: var(--texto-suave);
		font-size: 0.62rem;
		font-weight: 750;
		letter-spacing: 0;
		text-transform: none;
		cursor: pointer;
		white-space: nowrap;
	}

	.envio-check input {
		width: 0.95rem;
		height: 0.95rem;
		min-width: auto;
		margin: 0;
		padding: 0;
		accent-color: var(--primario);
	}

	.btn-icono {
		display: grid;
		place-items: center;
		width: 1.8rem;
		height: 1.8rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.45rem;
		background: var(--superficie);
		color: var(--texto-suave);
		cursor: pointer;
	}

	.btn-icono:hover {
		color: var(--texto);
		border-color: var(--borde-fuerte);
	}

	.btn-icono:disabled {
		opacity: 0.5;
		cursor: wait;
	}

	.btn-icono.peligro:hover {
		color: var(--peligro-texto);
		border-color: var(--peligro-borde);
	}

	.btn-icono :global(svg) {
		width: 0.95rem;
		height: 0.95rem;
	}

	.aviso {
		padding: 0.5rem 0.7rem;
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

	.fondo-visor {
		position: fixed;
		inset: 0;
		z-index: 90;
		display: grid;
		place-items: center;
		padding: 1rem;
		background: var(--velo-modal);
	}

	.visor {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		width: min(70rem, 96vw);
		height: min(90vh, 60rem);
		border-radius: 0.8rem;
		background: var(--modal-fondo);
		box-shadow: var(--sombra-modal);
		overflow: hidden;
	}

	.visor header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.7rem 0.9rem;
		border-bottom: 1px solid var(--borde-suave);
		background: var(--modal-cabecera-fondo);
	}

	.visor header strong {
		font-size: 0.8rem;
		color: var(--texto);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.visor-acciones {
		display: flex;
		gap: 0.5rem;
	}

	.btn-visor {
		border: 1px solid var(--borde-suave);
		border-radius: 0.45rem;
		background: var(--superficie);
		color: var(--texto-suave);
		padding: 0.35rem 0.7rem;
		font-size: 0.7rem;
		text-decoration: none;
		cursor: pointer;
	}

	.visor iframe,
	.visor img {
		width: 100%;
		height: 100%;
		border: 0;
		background: #fff;
	}

	.visor img {
		object-fit: contain;
	}
</style>
