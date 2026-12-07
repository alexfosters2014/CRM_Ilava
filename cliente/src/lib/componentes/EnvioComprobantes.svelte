<script lang="ts">
	import { onMount } from 'svelte';
	import ModalPanel from '#lib/componentes/ModalPanel.svelte';
	import { confirmar } from '#lib/componentes/confirmacion.svelte.ts';
	import { iconos } from '#lib/componentes/iconos.ts';
	import {
		actualizarEnvio,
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
	}

	let { loteCapturaId, emisionId }: Props = $props();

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

	function programarPolling() {
		if (timer) clearTimeout(timer);
		timer = null;
		if (detalle?.lote?.estado !== 'ENVIANDO') return;
		timer = setTimeout(() => {
			void cargar(true);
		}, 2600);
	}

	function claveIdentidad(identidad: IdentidadEnvio): string {
		return `${identidad.cuentaId}:${identidad.aliasId ?? ''}`;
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
			} else if (lista?.predeterminada) {
				remitenteKey = claveIdentidad(lista.predeterminada);
			}

			if (detalle.lote && !composerTocado) {
				asunto = detalle.lote.asunto;
				mensaje = detalle.lote.mensaje;
			}
			error = null;
		} catch (e) {
			error = (e as Error).message;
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
	 * Necesario cuando se cargaron o cambiaron mails de facturación después de
	 * preparar: el borrador es una foto y no se actualiza solo.
	 */
	async function rehacerBorrador() {
		if (trabajando || !lote) return;
		const conAjustes = grupos.some(
			(grupo) => grupo.asunto !== null || grupo.mensaje !== null || grupo.destinatariosOverride
		);
		if (conAjustes) {
			const confirmado = await confirmar({
				titulo: 'Rehacer borrador',
				mensaje:
					'Se vuelven a leer los mails y destinos de los servicios. Se pierden los ajustes por fila de este borrador.',
				etiquetaConfirmar: 'Rehacer',
				tono: 'peligro'
			});
			if (!confirmado) return;
		}
		await preparar();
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
		return () => {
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

	<div class="mail-global" class:bloqueado>
		<header class="mail-global-cab">
			<div>
				<span class="mail-global-titulo">
					<span class="rotulo">Mail global</span>
					{#if lote}
						<span class="estado-lote {lote.estado.toLowerCase()}">
							{lote.estado === 'BORRADOR'
								? 'Borrador'
								: lote.estado === 'ENVIANDO'
									? 'Enviando…'
									: 'Terminado'}
						</span>
					{/if}
				</span>
				<p class="nota">
					Un mail por servicio y destino. Cada fila puede sobrescribir asunto, mensaje y
					destinatarios.
				</p>
			</div>
			<button type="button" class="btn sec" onclick={abrirCompositor} disabled={bloqueado}>
				{@html iconos.correo}
				<span>Confeccionar mail global</span>
			</button>
		</header>

		<label class="remitente">
			<span>Enviar desde</span>
			{#if identidades.length > 0}
				<select
					value={remitenteKey}
					disabled={bloqueado}
					onchange={(evento) => cambiarRemitente(evento.currentTarget.value)}
				>
					{#each identidades as identidad (claveIdentidad(identidad))}
						<option value={claveIdentidad(identidad)}>
							{identidad.nombre} — {identidad.email} · casilla {identidad.cuentaEmail}
						</option>
					{/each}
				</select>
				<small class="nota-remitente">
					Las respuestas vuelven a {identidadSeleccionada()?.cuentaEmail ?? 'la casilla de envío'}.
				</small>
			{:else}
				<p class="nota">No hay cuentas SMTP activas. Configuralas en Configuración → Correo.</p>
			{/if}
		</label>

		<div class="mail-global-datos">
			<div>
				<span class="rotulo">Asunto</span>
				<p class:sin={!asunto}>{asunto || 'Sin confeccionar'}</p>
			</div>
			<div>
				<span class="rotulo">Mensaje</span>
				{#if mensaje}
					<pre>{mensaje}</pre>
				{:else}
					<p class="sin">Sin confeccionar</p>
				{/if}
			</div>
		</div>

		{#if !lote}
			<p class="nota">
				Si dejás asunto o mensaje vacíos al preparar, se usan los configurados en
				Configuración → Facturación.
			</p>
		{/if}
	</div>

	<div class="resumen">
		<div class="contadores">
			<span class="cont ok">Enviados <b>{contadores.enviados}</b></span>
			<span class="cont bad">Fallidos <b>{contadores.fallidos}</b></span>
			{#if contadores.inciertos > 0}
				<span class="cont warn">Inciertos <b>{contadores.inciertos}</b></span>
			{/if}
			<span class="cont">Pendientes <b>{contadores.pendientes}</b></span>
			{#if contadores.sinMail > 0}
				<span class="cont warn">Sin mail <b>{contadores.sinMail}</b></span>
			{/if}
			{#if contadores.incompletos > 0}
				<span class="cont warn">Incompletos <b>{contadores.incompletos}</b></span>
			{/if}
			{#if contadores.omitidos > 0}
				<span class="cont">Omitidos <b>{contadores.omitidos}</b></span>
			{/if}
		</div>

		<div class="acciones">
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
					title="Volver a leer los mails y destinos de los servicios"
				>
					Rehacer borrador
				</button>
				<button
					type="button"
					class="btn"
					onclick={enviar}
					disabled={trabajando || contadores.pendientes === 0}
				>
					Enviar {contadores.pendientes}
					{contadores.pendientes === 1 ? 'envío' : 'envíos'}
				</button>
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
		</div>
	</div>

	{#if grupos.length > 0}
		<div class="tabla-wrap">
			<table>
				<thead>
					<tr>
						<th class="centro" title="Incluir en este envío">✓</th>
						<th>Cliente</th>
						<th>Comp.</th>
						<th>Mail</th>
						<th>Asunto/Mensaje</th>
						<th>Estado</th>
						<th></th>
					</tr>
				</thead>
				<tbody>
					{#each grupos as grupo (grupo.id)}
						<tr class:omitida={grupo.estado === 'OMITIDO'} class:enviada={grupo.estado === 'ENVIADO'}>
							<td class="centro">
								<input
									type="checkbox"
									checked={grupo.estado !== 'OMITIDO'}
									disabled={bloqueado ||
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
								<div class="comprobantes">
									{#each grupo.comprobantes.slice(0, 3) as comprobante (comprobante.id)}
										<span class="comp">{comprobante.serie}-{comprobante.numero}</span>
									{/each}
									{#if grupo.comprobantes.length > 3}
										<span class="comp mas">+{grupo.comprobantes.length - 3}</span>
									{/if}
								</div>
							</td>
							<td>
								<div class="texto" title={grupo.destinatarios.join('; ')}>
									{grupo.destinatarios.length
										? grupo.destinatarios.join('; ')
										: 'Sin mail — editar'}
								</div>
								<span
									class="mini {grupo.destinatariosOverride
										? 'editado'
										: grupo.destinatarios.length
											? 'heredado'
											: 'sin'}"
								>
									{grupo.destinatariosOverride
										? 'Editado'
										: grupo.destinatarios.length
											? grupo.etiqueta
												? 'Plantilla'
												: 'Servicio'
											: 'Sin mail'}
								</span>
							</td>
							<td>
								<div class="texto" title={grupo.asunto ?? valores(grupo).asunto}>
									{grupo.asunto ??
										(grupo.mensaje !== null ? 'Mensaje propio' : 'Asunto y mensaje globales')}
								</div>
								<span class="mini {grupo.asunto || grupo.mensaje ? 'editado' : 'global'}">
									{grupo.asunto || grupo.mensaje ? 'Editado' : 'Global'}
								</span>
							</td>
							<td>
								<span class="estado {grupo.estado.toLowerCase()}">
									{ETIQUETAS[grupo.estado]}
								</span>
								{#if grupo.error}
									<div class="detalle-error">{grupo.error}</div>
								{/if}
							</td>
							<td class="acciones-fila">
								{#if grupo.estado === 'FALLIDO' || grupo.estado === 'INCIERTO'}
									<button
										type="button"
										class="link"
										onclick={() => reintentar(grupo)}
										disabled={trabajando}
									>
										Reintentar
									</button>
								{/if}
								<button type="button" class="btn-mini" onclick={() => abrir(grupo)}>
									{abierto === grupo.id ? 'Ocultar' : 'Ver/Editar'}
								</button>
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
												{:else}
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
							No tiene mails de facturación. Cargalos en Servicios y rehacé el borrador, o
							editá el destino acá.
						</p>
					{:else}
						<p>Falta el PDF de algún comprobante. Resolvelo en la captura y reencolá.</p>
					{/if}
					<div class="tarjeta-acciones">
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
					</div>
				</div>
			{/each}
		</div>
	{/if}

	{#if noSeEnvian.length > 0}
		<div class="bloque">
			<h4>No se envían</h4>
			<p class="nota">Clientes marcados NO ENVIAR en Servicios (reciben por DGI).</p>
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
		padding: 0.9rem 1.15rem 1.1rem;
		display: grid;
		gap: 0.8rem;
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
	.remitente {
		display: grid;
		gap: 0.25rem;
	}
	.remitente span,
	.compositor span {
		font-size: 0.65rem;
		font-weight: 800;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--texto-suave);
	}
	.remitente select {
		width: 100%;
		border: 1px solid var(--borde);
		border-radius: 0.45rem;
		padding: 0.5rem 0.6rem;
		font: inherit;
		font-size: 0.82rem;
		background: var(--superficie);
		color: var(--texto);
	}
	.remitente select:focus {
		outline: none;
		border-color: var(--primario-borde);
		box-shadow: 0 0 0 3px var(--primario-tenue);
	}
	.mail-global-datos {
		display: grid;
		gap: 0.5rem;
		border-top: 1px solid var(--borde-suave);
		padding-top: 0.55rem;
	}
	.mail-global-datos > div {
		display: grid;
		gap: 0.15rem;
	}
	.mail-global-datos p,
	.mail-global-datos pre {
		margin: 0;
		font-size: 0.82rem;
		line-height: 1.45;
		color: var(--texto);
		white-space: pre-wrap;
		word-break: break-word;
	}
	.mail-global-datos pre {
		font-family: inherit;
	}
	.mail-global-datos .sin {
		color: var(--texto-suave);
		font-style: italic;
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
	.contadores {
		display: flex;
		gap: 0.35rem;
		flex-wrap: wrap;
	}
	.cont {
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--texto-suave);
		background: var(--superficie-suave);
		border-radius: 0.4rem;
		padding: 0.2rem 0.5rem;
	}
	.cont b {
		color: var(--texto);
	}
	.cont.ok b {
		color: var(--exito-texto);
	}
	.cont.bad b {
		color: var(--peligro-texto);
	}
	.cont.warn b {
		color: var(--alerta-texto);
	}
	.acciones {
		margin-left: auto;
		display: flex;
		gap: 0.45rem;
		align-items: center;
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
		min-width: 900px;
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
		width: 12rem;
	}
	th:nth-child(3) {
		width: 6rem;
	}
	th:nth-child(4) {
		width: 15rem;
	}
	th:nth-child(5) {
		width: 13rem;
	}
	th:nth-child(6) {
		width: 11rem;
	}
	th:nth-child(7) {
		width: 8rem;
	}
	td {
		padding: 0.4rem 0.5rem;
		border-bottom: 1px solid var(--borde-suave);
		vertical-align: middle;
	}
	tr.omitida td {
		opacity: 0.55;
	}
	tr.enviada td {
		background: var(--exito-tenue);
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
		text-align: right;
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
</style>
