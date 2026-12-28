<script lang="ts">
	import { onMount } from 'svelte';
	import ModalPanel from '#lib/componentes/ModalPanel.svelte';
	import ModalArchivosEnvio from '#lib/componentes/ModalArchivosEnvio.svelte';
	import { confirmar } from '#lib/componentes/confirmacion.svelte.ts';
	import { iconos } from '#lib/componentes/iconos.ts';
	import {
		actualizarEnvio,
		cerrarLoteSinEnvios,
		enviarLoteEnvio,
		guardarMensajeLote,
		guardarRemitenteLote,
		obtenerEnvioDeLote,
		obtenerIdentidadesEnvio,
		prepararEnvio,
		reintentarEnvio,
		reintentarFallidosLote,
		type DetalleEnvio,
		type EnvioVista,
		type EstadoEnvioFactura,
		type IdentidadEnvio
	} from '#lib/servicios-datos-api/index.ts';

	interface Props {
		loteCapturaId: number;
		emisionId: number;
		/** Lote cerrado: se puede mirar todo, pero no ejecutar acciones. */
		soloLectura?: boolean;
	}

	let { loteCapturaId, emisionId, soloLectura = false }: Props = $props();

	let detalle = $state<DetalleEnvio | null>(null);
	let cargando = $state(true);
	let trabajando = $state(false);
	let error = $state<string | null>(null);
	let aviso = $state<string | null>(null);

	let asunto = $state('');
	let mensaje = $state('');
	let composerTocado = $state(false);

	// Modal "Confeccionar mail global": edita el asunto y el mensaje que heredan
	// todos los envíos. Sin lote todavía, queda como borrador en memoria.
	let modalGlobal = $state(false);
	let borradorAsunto = $state('');
	let borradorMensaje = $state('');

	let abierto = $state<number | null>(null);
	let editando = $state<number | null>(null);
	let draftMail = $state('');
	let draftAsunto = $state('');
	let draftMensaje = $state('');

	let identidades = $state<IdentidadEnvio[]>([]);
	let remitenteKey = $state('');

	let archivosEnvio = $state<{
		contacto: string;
		facturas: { facturaId: number; referencia: string | null }[];
		periodo: string | null;
	} | null>(null);

	let timer: ReturnType<typeof setTimeout> | null = null;

	const lote = $derived(detalle?.lote ?? null);
	const grupos = $derived(detalle?.grupos ?? []);
	const bloqueado = $derived(lote?.estado === 'ENVIANDO' || lote?.estado === 'CERRADO');
	const enCurso = $derived(lote?.estado === 'ENVIANDO');

	const ETIQUETAS: Record<EstadoEnvioFactura, string> = {
		PENDIENTE: 'Pendiente de envío',
		CONFECCIONANDO: 'Confeccionando mail',
		ENVIANDO: 'Enviando…',
		ENVIADO: 'Enviado',
		FALLIDO: 'Fallido',
		INCIERTO: 'Incierto',
		SIN_MAIL: 'Sin mail',
		INCOMPLETO: 'Incompleto',
		OMITIDO: 'Omitido'
	};

	const contadores = $derived.by(() => {
		const c = {
			enviados: 0,
			fallidos: 0,
			inciertos: 0,
			pendientes: 0,
			sinMail: 0,
			incompletos: 0,
			omitidos: 0
		};
		for (const grupo of grupos) {
			switch (grupo.estado) {
				case 'ENVIADO':
					c.enviados += 1;
					break;
				case 'FALLIDO':
					c.fallidos += 1;
					break;
				case 'INCIERTO':
					c.inciertos += 1;
					break;
				case 'PENDIENTE':
				case 'CONFECCIONANDO':
				case 'ENVIANDO':
					c.pendientes += 1;
					break;
				case 'SIN_MAIL':
					c.sinMail += 1;
					break;
				case 'INCOMPLETO':
					c.incompletos += 1;
					break;
				case 'OMITIDO':
					c.omitidos += 1;
					break;
			}
		}
		return c;
	});

	const pendientesDeResolver = $derived(
		grupos.filter((grupo) => grupo.estado === 'SIN_MAIL' || grupo.estado === 'INCOMPLETO')
	);
	const bloqueados = $derived(contadores.sinMail + contadores.incompletos);
	const todosOmitidos = $derived(
		lote?.estado === 'BORRADOR' &&
			grupos.length > 0 &&
			grupos.every((grupo) => grupo.estado === 'OMITIDO')
	);
	const modoSinEnvios = $derived(
		lote?.estado === 'CERRADO' && contadores.enviados === 0 && contadores.omitidos > 0
	);
	const seleccionados = $derived(
		grupos.filter(
			(grupo) =>
				grupo.estado !== 'OMITIDO' &&
				grupo.incluible &&
				grupo.estado !== 'SIN_MAIL' &&
				grupo.estado !== 'INCOMPLETO'
		).length
	);

	/** Etiquetas del mockup para el estado del envío. */
	function etiquetaEnvio(grupo: EnvioVista): string {
		switch (grupo.estado) {
			case 'PENDIENTE':
			case 'CONFECCIONANDO':
				return 'Listo para enviar';
			case 'ENVIANDO':
				return 'Enviando…';
			case 'ENVIADO': {
				const hora = grupo.enviadoEn
					? new Date(grupo.enviadoEn).toLocaleTimeString('es-UY', {
							hour: '2-digit',
							minute: '2-digit'
						})
					: '';
				return hora ? `Enviado ${hora}` : 'Enviado';
			}
			case 'FALLIDO':
				return 'Fallido';
			case 'INCIERTO':
				return 'Incierto';
			case 'SIN_MAIL':
				return 'Sin mail';
			case 'INCOMPLETO':
				return 'Falta PDF';
			case 'OMITIDO':
				return grupo.incluible ? 'Omitido' : 'No se envía por mail';
		}
	}

	function claseEnvio(grupo: EnvioVista): string {
		switch (grupo.estado) {
			case 'ENVIADO':
				return 'ok';
			case 'PENDIENTE':
			case 'CONFECCIONANDO':
				return 'listo';
			case 'ENVIANDO':
				return 'corriendo';
			case 'FALLIDO':
			case 'INCIERTO':
				return 'error';
			case 'SIN_MAIL':
			case 'INCOMPLETO':
				return 'alerta';
			default:
				return 'neutro';
		}
	}

	const noSeEnvian = $derived(grupos.filter((grupo) => !grupo.incluible));
	const divididos = $derived.by(() => {
		const porServicio = new Map<number, number>();
		for (const grupo of grupos) {
			if (grupo.estado === 'OMITIDO' && !grupo.incluible) continue;
			porServicio.set(grupo.servicioId, (porServicio.get(grupo.servicioId) ?? 0) + 1);
		}
		return new Set(
			[...porServicio.entries()].filter(([, cantidad]) => cantidad > 1).map(([id]) => id)
		);
	});

	/**
	 * Refresco automático para todos los usuarios: preparación, cambios de
	 * destinatario/remitente, inicio y fin del envío se ven sin recargar.
	 */
	function programarPolling() {
		if (timer) clearTimeout(timer);
		timer = null;
		timer = setTimeout(() => {
			if (document.visibilityState === 'hidden') {
				programarPolling();
				return;
			}
			void cargar(true);
		}, 3000);
	}

	function alRecuperarVisibilidad() {
		if (document.visibilityState !== 'visible') return;
		void cargar(true);
	}

	function claveIdentidad(identidad: IdentidadEnvio): string {
		return `${identidad.cuentaId}:${identidad.aliasId ?? ''}`;
	}

	/** El alias va primero; la casilla original se muestra entre paréntesis. */
	function etiquetaRemitente(identidad: IdentidadEnvio): string {
		return identidad.aliasId !== null
			? `${identidad.email} (${identidad.cuentaEmail})`
			: identidad.email;
	}

	function facturasDeGrupo(grupo: EnvioVista) {
		const vistas = new Map<number, { facturaId: number; referencia: string | null }>();
		for (const comprobante of grupo.comprobantes) {
			if (comprobante.facturaId === null) continue;
			vistas.set(comprobante.facturaId, {
				facturaId: comprobante.facturaId,
				referencia:
					comprobante.serie && comprobante.numero
						? `${comprobante.serie}-${comprobante.numero}`
						: null
			});
		}
		return [...vistas.values()];
	}

	/** Cantidad de archivos que viajan en el mail de este grupo. */
	function archivosAEnviar(grupo: EnvioVista): number {
		return grupo.adjuntos.length;
	}

	function abrirArchivos(grupo: EnvioVista) {
		const facturas = facturasDeGrupo(grupo);
		if (facturas.length === 0) return;
		archivosEnvio = {
			contacto: grupo.servicio,
			facturas,
			periodo: grupo.periodo
		};
	}

	function refrescarArchivosEnvio() {
		void cargar(true);
	}

	function identidadSeleccionada(): IdentidadEnvio | undefined {
		return identidades.find((identidad) => claveIdentidad(identidad) === remitenteKey);
	}

	async function cargar(silencioso = false) {
		if (!silencioso) cargando = true;
		try {
			const [nuevoDetalle, lista] = await Promise.all([
				obtenerEnvioDeLote(loteCapturaId),
				obtenerIdentidadesEnvio().catch(() => null)
			]);
			detalle = nuevoDetalle;
			if (lista) identidades = lista.identidades;

			if (detalle.lote?.cuentaId) {
				remitenteKey = `${detalle.lote.cuentaId}:${detalle.lote.aliasId ?? ''}`;
			} else if (!remitenteKey && lista?.predeterminada) {
				remitenteKey = claveIdentidad(lista.predeterminada);
			}

			if (detalle.lote && !composerTocado) {
				asunto = detalle.lote.asunto;
				mensaje = detalle.lote.mensaje;
			}
			if (!silencioso) error = null;
		} catch (e) {
			if (!silencioso) error = (e as Error).message;
		} finally {
			cargando = false;
			programarPolling();
		}
	}

	async function cambiarRemitente(valor: string) {
		remitenteKey = valor;
		const identidad = identidades.find((item) => claveIdentidad(item) === valor);
		if (!identidad || !lote || lote.estado !== 'BORRADOR') return;

		trabajando = true;
		error = null;
		try {
			detalle = await guardarRemitenteLote(lote.id, {
				cuentaId: identidad.cuentaId,
				aliasId: identidad.aliasId
			});
			aviso = `Se enviará desde ${identidad.nombre}.`;
		} catch (e) {
			error = (e as Error).message;
		} finally {
			trabajando = false;
		}
	}

	async function preparar() {
		if (trabajando) return;
		trabajando = true;
		error = null;
		aviso = null;
		try {
			const seleccionada = identidadSeleccionada();
			const respuesta = await prepararEnvio(loteCapturaId, {
				...(asunto.trim() ? { asunto: asunto.trim() } : {}),
				...(mensaje.trim() ? { mensaje: mensaje.trim() } : {}),
				...(seleccionada
					? { cuentaId: seleccionada.cuentaId, aliasId: seleccionada.aliasId }
					: {})
			});
			detalle = { lote: respuesta.lote, grupos: respuesta.grupos };
			if (respuesta.lote) {
				asunto = respuesta.lote.asunto;
				mensaje = respuesta.lote.mensaje;
				remitenteKey = `${respuesta.lote.cuentaId ?? ''}:${respuesta.lote.aliasId ?? ''}`;
			}
			composerTocado = false;
			aviso = `Envíos preparados: ${respuesta.grupos.length} mails.`;
			programarPolling();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			trabajando = false;
		}
	}

	function abrirCompositor() {
		borradorAsunto = asunto;
		borradorMensaje = mensaje;
		modalGlobal = true;
	}

	/**
	 * Vuelve a leer los servicios y regenera los grupos del borrador.
	 * Conserva las exclusiones manuales y los ajustes por fila.
	 */
	async function rehacerBorrador() {
		if (trabajando || !lote) return;
		await preparar();
	}

	async function cerrarSinEnvios() {
		if (!lote || trabajando) return;
		const confirmado = await confirmar({
			titulo: 'Cerrar lote sin envíos',
			mensaje:
				'No se enviará ningún mail. Las facturas omitidas quedan excluidas de este lote.',
			detalle: `${contadores.omitidos} ${contadores.omitidos === 1 ? 'envío omitido' : 'envíos omitidos'}`,
			etiquetaConfirmar: 'Cerrar lote'
		});
		if (!confirmado) return;
		trabajando = true;
		error = null;
		aviso = null;
		try {
			await cerrarLoteSinEnvios(lote.id);
			aviso = 'Lote cerrado sin envíos.';
			await cargar(true);
		} catch (e) {
			error = (e as Error).message;
		} finally {
			trabajando = false;
		}
	}

	async function guardarCompositor() {
		if (trabajando) return;
		// Sin lote de envío todavía: el borrador se persiste al "Preparar envíos".
		if (!lote) {
			asunto = borradorAsunto;
			mensaje = borradorMensaje;
			composerTocado = true;
			modalGlobal = false;
			return;
		}
		if (lote.estado !== 'BORRADOR') return;

		trabajando = true;
		error = null;
		aviso = null;
		try {
			const respuesta = await guardarMensajeLote(lote.id, {
				...(borradorAsunto.trim() ? { asunto: borradorAsunto.trim() } : {}),
				...(borradorMensaje.trim() ? { mensaje: borradorMensaje.trim() } : {})
			});
			detalle = respuesta;
			asunto = respuesta.lote?.asunto ?? '';
			mensaje = respuesta.lote?.mensaje ?? '';
			composerTocado = false;
			modalGlobal = false;
			aviso = 'Mail global guardado.';
		} catch (e) {
			error = (e as Error).message;
		} finally {
			trabajando = false;
		}
	}

	async function enviar() {
		if (!lote || trabajando) return;
		const identidad = identidadSeleccionada();
		const confirmado = await confirmar({
			titulo: 'Confirmar envío de mails',
			mensaje: `Se van a enviar ${contadores.pendientes} ${contadores.pendientes === 1 ? 'envío' : 'envíos'} desde ${identidad?.email ?? 'la casilla configurada'}. ¿Querés continuar?`,
			detalle: identidad
				? `Remitente: ${identidad.nombre} — ${identidad.email} · Las respuestas vuelven a ${identidad.cuentaEmail}`
				: 'No hay un remitente seleccionado',
			etiquetaConfirmar: 'Sí, enviar'
		});
		if (!confirmado) return;
		trabajando = true;
		error = null;
		aviso = null;
		try {
			await enviarLoteEnvio(lote.id);
			aviso = 'Envío iniciado. Podés cerrar la pantalla: sigue en el servidor.';
			await cargar(true);
		} catch (e) {
			error = (e as Error).message;
		} finally {
			trabajando = false;
		}
	}

	function abrir(grupo: EnvioVista) {
		abierto = abierto === grupo.id ? null : grupo.id;
		editando = null;
	}

	function editar(grupo: EnvioVista) {
		abierto = grupo.id;
		editando = grupo.id;
		draftMail = grupo.destinatarios.join('; ');
		draftAsunto = grupo.asunto ?? valores(grupo).asunto;
		draftMensaje = grupo.mensaje ?? valores(grupo).mensaje;
	}

	function valores(grupo: EnvioVista) {
		const incluidos = grupo.comprobantes.filter((comprobante) => comprobante.incluida);
		const reemplazos: Record<string, string> = {
			contacto: grupo.servicio,
			periodo: grupo.periodo ?? '',
			cantidad: String(incluidos.length),
			comprobantes: incluidos
				.map((comprobante) => `${comprobante.serie ?? ''}-${comprobante.numero ?? ''}`)
				.join(', '),
			etiqueta: grupo.etiqueta ?? grupo.servicio
		};
		const render = (texto: string) =>
			texto.replace(/\{\{\s*([a-záéíóúñ]+)\s*\}\}/gi, (original, clave: string) =>
				reemplazos[clave.toLowerCase()] ?? original
			);
		return {
			asunto: render(asunto),
			mensaje: render(mensaje)
		};
	}

	function separarMails(texto: string): string[] {
		return [
			...new Set(
				texto
					.split(/[;,]/)
					.map((mail) => mail.trim().toLowerCase())
					.filter(Boolean)
			)
		];
	}

	async function guardarEdicion(grupo: EnvioVista) {
		if (trabajando) return;
		const base = valores(grupo);
		const mails = separarMails(draftMail);
		trabajando = true;
		error = null;
		try {
			await actualizarEnvio(grupo.id, {
				destinatarios: mails,
				asunto: draftAsunto.trim() && draftAsunto.trim() !== base.asunto ? draftAsunto.trim() : null,
				mensaje:
					draftMensaje.trim() && draftMensaje.trim() !== base.mensaje ? draftMensaje.trim() : null
			});
			editando = null;
			await cargar(true);
			aviso = `Mail de ${grupo.servicio} actualizado para este envío.`;
		} catch (e) {
			error = (e as Error).message;
		} finally {
			trabajando = false;
		}
	}

	async function volverAlDestino(grupo: EnvioVista) {
		if (trabajando) return;
		trabajando = true;
		try {
			await actualizarEnvio(grupo.id, { resetDestinatarios: true });
			await cargar(true);
			aviso = 'Destino restaurado al heredado.';
		} catch (e) {
			error = (e as Error).message;
		} finally {
			trabajando = false;
		}
	}

	async function volverAlGlobal(grupo: EnvioVista) {
		if (trabajando) return;
		trabajando = true;
		try {
			await actualizarEnvio(grupo.id, { asunto: null, mensaje: null });
			await cargar(true);
			aviso = 'Se volvió al asunto y mensaje globales.';
		} catch (e) {
			error = (e as Error).message;
		} finally {
			trabajando = false;
		}
	}

	async function alternarInclusion(grupo: EnvioVista, incluir: boolean) {
		if (trabajando) return;
		trabajando = true;
		try {
			await actualizarEnvio(grupo.id, { incluir });
			await cargar(true);
		} catch (e) {
			error = (e as Error).message;
		} finally {
			trabajando = false;
		}
	}

	async function reintentar(grupo: EnvioVista) {
		if (trabajando) return;
		trabajando = true;
		try {
			await reintentarEnvio(grupo.id);
			aviso = 'Envío reencolado.';
			await cargar(true);
		} catch (e) {
			error = (e as Error).message;
		} finally {
			trabajando = false;
		}
	}

	async function reintentarFallidos() {
		if (!lote || trabajando) return;
		trabajando = true;
		try {
			const cantidad = await reintentarFallidosLote(lote.id);
			aviso = `${cantidad} envío(s) reencolados.`;
			await cargar(true);
		} catch (e) {
			error = (e as Error).message;
		} finally {
			trabajando = false;
		}
	}

	onMount(() => {
		void cargar();
		document.addEventListener('visibilitychange', alRecuperarVisibilidad);
		window.addEventListener('focus', alRecuperarVisibilidad);
		return () => {
			document.removeEventListener('visibilitychange', alRecuperarVisibilidad);
			window.removeEventListener('focus', alRecuperarVisibilidad);
			if (timer) clearTimeout(timer);
		};
	});
