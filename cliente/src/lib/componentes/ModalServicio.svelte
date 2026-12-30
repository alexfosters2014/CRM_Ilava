<script lang="ts">
	/**
	 * Modal de edición de un servicio: datos generales, etiquetas de destino y
	 * mails agrupados por etiqueta.
	 *
	 * Los mails y etiquetas se guardan al instante; los cambios generales se
	 * persisten con el botón Guardar. Avisa al padre con `onCambio` después de
	 * cada cambio de mails/etiquetas y con `onGuardado` al guardar el servicio.
	 *
	 * Los mails se pueden arrastrar a otra tarjeta/chip de etiqueta para moverlos;
	 * el botón de copiar también se arrastra para copiarlos sin quitarlos de la
	 * etiqueta original. En táctil/teclado, los botones de mover y copiar piden
	 * elegir una etiqueta destino.
	 */
	import { onMount, untrack } from 'svelte';
	import { cerrarAlClicFondo } from './cerrar-fondo.ts';
	import { iconos } from './iconos.ts';
	import { confirmar } from './confirmacion.svelte.ts';
	import {
		actualizarServicio,
		agregarEmailsServicio,
		actualizarEtiquetaServicio,
		cambiarEtiquetaEmail,
		cambiarUsoEmail,
		crearEtiquetaServicio,
		listarCatalogos,
		listarEmailsServicio,
		listarGruposCobranza,
		quitarEtiquetaEmail,
		unificarEmailsServicio,
		type Catalogos,
		type EmailServicio,
		type EtiquetaServicio,
		type GrupoCobranzaAdmin,
		type ModoEmails,
		type ServicioListado,
		type TipoNumeracion,
		type UsoEmail
	} from '#lib/servicios-datos-api/index.ts';
	import { esEtiquetaGeneral } from '#lib/servicios/etiquetas.ts';

	interface Props {
		servicio: ServicioListado;
		onCerrar: () => void;
		/** Se llama después de guardar los datos generales del servicio. */
		onGuardado?: () => void | Promise<void>;
		/** Se llama después de crear/editar etiquetas o modificar mails. */
		onCambio?: () => void | Promise<void>;
	}

	let { servicio, onCerrar, onGuardado, onCambio }: Props = $props();

	function edicionInicial(datos: ServicioListado) {
		return {
			nombreFantasia: datos.nombreFantasia ?? '',
			numeracion: datos.numeracion ?? '',
			tipoNumeracion: datos.tipoNumeracion as TipoNumeracion,
			grupoId: datos.grupoId,
			grupoCobranzaId: (datos.grupoCobranzaId ?? '') as number | '',
			cantidadDiasVencimiento: datos.cantidadDiasVencimiento ?? 30,
			celular: datos.celular ?? '',
			comentarioGestionFacturacion: datos.comentarioGestionFacturacion ?? '',
			envioFactura: (datos.envioFactura ?? 'SIEMPRE') as 'SIEMPRE' | 'NUNCA'
		};
	}

	type ModoMovimiento = 'mover' | 'copiar';
	interface AccionEmail {
		emailId: number;
		origenId: number;
		modo: ModoMovimiento;
	}

	let edicion = $state(edicionInicial(untrack(() => servicio)));
	let catalogos = $state<Catalogos | null>(null);
	let gruposCobranza = $state<GrupoCobranzaAdmin[]>([]);
	let guardando = $state(false);
	let error = $state<string | null>(null);

	// Emails del servicio: se guardan al instante, no con el botón Guardar.
	let emails = $state<EmailServicio[]>([]);
	let etiquetas = $state<EtiquetaServicio[]>([]);
	let modoEmails = $state<ModoEmails>('VACIO');
	let cargandoEmails = $state(false);
	let guardandoEmail = $state(false);
	let errorEmails = $state<string | null>(null);
	let mensajeEmails = $state('');
	let nuevoEmail = $state('');
	let nuevoUso = $state<UsoEmail>('COBRANZA');
	let destinosSeleccionados = $state<number[]>([]);
	/** Modal flotante de alta de mails, anclado al botón Agregar mails. */
	let modalAltaAbierto = $state(false);
	/** Modal flotante de alta de etiqueta, anclado al botón Agregar etiqueta. */
	let modalEtiquetaAbierto = $state(false);
	// Gestión de etiquetas del servicio.
	let nuevaEtiquetaNombre = $state('');
	let etiquetaSeleccionada = $state<number | ''>('');
	let editandoEtiqueta = $state(false);
	let nombreEtiquetaBorrador = $state('');
	let guardandoEtiqueta = $state(false);
	let errorEtiqueta = $state<string | null>(null);
	// Arrastre y fallback táctil/teclado.
	let arrastre = $state<AccionEmail | null>(null);
	let destinoResaltado = $state<number | null>(null);
	let accionPendiente = $state<AccionEmail | null>(null);

	const textoModo: Record<ModoEmails, string> = {
		VACIO: 'Sin emails',
		COMPARTIDO: 'Mismo listado para facturación y cobranza',
		SEPARADO: 'Listados separados',
		MIXTO: 'Listado mixto'
	};

	let grupos = $derived(
		etiquetas.map((etiqueta) => ({
			etiqueta,
			mails: emails.filter((email) => email.etiquetaIds.includes(etiqueta.id))
		}))
	);
	let etiquetasActivas = $derived(etiquetas.filter((etiqueta) => etiqueta.activo));
	let destinosActivosSeleccionados = $derived(
		destinosSeleccionados.filter((id) => etiquetas.some((etiqueta) => etiqueta.id === id && etiqueta.activo))
	);
	let emailAccionPendiente = $derived(
		accionPendiente ? (emails.find((email) => email.id === accionPendiente?.emailId) ?? null) : null
	);

	onMount(() => {
		void cargarCatalogos();
		void cargarEmails(servicio.id);
	});

	async function cargarCatalogos() {
		try {
			const [catalogosApi, gruposApi] = await Promise.all([
				listarCatalogos(),
				listarGruposCobranza()
			]);
			catalogos = catalogosApi;
			gruposCobranza = gruposApi;
		} catch (e) {
			error = (e as Error).message;
		}
	}

	async function cargarEmails(servicioId: number) {
		cargandoEmails = true;
		try {
			const datos = await listarEmailsServicio(servicioId);
			emails = datos.emails;
			etiquetas = datos.etiquetas;
			modoEmails = datos.modo;

			const activas = etiquetas.filter((etiqueta) => etiqueta.activo).map((etiqueta) => etiqueta.id);
			destinosSeleccionados = destinosSeleccionados.filter((id) => activas.includes(id));
			if (destinosSeleccionados.length === 0) {
				const general =
					etiquetas.find((etiqueta) => etiqueta.activo && esEtiquetaGeneral(etiqueta.nombre)) ??
					etiquetas.find((etiqueta) => etiqueta.activo);
				destinosSeleccionados = general ? [general.id] : [];
			}
			if (!etiquetas.some((etiqueta) => etiqueta.id === etiquetaSeleccionada)) {
				etiquetaSeleccionada = etiquetas[0]?.id ?? '';
			}
			if (accionPendiente) {
				const email = emails.find((item) => item.id === accionPendiente?.emailId);
				if (!email || !email.etiquetaIds.includes(accionPendiente.origenId)) {
					accionPendiente = null;
				}
			}
		} catch (e) {
			errorEmails = (e as Error).message;
		} finally {
			cargandoEmails = false;
		}
	}

	async function refrescarEmails() {
		await cargarEmails(servicio.id);
	}

	async function avisarCambio() {
		await onCambio?.();
	}

	function etiquetaNombre(id: number): string {
		return etiquetas.find((etiqueta) => etiqueta.id === id)?.nombre ?? 'Sin etiqueta';
	}

	function mensajeAlta(
		resultado: Awaited<ReturnType<typeof agregarEmailsServicio>>,
		destinos: number[]
	): string {
		const partes: string[] = [];
		if (resultado.agregados > 0) {
			partes.push(
				`${resultado.agregados} mail${resultado.agregados === 1 ? '' : 's'} agregado${resultado.agregados === 1 ? '' : 's'}`
			);
		}
		if ((resultado.vinculados ?? 0) > 0) {
			const n = resultado.vinculados ?? 0;
			partes.push(`${n} mail${n === 1 ? '' : 's'} sumado${n === 1 ? '' : 's'} a nueva${n === 1 ? '' : 's'} etiqueta${n === 1 ? '' : 's'}`);
		}
		if (resultado.compartidos > 0) {
			partes.push(`${resultado.compartidos} pasó a recibir ambos`);
		}
		if (resultado.existentes > 0) {
			partes.push(`${resultado.existentes} ya estaba${resultado.existentes === 1 ? '' : 'n'} en ${destinos.length === 1 ? etiquetaNombre(destinos[0]) : 'los destinos'}`);
		}
		return partes.join(' · ') || 'Sin cambios';
	}

	function toggleDestino(etiquetaId: number) {
		if (!etiquetas.some((etiqueta) => etiqueta.id === etiquetaId && etiqueta.activo)) return;
		destinosSeleccionados = destinosSeleccionados.includes(etiquetaId)
			? destinosSeleccionados.filter((id) => id !== etiquetaId)
			: [...destinosSeleccionados, etiquetaId];
	}

	function abrirModalAlta() {
		if (guardandoEmail || guardandoEtiqueta) return;
		errorEmails = null;
		if (!destinosSeleccionados.some((id) => etiquetas.some((etiqueta) => etiqueta.id === id && etiqueta.activo))) {
			const general =
				etiquetas.find((etiqueta) => etiqueta.activo && esEtiquetaGeneral(etiqueta.nombre)) ??
				etiquetas.find((etiqueta) => etiqueta.activo);
			destinosSeleccionados = general ? [general.id] : [];
		}
		modalAltaAbierto = true;
	}

	async function guardarEdicion() {
		guardando = true;
		error = null;
		try {
			const numeracionLimpia = edicion.numeracion.trim();
			await actualizarServicio(servicio.id, {
				nombreFantasia: edicion.nombreFantasia.trim() || null,
				numeracion: numeracionLimpia || null,
				tipoNumeracion: numeracionLimpia ? edicion.tipoNumeracion : 'SIN_NUMERACION',
				grupoId: edicion.grupoId,
				grupoCobranzaId: edicion.grupoCobranzaId === '' ? null : Number(edicion.grupoCobranzaId),
				cantidadDiasVencimiento: Math.min(365, Math.max(0, Math.trunc(Number(edicion.cantidadDiasVencimiento) || 0))),
				celular: edicion.celular.trim() || null,
				comentarioGestionFacturacion: edicion.comentarioGestionFacturacion.trim() || null,
				envioFactura: edicion.envioFactura
			});
			await onGuardado?.();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			guardando = false;
		}
	}

	async function agregarEmailCompartido() {
		if (guardandoEmail) return;
		const texto = nuevoEmail.trim();
		if (!texto) return;
		const destinos = destinosActivosSeleccionados;
		if (destinos.length === 0) {
			errorEmails = 'Elegí al menos una etiqueta de destino';
			return;
		}
		guardandoEmail = true;
		errorEmails = null;
		mensajeEmails = '';
		try {
			const resultado = await agregarEmailsServicio(servicio.id, texto, nuevoUso, destinos);
			nuevoEmail = '';
			modalAltaAbierto = false;
			await refrescarEmails();
			mensajeEmails = mensajeAlta(resultado, destinos);
			await avisarCambio();
		} catch (e) {
			errorEmails = (e as Error).message;
		} finally {
			guardandoEmail = false;
		}
	}

	async function cambiarDestino(email: EmailServicio, uso: UsoEmail) {
		if (guardandoEmail || email.uso === uso) return;
		guardandoEmail = true;
		errorEmails = null;
		mensajeEmails = '';
		try {
			await cambiarUsoEmail(email.id, uso);
			await refrescarEmails();
			await avisarCambio();
		} catch (e) {
			errorEmails = (e as Error).message;
			// El select ya muestra la opción elegida: recargar la deja en el valor real.
			await refrescarEmails();
		} finally {
			guardandoEmail = false;
		}
	}

	async function quitarDeEtiqueta(email: EmailServicio, etiquetaId: number) {
		if (guardandoEmail) return;
		const nombre = etiquetaNombre(etiquetaId);
		const otras = email.etiquetaIds.filter((id) => id !== etiquetaId);
		const mensaje =
			otras.length === 0
				? `${email.email} no está en otras etiquetas: si lo quitás de ${nombre} deja de recibir mails.`
				: `${email.email} sigue en ${otras.map((id) => etiquetaNombre(id)).join(', ')}.`;
		const confirmado = await confirmar({
			titulo: 'Quitar de etiqueta',
			mensaje: `¿Quitar ${email.email} de ${nombre}? ${mensaje}`,
			tono: 'peligro',
			etiquetaConfirmar: 'Quitar'
		});
		if (!confirmado) return;
		guardandoEmail = true;
		errorEmails = null;
		mensajeEmails = '';
		try {
			await quitarEtiquetaEmail(email.id, etiquetaId);
			await refrescarEmails();
			mensajeEmails = `${email.email} quitado de ${nombre}`;
			await avisarCambio();
		} catch (e) {
			errorEmails = (e as Error).message;
		} finally {
			guardandoEmail = false;
		}
	}

	async function aplicarAccion(accion: AccionEmail, destinoId: number) {
		if (guardandoEmail) return;
		const email = emails.find((item) => item.id === accion.emailId);
		if (!email) return;
		const nombreDestino = etiquetaNombre(destinoId);
		if (accion.modo === 'mover' && accion.origenId === destinoId) return;
		if (accion.modo === 'copiar' && email.etiquetaIds.includes(destinoId)) {
			mensajeEmails = `${email.email} ya está en ${nombreDestino}`;
			return;
		}
		guardandoEmail = true;
		errorEmails = null;
		mensajeEmails = '';
		try {
			if (accion.modo === 'mover') {
				await cambiarEtiquetaEmail(email.id, destinoId, accion.origenId);
			} else {
				await cambiarEtiquetaEmail(email.id, destinoId);
			}
			await refrescarEmails();
			await avisarCambio();
			mensajeEmails =
				accion.modo === 'mover'
					? `${email.email} movido de ${etiquetaNombre(accion.origenId)} a ${nombreDestino}`
					: `${email.email} copiado a ${nombreDestino}`;
		} catch (e) {
			errorEmails = (e as Error).message;
			await refrescarEmails();
		} finally {
			guardandoEmail = false;
		}
	}

	// ---------- Drag & drop ----------

	function iniciarArrastre(
		evento: DragEvent,
		email: EmailServicio,
		origenId: number,
		modo: ModoMovimiento
	) {
		if (guardandoEmail) {
			evento.preventDefault();
			return;
		}
		arrastre = { emailId: email.id, origenId, modo };
		accionPendiente = null;
		errorEmails = null;
		if (evento.dataTransfer) {
			evento.dataTransfer.effectAllowed = modo === 'mover' ? 'move' : 'copy';
			evento.dataTransfer.setData('text/plain', email.email);
		}
	}

	function terminarArrastre() {
		arrastre = null;
		destinoResaltado = null;
	}

	function puedeSoltar(etiquetaDestino: number): boolean {
		if (!arrastre) return false;
		if (!etiquetas.some((etiqueta) => etiqueta.id === etiquetaDestino && etiqueta.activo)) return false;
		if (arrastre.modo === 'mover') return etiquetaDestino !== arrastre.origenId;
		const email = emails.find((item) => item.id === arrastre?.emailId);
		return !!email && !email.etiquetaIds.includes(etiquetaDestino);
	}

	function permitirSoltar(evento: DragEvent, etiquetaDestino: number) {
		if (!puedeSoltar(etiquetaDestino)) return;
		evento.preventDefault();
		if (evento.dataTransfer) {
			evento.dataTransfer.dropEffect = arrastre?.modo === 'copiar' ? 'copy' : 'move';
		}
		destinoResaltado = etiquetaDestino;
	}

	function alSoltar(evento: DragEvent, etiquetaDestino: number) {
		if (!puedeSoltar(etiquetaDestino)) {
			terminarArrastre();
			return;
		}
		evento.preventDefault();
		const accion = arrastre;
		terminarArrastre();
		if (accion) void aplicarAccion(accion, etiquetaDestino);
	}

	// ---------- Fallback táctil / teclado ----------

	function abrirAccionPendiente(email: EmailServicio, origenId: number, modo: ModoMovimiento) {
		if (guardandoEmail) return;
		const misma =
			accionPendiente?.emailId === email.id &&
			accionPendiente.origenId === origenId &&
			accionPendiente.modo === modo;
		accionPendiente = misma ? null : { emailId: email.id, origenId, modo };
		errorEmails = null;
		mensajeEmails = '';
	}

	function cancelarAccionPendiente() {
		accionPendiente = null;
	}

	function elegirDestinoPendiente(etiquetaDestino: number) {
		const accion = accionPendiente;
		if (!accion) return;
		const email = emails.find((item) => item.id === accion.emailId);
		if (!email) {
			accionPendiente = null;
			return;
		}
		if (accion.modo === 'mover' && accion.origenId === etiquetaDestino) return;
		if (accion.modo === 'copiar' && email.etiquetaIds.includes(etiquetaDestino)) return;
		accionPendiente = null;
		void aplicarAccion(accion, etiquetaDestino);
	}

	// ---------- Etiquetas ----------

	async function crearEtiqueta() {
		if (guardandoEtiqueta) return;
		const nombre = nuevaEtiquetaNombre.trim();
		if (!nombre) return;
		guardandoEtiqueta = true;
		errorEtiqueta = null;
		try {
			const creada = await crearEtiquetaServicio(servicio.id, nombre);
			nuevaEtiquetaNombre = '';
			modalEtiquetaAbierto = false;
			await refrescarEmails();
			etiquetaSeleccionada = creada.id;
			if (!destinosSeleccionados.includes(creada.id)) {
				destinosSeleccionados = [...destinosSeleccionados, creada.id];
			}
			mensajeEmails = `Etiqueta "${creada.nombre}" creada`;
			await avisarCambio();
		} catch (e) {
			errorEtiqueta = (e as Error).message;
		} finally {
			guardandoEtiqueta = false;
		}
	}

	function empezarRenombre() {
		const etiqueta = etiquetas.find((item) => item.id === etiquetaSeleccionada);
		if (!etiqueta) return;
		nombreEtiquetaBorrador = etiqueta.nombre;
		editandoEtiqueta = true;
		errorEtiqueta = null;
	}

	async function guardarRenombre() {
		if (guardandoEtiqueta) return;
		const etiqueta = etiquetas.find((item) => item.id === etiquetaSeleccionada);
		if (!etiqueta) return;
		const nombre = nombreEtiquetaBorrador.trim();
		if (!nombre || nombre === etiqueta.nombre) {
			editandoEtiqueta = false;
			return;
		}
		guardandoEtiqueta = true;
		errorEtiqueta = null;
		try {
			await actualizarEtiquetaServicio(servicio.id, etiqueta.id, { nombre });
			editandoEtiqueta = false;
			await refrescarEmails();
			mensajeEmails = `Etiqueta renombrada a "${nombre}"`;
			await avisarCambio();
		} catch (e) {
			errorEtiqueta = (e as Error).message;
		} finally {
			guardandoEtiqueta = false;
		}
	}

	async function alternarEtiqueta() {
		if (guardandoEtiqueta) return;
		const etiqueta = etiquetas.find((item) => item.id === etiquetaSeleccionada);
		if (!etiqueta) return;
		guardandoEtiqueta = true;
		errorEtiqueta = null;
		try {
			await actualizarEtiquetaServicio(servicio.id, etiqueta.id, { activo: !etiqueta.activo });
			if (etiqueta.activo) {
				destinosSeleccionados = destinosSeleccionados.filter((id) => id !== etiqueta.id);
			}
			await refrescarEmails();
			mensajeEmails = `Etiqueta "${etiqueta.nombre}" ${etiqueta.activo ? 'desactivada' : 'activada'}`;
			await avisarCambio();
		} catch (e) {
			errorEtiqueta = (e as Error).message;
		} finally {
			guardandoEtiqueta = false;
		}
	}

	async function unificarListas() {
		if (guardandoEmail) return;
		const soloUna = emails.filter((email) => email.uso !== 'COMPARTIDO').length;
		const confirmado = await confirmar({
			titulo: 'Unificar listas',
			mensaje: `Los ${emails.length} mails pasan a recibir facturas y estados de cuenta. Se pierde la clasificación actual de ${soloUna} mail(s), no las direcciones.`,
			etiquetaConfirmar: 'Continuar'
		});
		if (!confirmado) return;
		guardandoEmail = true;
		errorEmails = null;
		mensajeEmails = '';
		try {
			const resultado = await unificarEmailsServicio(servicio.id);
			await refrescarEmails();
			mensajeEmails =
				resultado.actualizados > 0
					? `${resultado.actualizados} mail(s) ahora reciben ambos`
					: 'Los mails ya estaban unificados';
			await avisarCambio();
		} catch (e) {
			errorEmails = (e as Error).message;
		} finally {
			guardandoEmail = false;
		}
	}
