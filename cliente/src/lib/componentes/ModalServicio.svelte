<script lang="ts">
	/**
	 * Modal de edición de un servicio: datos generales, etiquetas de destino y
	 * mails. Se usa desde la pantalla Servicios y desde el modal de plantilla.
	 *
	 * Los mails y etiquetas se guardan al instante; los cambios generales se
	 * persisten con el botón Guardar. Avisa al padre con `onCambio` después de
	 * cada cambio de mails/etiquetas y con `onGuardado` al guardar el servicio.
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
		eliminarEmailServicio,
		listarCatalogos,
		listarEmailsServicio,
		listarGruposCobranza,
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
	let etiquetaDestino = $state<number | ''>('');
	// Gestión de etiquetas del servicio.
	let nuevaEtiquetaNombre = $state('');
	let etiquetaSeleccionada = $state<number | ''>('');
	let editandoEtiqueta = $state(false);
	let nombreEtiquetaBorrador = $state('');
	let guardandoEtiqueta = $state(false);
	let errorEtiqueta = $state<string | null>(null);

	const textoModo: Record<ModoEmails, string> = {
		VACIO: 'Sin emails',
		COMPARTIDO: 'Mismo listado para facturación y cobranza',
		SEPARADO: 'Listados separados',
		MIXTO: 'Listado mixto'
	};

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
			const activas = etiquetas.filter((etiqueta) => etiqueta.activo);
			if (!activas.some((etiqueta) => etiqueta.id === etiquetaDestino)) {
				etiquetaDestino = activas[0]?.id ?? '';
			}
			if (!etiquetas.some((etiqueta) => etiqueta.id === etiquetaSeleccionada)) {
				etiquetaSeleccionada = etiquetas[0]?.id ?? '';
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

	async function agregarEmail() {
		if (!nuevoEmail.trim() || guardandoEmail) return;
		guardandoEmail = true;
		errorEmails = null;
		mensajeEmails = '';
		try {
			const resultado = await agregarEmailsServicio(
				servicio.id,
				nuevoEmail,
				nuevoUso,
				etiquetaDestino === '' ? undefined : Number(etiquetaDestino)
			);
			nuevoEmail = '';
			await refrescarEmails();
			const partes = [`${resultado.agregados} mail${resultado.agregados === 1 ? '' : 's'} agregado${resultado.agregados === 1 ? '' : 's'}`];
			if (resultado.compartidos > 0) partes.push(`${resultado.compartidos} pasó a recibir ambos`);
			if (resultado.movidos > 0) partes.push(`${resultado.movidos} cambió de etiqueta`);
			if (resultado.existentes > 0) partes.push(`${resultado.existentes} ya estaba registrado`);
			mensajeEmails = partes.join(' · ');
			await avisarCambio();
		} catch (e) {
			errorEmails = (e as Error).message;
		} finally {
			guardandoEmail = false;
		}
	}

	function etiquetaNombre(id: number): string {
		return etiquetas.find((etiqueta) => etiqueta.id === id)?.nombre ?? 'General';
	}

	async function cambiarEtiqueta(email: EmailServicio, etiquetaId: number) {
		if (guardandoEmail || email.etiquetaId === etiquetaId) return;
		guardandoEmail = true;
		errorEmails = null;
		mensajeEmails = '';
		try {
			await cambiarEtiquetaEmail(email.id, etiquetaId);
			await refrescarEmails();
			mensajeEmails = `${email.email} ahora pertenece a ${etiquetaNombre(etiquetaId)}`;
			await avisarCambio();
		} catch (e) {
			errorEmails = (e as Error).message;
			await refrescarEmails();
		} finally {
			guardandoEmail = false;
		}
	}

	async function crearEtiqueta() {
		if (guardandoEtiqueta) return;
		const nombre = nuevaEtiquetaNombre.trim();
		if (!nombre) return;
		guardandoEtiqueta = true;
		errorEtiqueta = null;
		try {
			const creada = await crearEtiquetaServicio(servicio.id, nombre);
			nuevaEtiquetaNombre = '';
			await refrescarEmails();
			etiquetaSeleccionada = creada.id;
			etiquetaDestino = creada.id;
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
			await refrescarEmails();
			mensajeEmails = `Etiqueta "${etiqueta.nombre}" ${etiqueta.activo ? 'desactivada' : 'activada'}`;
			await avisarCambio();
		} catch (e) {
			errorEtiqueta = (e as Error).message;
		} finally {
			guardandoEtiqueta = false;
		}
	}

	function etiquetasActivas(): EtiquetaServicio[] {
		return etiquetas.filter((etiqueta) => etiqueta.activo);
	}

	async function cambiarDestino(email: EmailServicio, uso: UsoEmail) {
		if (guardandoEmail) return;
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

	async function quitarEmail(email: EmailServicio) {
		if (guardandoEmail) return;
		const alcance =
			email.uso === 'COMPARTIDO'
				? `${email.email} recibe facturas y estados de cuenta. ¿Eliminarlo de ambos?`
				: `¿Eliminar ${email.email}?`;
		const confirmado = await confirmar({
			titulo: 'Eliminar email',
			mensaje: alcance,
			tono: 'peligro',
			etiquetaConfirmar: 'Eliminar'
		});
		if (!confirmado) return;
		guardandoEmail = true;
		errorEmails = null;
		mensajeEmails = '';
		try {
			await eliminarEmailServicio(email.id);
			await refrescarEmails();
			mensajeEmails = `${email.email} eliminado`;
			await avisarCambio();
		} catch (e) {
			errorEmails = (e as Error).message;
		} finally {
			guardandoEmail = false;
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
			mensajeEmails = resultado.actualizados > 0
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
		if (!guardando) onCerrar();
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
			if (evento.key === 'Escape') onCerrar();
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

			<div class="seccion-emails">
				<div class="emails-cabecera">
					<h3>Emails</h3>
					<span class="modo-emails" class:compartido={modoEmails === 'COMPARTIDO'} class:mixto={modoEmails === 'MIXTO'}>
						{textoModo[modoEmails]}
					</span>
				</div>
				<p class="ayuda">
					Cada mail define qué recibe y a qué etiqueta pertenece. Se guardan al instante; no dependen del botón Guardar.
				</p>

				<div class="etiquetas-servicio">
					<div class="etiquetas-cabecera">
						<strong>Etiquetas de destino</strong>
						<small>Un servicio puede facturar y cobrar a varios destinos (ej. MELO, RIVERA).</small>
					</div>
					<div class="etiquetas-lista">
						{#each etiquetas as etiqueta (etiqueta.id)}
							<button
								type="button"
								class="etiqueta-chip"
								class:activa={etiqueta.activo}
								class:seleccionada={etiquetaSeleccionada === etiqueta.id}
								title={etiqueta.activo ? `${etiqueta.mails} mail(s)` : 'Etiqueta inactiva'}
								onclick={() => {
									etiquetaSeleccionada = etiqueta.id;
									editandoEtiqueta = false;
									errorEtiqueta = null;
									if (etiqueta.activo) etiquetaDestino = etiqueta.id;
								}}
							>
								<span>{etiqueta.nombre}</span>
								<small>{etiqueta.mails}</small>
							</button>
						{/each}
					</div>

					{#if editandoEtiqueta}
						<div class="etiquetas-acciones">
							<input
								bind:value={nombreEtiquetaBorrador}
								maxlength="40"
								aria-label="Nuevo nombre de la etiqueta"
								onkeydown={(evento) => {
									if (evento.key === 'Enter') guardarRenombre();
									if (evento.key === 'Escape') editandoEtiqueta = false;
								}}
							/>
							<button type="button" class="btn-etiqueta" disabled={guardandoEtiqueta} onclick={guardarRenombre}>Guardar</button>
							<button type="button" class="btn-etiqueta secundario" onclick={() => (editandoEtiqueta = false)}>Cancelar</button>
						</div>
					{:else}
						<div class="etiquetas-acciones">
							<input
								bind:value={nuevaEtiquetaNombre}
								maxlength="40"
								placeholder="Nueva etiqueta (ej. MELO)"
								aria-label="Nombre de la nueva etiqueta"
								onkeydown={(evento) => { if (evento.key === 'Enter') crearEtiqueta(); }}
							/>
							<button type="button" class="btn-etiqueta" disabled={guardandoEtiqueta || !nuevaEtiquetaNombre.trim()} onclick={crearEtiqueta}>Agregar</button>
							{#if etiquetaSeleccionada !== ''}
								<button type="button" class="btn-etiqueta secundario" disabled={guardandoEtiqueta} onclick={empezarRenombre}>Renombrar</button>
								<button type="button" class="btn-etiqueta secundario" disabled={guardandoEtiqueta} onclick={alternarEtiqueta}>
									{etiquetas.find((etiqueta) => etiqueta.id === etiquetaSeleccionada)?.activo ? 'Desactivar' : 'Activar'}
								</button>
							{/if}
						</div>
					{/if}
					{#if errorEtiqueta}<p class="aviso error-mensaje">{errorEtiqueta}</p>{/if}
				</div>

				{#if cargandoEmails}
					<p class="ayuda">Cargando emails…</p>
				{:else}
					{#if emails.length === 0}
						<p class="ayuda">Sin emails registrados para este servicio.</p>
					{:else}
						<ul class="lista-emails">
							{#each emails as email (email.id)}
								<li>
									<span class="email">{email.email}</span>
									<div class="controles-email">
										{#if etiquetas.length > 1}
											<select
												value={email.etiquetaId}
												disabled={guardandoEmail}
												aria-label={`Etiqueta de ${email.email}`}
												onchange={(evento) => cambiarEtiqueta(email, Number(evento.currentTarget.value))}
											>
												{#each etiquetas as etiqueta (etiqueta.id)}
													<option value={etiqueta.id} disabled={!etiqueta.activo && etiqueta.id !== email.etiquetaId}>
														{etiqueta.nombre}{etiqueta.activo ? '' : ' (inactiva)'}
													</option>
												{/each}
											</select>
										{:else}
											<span class="etiqueta-mini">{etiquetaNombre(email.etiquetaId)}</span>
										{/if}
										<select
											value={email.uso}
											disabled={guardandoEmail}
											aria-label={`Destino de ${email.email}`}
											onchange={(evento) => cambiarDestino(email, evento.currentTarget.value as UsoEmail)}
										>
											<option value="COMPARTIDO">Factura y cobranza</option>
											<option value="FACTURACION">Solo facturación</option>
											<option value="COBRANZA">Solo cobranza</option>
										</select>
										<button
											type="button"
											class="btn-quitar-email"
											title="Eliminar email"
											aria-label={`Eliminar ${email.email}`}
											disabled={guardandoEmail}
											onclick={() => quitarEmail(email)}
										>{@html iconos.papelera}</button>
									</div>
								</li>
							{/each}
						</ul>

						{#if emails.length > 1 && emails.some((email) => email.uso !== 'COMPARTIDO')}
							<button type="button" class="btn-unificar" disabled={guardandoEmail} onclick={unificarListas}>
								Unificar listas: todos reciben ambos
							</button>
						{/if}
					{/if}

					<div class="alta-email">
						<input
							bind:value={nuevoEmail}
							placeholder="compras@cliente.com; pagos@cliente.com"
							aria-label="Nuevos emails (separados por punto y coma)"
							onkeydown={(evento) => { if (evento.key === 'Enter') agregarEmail(); }}
						/>
						{#if etiquetas.length > 1}
							<select bind:value={etiquetaDestino} aria-label="Etiqueta de los nuevos emails">
								{#each etiquetasActivas() as etiqueta (etiqueta.id)}
									<option value={etiqueta.id}>{etiqueta.nombre}</option>
								{/each}
							</select>
						{/if}
						<select bind:value={nuevoUso} aria-label="Destino de los nuevos emails">
							<option value="COBRANZA">Solo cobranza</option>
							<option value="FACTURACION">Solo facturación</option>
							<option value="COMPARTIDO">Factura y cobranza</option>
						</select>
						<button type="button" class="btn-agregar-email" disabled={guardandoEmail || !nuevoEmail.trim()} onclick={agregarEmail}>Agregar</button>
					</div>
				{/if}

				{#if errorEmails}<p class="aviso error-mensaje">{errorEmails}</p>{/if}
				{#if mensajeEmails}<p class="aviso ok-mensaje">{mensajeEmails}</p>{/if}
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
	.modal { display: grid; width: min(30rem, 100%); max-height: 88vh; overflow: auto; border-radius: 1rem; background: var(--modal-fondo); box-shadow: var(--sombra-modal); }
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

	.seccion-emails { display: grid; gap: .55rem; padding: .75rem; border: 1px solid var(--borde-suave); border-radius: .7rem; background: var(--superficie-alta); }
	.emails-cabecera { display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
	.emails-cabecera h3 { margin: 0; font-size: .8rem; color: var(--texto); }
	.modo-emails { padding: .12rem .5rem; border-radius: 999px; background: var(--primario-tenue); color: var(--primario-texto); font-size: .58rem; font-weight: 800; text-align: right; }
	.modo-emails.mixto { background: var(--alerta-tenue); color: var(--alerta-texto); }
	.seccion-emails .ayuda { margin: 0; color: var(--texto-suave); font-size: .64rem; }
	.etiquetas-servicio { display: grid; gap: .45rem; padding: .55rem; border: 1px dashed var(--borde); border-radius: .6rem; background: var(--superficie); }
	.etiquetas-cabecera { display: flex; flex-wrap: wrap; align-items: baseline; gap: .35rem .6rem; }
	.etiquetas-cabecera strong { color: var(--texto); font-size: .72rem; }
	.etiquetas-cabecera small { color: var(--texto-suave); font-size: .62rem; }
	.etiquetas-lista { display: flex; flex-wrap: wrap; gap: .35rem; }
	.etiqueta-chip { display: inline-flex; align-items: center; gap: .4rem; padding: .3rem .55rem; border: 1px solid var(--borde); border-radius: 999px; background: var(--superficie-alta); color: var(--texto-suave); font: inherit; font-size: .66rem; font-weight: 700; cursor: pointer; }
	.etiqueta-chip small { display: grid; min-width: 1.1rem; place-items: center; padding: 0 .25rem; border-radius: 999px; background: var(--borde-suave); color: var(--texto-suave); font-size: .58rem; }
	.etiqueta-chip.activa { border-color: var(--primario-borde); color: var(--texto); }
	.etiqueta-chip.seleccionada { border-color: var(--primario); background: var(--primario-tenue); color: var(--primario-texto); box-shadow: inset 0 0 0 1px var(--primario); }
	.etiqueta-chip:not(.activa) { border-style: dashed; opacity: .6; }
	.etiquetas-acciones { display: flex; flex-wrap: wrap; gap: .35rem; align-items: center; }
	.etiquetas-acciones input { flex: 1 1 10rem; min-width: 8rem; padding: .4rem .5rem; border: 1px solid var(--borde); border-radius: .5rem; background: var(--superficie-alta); color: var(--texto); font: inherit; font-size: .68rem; }
	.btn-etiqueta { border: 1px solid var(--primario-borde); border-radius: .5rem; padding: .38rem .6rem; background: var(--primario-tenue); color: var(--primario-texto); font: inherit; font-size: .64rem; font-weight: 700; cursor: pointer; }
	.btn-etiqueta.secundario { border-color: var(--borde); background: transparent; color: var(--texto-suave); }
	.btn-etiqueta:disabled { opacity: .55; cursor: progress; }
	.etiqueta-mini { padding: .15rem .4rem; border: 1px solid var(--borde-suave); border-radius: .4rem; color: var(--texto-suave); font-size: .6rem; font-weight: 700; }
	.lista-emails { display: grid; gap: .35rem; margin: 0; padding: 0; list-style: none; }
	.lista-emails li { display: grid; gap: .3rem; padding: .45rem .5rem; border: 1px solid var(--borde-suave); border-radius: .55rem; background: var(--superficie); }
	.lista-emails .email { color: var(--texto); font-size: .72rem; font-weight: 700; overflow-wrap: anywhere; }
	.controles-email { display: flex; align-items: center; gap: .4rem; }
	.controles-email select { flex: 1; padding: .3rem .45rem; border: 1px solid var(--borde); border-radius: .45rem; background: var(--superficie-alta); color: var(--texto); font: inherit; font-size: .66rem; }
	.btn-quitar-email { display: grid; place-items: center; width: 1.7rem; height: 1.7rem; border: 1px solid var(--peligro-borde); border-radius: .45rem; background: var(--peligro-tenue); color: var(--peligro-texto); cursor: pointer; }
	.btn-quitar-email:disabled { opacity: .5; cursor: progress; }
	.btn-unificar { justify-self: start; padding: .4rem .65rem; border: 1px solid var(--primario-borde); border-radius: .5rem; background: var(--primario-tenue); color: var(--primario-texto); font: inherit; font-size: .64rem; font-weight: 700; cursor: pointer; }
	.btn-unificar:disabled { opacity: .55; cursor: progress; }
	.alta-email { display: grid; grid-template-columns: 1fr auto auto; gap: .4rem; align-items: center; }
	.alta-email input { grid-column: 1 / -1; padding: .45rem .55rem; border: 1px solid var(--borde); border-radius: .5rem; background: var(--superficie); color: var(--texto); font: inherit; font-size: .7rem; }
	.alta-email select { padding: .35rem .45rem; border: 1px solid var(--borde); border-radius: .5rem; background: var(--superficie); color: var(--texto); font: inherit; font-size: .66rem; }
	.btn-agregar-email { padding: .35rem .7rem; border: 0; border-radius: .5rem; background: var(--primario); color: var(--texto-inverso); font: inherit; font-size: .66rem; font-weight: 700; cursor: pointer; }
	.btn-agregar-email:disabled { opacity: .55; cursor: not-allowed; }
	.seccion-emails .aviso { margin: 0; padding: .4rem .55rem; border-radius: .45rem; font-size: .64rem; }
	.error-mensaje { border: 1px solid var(--peligro-borde); background: var(--peligro-tenue); color: var(--peligro-texto); }
	.ok-mensaje { border: 1px solid var(--exito-borde); background: var(--exito-tenue); color: var(--exito-texto); }
</style>