</script>

<section class="envio">
	{#if error}
		<p class="aviso error">{error}</p>
	{/if}
	{#if aviso}
		<p class="aviso ok">{aviso}</p>
	{/if}

	<div class="envio-panel">
		<header class="envio-cab">
		<div class="envio-identidad">
			<span class="envio-icono">{@html iconos.correo}</span>
			<div>
				<div class="envio-titulo">
					<h3>Envío masivo</h3>
					{#if lote}
						<span class="estado-lote {lote.estado.toLowerCase()}">
							{lote.estado === 'BORRADOR'
								? 'Borrador'
								: lote.estado === 'ENVIANDO'
									? 'Enviando…'
									: modoSinEnvios
										? 'Cerrado sin envíos'
										: 'Terminado'}
						</span>
					{/if}
				</div>
				<p class="envio-meta">
					Remitente: <b>{identidadSeleccionada()?.email ?? 'sin cuenta SMTP'}</b> · Adjunta PDF
					automático
				</p>
			</div>
		</div>
		<div class="envio-contadores" aria-label="Resumen del envío">
			<span class="contador listo"><b>{contadores.pendientes}</b> listos</span>
			<span class="contador enviado"><b>{contadores.enviados}</b> enviados</span>
			{#if contadores.omitidos > 0}
				<span class="contador"><b>{contadores.omitidos}</b> omitidos</span>
			{/if}
			{#if contadores.fallidos > 0}
				<span class="contador fallido"><b>{contadores.fallidos}</b> fallidos</span>
			{/if}
			{#if bloqueados > 0}
				<span class="contador bloqueado"><b>{bloqueados}</b> bloqueados</span>
			{/if}
		</div>
	</header>

	{#if grupos.length > 0}
		{@const resueltos = contadores.enviados + (modoSinEnvios ? contadores.omitidos : 0)}
		{@const porcentaje = Math.round((resueltos / grupos.length) * 100)}
		<div class="barra-pantalla">
			<div class="barra-pantalla-cab">
				<span class="barra-pantalla-titulo">Avance de envíos por mail</span>
				<span class="barra-pantalla-texto">
					{#if modoSinEnvios}
						{contadores.omitidos}/{grupos.length} omitidos · cerrado sin envíos
					{:else}
						{contadores.enviados}/{grupos.length} enviados · {porcentaje}%
					{/if}
				</span>
			</div>
			<div
				class="barra-pantalla-track"
				role="progressbar"
				aria-label="Avance de envíos por mail"
				aria-valuemin="0"
				aria-valuemax={grupos.length}
				aria-valuenow={resueltos}
			>
				<span class:completo={porcentaje >= 100} style={`width: ${porcentaje}%`}></span>
			</div>
		</div>
	{/if}
	</div>

	<div class="envio-asunto">
		<div class="asunto-linea">
			<span class="rotulo">Asunto</span>
			<strong class:sin={!asunto}>{asunto || 'Sin confeccionar'}</strong>
			{#if !soloLectura}
				<button type="button" class="btn mini" onclick={abrirCompositor} disabled={bloqueado}>
					{@html iconos.correo}
					<span>Editar plantilla</span>
				</button>
			{/if}
		</div>
		<label class="envio-remitente">
			<span>Enviar desde</span>
			{#if identidades.length > 0}
				<select
					value={remitenteKey}
					disabled={bloqueado || soloLectura}
					onchange={(evento) => cambiarRemitente(evento.currentTarget.value)}
				>
					{#each identidades as identidad (claveIdentidad(identidad))}
						<option value={claveIdentidad(identidad)}>
							{etiquetaRemitente(identidad)}
						</option>
					{/each}
				</select>
				<small class="nota-remitente">
					Las respuestas vuelven a {identidadSeleccionada()?.cuentaEmail ?? 'la casilla de envío'}.
				</small>
			{:else}
				<small class="nota-remitente">
					No hay cuentas SMTP activas. Configuralas en Configuración → Correo.
				</small>
			{/if}
		</label>
	</div>

	<div class="envio-tabla-panel">
	{#if grupos.length > 0}
		<div class="tabla-wrap">
			<table>
				<thead>
					<tr>
						<th class="centro" title="Incluir en este envío">✓</th>
						<th>Cliente</th>
						<th>Destinatario</th>
						<th>Archivos adjuntos</th>
						<th>Estado del envío</th>
						<th class="centro">Archivos</th>
						<th>Acción</th>
					</tr>
				</thead>
				<tbody>
					{#each grupos as grupo, indice (grupo.id)}
						<tr
							class:omitida={grupo.estado === 'OMITIDO'}
							class:enviada={grupo.estado === 'ENVIADO'}
							class:par={indice % 2 === 1}
						>
							<td class="centro">
								<input
									type="checkbox"
									checked={grupo.estado !== 'OMITIDO'}
									disabled={soloLectura ||
										bloqueado ||
										!grupo.incluible ||
										grupo.estado === 'SIN_MAIL' ||
										grupo.estado === 'INCOMPLETO'}
									onchange={(evento) =>
										alternarInclusion(grupo, evento.currentTarget.checked)}
									aria-label={`Incluir ${grupo.servicio}`}
								/>
							</td>
							<td>
								<div class="cliente">
									<b>{grupo.servicio}</b>
									<small class="cliente-meta">
										{grupo.comprobantes.length}
										{grupo.comprobantes.length === 1 ? 'comprobante' : 'comprobantes'}
									</small>
									<div class="chips-fila">
										{#if grupo.etiqueta}
											<span class="tag etiqueta">{grupo.etiqueta}</span>
										{/if}
										{#if divididos.has(grupo.servicioId) && grupo.incluible}
											<span class="tag aviso">Envío dividido</span>
										{/if}
									</div>
								</div>
							</td>
							<td>
								<div class="destinatarios-celda">
									{#if grupo.destinatarios.length > 0}
										<ul class="lista-destinatarios">
											{#each grupo.destinatarios as destinatario (destinatario)}
												<li>{destinatario}</li>
											{/each}
										</ul>
									{:else}
										<span class="texto">Sin mail — editar</span>
									{/if}
								</div>
							</td>
							<td>
								{#if grupo.adjuntos.length > 0}
									<div class="lista-adjuntos">
										{#each grupo.adjuntos as adjunto (adjunto.id)}
											<span class="pdf-chip" title={adjunto.nombre}>
												{@html iconos.clip}
												<span class="pdf-chip-texto">
													{adjunto.nombre} ·
													{Math.max(1, Math.round(adjunto.bytes / 1024))} KB
												</span>
											</span>
										{/each}
									</div>
								{:else}
									<span class="pdf-chip sin-pdf">Sin PDF generado</span>
								{/if}
							</td>
							<td>
								<span class="estado-envio {claseEnvio(grupo)}">{etiquetaEnvio(grupo)}</span>
								{#if grupo.error}
									<div class="detalle-error">{grupo.error}</div>
								{/if}
							</td>
							<td class="centro archivos-celda">
								<button
									type="button"
									class="btn-archivos"
									disabled={facturasDeGrupo(grupo).length === 0}
									title={`Archivos a enviar de ${grupo.servicio}: ${archivosAEnviar(grupo)}. Abrir para adjuntar más, ver o marcar archivos para el correo.`}
									aria-label={`Archivos de ${grupo.servicio}`}
									onclick={() => abrirArchivos(grupo)}
								>
									{@html iconos.clip}
									<b>{archivosAEnviar(grupo)}</b>
								</button>
							</td>
							<td class="acciones-fila">
								<div class="acciones-contenido">
									{#if !soloLectura &&
										(grupo.estado === 'ENVIADO' ||
											grupo.estado === 'FALLIDO' ||
											grupo.estado === 'INCIERTO')}
										<button
											type="button"
											class="btn-accion"
											onclick={() => reintentar(grupo)}
											disabled={trabajando}
										>
											Reenviar
										</button>
									{/if}
									<button
										type="button"
										class="btn-accion ver"
										onclick={() => abrir(grupo)}
									>
										{abierto === grupo.id ? 'Ocultar' : 'Vista previa'}
									</button>
								</div>
							</td>
						</tr>

						{#if abierto === grupo.id}
							<tr class="detalle">
								<td colspan="7">
									<div class="mail">
										{#if editando === grupo.id}
											<div class="mail-cab">
												<label>
													<span>Para</span>
													<input type="text" bind:value={draftMail} />
												</label>
												<label>
													<span>Asunto</span>
													<input type="text" bind:value={draftAsunto} />
												</label>
											</div>
											<label class="cuerpo-edit">
												<span>Mensaje</span>
												<textarea rows="7" bind:value={draftMensaje}></textarea>
											</label>
										{:else}
											<div class="mail-dato"><b>Para:</b> {grupo.destinatarios.join('; ') || 'sin destinatarios'}</div>
											<div class="mail-dato"><b>Asunto:</b> {grupo.asunto ?? valores(grupo).asunto}</div>
											<pre class="mail-cuerpo">{grupo.mensaje ?? valores(grupo).mensaje}</pre>
										{/if}

										<div class="adjuntos">
											<b>Adjuntos ({grupo.adjuntos.length})</b>
											{#each grupo.adjuntos as adjunto (adjunto.id)}
												<span class="adjunto">{adjunto.nombre}</span>
											{/each}
										</div>

										<footer class="mail-pie">
											<div class="pie-izq">
												{#if !soloLectura}
													{#if grupo.destinatariosOverride && !bloqueado}
														<button
															type="button"
															class="link"
															onclick={() => volverAlDestino(grupo)}
															disabled={trabajando}
														>
															Volver al destino heredado
														</button>
													{/if}
													{#if (grupo.asunto || grupo.mensaje) && !bloqueado}
														<button
															type="button"
															class="link"
															onclick={() => volverAlGlobal(grupo)}
															disabled={trabajando}
														>
															Volver a asunto y mensaje globales
														</button>
													{/if}
												{/if}
											</div>
											<div class="pie-der">
												{#if editando === grupo.id}
													<button
														type="button"
														class="btn-mini"
														onclick={() => (editando = null)}
													>
														Cancelar
													</button>
													<button
														type="button"
														class="btn-mini primario"
														onclick={() => guardarEdicion(grupo)}
														disabled={trabajando}
													>
														Guardar cambios
													</button>
												{:else if !soloLectura}
													<button
														type="button"
														class="btn-mini primario"
														onclick={() => editar(grupo)}
														disabled={bloqueado || trabajando}
													>
														Editar
													</button>
												{/if}
											</div>
										</footer>
									</div>
								</td>
							</tr>
						{/if}
					{/each}
				</tbody>
			</table>
		</div>
	{:else if !cargando}
		<p class="vacio">Todavía no hay envíos preparados para la emisión E-{emisionId}.</p>
	{/if}

	<footer class="envio-pie">
		<span class="pie-info">
			<b>{seleccionados}</b> {seleccionados === 1 ? 'seleccionado' : 'seleccionados'} ·
			Envío masivo vía {identidadSeleccionada()?.cuentaEmail ?? 'sin cuenta SMTP'}
		</span>
		<div class="pie-acciones">
			{#if !soloLectura}
				{#if cargando}
					<span class="cargando">Cargando…</span>
				{:else if !lote}
					<button
						type="button"
						class="btn"
						onclick={preparar}
						disabled={trabajando || identidades.length === 0}
					>
						{trabajando ? 'Preparando…' : 'Preparar envíos'}
					</button>
				{:else if lote.estado === 'BORRADOR'}
					<button
						type="button"
						class="btn sec"
						onclick={rehacerBorrador}
						disabled={trabajando || identidades.length === 0}
						title="Volver a leer los mails y destinos de los servicios (conserva ajustes y exclusiones)"
					>
						Rehacer borrador
					</button>
					{#if contadores.pendientes > 0}
						<button
							type="button"
							class="btn"
							onclick={enviar}
							disabled={trabajando}
						>
							{@html iconos.enviar}
							Enviar {contadores.pendientes}
							{contadores.pendientes === 1 ? 'envío' : 'envíos'}
						</button>
					{:else if todosOmitidos}
						<button
							type="button"
							class="btn sec"
							onclick={cerrarSinEnvios}
							disabled={trabajando}
						>
							Cerrar lote sin envíos
						</button>
					{:else}
						<button type="button" class="btn" disabled>
							{@html iconos.enviar}
							Enviar 0 envíos
						</button>
					{/if}
				{:else if lote.estado === 'CERRADO' && contadores.fallidos > 0}
					<button type="button" class="btn" onclick={reintentarFallidos} disabled={trabajando}>
						Reintentar {contadores.fallidos} fallido(s)
					</button>
				{:else if lote.estado === 'CERRADO' && contadores.inciertos > 0}
					<span class="aviso-incierto">
						Hay {contadores.inciertos} envío(s) incierto(s): revisalos antes de reenviar.
					</span>
				{:else if enCurso}
					<span class="cargando">La cola está enviando…</span>
				{/if}
			{/if}
		</div>
	</footer>
	</div>

	{#if pendientesDeResolver.length > 0}
		<div class="bloque">
			<h4>Pendientes de resolver</h4>
			<p class="nota">No frenan al resto: se resuelven y se reencolan.</p>
			{#each pendientesDeResolver as grupo (grupo.id)}
				<div class="tarjeta">
					<b>{grupo.servicio}</b>
					<span class="estado {grupo.estado.toLowerCase()}">{ETIQUETAS[grupo.estado]}</span>
					{#if grupo.estado === 'SIN_MAIL'}
						<p>
							No tiene mails de facturación. Cargalos en Servicios (el borrador se actualiza
							solo) o editá el destino acá.
						</p>
					{:else}
						<p>Falta el PDF de algún comprobante. Resolvelo en la captura y reencolá.</p>
					{/if}
					<div class="tarjeta-acciones">
						{#if !soloLectura}
							<button type="button" class="btn-mini" onclick={() => editar(grupo)}>
								Editar mail
							</button>
							{#if grupo.estado === 'INCOMPLETO'}
								<button
									type="button"
									class="btn-mini"
									onclick={() => reintentar(grupo)}
									disabled={trabajando}
								>
									Reencolar
								</button>
							{/if}
						{/if}
					</div>
				</div>
			{/each}
		</div>
	{/if}

	{#if noSeEnvian.length > 0}
		<div class="bloque">
			<h4>No se envían</h4>
			<p class="nota">Facturas marcadas NO ENVIAR por mail (reciben por DGI). No se envían de ninguna manera.</p>
			{#each noSeEnvian as grupo (grupo.id)}
				<div class="tarjeta fila">
					<b>{grupo.servicio}</b>
					<span class="comprobantes">
						{#each grupo.comprobantes as comprobante (comprobante.id)}
							<span class="comp">{comprobante.serie}-{comprobante.numero}</span>
						{/each}
					</span>
					<span class="estado omitido">No enviar (DGI)</span>
				</div>
			{/each}
		</div>
	{/if}
</section>

{#if archivosEnvio}
	<ModalArchivosEnvio
		contacto={archivosEnvio.contacto}
		facturas={archivosEnvio.facturas}
		periodo={archivosEnvio.periodo}
		soloLectura={soloLectura || bloqueado}
		onCerrar={() => (archivosEnvio = null)}
		onCambio={refrescarArchivosEnvio}
	/>
{/if}

{#if modalGlobal}
	<ModalPanel
		titulo="Confeccionar mail global"
		subtitulo="Asunto y mensaje para todos los envíos de esta emisión. Cada fila puede sobrescribirlos."
		etiqueta="ENVÍO POR MAIL"
		compacto
		onCerrar={() => (modalGlobal = false)}
	>
		<div class="compositor">
			<label>
				<span>Asunto</span>
				<input
					type="text"
					bind:value={borradorAsunto}
					placeholder={'Comprobantes {{periodo}} — Vector Seguridad S.A.'}
				/>
			</label>
			<label>
				<span>Mensaje</span>
				<textarea
					rows="10"
					bind:value={borradorMensaje}
					placeholder={'Hola {{contacto}}: …'}
				></textarea>
			</label>
			<p class="nota">
				Variables: <code>&#123;&#123;contacto&#125;&#125;</code>,
				<code>&#123;&#123;periodo&#125;&#125;</code>,
				<code>&#123;&#123;cantidad&#125;&#125;</code>,
				<code>&#123;&#123;comprobantes&#125;&#125;</code>. Si dejás asunto o mensaje vacíos,
				se usan los configurados en Configuración → Facturación.
			</p>
		</div>
		{#snippet acciones()}
			<button type="button" class="btn sec" onclick={() => (modalGlobal = false)}>
				Cancelar
			</button>
			<button type="button" class="btn" onclick={guardarCompositor} disabled={trabajando}>
				{trabajando ? 'Guardando…' : lote ? 'Guardar' : 'Usar este mensaje'}
			</button>
		{/snippet}
	</ModalPanel>
{/if}

<style>
	.envio {
		padding: 0;
		display: grid;
		gap: 0.7rem;
	}
	.mail-global-titulo {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}
	.estado-lote {
		font-size: 0.68rem;
		font-weight: 700;
		padding: 0.15rem 0.55rem;
		border-radius: 999px;
		background: var(--superficie-suave);
		color: var(--texto-suave);
		white-space: nowrap;
	}
	.estado-lote.enviando {
		background: var(--primario-tenue);
		color: var(--primario-fuerte);
	}
	.estado-lote.cerrado {
		background: var(--exito-tenue);
		color: var(--exito-texto);
	}
	.aviso {
		margin: 0;
		padding: 0.5rem 0.7rem;
		border-radius: 0.45rem;
		font-size: 0.78rem;
	}
	.aviso.error {
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
		border: 1px solid var(--peligro-borde);
	}
	.aviso.ok {
		background: var(--exito-tenue);
		color: var(--exito-texto);
		border: 1px solid var(--exito-borde);
	}
	.mail-global {
		display: grid;
		gap: 0.65rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.6rem;
		padding: 0.75rem 0.85rem;
		background: var(--superficie);
	}
	.mail-global.bloqueado {
		opacity: 0.8;
	}
	.mail-global-cab {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
	}
	.rotulo {
		font-size: 0.62rem;
		font-weight: 800;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--texto-suave);
	}
	.compositor span {
		font-size: 0.65rem;
		font-weight: 800;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--texto-suave);
	}
	.compositor {
		display: grid;
		gap: 0.7rem;
	}
	.compositor label {
		display: grid;
		gap: 0.25rem;
	}
	.compositor input,
	.compositor textarea {
		width: 100%;
		border: 1px solid var(--borde);
		border-radius: 0.45rem;
		padding: 0.5rem 0.6rem;
		font: inherit;
		font-size: 0.85rem;
		background: var(--superficie);
		color: var(--texto);
	}
	.compositor textarea {
		resize: vertical;
		line-height: 1.5;
	}
	.compositor input:focus,
	.compositor textarea:focus {
		outline: none;
		border-color: var(--primario-borde);
		box-shadow: 0 0 0 3px var(--primario-tenue);
	}
	.nota-remitente {
		font-size: 0.68rem;
		color: var(--texto-suave);
	}
	.nota {
		margin: 0;
		font-size: 0.72rem;
		color: var(--texto-suave);
	}
	.nota code {
		font-size: 0.7rem;
		background: var(--superficie-suave);
		border-radius: 0.25rem;
		padding: 0.05rem 0.25rem;
	}
	.resumen {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		flex-wrap: wrap;
	}
	.btn {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		font: inherit;
		font-size: 0.78rem;
		font-weight: 700;
		border: none;
		border-radius: 0.45rem;
		padding: 0.45rem 0.9rem;
		cursor: pointer;
		color: #fff;
		background: var(--accion-gradiente, var(--primario));
	}
	.btn.sec {
		background: var(--superficie);
		color: var(--texto);
		border: 1px solid var(--borde);
	}
	.btn:disabled,
	.btn-mini:disabled,
	.link:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	.cargando {
		font-size: 0.75rem;
		color: var(--texto-suave);
	}
	.aviso-incierto {
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--alerta-texto);
		background: var(--alerta-tenue);
		border: 1px solid var(--alerta-borde);
		border-radius: 0.4rem;
		padding: 0.25rem 0.5rem;
	}
	.tabla-wrap {
		overflow-x: auto;
		border: 1px solid var(--borde-suave);
		border-radius: 0.55rem;
	}
	table {
		width: 100%;
		min-width: 1080px;
		border-collapse: collapse;
		table-layout: fixed;
		font-size: 0.78rem;
	}
	th {
		background: var(--superficie-alta);
		color: var(--texto-suave);
		font-size: 0.62rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		text-align: left;
		padding: 0.4rem 0.5rem;
		border-bottom: 1px solid var(--borde);
	}
	th:nth-child(1) {
		width: 2rem;
	}
	th:nth-child(2) {
		width: 13rem;
	}
	th:nth-child(3) {
		width: 16rem;
	}
	th:nth-child(4) {
		width: auto;
	}
	th:nth-child(5) {
		width: 9rem;
	}
	th:nth-child(6) {
		width: 5rem;
	}
	th:nth-child(7) {
		width: 6.8rem;
	}
	td {
		padding: 0.4rem 0.5rem;
		border-bottom: 1px solid var(--borde-suave);
		vertical-align: middle;
	}
	tr.omitida td {
		opacity: 0.55;
	}
	tr.enviada {
		box-shadow: inset 3px 0 0 var(--exito);
	}
	.centro {
		text-align: center;
	}
	.cliente {
		display: grid;
		gap: 0.15rem;
	}
	.cliente b {
		font-weight: 700;
		line-height: 1.25;
	}
	.chips-fila {
		display: flex;
		gap: 0.25rem;
		flex-wrap: wrap;
	}
	.tag {
		font-size: 0.58rem;
		font-weight: 800;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		border-radius: 0.3rem;
		padding: 0.05rem 0.3rem;
	}
	.tag.etiqueta {
		background: var(--primario-tenue);
		color: var(--primario-fuerte);
	}
	.tag.aviso {
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
	}
	.comprobantes {
		display: flex;
		gap: 0.2rem;
		flex-wrap: wrap;
	}
	.comp {
		font-family: Consolas, monospace;
		font-size: 0.62rem;
		background: var(--superficie-suave);
		border-radius: 0.25rem;
		padding: 0.05rem 0.25rem;
		white-space: nowrap;
	}
	.comp.mas {
		background: transparent;
		border: 1px dashed var(--borde);
	}
	.texto {
		font-size: 0.74rem;
		color: var(--texto-suave);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.destinatarios-celda {
		display: grid;
		gap: 0.28rem;
		justify-items: start;
		min-width: 0;
	}
	.lista-destinatarios {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.12rem;
		color: var(--texto-suave);
		font-size: 0.74rem;
		line-height: 1.3;
	}
	.lista-destinatarios li {
		overflow-wrap: anywhere;
	}
	.lista-adjuntos {
		display: grid;
		gap: 0.25rem;
		justify-items: start;
		min-width: 0;
	}
	.mini {
		display: inline-block;
		font-size: 0.56rem;
		font-weight: 800;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		border-radius: 999px;
		padding: 0.05rem 0.35rem;
	}
	.mini.global {
		background: var(--superficie-suave);
		color: var(--texto-suave);
	}
	.mini.heredado {
		background: var(--exito-tenue);
		color: var(--exito-texto);
	}
	.mini.editado {
		background: var(--primario-tenue);
		color: var(--primario-fuerte);
		border: 1px solid var(--primario-borde);
	}
	.mini.sin {
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
	}
	.estado {
		display: inline-flex;
		align-items: center;
		font-size: 0.66rem;
		font-weight: 700;
		border-radius: 999px;
		padding: 0.12rem 0.45rem;
		white-space: nowrap;
		background: var(--superficie-suave);
		color: var(--texto-suave);
	}
	.estado.enviado {
		background: var(--exito-tenue);
		color: var(--exito-texto);
	}
	.estado.fallido,
	.estado.incierto {
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
	}
	.estado.sin_mail,
	.estado.incompleto {
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
	}
	.estado.confeccionando,
	.estado.enviando {
		background: var(--primario-tenue);
		color: var(--primario-fuerte);
	}
	.detalle-error {
		margin-top: 0.2rem;
		font-size: 0.64rem;
		color: var(--peligro-texto);
		line-height: 1.3;
	}
	.acciones-fila {
		text-align: center;
		white-space: nowrap;
	}
	.link {
		border: none;
		background: none;
		padding: 0;
		font: inherit;
		font-size: 0.68rem;
		font-weight: 700;
		color: var(--primario);
		text-decoration: underline;
		text-underline-offset: 2px;
		cursor: pointer;
	}
	.btn-mini {
		font: inherit;
		font-size: 0.68rem;
		font-weight: 700;
		border: 1px solid var(--borde);
		background: var(--superficie);
		color: var(--texto-suave);
		border-radius: 0.35rem;
		padding: 0.22rem 0.45rem;
		cursor: pointer;
	}
	.btn-mini.primario {
		background: var(--primario-tenue);
		border-color: var(--primario-borde);
		color: var(--primario-fuerte);
	}
	tr.detalle td {
		background: var(--superficie-alta);
		padding: 0.6rem;
	}
	.mail {
		border: 1px solid var(--borde);
		border-radius: 0.5rem;
		background: var(--superficie);
		padding: 0.7rem 0.8rem;
		display: grid;
		gap: 0.5rem;
	}
	.mail-cab {
		display: grid;
		gap: 0.45rem;
	}
	.mail-cab label,
	.cuerpo-edit {
		display: grid;
		gap: 0.2rem;
	}
	.mail-cab span,
	.cuerpo-edit span {
		font-size: 0.6rem;
		font-weight: 800;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--texto-suave);
	}
	.mail input,
	.mail textarea {
		width: 100%;
		border: 1px solid var(--borde);
		border-radius: 0.4rem;
		padding: 0.4rem 0.5rem;
		font: inherit;
		font-size: 0.78rem;
	}
	.mail input:focus,
	.mail textarea:focus {
		outline: none;
		border-color: var(--primario-borde);
		box-shadow: 0 0 0 3px var(--primario-tenue);
	}
	.mail-dato {
		font-size: 0.76rem;
	}
	.mail-dato b {
		color: var(--texto-suave);
		font-size: 0.68rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		margin-right: 0.3rem;
	}
	.mail-cuerpo {
		margin: 0;
		white-space: pre-wrap;
		font-family: inherit;
		font-size: 0.78rem;
		line-height: 1.5;
	}
	.adjuntos {
		border-top: 1px dashed var(--borde);
		padding-top: 0.45rem;
		display: flex;
		gap: 0.35rem;
		flex-wrap: wrap;
		font-size: 0.7rem;
	}
	.adjuntos b {
		color: var(--texto-suave);
		font-size: 0.65rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	.adjunto {
		background: var(--superficie-suave);
		border-radius: 0.25rem;
		padding: 0.1rem 0.3rem;
		font-family: Consolas, monospace;
		font-size: 0.64rem;
	}
	.mail-pie {
		display: flex;
		justify-content: space-between;
		gap: 0.6rem;
		flex-wrap: wrap;
		border-top: 1px solid var(--borde-suave);
		padding-top: 0.45rem;
	}
	.pie-izq,
	.pie-der {
		display: flex;
		gap: 0.6rem;
		align-items: center;
		flex-wrap: wrap;
	}
	.bloque {
		border: 1px solid var(--borde-suave);
		border-radius: 0.55rem;
		padding: 0.7rem 0.8rem;
		display: grid;
		gap: 0.45rem;
	}
	.bloque h4 {
		margin: 0;
		font-size: 0.82rem;
	}
	.tarjeta {
		border: 1px solid var(--borde);
		border-radius: 0.45rem;
		padding: 0.5rem 0.6rem;
		display: grid;
		gap: 0.35rem;
		background: var(--superficie-alta);
	}
	.tarjeta p {
		margin: 0;
		font-size: 0.72rem;
		color: var(--texto-suave);
	}
	.tarjeta-acciones {
		display: flex;
		gap: 0.4rem;
	}
	.tarjeta.fila {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.tarjeta.fila .estado {
		margin-left: auto;
	}
	.vacio {
		margin: 0;
		font-size: 0.78rem;
		color: var(--texto-suave);
	}
	/* Rediseño envío masivo (mockup) */
	.envio-cab {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.envio-identidad {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-width: 0;
	}
	.envio-icono {
		display: grid;
		place-items: center;
		width: 2.7rem;
		height: 2.7rem;
		border-radius: 0.75rem;
		border: 1px solid var(--primario-borde);
		background: var(--primario-tenue);
		color: var(--primario-texto);
		font-size: 1.2rem;
		flex: 0 0 auto;
	}
	.envio-titulo {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		flex-wrap: wrap;
	}
	.envio-titulo h3 {
		margin: 0;
		font-size: 1.02rem;
	}
	.envio-meta {
		margin: 0.1rem 0 0;
		color: var(--texto-suave);
		font-size: 0.72rem;
	}
	.envio-meta b {
		color: var(--texto);
		font-weight: 700;
	}
	.envio-contadores {
		display: flex;
		gap: 0.4rem;
		flex-wrap: wrap;
	}
	.envio-contadores .contador {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.3rem 0.65rem;
		border: 1px solid var(--borde);
		border-radius: 999px;
		background: var(--superficie-alta);
		color: var(--texto-suave);
		font-size: 0.64rem;
		font-weight: 700;
	}
	.envio-contadores .contador b {
		color: var(--texto);
	}
	.envio-contadores .contador.listo {
		border-color: var(--info-borde);
		background: var(--info-tenue);
		color: var(--info-texto);
	}
	.envio-contadores .contador.enviado {
		border-color: var(--exito-borde);
		background: var(--exito-tenue);
		color: var(--exito-texto);
	}
	.envio-contadores .contador.fallido {
		border-color: var(--peligro-borde);
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
	}
	.envio-contadores .contador.bloqueado {
		border-color: var(--alerta-borde);
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
	}
	.envio-asunto {
		display: grid;
		gap: 0.5rem;
		padding: 0.6rem 0.75rem;
		border: 1px solid #294b8f;
		border-radius: 0.8rem;
		background: linear-gradient(135deg, #061530 0%, #0c2553 100%);
		color: #f1f5ff;
		box-shadow: 0 10px 24px rgba(2, 10, 30, 0.35);
	}
	.envio-asunto .rotulo {
		color: #9fc0ff;
	}
	.envio-asunto .asunto-linea strong {
		color: #ffffff;
	}
	.envio-asunto .asunto-linea strong.sin {
		color: #b9c9e6;
	}
	.envio-asunto .envio-remitente {
		color: #b9c9e6;
	}
	.envio-asunto .envio-remitente select {
		border-color: #3a5fa3;
		background-color: #0b214b;
		color: #f1f5ff;
	}
	.envio-asunto .envio-remitente .nota-remitente {
		color: #a9bde0;
	}
	.envio-panel {
		display: grid;
		gap: 0.6rem;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: transparent;
	}
	.envio-tabla-panel {
		border: 1px solid var(--primario-borde);
		border-radius: 0.8rem;
		background: var(--superficie-panel);
		overflow: hidden;
	}
	.asunto-linea {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		flex-wrap: wrap;
	}
	.asunto-linea strong {
		flex: 1;
		min-width: 8rem;
		font-size: 0.74rem;
		color: var(--texto);
	}
	.asunto-linea strong.sin {
		color: var(--texto-suave);
		font-weight: 600;
	}
	.btn.mini {
		padding: 0.3rem 0.55rem;
		font-size: 0.64rem;
	}
	.envio-remitente {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
		font-size: 0.66rem;
		color: var(--texto-suave);
	}
	.envio-remitente select {
		max-width: 32rem;
		padding: 0.35rem 0.45rem;
		border: 1px solid var(--borde);
		border-radius: 0.45rem;
		background: var(--superficie-alta);
		color: var(--texto);
		font: inherit;
		font-size: 0.66rem;
	}
	.envio-remitente .nota-remitente {
		color: var(--texto-suave);
		font-size: 0.6rem;
	}
	.tabla-wrap table {
		width: 100%;
		border-collapse: collapse;
	}
	.tabla-wrap th {
		font-size: 0.58rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: #f4f7ff;
		text-align: left;
		padding: 0.55rem 0.6rem;
		border-bottom: 1px solid #264b8f;
		background: linear-gradient(90deg, #06152f 0%, #0c2553 100%);
		font-weight: 850;
	}
	.tabla-wrap td {
		padding: 0.55rem 0.6rem;
		border-bottom: 1px solid var(--borde-suave);
		vertical-align: middle;
		font-size: 0.72rem;
	}
	.tabla-wrap tbody tr {
		background: var(--fila-impar-fondo, var(--superficie));
		color: var(--fila-impar-texto, var(--texto));
	}
	.tabla-wrap tbody tr.par {
		background: var(--fila-par-fondo, var(--superficie-suave));
		color: var(--fila-par-texto, var(--texto));
	}
	.tabla-wrap tbody tr:not(.detalle):hover {
		background-image: linear-gradient(
			var(--fila-hover-fondo, rgba(139, 92, 246, 0.09)),
			var(--fila-hover-fondo, rgba(139, 92, 246, 0.09))
		);
	}
	.tabla-wrap th.centro,
	.tabla-wrap td.centro {
		text-align: center;
	}
	.btn-archivos {
		display: inline-flex;
		align-items: center;
		gap: 0.28rem;
		min-height: 1.95rem;
		padding: 0.25rem 0.5rem;
		border: 1px solid var(--borde);
		border-radius: 0.45rem;
		background: var(--superficie-alta);
		color: var(--texto-suave);
		font: inherit;
		font-size: 0.62rem;
		font-weight: 750;
		cursor: pointer;
	}
	.btn-archivos:hover:not(:disabled) {
		border-color: var(--primario-borde);
		color: var(--primario-texto);
	}
	.btn-archivos:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	.btn-archivos :global(svg) {
		font-size: 0.8rem;
	}
	.cliente-meta {
		display: block;
		color: var(--texto-suave);
		font-size: 0.6rem;
	}
	.pdf-chip {
		display: inline-flex;
		align-items: flex-start;
		gap: 0.25rem;
		max-width: 100%;
		padding: 0.16rem 0.42rem;
		border: 1px solid var(--borde);
		border-radius: 0.35rem;
		background: var(--superficie-alta);
		color: var(--texto-suave);
		font-size: 0.58rem;
		font-weight: 700;
		line-height: 1.35;
		white-space: normal;
		overflow-wrap: anywhere;
	}
	.pdf-chip :global(svg) {
		flex: 0 0 auto;
		margin-top: 0.05rem;
	}
	.pdf-chip-texto {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.pdf-chip.sin-pdf {
		opacity: 0.7;
	}
	.estado-envio {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.24rem 0.55rem;
		border: 1px solid var(--borde);
		border-radius: 999px;
		font-size: 0.62rem;
		font-weight: 700;
		white-space: nowrap;
	}
	.estado-envio::before {
		content: '';
		width: 0.38rem;
		height: 0.38rem;
		border-radius: 50%;
		background: currentColor;
	}
	.estado-envio.listo {
		border-color: var(--info-borde);
		background: var(--info-tenue);
		color: var(--info-texto);
	}
	.estado-envio.ok {
		border-color: var(--exito-borde);
		background: var(--exito-tenue);
		color: var(--exito-texto);
	}
	.estado-envio.alerta {
		border-color: var(--alerta-borde);
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
	}
	.estado-envio.error {
		border-color: var(--peligro-borde);
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
	}
	.estado-envio.corriendo {
		border-color: var(--info-borde);
		background: var(--info-tenue);
		color: var(--info-texto);
	}
	.estado-envio.neutro {
		background: var(--superficie-suave);
		color: var(--texto-suave);
	}
	.btn-accion {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.28rem 0.5rem;
		border: 1px solid var(--borde-fuerte);
		border-radius: 0.4rem;
		background: transparent;
		color: var(--texto);
		font: inherit;
		font-size: 0.62rem;
		font-weight: 700;
		cursor: pointer;
		white-space: nowrap;
	}
	.btn-accion.ver {
		border-color: var(--primario-borde);
		background: var(--primario-tenue);
		color: var(--primario-texto);
	}
	.btn-accion:hover {
		border-color: var(--primario);
	}
	.acciones-contenido {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.3rem;
		flex-wrap: wrap;
	}
	.envio-pie {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.8rem;
		flex-wrap: wrap;
		padding: 0.65rem 0.8rem;
		border: 0;
		border-top: 1px solid var(--borde-suave);
		border-radius: 0;
		background: var(--superficie-suave);
	}
	.pie-info {
		color: var(--texto-suave);
		font-size: 0.66rem;
	}
	.pie-info b {
		color: var(--texto);
	}
	.pie-acciones {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
</style>