</script>

<div
	class="fondo-modal"
	role="presentation"
	tabindex="-1"
	use:cerrarAlClicFondo={() => {
		if (guardando) return;
		if (modalAltaAbierto) {
			modalAltaAbierto = false;
			return;
		}
		if (modalEtiquetaAbierto) {
			modalEtiquetaAbierto = false;
			return;
		}
		onCerrar();
	}}
>
	<div
		class="modal"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		aria-label="Editar servicio"
		onclick={(evento) => evento.stopPropagation()}
		onkeydown={(evento) => {
			evento.stopPropagation();
			if (evento.key === 'Escape') {
				if (modalAltaAbierto) {
					modalAltaAbierto = false;
					return;
				}
				if (modalEtiquetaAbierto) {
					modalEtiquetaAbierto = false;
					return;
				}
				if (editandoEtiqueta) {
					editandoEtiqueta = false;
					return;
				}
				onCerrar();
			}
		}}
	>
		<header class="modal-cabecera">
			<div>
				<h2>{servicio.contactoFacturacion}</h2>
				<p class="meta">RUT/CI y datos del servicio</p>
			</div>
			<button type="button" class="btn-cerrar" aria-label="Cerrar" onclick={onCerrar}>×</button>
		</header>

		<div class="modal-cuerpo">
			{#if error}
				<p class="aviso error-mensaje" role="alert">{error}</p>
			{/if}

			<div class="bloque datos">
			<h3>Datos del servicio</h3>
			<label class="campo">
				<span>Nombre de fantasía</span>
				<input bind:value={edicion.nombreFantasia} placeholder="Opcional" />
			</label>
			<div class="campos-en-linea">
				<label class="campo">
					<span>RUT/CI</span>
					<input bind:value={edicion.numeracion} placeholder="Sin numeración" />
				</label>
				<label class="campo">
					<span>Tipo</span>
					<select bind:value={edicion.tipoNumeracion}>
						<option value="RUT">RUT</option>
						<option value="CEDULA">CEDULA</option>
						<option value="OTROS">OTROS</option>
						<option value="SIN_NUMERACION">SIN_NUMERACION</option>
					</select>
				</label>
			</div>
			<label class="campo">
				<span>Grupo de facturación</span>
				<select bind:value={edicion.grupoId}>
					{#each (catalogos?.grupos ?? []).filter((grupo) => grupo.activo || grupo.id === edicion.grupoId) as grupo}
						<option value={grupo.id}>{grupo.nombre}</option>
					{/each}
				</select>
			</label>
			<label class="campo">
				<span>Grupo de cobranza</span>
				<select bind:value={edicion.grupoCobranzaId}>
					<option value="">Sin grupo</option>
					{#each gruposCobranza.filter((grupo) => grupo.activo || grupo.id === edicion.grupoCobranzaId) as grupo}
						<option value={grupo.id}>{grupo.nombre}</option>
					{/each}
				</select>
			</label>
			<label class="campo">
				<span>Días de vencimiento</span>
				<input type="number" min="0" max="365" step="1" bind:value={edicion.cantidadDiasVencimiento} />
				<small>Días entre la emisión y el vencimiento (plazo de pago).</small>
			</label>
			<label class="campo">
				<span>Celular WhatsApp</span>
				<input bind:value={edicion.celular} placeholder="099 123 456" inputmode="tel" />
				<small>Móvil uruguayo. Se copia al abrir un seguimiento y es la llave para recibir sus respuestas.</small>
			</label>
			<label class="campo">
				<span>Comentario de gestión de facturación</span>
				<textarea rows="2" bind:value={edicion.comentarioGestionFacturacion} placeholder="Opcional"></textarea>
			</label>
			<div class="campo">
				<span>Envío de comprobantes por mail</span>
				<label class="fila-switch">
					<span class="switch">
						<input
							type="checkbox"
							checked={edicion.envioFactura === 'SIEMPRE'}
							onchange={(evento) =>
								(edicion.envioFactura = evento.currentTarget.checked ? 'SIEMPRE' : 'NUNCA')}
							aria-label="Enviar comprobantes por mail"
						/>
						<span class="pista"></span>
					</span>
					<strong class="valor-switch">
						{edicion.envioFactura === 'SIEMPRE' ? 'Enviar por mail' : 'No enviar por mail (DGI)'}
					</strong>
				</label>
				<small>Default para nuevas plantillas; las existentes conservan su propia decisión.</small>
			</div>
			</div>

			<div class="bloque ambar">
			<div class="seccion-emails">
				<div class="emails-cabecera">
					<h3>Emails</h3>
					<span class="modo-emails" class:compartido={modoEmails === 'COMPARTIDO'} class:mixto={modoEmails === 'MIXTO'}>
						{textoModo[modoEmails]}
					</span>
				</div>
				<p class="ayuda">
					Un mismo mail puede recibir varias etiquetas. Se guardan al instante; no dependen del
					botón Guardar.
				</p>

				<div class="etiquetas-servicio bloque-verde">
					<div class="etiquetas-cabecera">
						<strong>Etiquetas de destino</strong>
						<small>Elegí una etiqueta para filtrar los mails; el lápiz renombra la etiqueta.</small>
					</div>
					<div class="etiquetas-lista">
						{#each etiquetas as etiqueta (etiqueta.id)}
							<span
								class="etiqueta-chip"
								role="group"
								aria-label={`Etiqueta ${etiqueta.nombre}`}
								class:activa={etiqueta.activo}
								class:seleccionada={etiquetaSeleccionada === etiqueta.id}
								class:resaltada={destinoResaltado === etiqueta.id}
								class:soltar={arrastre !== null && puedeSoltar(etiqueta.id)}
								title={etiqueta.activo
									? `${emails.filter((email) => email.etiquetaIds.includes(etiqueta.id)).length} mail(s)`
									: 'Etiqueta inactiva'}
								ondragover={(evento) => permitirSoltar(evento, etiqueta.id)}
								ondrop={(evento) => alSoltar(evento, etiqueta.id)}
							>
								<button
									type="button"
									class="etiqueta-nombre"
									onclick={() => {
										etiquetaSeleccionada = etiqueta.id;
										editandoEtiqueta = false;
										errorEtiqueta = null;
									}}
								>
									<span>{etiqueta.nombre}</span>
									<small>{emails.filter((email) => email.etiquetaIds.includes(etiqueta.id)).length}</small>
								</button>
								<button
									type="button"
									class="etiqueta-lapiz"
									title={`Renombrar ${etiqueta.nombre}`}
									aria-label={`Renombrar ${etiqueta.nombre}`}
									disabled={guardandoEtiqueta}
									onclick={() => {
										etiquetaSeleccionada = etiqueta.id;
										errorEtiqueta = null;
										editandoEtiqueta = true;
										nombreEtiquetaBorrador = etiqueta.nombre;
									}}
								>
									{@html iconos.lapiz}
								</button>
								{#if editandoEtiqueta && etiquetaSeleccionada === etiqueta.id}
									<span class="renombre-inline">
										<input
											bind:value={nombreEtiquetaBorrador}
											maxlength="40"
											aria-label={`Nuevo nombre de ${etiqueta.nombre}`}
											onkeydown={(evento) => {
												evento.stopPropagation();
												if (evento.key === 'Enter') guardarRenombre();
												if (evento.key === 'Escape') editandoEtiqueta = false;
											}}
										/>
										<button type="button" class="btn-etiqueta" disabled={guardandoEtiqueta} onclick={guardarRenombre}>Guardar</button>
										<button type="button" class="btn-etiqueta secundario" onclick={() => (editandoEtiqueta = false)}>Cancelar</button>
									</span>
								{/if}
							</span>
						{/each}
					</div>

					<div class="fila-agregar-etiqueta fila-agregar-mails">
						<button
							type="button"
							class="btn-abrir-etiqueta"
							aria-expanded={modalEtiquetaAbierto}
							aria-controls="modal-nueva-etiqueta"
							disabled={guardandoEtiqueta}
							onclick={() => {
								errorEtiqueta = null;
								modalEtiquetaAbierto = true;
							}}
						>
							{@html iconos.agregar} Agregar etiqueta
						</button>
						{#if modalEtiquetaAbierto}
							<div
								id="modal-nueva-etiqueta"
								class="modal-chico"
								role="dialog"
								aria-modal="false"
								aria-label="Agregar etiqueta"
							>
								<h4>Agregar etiqueta</h4>
								<label class="campo">
									<span>Nombre de la etiqueta</span>
									<input
										bind:value={nuevaEtiquetaNombre}
										maxlength="40"
										placeholder="Ej. MELO"
										aria-label="Nombre de la nueva etiqueta"
										onkeydown={(evento) => { if (evento.key === 'Enter') crearEtiqueta(); }}
									/>
								</label>
								{#if errorEtiqueta}<p class="aviso error-mensaje">{errorEtiqueta}</p>{/if}
								<div class="modal-chico-pie">
									<button type="button" class="btn-modal-cancelar" onclick={() => (modalEtiquetaAbierto = false)}>
										Cancelar
									</button>
									<button
										type="button"
										class="btn-modal-agregar"
										disabled={guardandoEtiqueta || !nuevaEtiquetaNombre.trim()}
										onclick={crearEtiqueta}
									>
										{guardandoEtiqueta ? 'Agregando…' : 'Agregar'}
									</button>
								</div>
							</div>
						{/if}
					</div>
					{#if errorEtiqueta && !modalEtiquetaAbierto}<p class="aviso error-mensaje">{errorEtiqueta}</p>{/if}
				</div>

				{#if accionPendiente && emailAccionPendiente}
					<div class="accion-pendiente" role="status">
						<span>
							Elegí el destino para <strong>{accionPendiente.modo === 'copiar' ? 'copiar' : 'mover'}</strong>
							<strong>{emailAccionPendiente.email}</strong>
						</span>
						<div class="destinos-pendientes">
							{#each etiquetasActivas as etiqueta (etiqueta.id)}
								{@const deshabilitado =
									accionPendiente.modo === 'mover'
										? etiqueta.id === accionPendiente.origenId
										: emailAccionPendiente.etiquetaIds.includes(etiqueta.id)}
								<button
									type="button"
									class="btn-destino"
									disabled={deshabilitado}
									onclick={() => elegirDestinoPendiente(etiqueta.id)}
								>
									{etiqueta.nombre}
								</button>
							{/each}
							<button type="button" class="btn-etiqueta secundario" onclick={cancelarAccionPendiente}>Cancelar</button>
						</div>
					</div>
				{/if}

				<div class="fila-agregar-mails">
					<button
						type="button"
						class="btn-abrir-mails"
						aria-expanded={modalAltaAbierto}
						aria-controls="modal-alta-mails"
						onclick={() => abrirModalAlta()}
					>
						{@html iconos.agregar} Agregar mails
					</button>
					<span class="ayuda">Ingresá uno o varios correos y elegí a qué etiquetas aplicarlos.</span>

					{#if modalAltaAbierto}
						<div
							id="modal-alta-mails"
							class="modal-chico"
							role="dialog"
							aria-modal="false"
							aria-label="Agregar mails"
						>
							<h4>Agregar mails</h4>
							<label class="campo">
								<span>Correos</span>
								<input
									bind:value={nuevoEmail}
									placeholder="correo@cliente.com; otro@cliente.com"
									aria-label="Nuevos emails (separados por punto y coma)"
									onkeydown={(evento) => { if (evento.key === 'Enter') agregarEmailCompartido(); }}
								/>
							</label>
							<label class="campo">
								<span>Cuándo usarlo</span>
								<select bind:value={nuevoUso} aria-label="Destino de los nuevos emails">
									<option value="COMPARTIDO">Facturación y cobranza</option>
									<option value="FACTURACION">Solo facturación</option>
									<option value="COBRANZA">Solo cobranza</option>
								</select>
							</label>
							<div class="alta-destinos">
								<span>Aplicar a</span>
								{#each etiquetasActivas as etiqueta (etiqueta.id)}
									{@const elegida = destinosSeleccionados.includes(etiqueta.id)}
									<button
										type="button"
										class="destino-chip"
										class:activo={elegida}
										aria-pressed={elegida}
										onclick={() => toggleDestino(etiqueta.id)}
									>
										{#if elegida}✓{/if} {etiqueta.nombre}
									</button>
								{/each}
							</div>
							{#if errorEmails}<p class="aviso error-mensaje">{errorEmails}</p>{/if}
							<div class="modal-chico-pie">
								<button type="button" class="btn-modal-cancelar" onclick={() => (modalAltaAbierto = false)}>
									Cancelar
								</button>
								<button
									type="button"
									class="btn-modal-agregar"
									disabled={guardandoEmail || !nuevoEmail.trim() || destinosActivosSeleccionados.length === 0}
									onclick={agregarEmailCompartido}
								>
									{guardandoEmail ? 'Agregando…' : 'Agregar'}
								</button>
							</div>
						</div>
					{/if}
				</div>

				{#if cargandoEmails}
					<p class="ayuda">Cargando emails…</p>
				{:else}
					<div class="grupos-emails">
						{#each grupos as grupo (grupo.etiqueta.id)}
							<section
								class="grupo-email"
								role="group"
								aria-label={`Mails de la etiqueta ${grupo.etiqueta.nombre}`}
								class:inactiva={!grupo.etiqueta.activo}
								class:resaltada={destinoResaltado === grupo.etiqueta.id}
								class:soltar={arrastre !== null && puedeSoltar(grupo.etiqueta.id)}
								ondragover={(evento) => permitirSoltar(evento, grupo.etiqueta.id)}
								ondrop={(evento) => alSoltar(evento, grupo.etiqueta.id)}
							>
								<header class="grupo-cabecera">
									<strong>{grupo.etiqueta.nombre}</strong>
									<span class="conteo">{grupo.mails.length}</span>
									{#if !grupo.etiqueta.activo}<span class="badge-inactiva">Inactiva</span>{/if}
									{#if arrastre && puedeSoltar(grupo.etiqueta.id)}
										<span class="grupo-pista">Soltar acá</span>
									{/if}
								</header>

								<div class="grupo-lista" role="list">
									{#if grupo.mails.length === 0}
										<p class="grupo-vacio">Sin mails en esta etiqueta.</p>
									{:else}
										{#each grupo.mails as email (email.id)}
											<div
												class="mail"
												role="listitem"
												class:arrastrando={arrastre?.emailId === email.id &&
													arrastre?.origenId === grupo.etiqueta.id &&
													arrastre?.modo === 'mover'}
												class:con-accion={accionPendiente?.emailId === email.id &&
													accionPendiente?.origenId === grupo.etiqueta.id}
												draggable={!guardandoEmail}
												ondragstart={(evento) => iniciarArrastre(evento, email, grupo.etiqueta.id, 'mover')}
												ondragend={terminarArrastre}
											>
												<span class="mail-identidad">
													<span class="mail-email">{email.email}</span>
													{#if email.etiquetaIds.length > 1}
														<span class="tag-compartido">En {email.etiquetaIds.length} etiquetas</span>
													{/if}
												</span>
												<select
													value={email.uso}
													disabled={guardandoEmail}
													aria-label={`Destino de ${email.email}`}
													onchange={(evento) => cambiarDestino(email, evento.currentTarget.value as UsoEmail)}
												>
													<option value="COMPARTIDO">Facturación y cobranza</option>
													<option value="FACTURACION">Solo facturación</option>
													<option value="COBRANZA">Solo cobranza</option>
												</select>
												<div class="mail-acciones">
													<button
														type="button"
														class="btn-accion-mail"
														class:activa={accionPendiente?.emailId === email.id &&
															accionPendiente?.origenId === grupo.etiqueta.id &&
															accionPendiente?.modo === 'mover'}
														title="Mover a otra etiqueta"
														aria-label={`Mover ${email.email} a otra etiqueta`}
														disabled={guardandoEmail}
														onclick={() => abrirAccionPendiente(email, grupo.etiqueta.id, 'mover')}
													>{@html iconos.mover}</button>
													<button
														type="button"
														class="btn-accion-mail"
														class:activa={accionPendiente?.emailId === email.id &&
															accionPendiente?.origenId === grupo.etiqueta.id &&
															accionPendiente?.modo === 'copiar'}
														title="Arrastrar para copiar o clic para elegir destino"
														aria-label={`Copiar ${email.email} a otra etiqueta`}
														disabled={guardandoEmail}
														draggable={!guardandoEmail}
														ondragstart={(evento) => {
															evento.stopPropagation();
															iniciarArrastre(evento, email, grupo.etiqueta.id, 'copiar');
														}}
														ondragend={terminarArrastre}
														onclick={() => abrirAccionPendiente(email, grupo.etiqueta.id, 'copiar')}
													>{@html iconos.copiar}</button>
													<button
														type="button"
														class="btn-quitar-email"
														title={`Quitar de ${grupo.etiqueta.nombre}`}
														aria-label={`Quitar ${email.email} de ${grupo.etiqueta.nombre}`}
														disabled={guardandoEmail}
														onclick={() => quitarDeEtiqueta(email, grupo.etiqueta.id)}
													>{@html iconos.papelera}</button>
												</div>
											</div>
										{/each}
									{/if}
								</div>

							</section>
						{/each}
					</div>
				{/if}

				{#if emails.length > 1 && emails.some((email) => email.uso !== 'COMPARTIDO')}
					<button type="button" class="btn-unificar" disabled={guardandoEmail} onclick={unificarListas}>
						Unificar listas: todos reciben ambos
					</button>
				{/if}

				<p class="ayuda">
					Arrastrá una fila para mover el mail de etiqueta, o el botón de copiar para sumarlo a
					otra sin quitarlo de la actual. Quitar de una etiqueta no lo borra de las demás.
				</p>

				{#if errorEmails}<p class="aviso error-mensaje">{errorEmails}</p>{/if}
				{#if mensajeEmails}<p class="aviso ok-mensaje">{mensajeEmails}</p>{/if}
			</div>
			</div>
		</div>

		<footer class="modal-pie">
			<button type="button" class="btn-secundario" onclick={onCerrar} disabled={guardando}>
				Cancelar
			</button>
			<button type="button" class="btn-primario" onclick={guardarEdicion} disabled={guardando}>
				{guardando ? 'Guardando…' : 'Guardar'}
			</button>
		</footer>
	</div>
</div>

<style>
	.fondo-modal { position: fixed; inset: 0; z-index: 95; display: grid; place-items: center; padding: 1.5rem; background: var(--velo-modal); }
	.modal { display: grid; width: min(34rem, 100%); max-height: 88vh; overflow: auto; border-radius: 1rem; background: var(--modal-fondo); box-shadow: var(--sombra-modal); }
	.modal-cabecera { display: flex; align-items: start; justify-content: space-between; gap: 1rem; padding: 1.1rem 1.25rem; border-bottom: 1px solid var(--borde-suave); }
	.modal-cabecera h2 { margin: 0; font-size: .95rem; }
	.meta { display: block; margin: .1rem 0 0; color: var(--texto-suave); font-size: .62rem; }
	.btn-cerrar { border: 0; background: transparent; color: var(--texto-suave); font-size: 1.3rem; line-height: 1; cursor: pointer; }
	.modal-cuerpo { display: grid; gap: .85rem; padding: 1.1rem 1.25rem; }
	.campo { display: grid; gap: 1px; }
	.campo span { color: var(--texto-suave); font-size: .6rem; font-weight: 800; letter-spacing: .07em; text-transform: uppercase; }
	.campo input, .campo select, .campo textarea { padding: .55rem .65rem; border: 1px solid var(--borde); border-radius: .7rem; background: var(--superficie); color: var(--texto); font: inherit; font-size: .74rem; }
	.campo small { color: var(--texto-suave); font-size: .62rem; }
	.fila-switch { display: flex; align-items: center; gap: .6rem; padding: .35rem 0; }
	.valor-switch { color: var(--texto); font-size: .74rem; font-weight: 600; }
	.campo select { min-height: 2.5rem; appearance: none; padding-right: 2rem; background-image: var(--chevron-select); background-repeat: no-repeat; background-position: right .7rem center; background-size: .65rem; }
	.campos-en-linea { display: grid; grid-template-columns: 1fr 1fr; gap: .6rem; }
	.modal-pie { display: flex; justify-content: flex-end; gap: .55rem; padding: 1rem 1.25rem; border-top: 1px solid var(--borde-suave); }
	.btn-primario { border: 0; border-radius: .7rem; padding: .62rem 1rem; background: var(--primario); color: var(--texto-inverso); font: inherit; font-size: .72rem; font-weight: 700; cursor: pointer; }
	.btn-secundario { border: 1px solid var(--borde); border-radius: .7rem; padding: .62rem 1rem; background: var(--superficie-alta); color: var(--texto-suave); font: inherit; font-size: .72rem; font-weight: 700; cursor: pointer; }
	.btn-primario:disabled, .btn-secundario:disabled { opacity: .55; cursor: progress; }

	.switch { position: relative; display: inline-block; width: 2.3rem; height: 1.25rem; }
	.switch input { opacity: 0; width: 0; height: 0; }
	.pista { position: absolute; inset: 0; border-radius: 999px; background: var(--borde-fuerte); cursor: pointer; transition: background 150ms ease; }
	.pista::before { content: ''; position: absolute; top: .15rem; left: .18rem; width: .95rem; height: .95rem; border-radius: 50%; background: var(--superficie); box-shadow: 0 1px 3px rgba(15, 23, 42, .35); transition: transform 150ms ease; }
	.switch input:checked + .pista { background: var(--exito); }
	.switch input:checked + .pista::before { transform: translateX(1.05rem); }
	.switch input:focus-visible + .pista { outline: 2px solid var(--foco); outline-offset: 2px; }

	/* Bloques de color por sección (mismo esquema que el modal de documento). */
	.bloque { display: grid; gap: .55rem; padding: .8rem .9rem; border: 1px solid var(--borde-suave); border-radius: .7rem; }
	.bloque > h3 { margin: 0; font-size: .7rem; text-transform: uppercase; letter-spacing: .05em; color: var(--texto-suave); }
	.bloque.datos { background: var(--bloque-datos-fondo); border-color: var(--bloque-datos-borde); }
	.bloque.datos > h3, .bloque.datos .campo > span { color: var(--bloque-datos-texto); }
	.bloque.datos .campo input, .bloque.datos .campo select, .bloque.datos .campo textarea { background-color: var(--bloque-datos-campo); border-color: var(--bloque-datos-campo-borde); }
	.bloque.ambar { background: var(--bloque-ambar-fondo); border-color: var(--bloque-ambar-borde); }
	.bloque.ambar .seccion-emails { padding: 0; border: 0; background: transparent; }
	.bloque.ambar .emails-cabecera h3 { color: var(--bloque-ambar-texto); }
	.bloque.ambar .modo-emails { background: var(--bloque-ambar-acento-fondo); color: var(--bloque-ambar-acento-texto); }
	.bloque-verde { background: var(--bloque-verde-fondo); border-color: var(--bloque-verde-borde); }
	.bloque-verde .etiquetas-cabecera strong { color: var(--bloque-verde-texto); }
	.bloque-verde .etiqueta-chip { border-color: var(--bloque-verde-acento-borde); background: var(--bloque-verde-campo); color: var(--bloque-verde-texto); }
	.bloque-verde .etiqueta-chip small { background: var(--bloque-verde-acento-fondo); color: var(--bloque-verde-texto); }
	.bloque-verde .etiqueta-chip.seleccionada { background: var(--bloque-verde-acento-fondo); border-color: var(--bloque-verde-acento-borde); box-shadow: inset 0 0 0 1px var(--bloque-verde-acento-borde); }
	.bloque-verde .etiqueta-chip:not(.activa) { border-style: dashed; opacity: .6; }
	.bloque-verde .etiqueta-chip.soltar { border-style: dashed; border-color: var(--bloque-verde-acento-borde); }
	.bloque-verde .etiqueta-chip.resaltada { background: var(--bloque-verde-acento-borde); color: var(--bloque-verde-acento-texto); }
	.bloque-verde .btn-etiqueta { border-color: var(--bloque-verde-acento-borde); background: var(--bloque-verde-acento-fondo); color: var(--bloque-verde-acento-texto); }
	.bloque-verde .btn-etiqueta.secundario { background: transparent; color: var(--texto-suave); border-color: var(--borde); }

	.seccion-emails { display: grid; gap: .6rem; }
	.emails-cabecera { display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
	.emails-cabecera h3 { margin: 0; font-size: .8rem; color: var(--texto); }
	.modo-emails { padding: .12rem .5rem; border-radius: 999px; background: var(--primario-tenue); color: var(--primario-texto); font-size: .58rem; font-weight: 800; text-align: right; }
	.modo-emails.mixto { background: var(--alerta-tenue); color: var(--alerta-texto); }
	.seccion-emails .ayuda { margin: 0; color: var(--texto-suave); font-size: .64rem; line-height: 1.4; }
	.etiquetas-servicio { display: grid; gap: .45rem; padding: .55rem; border: 1px solid var(--borde); border-radius: .6rem; background: var(--superficie); }
	.etiquetas-cabecera { display: flex; flex-wrap: wrap; align-items: baseline; gap: .35rem .6rem; }
	.etiquetas-cabecera strong { color: var(--texto); font-size: .72rem; }
	.etiquetas-cabecera small { color: var(--texto-suave); font-size: .62rem; }
	.etiquetas-lista { display: flex; flex-wrap: wrap; gap: .35rem; }
	.etiqueta-chip { position: relative; display: inline-flex; align-items: center; gap: .15rem; padding: .25rem .35rem .25rem .7rem; border: 1px solid var(--borde); border-radius: 999px; background: var(--superficie-alta); color: var(--texto-suave); font: inherit; font-size: .66rem; font-weight: 700; transition: border-color 120ms ease, background 120ms ease; }
	.etiqueta-nombre { display: inline-flex; align-items: center; gap: .4rem; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; }
	.etiqueta-chip small { display: grid; min-width: 1.1rem; place-items: center; padding: 0 .25rem; border-radius: 999px; background: var(--borde-suave); color: var(--texto-suave); font-size: .58rem; }
	.etiqueta-lapiz { display: grid; place-items: center; width: 1.2rem; height: 1.2rem; padding: 0; border: 0; border-radius: 999px; background: transparent; color: inherit; opacity: .75; font-size: .62rem; cursor: pointer; }
	.etiqueta-lapiz:hover:not(:disabled) { opacity: 1; background: var(--bloque-verde-acento-fondo); }
	.etiqueta-lapiz:disabled { opacity: .4; cursor: default; }
	.etiqueta-lapiz :global(svg) { width: .7rem; height: .7rem; }
	.etiqueta-chip.activa { border-color: var(--primario-borde); color: var(--texto); }
	.etiqueta-chip.seleccionada { border-color: var(--primario); background: var(--primario-tenue); color: var(--primario-texto); box-shadow: inset 0 0 0 1px var(--primario); }
	.etiqueta-chip:not(.activa) { border-style: dashed; opacity: .6; }
	.etiqueta-chip.soltar { border-style: dashed; border-color: var(--primario); }
	.etiqueta-chip.resaltada { background: var(--primario); color: var(--texto-inverso); box-shadow: 0 0 0 2px var(--primario-borde); }
	.renombre-inline { display: inline-flex; align-items: center; gap: .3rem; padding-left: .3rem; }
	.renombre-inline input { width: 7.5rem; padding: .22rem .4rem; border: 1px solid var(--bloque-verde-acento-borde); border-radius: .45rem; background: var(--bloque-verde-campo); color: var(--texto); font: inherit; font-size: .62rem; }
	.btn-etiqueta { border: 1px solid var(--bloque-verde-acento-borde); border-radius: .5rem; padding: .38rem .6rem; background: var(--bloque-verde-acento-fondo); color: var(--bloque-verde-acento-texto); font: inherit; font-size: .64rem; font-weight: 700; cursor: pointer; }
	.btn-etiqueta.secundario { border-color: var(--borde); background: transparent; color: var(--texto-suave); }
	.btn-etiqueta:disabled { opacity: .55; cursor: progress; }

	/* Alta de mails y etiquetas: botón + modal chico flotante anclado debajo. */
	.fila-agregar-mails { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
	.btn-abrir-mails { display: inline-flex; align-items: center; gap: .35rem; border: 1px solid var(--bloque-ambar-acento-borde); border-radius: .55rem; padding: .45rem .8rem; background: var(--bloque-ambar-acento-fondo); color: var(--bloque-ambar-acento-texto); font: inherit; font-size: .68rem; font-weight: 800; cursor: pointer; }
	.btn-abrir-etiqueta { display: inline-flex; align-items: center; gap: .35rem; border: 1px solid var(--bloque-verde-acento-borde); border-radius: .55rem; padding: .42rem .75rem; background: var(--bloque-verde-acento-fondo); color: var(--bloque-verde-acento-texto); font: inherit; font-size: .66rem; font-weight: 800; cursor: pointer; }
	.btn-abrir-etiqueta :global(svg), .btn-abrir-mails :global(svg) { width: .8rem; height: .8rem; }
	.btn-abrir-etiqueta:disabled { opacity: .55; cursor: progress; }
	.fila-agregar-etiqueta { margin-top: -.1rem; }
	.fila-agregar-etiqueta .modal-chico { border-color: var(--bloque-verde-acento-borde); }
	.fila-agregar-etiqueta .modal-chico h4, .fila-agregar-etiqueta .modal-chico .campo > span { color: var(--bloque-verde-texto); }
	.fila-agregar-etiqueta .modal-chico .campo input { background: var(--bloque-verde-campo); border-color: var(--bloque-verde-campo-borde); }
	.fila-agregar-etiqueta .btn-modal-agregar { border-color: var(--bloque-verde-acento-borde); background: var(--bloque-verde-acento-borde); color: var(--bloque-verde-acento-texto); }
	.btn-abrir-mails :global(svg) { width: .8rem; height: .8rem; }
	.btn-abrir-mails:disabled { opacity: .55; cursor: progress; }
	.modal-chico { position: absolute; top: calc(100% + .45rem); left: 0; z-index: 6; display: grid; gap: .6rem; width: min(22rem, 100%); padding: .9rem; border: 1px solid var(--bloque-ambar-acento-borde); border-radius: .8rem; background: var(--modal-fondo); box-shadow: var(--sombra-modal); }
	.modal-chico h4 { margin: 0; font-size: .78rem; color: var(--bloque-ambar-texto); }
	.modal-chico .campo input, .modal-chico .campo select { padding: .45rem .55rem; border: 1px solid var(--bloque-ambar-campo-borde); border-radius: .6rem; background-color: var(--bloque-ambar-campo); color: var(--texto); font: inherit; font-size: .7rem; }
	.modal-chico .campo select { min-height: 2.3rem; appearance: none; padding-right: 2rem; background-image: var(--chevron-select); background-repeat: no-repeat; background-position: right .7rem center; background-size: .65rem; }
	.modal-chico .campo > span { color: var(--bloque-ambar-texto); }
	.modal-chico-pie { display: flex; justify-content: flex-end; gap: .45rem; }
	.btn-modal-cancelar { border: 1px solid var(--borde); border-radius: .5rem; padding: .45rem .8rem; background: var(--superficie-alta); color: var(--texto-suave); font: inherit; font-size: .66rem; font-weight: 700; cursor: pointer; }
	.btn-modal-agregar { border: 1px solid var(--bloque-ambar-acento-borde); border-radius: .5rem; padding: .45rem .85rem; background: var(--bloque-ambar-acento-borde); color: var(--bloque-ambar-acento-texto); font: inherit; font-size: .66rem; font-weight: 800; cursor: pointer; }
	.btn-modal-agregar:disabled { opacity: .55; cursor: not-allowed; }

	.accion-pendiente { display: grid; gap: .45rem; padding: .55rem .65rem; border: 1px solid var(--primario-borde); border-radius: .6rem; background: var(--primario-tenue); color: var(--texto); font-size: .64rem; }
	.accion-pendiente strong { color: var(--primario-texto); }
	.destinos-pendientes { display: flex; flex-wrap: wrap; gap: .35rem; align-items: center; }
	.btn-destino { padding: .35rem .6rem; border: 1px solid var(--primario-borde); border-radius: .5rem; background: var(--superficie); color: var(--primario-texto); font: inherit; font-size: .64rem; font-weight: 700; cursor: pointer; }
	.btn-destino:disabled { opacity: .4; cursor: not-allowed; }

	.alta-destinos { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem; }
	.alta-destinos > span { font-size: .58rem; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: var(--texto-suave); }
	.destino-chip { padding: .25rem .5rem; border: 1px solid var(--bloque-verde-acento-borde); border-radius: 999px; background: transparent; color: var(--bloque-verde-texto); font: inherit; font-size: .6rem; font-weight: 700; cursor: pointer; }
	.destino-chip.activo { background: var(--bloque-verde-acento-fondo); box-shadow: inset 0 0 0 1px var(--bloque-verde-acento-borde); }

	.grupos-emails { display: grid; gap: .55rem; }
	.grupo-email { border: 1px solid var(--bloque-ambar-borde); border-radius: .6rem; background: var(--bloque-ambar-fondo); overflow: hidden; transition: border-color 120ms ease, box-shadow 120ms ease; }
	.grupo-email.inactiva { opacity: .72; }
	.grupo-email.soltar { border-style: dashed; border-color: var(--bloque-ambar-acento-borde); }
	.grupo-email.resaltada { border-color: var(--bloque-ambar-acento-borde); box-shadow: 0 0 0 2px var(--bloque-ambar-acento-fondo); }
	.grupo-cabecera { display: flex; align-items: center; gap: .45rem; padding: .5rem .65rem; border-bottom: 1px solid var(--bloque-ambar-campo-borde); background: var(--bloque-verde-acento-fondo); }
	.grupo-cabecera strong { font-size: .64rem; letter-spacing: .07em; text-transform: uppercase; color: var(--bloque-verde-texto); }
	.conteo { display: inline-grid; place-items: center; min-width: 1.1rem; padding: 0 .25rem; border-radius: 999px; background: var(--bloque-verde-campo); color: var(--bloque-verde-texto); font-size: .58rem; font-weight: 700; }
	.badge-inactiva { padding: .1rem .4rem; border: 1px dashed var(--borde); border-radius: 999px; color: var(--texto-suave); font-size: .54rem; font-weight: 700; }
	.grupo-pista { margin-left: auto; color: var(--primario-texto); font-size: .58rem; font-weight: 800; text-transform: uppercase; letter-spacing: .05em; }
	.grupo-lista { display: grid; }
	.grupo-vacio { margin: 0; padding: .55rem .65rem; color: var(--texto-suave); font-size: .62rem; }
	.mail { display: grid; grid-template-columns: minmax(0, 1fr) 9.2rem auto; align-items: center; gap: .4rem; padding: .45rem .65rem; background: var(--bloque-ambar-acento-fondo); cursor: grab; transition: background 120ms ease, opacity 120ms ease; }
	.mail + .mail { border-top: 1px solid var(--bloque-ambar-campo-borde); }
	.mail:active { cursor: grabbing; }
	.mail.arrastrando { opacity: .45; }
	.mail.con-accion { background: var(--bloque-ambar-acento-fondo); box-shadow: inset 2px 0 0 var(--bloque-ambar-acento-borde); }
	.mail-identidad { min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: .3rem; }
	.mail-email { color: var(--texto); font-size: .68rem; font-weight: 700; overflow-wrap: anywhere; }
	.tag-compartido { padding: .05rem .35rem; border: 1px solid var(--bloque-ambar-acento-borde); border-radius: 999px; background: var(--bloque-ambar-acento-fondo); color: var(--bloque-ambar-acento-texto); font-size: .52rem; font-weight: 700; white-space: nowrap; }
	.mail > select { width: 100%; padding: .3rem 1.7rem .3rem .4rem; border: 1px solid var(--bloque-ambar-acento-borde); border-radius: .45rem; appearance: none; background-color: var(--bloque-ambar-campo); background-image: var(--chevron-select); background-repeat: no-repeat; background-position: right .5rem center; background-size: .55rem; color: var(--bloque-ambar-acento-texto); font: inherit; font-size: .62rem; }
	.mail-acciones { display: flex; align-items: center; gap: .2rem; }
	.btn-accion-mail { display: grid; place-items: center; width: 1.55rem; height: 1.55rem; padding: 0; border: 1px solid var(--bloque-ambar-acento-borde); border-radius: .4rem; background: transparent; color: var(--bloque-ambar-acento-texto); font-size: .7rem; cursor: pointer; }
	.btn-accion-mail:hover:not(:disabled), .btn-accion-mail.activa { border-color: var(--bloque-ambar-acento-borde); background: var(--bloque-ambar-acento-fondo); color: var(--bloque-ambar-acento-texto); }
	.btn-accion-mail:disabled { opacity: .5; cursor: default; }
	.btn-accion-mail[draggable='true'] { cursor: grab; }
	.btn-quitar-email { display: grid; place-items: center; width: 1.55rem; height: 1.55rem; padding: 0; border: 1px solid var(--peligro-borde); border-radius: .4rem; background: var(--peligro-tenue); color: var(--peligro-texto); font-size: .7rem; cursor: pointer; }
	.btn-quitar-email:disabled { opacity: .5; cursor: progress; }
	.btn-unificar { justify-self: start; padding: .4rem .65rem; border: 1px solid var(--primario-borde); border-radius: .5rem; background: var(--primario-tenue); color: var(--primario-texto); font: inherit; font-size: .64rem; font-weight: 700; cursor: pointer; }
	.btn-unificar:disabled { opacity: .55; cursor: progress; }
	.seccion-emails .aviso { margin: 0; padding: .4rem .55rem; border-radius: .45rem; font-size: .64rem; }
	.error-mensaje { border: 1px solid var(--peligro-borde); background: var(--peligro-tenue); color: var(--peligro-texto); }
	.ok-mensaje { border: 1px solid var(--exito-borde); background: var(--exito-tenue); color: var(--exito-texto); }
</style>
