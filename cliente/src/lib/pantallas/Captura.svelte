<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { cerrarAlClicFondo } from '#lib/componentes/cerrar-fondo.ts';
	import { confirmar } from '#lib/componentes/confirmacion.svelte.ts';
	import { iconos } from '#lib/componentes/iconos.ts';
	import {
		crearLoteCaptura,
		intercambiarNumeracion,
		iniciarLoteCaptura,
		listarBandejaCaptura,
		listarColaCaptura,
		listarFacturasEmision,
		obtenerLoteCaptura,
		reintentarCaptura,
		reprocesarCaptura,
		resolverFilaManual,
		unirLotesCaptura,
		verificarComprobanteCaptura,
		type ConflictoComprobanteCaptura,
		type ContextoLote,
		type DetalleLote,
		type EstadoBandeja,
		type FacturaEmisionResumen,
		type FacturaLoteVista,
		type LoteBandeja,
		type LoteCola
	} from '#lib/servicios-datos-api/captura.ts';
	import {
		contarDocumentos,
		type ConteoDocumentos
	} from '#lib/servicios-datos-api/index.ts';
	import ModalDocumentosFactura from '#lib/componentes/ModalDocumentosFactura.svelte';
	import EnvioComprobantes from '#lib/componentes/EnvioComprobantes.svelte';
	import IndicadorEnvio from '#lib/componentes/IndicadorEnvio.svelte';

	/**
	 * Pantalla: Captura de emisión (Fase 2).
	 *
	 * El lote es ÚNICO por emisión: la tabla muestra cada factura con su
	 * serie/número encontrados, el estado actual del proceso y el PDF en
	 * Drive. Se piden las fechas del diario y se inicia el job en segundo
	 * plano; la actividad se sigue en la consola.
	 */

	let cola = $state<LoteCola[]>([]);
	let contexto = $state<ContextoLote | null>(null);
	let cargando = $state(true);
	let error = $state<string | null>(null);
	let aviso = $state<string | null>(null);

	let facturasPorEmision = $state<Record<number, FacturaEmisionResumen[]>>({});
	let cantidadesEmision = $state<Record<number, number>>({});
	let detalles = $state<Record<number, DetalleLote>>({});
	let errores = $state<Record<number, string | null>>({});
	let iniciando = $state<number | null>(null);
	let archivosFactura = $state<FacturaLoteVista | null>(null);
	let conteosDocumentos = $state<Record<number, ConteoDocumentos>>({});
	let firmaConteos = '';

	// Modal de fechas: el proceso arranca SOLO cuando el usuario confirma el
	// rango del diario. Mientras está abierto, `modalFechas` identifica la fila.
	let modalFechas = $state<LoteCola | null>(null);
	// Reproceso: el modal permite cambiar el rango de un lote ya fallido.
	let modoReproceso = $state(false);
	let borradorFechas = $state({ desde: '', hasta: '' });

	// Matcheo manual de una revisión: serie/número + PDF desde la computadora.
	let revisionManual = $state<{
		loteId: number;
		filaId: number;
		factura: FacturaLoteVista;
	} | null>(null);
	let borradorManual = $state({ serie: '', numero: '' });
	let archivoManual = $state<File | null>(null);
	let errorManual = $state<string | null>(null);
	let guardandoManual = $state(false);

	type EstadoVerificacionComprobante =
		| { estado: 'inicial' }
		| { estado: 'verificando' }
		| { estado: 'disponible' }
		| { estado: 'conflicto'; mensaje: string; conflicto: ConflictoComprobanteCaptura }
		| { estado: 'error'; mensaje: string };
	let verificacionComprobante = $state<EstadoVerificacionComprobante>({ estado: 'inicial' });
	let temporizadorVerificacion: ReturnType<typeof setTimeout> | null = null;
	let secuenciaVerificacion = 0;

	// Resolución manual: intercambio de numeración entre dos filas.
	let filaSeleccionada = $state<number | null>(null);

	// Paso visible por emisión: proceso de comprobantes o envío por mail.
	// Al cerrarse el lote, el paso por defecto es el envío: la cadena siempre
	// termina en el objetivo, que es mandar los mails con lo capturado.
	type PasoCaptura = 'proceso' | 'envio';
	let pasos = $state<Record<number, PasoCaptura>>({});

	// Filtro de la tabla de comprobantes por emisión.
	type FiltroComprobantes = 'TODAS' | 'REVISAR' | 'MATCH' | 'OK';
	let filtros = $state<Record<number, FiltroComprobantes>>({});
	// Panel de actividad visible por emisión (el mockup permite ocultarlo).
	let actividadVisible = $state<Record<number, boolean>>({});

	// Bandeja de lotes: vista lista ↔ detalle.
	type VistaCaptura = 'lista' | 'detalle';
	let vista = $state<VistaCaptura>('lista');
	let emisionSeleccionada = $state<number | null>(null);
	let soloLectura = $state(false);
	let bandeja = $state<LoteBandeja[]>([]);
	let cargandoBandeja = $state(true);
	let errorBandeja = $state<string | null>(null);
	let lotesSeleccionados = $state<number[]>([]);
	let uniendo = $state(false);
	type FiltroBandeja =
		| 'TODOS'
		| 'PENDIENTE'
		| 'EN_PROCESO'
		| 'A_RESOLVER'
		| 'LISTO_PARA_ENVIAR'
		| 'CERRADO';
	let filtroBandeja = $state<FiltroBandeja>('TODOS');
	let verTodos = $state(false);

	const FILTROS_BANDEJA: { clave: FiltroBandeja; texto: string }[] = [
		{ clave: 'TODOS', texto: 'Todos' },
		{ clave: 'PENDIENTE', texto: 'Pendiente' },
		{ clave: 'EN_PROCESO', texto: 'En proceso' },
		{ clave: 'A_RESOLVER', texto: 'A resolver' },
		{ clave: 'LISTO_PARA_ENVIAR', texto: 'Listo para enviar' },
		{ clave: 'CERRADO', texto: 'Cerrado' }
	];
	let filtrosBandejaVisibles = $derived(
		FILTROS_BANDEJA.filter((filtro) => filtro.clave !== 'CERRADO' || verTodos)
	);

	function grupoBandeja(estado: EstadoBandeja): Exclude<FiltroBandeja, 'TODOS'> {
		if (estado === 'EN_PROCESO' || estado === 'ENVIO_EN_CURSO') return 'EN_PROCESO';
		if (estado === 'A_RESOLVER' || estado === 'ERROR_CAPTURA') return 'A_RESOLVER';
		return estado;
	}

	let bandejaFiltrada = $derived(
		filtroBandeja === 'TODOS'
			? bandeja
			: bandeja.filter((lote) => grupoBandeja(lote.estado) === filtroBandeja)
	);
	let hayLotesUnibles = $derived(bandeja.some((lote) => lote.unible));
	let facturasSeleccionadas = $derived(
		bandeja
			.filter((lote) => lotesSeleccionados.includes(lote.emisionId))
			.reduce((total, lote) => total + lote.cantidad, 0)
	);
	let conteosBandeja = $derived.by(() => {
		const c: Record<FiltroBandeja, number> = {
			TODOS: bandeja.length,
			PENDIENTE: 0,
			EN_PROCESO: 0,
			A_RESOLVER: 0,
			LISTO_PARA_ENVIAR: 0,
			CERRADO: 0
		};
		for (const lote of bandeja) c[grupoBandeja(lote.estado)] += 1;
		return c;
	});
	let loteSeleccionado = $derived(
		emisionSeleccionada === null
			? null
			: (cola.find((fila) => fila.emisionId === emisionSeleccionada) ?? null)
	);

	function etiquetaBandeja(lote: LoteBandeja): string {
		if (
			lote.estado === 'CERRADO' &&
			(lote.envio?.enviados ?? 0) === 0 &&
			(lote.envio?.omitidos ?? 0) > 0
		) {
			return 'Cerrado sin envíos';
		}
		return {
			PENDIENTE: 'Pendiente de procesar',
			EN_PROCESO: 'Procesando captura',
			ERROR_CAPTURA: 'Error de captura',
			A_RESOLVER: 'A resolver',
			LISTO_PARA_ENVIAR: 'Listo para enviar',
			ENVIO_EN_CURSO: 'Enviando mails',
			CERRADO: 'Cerrado · mails enviados'
		}[lote.estado];
	}

	function claseBandeja(estado: EstadoBandeja): string {
		if (estado === 'CERRADO') return 'ok';
		if (estado === 'ERROR_CAPTURA') return 'error';
		if (estado === 'A_RESOLVER') return 'alerta';
		if (estado === 'EN_PROCESO' || estado === 'ENVIO_EN_CURSO') return 'corriendo';
		if (estado === 'LISTO_PARA_ENVIAR') return 'listo';
		return '';
	}

	function iconoBandeja(estado: EstadoBandeja): string {
		if (estado === 'CERRADO') return iconos.checkCirculo;
		if (estado === 'ERROR_CAPTURA' || estado === 'A_RESOLVER') return iconos.alerta;
		if (estado === 'EN_PROCESO' || estado === 'ENVIO_EN_CURSO') return iconos.reloj;
		if (estado === 'LISTO_PARA_ENVIAR') return iconos.enviar;
		return iconos.capas;
	}

	function textoBotonBandeja(estado: EstadoBandeja): string {
		if (estado === 'CERRADO') return 'Ver detalle';
		if (estado === 'PENDIENTE') return 'Procesar lote';
		return 'Continuar procesando';
	}

	function cambiarVerTodos(evento: Event) {
		const activo = (evento.currentTarget as HTMLInputElement).checked;
		verTodos = activo;
		if (!activo && filtroBandeja === 'CERRADO') filtroBandeja = 'TODOS';
		void cargarBandeja();
	}

	async function cargarBandeja() {
		try {
			const datos = await listarBandejaCaptura(verTodos);
			bandeja = datos.lotes;
			const unibles = new Set(datos.lotes.filter((lote) => lote.unible).map((lote) => lote.emisionId));
			const seleccionVigente = lotesSeleccionados.filter((id) => unibles.has(id));
			if (seleccionVigente.length !== lotesSeleccionados.length) {
				lotesSeleccionados = seleccionVigente;
			}
			errorBandeja = null;
		} catch (e) {
			errorBandeja = (e as Error).message;
		} finally {
			cargandoBandeja = false;
		}
	}

	function alternarSeleccion(emisionId: number) {
		if (uniendo) return;
		lotesSeleccionados = lotesSeleccionados.includes(emisionId)
			? lotesSeleccionados.filter((id) => id !== emisionId)
			: [...lotesSeleccionados, emisionId];
	}

	async function unirSeleccionados() {
		if (uniendo || lotesSeleccionados.length < 2) return;
		const ids = [...lotesSeleccionados].sort((a, b) => a - b);
		const confirmado = await confirmar({
			titulo: `Unir ${ids.length} lotes en uno solo`,
			mensaje:
				'Las facturas de los lotes seleccionados pasan a un único lote. Solo se permite porque la captura todavía no comenzó.',
			detalle: `E-${ids.join(' · E-')} · ${facturasSeleccionadas} ${facturasSeleccionadas === 1 ? 'factura' : 'facturas'}`,
			etiquetaConfirmar: 'Unir lotes'
		});
		if (!confirmado) return;

		uniendo = true;
		error = null;
		aviso = null;
		try {
			const resultado = await unirLotesCaptura(ids);
			lotesSeleccionados = [];
			const afectadas = new Set(resultado.emisionesUnidas);
			const facturasRestantes = { ...facturasPorEmision };
			const cantidadesRestantes = { ...cantidadesEmision };
			const detallesRestantes = { ...detalles };
			for (const id of afectadas) {
				delete facturasRestantes[id];
				delete cantidadesRestantes[id];
				delete detallesRestantes[id];
			}
			facturasPorEmision = facturasRestantes;
			cantidadesEmision = cantidadesRestantes;
			detalles = detallesRestantes;
			aviso = `Lotes unidos en E-${resultado.emisionId}: ${resultado.cantidad} facturas en un solo lote.`;
			await Promise.all([cargar(), cargarBandeja()]);
		} catch (e) {
			error = (e as Error).message;
			await cargarBandeja();
		} finally {
			uniendo = false;
		}
	}

	async function abrirLote(lote: LoteBandeja) {
		emisionSeleccionada = lote.emisionId;
		vista = 'detalle';
		soloLectura = lote.estado === 'CERRADO';
		error = null;
		if (!loteSeleccionado) await cargar({ silencioso: true });

		if (lote.estado === 'PENDIENTE') {
			const fila = cola.find((item) => item.emisionId === lote.emisionId);
			if (fila) abrirModalFechas(fila);
			return;
		}
		if (lote.estado === 'CERRADO') {
			irAPaso(lote.emisionId, 'envio');
			return;
		}
		const pendientesCaptura = lote.captura?.pendientes ?? 0;
		const vaAProceso =
			lote.estado === 'ERROR_CAPTURA' || lote.estado === 'EN_PROCESO' || pendientesCaptura > 0;
		irAPaso(lote.emisionId, vaAProceso ? 'proceso' : 'envio');
	}

	function volverALista() {
		vista = 'lista';
		emisionSeleccionada = null;
		soloLectura = false;
		void cargarBandeja();
	}

	async function reintentarError() {
		if (!loteSeleccionado) return;
		try {
			await reintentarCaptura(loteSeleccionado.emisionId);
			aviso = 'Captura reintentada: el lote volvió a la cola.';
			await cargar();
			await cargarBandeja();
		} catch (e) {
			error = (e as Error).message;
		}
	}

	let timer: ReturnType<typeof setInterval> | null = null;
	let timerCola: ReturnType<typeof setInterval> | null = null;
	let refrescandoCola = false;

	/** Precondiciones para iniciar: accesos Zureo y Drive activo. */
	let faltaZureo = $derived(!contexto?.zureoUsuario);
	let faltaDrive = $derived(!contexto?.driveEmail);
	let faltanRequisitos = $derived(faltaZureo || faltaDrive);

	const ESTADOS_CORRIENDO = new Set([
		'EN_PROCESO',
		'MATCHED',
		'DESCARGANDO',
		'ARCHIVANDO',
		'ENVIANDO'
	]);

	// Nodos de consola por emisión: se usan para mantener el scroll al final
	// mientras llega actividad nueva del worker.
	const nodosConsola = new Map<number, HTMLPreElement>();

	function etiquetaEstado(estado: string): string {
		return (
			{
				ESPERA: 'En cola',
				EN_PROCESO: 'Buscando diario…',
				MATCHED: 'Matcheado · descargando PDFs…',
				DESCARGANDO: 'Descargando PDFs…',
				ARCHIVANDO: 'Archivando en Drive…',
				ENVIANDO: 'Enviando…',
				CERRADO: 'Cerrado',
				ERROR: 'Error'
			}[estado] ?? estado
		);
	}

	function claseEstado(estado: string): string {
		if (estado === 'CERRADO') return 'ok';
		if (estado === 'ERROR') return 'error';
		if (ESTADOS_CORRIENDO.has(estado) || estado === 'ESPERA') return 'corriendo';
		return '';
	}

	function claseProceso(estado: string): string {
		if (estado === 'PDF en Drive' || estado === 'Número OK') return 'ok';
		if (
			estado === 'Comprobante duplicado' ||
			estado.includes('Error') ||
			estado.includes('no encontrado') ||
			estado.includes('no encontrada')
		) {
			return 'error';
		}
		if (estado === 'En cola') return '';
		return 'corriendo';
	}

	/** Etiqueta visible del estado de la fila (mockup: Match / Comprobante OK). */
	function etiquetaProceso(estado: string): string {
		if (estado === 'Número OK') return 'Match sugerido';
		if (estado === 'PDF en Drive') return 'Comprobante OK';
		return estado;
	}

	type CategoriaComprobante = 'OK' | 'MATCH' | 'REVISAR' | 'OTRO';

	function categoriaFactura(factura: FacturaLoteVista): CategoriaComprobante {
		if (factura.documentoId || factura.estadoProceso === 'PDF en Drive') return 'OK';
		if (
			factura.matchTipo === 'REVISAR' ||
			/no encontrad|error/i.test(factura.estadoProceso)
		) {
			return 'REVISAR';
		}
		if (factura.matchTipo) return 'MATCH';
		return 'OTRO';
	}

	function filtroDe(emisionId: number): FiltroComprobantes {
		return filtros[emisionId] ?? 'TODAS';
	}

	function filtrarFacturas(
		facturas: FacturaLoteVista[],
		filtro: FiltroComprobantes
	): FacturaLoteVista[] {
		if (filtro === 'TODAS') return facturas;
		return facturas.filter((factura) => categoriaFactura(factura) === filtro);
	}

	function conteosFiltro(facturas: FacturaLoteVista[]) {
		const conteos = { TODAS: facturas.length, REVISAR: 0, MATCH: 0, OK: 0 };
		for (const factura of facturas) {
			const categoria = categoriaFactura(factura);
			if (categoria !== 'OTRO') conteos[categoria] += 1;
		}
		return conteos;
	}

	function actividadDe(emisionId: number): boolean {
		return actividadVisible[emisionId] ?? true;
	}

	const OPCIONES_FILTRO: { clave: FiltroComprobantes; texto: string }[] = [
		{ clave: 'TODAS', texto: 'Todas' },
		{ clave: 'REVISAR', texto: 'Revisar' },
		{ clave: 'MATCH', texto: 'Match' },
		{ clave: 'OK', texto: 'OK' }
	];

	/** Paso visible: si el usuario no eligió, un lote cerrado abre en el envío. */
	function pasoDe(emisionId: number, estado: string): PasoCaptura {
		return pasos[emisionId] ?? (estado === 'CERRADO' ? 'envio' : 'proceso');
	}

	function irAPaso(emisionId: number, paso: PasoCaptura) {
		pasos[emisionId] = paso;
	}

	function fmtMonto(valor: number, moneda: string): string {
		return `${moneda === 'USD' ? 'USD ' : '$ '}${valor.toLocaleString('es-UY', {
			minimumFractionDigits: 2,
			maximumFractionDigits: 2
		})}`;
	}

	function consolaDe(fila: LoteCola): string {
		const detalle = detalles[fila.emisionId];
		const partes = [detalle?.actividad?.trim(), detalle?.lote.log?.trim()].filter(
			(parte): parte is string => Boolean(parte)
		);
		if (partes.length === 0) {
			return 'Sin actividad todavía. Al iniciar el proceso vas a ver acá el login en Zureo, el diario, el matcheo y los PDFs.';
		}
		return partes.join('\n');
	}

	interface LineaConsola {
		hora: string | null;
		texto: string;
		clase: string;
	}

	function claseLinea(texto: string): string {
		if (/✗|✕|error|fall[oó]|no encontrad/i.test(texto)) return 'error';
		if (/⚠|advert|revisar/i.test(texto)) return 'alerta';
		if (/✓|✔|\bOK\b|completad|confirmada|abierto|archivad/i.test(texto)) return 'ok';
		if (/→/.test(texto)) return 'accion';
		return '';
	}

	function lineasConsola(fila: LoteCola): LineaConsola[] {
		return consolaDe(fila)
			.split('\n')
			.map((linea) => {
				const coincidencia = linea.match(/^(\d{2}:\d{2}:\d{2})\s+(.*)$/);
				const texto = coincidencia ? coincidencia[2] : linea;
				return {
					hora: coincidencia ? coincidencia[1] : null,
					texto,
					clase: claseLinea(texto)
				};
			})
			.filter((linea) => linea.texto.trim().length > 0 || linea.hora !== null);
	}

	/** Sigue la consola con el foco del scroll, sin robarle el control al usuario. */
	function seguirConsola(nodo: HTMLPreElement, emisionId: number) {
		nodosConsola.set(emisionId, nodo);
		return {
			destroy() {
				nodosConsola.delete(emisionId);
			}
		};
	}

	$effect(() => {
		// Dependemos de la actividad: cada refresco del lote reevalúa el scroll.
		const firma = Object.values(detalles)
			.map(
				(detalle) =>
					`${detalle.lote.emisionId}:${detalle.actividad?.length ?? 0}:${detalle.lote.log?.length ?? 0}`
			)
			.join('|');
		void firma;
		for (const nodo of nodosConsola.values()) {
			const cercaDelFinal = nodo.scrollHeight - nodo.scrollTop - nodo.clientHeight < 80;
			if (cercaDelFinal) nodo.scrollTop = nodo.scrollHeight;
		}
	});

	/** Filas de la tabla: las del lote si existen; si no, las facturas en cola. */
	function facturasDe(fila: LoteCola): FacturaLoteVista[] {
		const detalle = detalles[fila.emisionId];
		if (detalle && detalle.facturas.length > 0) return detalle.facturas;
		return (facturasPorEmision[fila.emisionId] ?? []).map((factura) => ({
			...factura,
			filaId: null,
			matchTipo: null,
			estadoProceso: 'En cola',
			detalleEstado: null,
			documentoId: null,
			driveFileId: null
		}));
	}

	/** Contadores del lote con el detalle más fresco disponible. */
	function contadoresDe(fila: LoteCola) {
		const lote = detalles[fila.emisionId]?.lote;
		return {
			total: lote?.total ?? fila.total,
			ok: lote?.ok ?? fila.ok,
			matched: lote?.matched ?? fila.matched,
			revisar: lote?.revisar ?? fila.revisar
		};
	}

	function totalItems(facturas: FacturaLoteVista[]): number {
		return facturas.reduce((total, factura) => total + factura.items, 0);
	}

	function totalNeto(facturas: FacturaLoteVista[]): number {
		return facturas.reduce((total, factura) => total + factura.neto, 0);
	}

	function fmtFecha(valor: string | null | undefined): string {
		if (!valor) return '—';
		const [anio, mes, dia] = valor.slice(0, 10).split('-');
		return anio && mes && dia ? `${dia}/${mes}/${anio}` : valor;
	}

	function abrirModalFechas(fila: LoteCola, opciones: { reprocesar?: boolean } = {}) {
		const detalle = detalles[fila.emisionId];
		const conFecha = (facturasPorEmision[fila.emisionId] ?? []).find((factura) => factura.fecha);
		modoReproceso = opciones.reprocesar === true;
		borradorFechas = {
			desde: detalle?.lote.fechaDesde ?? fila.fechaDesde ?? conFecha?.fecha ?? '',
			hasta: detalle?.lote.fechaHasta ?? fila.fechaHasta ?? conFecha?.fecha ?? ''
		};
		errores = { ...errores, [fila.emisionId]: null };
		modalFechas = fila;
	}

	function cerrarModalFechas() {
		if (iniciando !== null) return;
		modalFechas = null;
		modoReproceso = false;
	}

	function validarFechasModal(emisionId: number): { desde: string; hasta: string } | null {
		const { desde, hasta } = borradorFechas;
		if (!desde || !hasta) {
			errores = {
				...errores,
				[emisionId]: 'Elegí la fecha desde y la fecha hasta del diario. Las dos son obligatorias.'
			};
			return null;
		}
		if (desde > hasta) {
			errores = {
				...errores,
				[emisionId]: 'La fecha desde no puede ser posterior a la fecha hasta.'
			};
			return null;
		}
		return { desde, hasta };
	}

	function confirmarInicio() {
		if (!modalFechas || iniciando !== null) return;
		const emisionId = modalFechas.emisionId;
		const rango = validarFechasModal(emisionId);
		if (!rango) return;
		if (modoReproceso) {
			void reprocesar(modalFechas, rango);
			return;
		}
		void iniciar(modalFechas, rango);
	}

	function limpiarVerificacionComprobante() {
		if (temporizadorVerificacion) {
			clearTimeout(temporizadorVerificacion);
			temporizadorVerificacion = null;
		}
		secuenciaVerificacion += 1;
		verificacionComprobante = { estado: 'inicial' };
	}

	function programarVerificacionComprobante() {
		if (!revisionManual) return;
		const { loteId, filaId } = revisionManual;
		const serie = borradorManual.serie.trim();
		const numero = borradorManual.numero.trim();
		if (temporizadorVerificacion) {
			clearTimeout(temporizadorVerificacion);
			temporizadorVerificacion = null;
		}
		const secuencia = ++secuenciaVerificacion;
		if (!serie || !numero) {
			verificacionComprobante = { estado: 'inicial' };
			return;
		}
		verificacionComprobante = { estado: 'verificando' };
		temporizadorVerificacion = setTimeout(async () => {
			temporizadorVerificacion = null;
			try {
				const resultado = await verificarComprobanteCaptura(loteId, filaId, serie, numero);
				if (secuencia !== secuenciaVerificacion) return;
				if (resultado.disponible) {
					verificacionComprobante = { estado: 'disponible' };
				} else if (resultado.conflicto) {
					verificacionComprobante = {
						estado: 'conflicto',
						mensaje: resultado.mensaje ?? 'El comprobante ya está asignado a otra factura',
						conflicto: resultado.conflicto
					};
				} else {
					verificacionComprobante = {
						estado: 'error',
						mensaje: 'La verificación no devolvió el detalle del conflicto'
					};
				}
			} catch (e) {
				if (secuencia !== secuenciaVerificacion) return;
				verificacionComprobante = {
					estado: 'error',
					mensaje: (e as Error).message || 'No se pudo verificar el comprobante'
				};
			}
		}, 300);
	}

	function actualizarBorradorManual(campo: 'serie' | 'numero', valor: string) {
		borradorManual = { ...borradorManual, [campo]: valor };
		errorManual = null;
		programarVerificacionComprobante();
	}

	function abrirRevision(loteId: number, factura: FacturaLoteVista) {
		if (factura.filaId === null) return;
		borradorManual = {
			serie: factura.serie ?? '',
			numero: factura.numero ?? ''
		};
		archivoManual = null;
		errorManual = null;
		limpiarVerificacionComprobante();
		revisionManual = { loteId, filaId: factura.filaId, factura };
		programarVerificacionComprobante();
	}

	function cerrarRevision() {
		if (guardandoManual) return;
		limpiarVerificacionComprobante();
		revisionManual = null;
		archivoManual = null;
		errorManual = null;
	}

	function elegirArchivo(evento: Event) {
		const entrada = evento.currentTarget as HTMLInputElement;
		archivoManual = entrada.files?.[0] ?? null;
	}

	async function guardarRevision() {
		if (!revisionManual || guardandoManual) return;
		if (verificacionComprobante.estado === 'conflicto') return;
		if (verificacionComprobante.estado === 'verificando') return;
		const serie = borradorManual.serie.trim();
		const numero = borradorManual.numero.trim();
		if (!serie || !numero) {
			errorManual = 'Ingresá la serie y el número del comprobante. Los dos son obligatorios.';
			return;
		}
		const { loteId, filaId } = revisionManual;
		const conPdf = archivoManual !== null;
		guardandoManual = true;
		errorManual = null;
		try {
			await resolverFilaManual(loteId, filaId, { serie, numero, archivo: archivoManual });
			limpiarVerificacionComprobante();
			revisionManual = null;
			archivoManual = null;
			aviso = `Revisión resuelta: ${serie.toUpperCase()}-${numero}${conPdf ? ' · PDF adjunto' : ''}.`;
			await refrescarDetalle(loteId);
			await cargar({ silencioso: true });
		} catch (e) {
			errorManual = (e as Error).message;
		} finally {
			guardandoManual = false;
		}
	}

	async function cargar(opciones: { silencioso?: boolean } = {}) {
		const silencioso = opciones.silencioso ?? false;
		// El refresco automático no puede superponerse ni pisar la carga manual.
		if (silencioso) {
			if (refrescandoCola || cargando) return;
			refrescandoCola = true;
		} else {
			cargando = true;
			error = null;
		}
		try {
			const datos = await listarColaCaptura();
			cola = datos.cola;
			contexto = datos.contexto;
			await Promise.all(
				cola.map(async (fila) => {
					if (
						!facturasPorEmision[fila.emisionId] ||
						cantidadesEmision[fila.emisionId] !== fila.emision.cantidad
					) {
						const facturas = await listarFacturasEmision(fila.emisionId);
						facturasPorEmision = { ...facturasPorEmision, [fila.emisionId]: facturas };
						cantidadesEmision = {
							...cantidadesEmision,
							[fila.emisionId]: fila.emision.cantidad
						};
					}
					if (fila.id !== null) await refrescarDetalle(fila.id);
				})
			);
			programarPolling();
			void cargarConteosDeFacturas();
		} catch (e) {
			// Un corte momentáneo del refresco automático no rompe la pantalla.
			if (!silencioso) error = (e as Error).message;
		} finally {
			if (silencioso) refrescandoCola = false;
			else cargando = false;
		}
	}

	/**
	 * La cola se actualiza sola para todos los usuarios: lote nuevo, avance o
	 * cierre de cualquier usuario, sin botón manual y sin recargar la página.
	 */
	function programarRefrescoCola() {
		if (timerCola) return;
		timerCola = setInterval(() => {
			if (document.visibilityState === 'hidden') return;
			void cargar({ silencioso: true });
			if (vista === 'lista') void cargarBandeja();
		}, 3000);
	}

	function alCambiarVisibilidad() {
		if (document.visibilityState === 'visible') {
			void cargar({ silencioso: true });
			if (vista === 'lista') void cargarBandeja();
		}
	}

	function detenerTodo() {
		detenerPolling();
		if (timerCola) clearInterval(timerCola);
		timerCola = null;
	}

	async function refrescarDetalle(loteId: number) {
		try {
			const detalle = await obtenerLoteCaptura(loteId);
			detalles = { ...detalles, [detalle.lote.emisionId]: detalle };
			contexto = detalle.contexto;
		} catch {
			// el lote puede no existir todavía; se reintenta en el próximo ciclo
		}
	}

	/** Cuenta documentos por factura; se refresca cuando cambia el PDF capturado. */
	async function cargarConteosDeFacturas() {
		const facturas = cola.flatMap((fila) => facturasDe(fila));
		const ids = [...new Set(facturas.map((factura) => factura.facturaId))];
		if (ids.length === 0) {
			conteosDocumentos = {};
			firmaConteos = '';
			return;
		}
		const firma = facturas
			.map((factura) => `${factura.facturaId}:${factura.documentoId ?? 0}`)
			.sort()
			.join(',');
		if (firma === firmaConteos) return;
		firmaConteos = firma;
		try {
			conteosDocumentos = await contarDocumentos({
				modulo: 'FACTURACION',
				entidadTipo: 'FACTURA',
				ids
			});
		} catch {
			// El contador no debe romper la cola de captura.
		}
	}

	async function refrescarConteo(id: number) {
		if (!id) return;
		try {
			const conteos = await contarDocumentos({
				modulo: 'FACTURACION',
				entidadTipo: 'FACTURA',
				ids: [id]
			});
			conteosDocumentos = {
				...conteosDocumentos,
				[id]: conteos[id] ?? { total: 0, envio: 0, manualesEnvio: 0 }
			};
		} catch {
			// idem
		}
	}

	function refrescarArchivosFactura() {
		if (archivosFactura) void refrescarConteo(archivosFactura.facturaId);
	}

	function programarPolling() {
		detenerPolling();
		const hayCorriendo = Object.values(detalles).some((d) =>
			ESTADOS_CORRIENDO.has(d.lote.estado)
		);
		if (!hayCorriendo) return;
		timer = setInterval(() => {
			void (async () => {
				for (const detalle of Object.values(detalles)) {
					if (ESTADOS_CORRIENDO.has(detalle.lote.estado)) {
						await refrescarDetalle(detalle.lote.id);
					}
				}
				programarPolling();
			})();
		}, 2500);
	}

	function detenerPolling() {
		if (timer) clearInterval(timer);
		timer = null;
	}

	async function reprocesar(fila: LoteCola, rango: { desde: string; hasta: string }) {
		if (iniciando !== null) return;
		if (faltanRequisitos) {
			errores = {
				...errores,
				[fila.emisionId]: 'Faltan requisitos: configurá Zureo y conectá un Drive activo antes de procesar.'
			};
			return;
		}
		iniciando = fila.emisionId;
		errores = { ...errores, [fila.emisionId]: null };
		error = null;
		aviso = null;
		try {
			const creado = await reprocesarCaptura(fila.emisionId, {
				fechaDesde: rango.desde,
				fechaHasta: rango.hasta
			});
			modalFechas = null;
			modoReproceso = false;
			aviso = `Emisión E-${fila.emisionId} reprocesada con el diario ${fmtFecha(rango.desde)} → ${fmtFecha(rango.hasta)}.`;
			await refrescarDetalle(creado.id);
			await cargar({ silencioso: true });
			await cargarBandeja();
		} catch (e) {
			errores = { ...errores, [fila.emisionId]: (e as Error).message };
		} finally {
			iniciando = null;
		}
	}

	async function iniciar(fila: LoteCola, rango: { desde: string; hasta: string }) {
		if (iniciando !== null) return;
		if (faltanRequisitos) {
			errores = {
				...errores,
				[fila.emisionId]: 'Faltan requisitos: configurá Zureo y conectá un Drive activo antes de iniciar.'
			};
			return;
		}
		iniciando = fila.emisionId;
		errores = { ...errores, [fila.emisionId]: null };
		error = null;
		aviso = null;
		try {
			let loteId = fila.id;
			if (loteId === null) {
				const creado = await crearLoteCaptura({
					emisionId: fila.emisionId,
					fechaDesde: rango.desde,
					fechaHasta: rango.hasta
				});
				loteId = creado.id;
			}
			await iniciarLoteCaptura(loteId);
			aviso = `Captura de E-${fila.emisionId} iniciada en segundo plano. La actividad aparece abajo.`;
			modalFechas = null;
			await refrescarDetalle(loteId);
			await cargar({ silencioso: true });
		} catch (e) {
			errores = { ...errores, [fila.emisionId]: (e as Error).message };
			if (fila.id !== null) await refrescarDetalle(fila.id);
		} finally {
			iniciando = null;
		}
	}

	async function intercambiar(emisionId: number, filaId: number) {
		const detalle = detalles[emisionId];
		if (!detalle) return;
		if (filaSeleccionada === null) {
			filaSeleccionada = filaId;
			aviso = 'Ahora elegí la otra fila del grupo para intercambiar la numeración.';
			return;
		}
		if (filaSeleccionada === filaId) {
			filaSeleccionada = null;
			aviso = null;
			return;
		}
		error = null;
		try {
			await intercambiarNumeracion(detalle.lote.id, filaSeleccionada, filaId);
			filaSeleccionada = null;
			aviso = 'Numeración intercambiada.';
			await refrescarDetalle(detalle.lote.id);
		} catch (e) {
			error = (e as Error).message;
		}
	}

	$effect(() => {
		// Si otro usuario arranca el lote mientras el modal está abierto,
		// se cierra solo: el proceso ya no espera fechas. En reproceso el lote
		// ya está en ERROR y el modal debe quedar abierto para elegir el rango.
		const actual = modalFechas;
		if (!actual || modoReproceso) return;
		const estado = detalles[actual.emisionId]?.lote.estado;
		if (estado && estado !== 'ESPERA') modalFechas = null;
	});

	onMount(() => {
		void cargar();
		void cargarBandeja();
		programarRefrescoCola();
		document.addEventListener('visibilitychange', alCambiarVisibilidad);
		window.addEventListener('focus', alCambiarVisibilidad);
		return () => {
			document.removeEventListener('visibilitychange', alCambiarVisibilidad);
			window.removeEventListener('focus', alCambiarVisibilidad);
			detenerTodo();
		};
	});

	onDestroy(detenerTodo);
	onDestroy(limpiarVerificacionComprobante);
</script>

<section class="pantalla">
	<header class="cabecera-pantalla">
		<div class="titulo-bloque">
			<p class="kicker">FASE 2 · POST-MULTIFACTURACIÓN</p>
			<h1>{vista === 'lista' ? 'Lotes de emisiones a procesar' : 'Captura de emisión'}</h1>
			{#if vista === 'lista'}
				<p class="descripcion">
					Seleccioná una emisión para validar comprobantes o completar el envío masivo por
					correo. También podés unir varios lotes pendientes en un solo lote.
				</p>
			{/if}
		</div>
		<div class="cabecera-derecha">
			{#if contexto}
				<div class="conexiones" aria-label="Conexiones configuradas">
					<div class="conexion" class:falta={faltaDrive}>
						<span class="conexion-icono">{@html iconos.exterior}</span>
						<div class="conexion-datos">
							<span class="conexion-etiqueta">Google Drive</span>
							<strong>{contexto.driveEmail ?? 'sin conexión'}</strong>
						</div>
						<span class="semaforo" class:apagado={faltaDrive} aria-hidden="true"></span>
					</div>
					<div class="conexion" class:falta={faltaZureo}>
						<span class="conexion-icono">{@html iconos.usuario}</span>
						<div class="conexion-datos">
							<span class="conexion-etiqueta">Zureo</span>
							<strong>{contexto.zureoUsuario ?? 'sin configurar'}</strong>
						</div>
						<span class="semaforo" class:apagado={faltaZureo} aria-hidden="true"></span>
					</div>
				</div>
				<div class="resumen-cola">
					<strong>{cola.length}</strong>
					<span>{cola.length === 1 ? 'emisión en cola' : 'emisiones en cola'}</span>
				</div>
			{/if}
			{#if vista === 'lista'}
				<div class="bandeja-herramientas">
					<div class="filtros-bandeja" role="group" aria-label="Filtrar lotes">
						{#each filtrosBandejaVisibles as filtro (filtro.clave)}
							<button
								type="button"
								class="filtro"
								class:activo={filtroBandeja === filtro.clave}
								onclick={() => (filtroBandeja = filtro.clave)}
							>
								{filtro.texto} <b>{conteosBandeja[filtro.clave]}</b>
							</button>
						{/each}
					</div>
					<label
						class="switch-ver-todos"
						title="Mostrar también los lotes cerrados de los últimos 3 meses"
					>
						<input
							type="checkbox"
							checked={verTodos}
							onchange={cambiarVerTodos}
						/>
						<span class="switch-pista" aria-hidden="true"></span>
						<span>Ver todos</span>
					</label>
				</div>
			{/if}
		</div>
	</header>

	{#if faltanRequisitos}
		<div class="aviso error requisitos">
			<span class="aviso-icono">{@html iconos.alerta}</span>
			<p>
				Para iniciar la captura falta
				{#if faltaZureo}
					<a href="/configuracion?seccion=facturacion">configurar los accesos de Zureo</a>
				{/if}
				{#if faltaZureo && faltaDrive} y {/if}
				{#if faltaDrive}
					<a href="/configuracion?seccion=documentos">conectar una cuenta de Drive</a>
				{/if}.
			</p>
		</div>
	{/if}

	{#if aviso}
		<div class="aviso ok">
			<span class="aviso-icono">{@html iconos.checkCirculo}</span>
			<p>{aviso}</p>
		</div>
	{/if}
	{#if error}
		<div class="aviso error">
			<span class="aviso-icono">{@html iconos.alerta}</span>
			<p>{error}</p>
		</div>
	{/if}

	{#if vista === 'lista'}
		<section class="bandeja">
			{#if errorBandeja}
				<div class="aviso error">
					<span class="aviso-icono">{@html iconos.alerta}</span>
					<p>{errorBandeja}</p>
				</div>
			{/if}

			{#if !cargandoBandeja && hayLotesUnibles}
				<div class="union-barra" class:activa={lotesSeleccionados.length > 0}>
					<p class="union-info">
						<span class="union-icono">{@html iconos.capas}</span>
						{#if lotesSeleccionados.length === 0}
							Podés unir en un solo lote los pendientes que todavía no iniciaron la captura de
							numeración y PDF.
						{:else}
							<strong>{lotesSeleccionados.length}</strong>
							{lotesSeleccionados.length === 1 ? 'lote seleccionado' : 'lotes seleccionados'}
							· <strong>{facturasSeleccionadas}</strong>
							{facturasSeleccionadas === 1 ? 'factura' : 'facturas'}
						{/if}
					</p>
					<div class="union-acciones">
						{#if lotesSeleccionados.length > 0}
							<button
								type="button"
								class="btn-secundario compacto"
								onclick={() => (lotesSeleccionados = [])}
								disabled={uniendo}
							>
								Limpiar
							</button>
						{/if}
						<button
							type="button"
							class="btn-primario btn-unir"
							onclick={unirSeleccionados}
							disabled={lotesSeleccionados.length < 2 || uniendo}
							title={lotesSeleccionados.length < 2
								? 'Elegí al menos dos lotes pendientes'
								: 'Unir los lotes seleccionados en uno solo'}
						>
							<span class="icono-boton">{@html uniendo ? iconos.reloj : iconos.capas}</span>
							{uniendo
								? 'Uniendo…'
								: lotesSeleccionados.length >= 2
									? `Unir ${lotesSeleccionados.length} lotes`
									: 'Unir lotes'}
						</button>
					</div>
				</div>
			{/if}

			{#if cargandoBandeja}
				<div class="estado-vacio">
					<span class="cargando-punto" aria-hidden="true"></span>
					<p>Cargando los lotes…</p>
				</div>
			{:else if bandejaFiltrada.length === 0}
				<div class="estado-vacio">
					<span class="estado-icono">{@html iconos.capas}</span>
					<h2>Sin lotes en este filtro</h2>
					<p>
						Cuando generes la planilla de multifacturación desde la Bandeja, la emisión aparece
						acá.
					</p>
				</div>
			{:else}
				<div class="bandeja-lista">
					{#each bandejaFiltrada as lote (lote.emisionId)}
						<article
							class="lote-fila"
							class:cerrado={lote.estado === 'CERRADO'}
							class:seleccionado={lotesSeleccionados.includes(lote.emisionId)}
						>
							<label
								class="lote-check"
								class:no-unible={!lote.unible}
								title={lote.unible
									? 'Seleccionar para unir en un solo lote'
									: 'La captura de este lote ya comenzó; no se puede unir'}
							>
								<input
									type="checkbox"
									checked={lote.unible && lotesSeleccionados.includes(lote.emisionId)}
									disabled={!lote.unible || uniendo}
									onchange={() => alternarSeleccion(lote.emisionId)}
									aria-label={`Seleccionar lote E-${lote.emisionId} para unir`}
								/>
							</label>
							<span class="lote-icono {claseBandeja(lote.estado)}">
								{@html iconoBandeja(lote.estado)}
							</span>
							<div class="lote-datos">
								<div class="lote-titulo">
									<h3>Lote E-{lote.emisionId}</h3>
									<span class="lote-via">· {lote.via}</span>
								</div>
								<p class="lote-meta">
									{lote.cantidad}
									{lote.cantidad === 1 ? 'factura' : 'facturas'} en este lote
									{#if lote.errores > 0}
										<span class="lote-errores">· {lote.errores} a resolver</span>
									{/if}
									<span class="lote-fecha">· {fmtFecha(lote.creadoEn)}</span>
								</p>
							</div>
							<span class="insignia {claseBandeja(lote.estado)}">
								{etiquetaBandeja(lote)}
							</span>
							<button
								type="button"
								class="btn-primario btn-lote"
								onclick={() => abrirLote(lote)}
							>
								{#if lote.estado === 'CERRADO'}
									{@html iconos.ojo}
								{:else if lote.estado === 'PENDIENTE'}
									{@html iconos.rayo}
								{:else}
									{@html iconos.enviar}
								{/if}
								{textoBotonBandeja(lote.estado)}
							</button>
						</article>
					{/each}
				</div>
			{/if}
		</section>
	{:else}
		<div class="detalle-cab">
			<button type="button" class="btn-volver" onclick={volverALista}>← Volver a la lista</button>
			{#if soloLectura}<span class="chip-solo-lectura">Solo lectura · lote cerrado</span>{/if}
		</div>
		{#if cargando}
			<div class="estado-vacio">
				<span class="cargando-punto" aria-hidden="true"></span>
				<p>Cargando la cola de captura…</p>
			</div>
		{:else if !loteSeleccionado}
			<div class="estado-vacio">
				<span class="estado-icono">{@html iconos.capas}</span>
				<h2>No se encontró el lote</h2>
				<p>Volvé a la lista y elegí la emisión de nuevo.</p>
			</div>
		{:else}
			{#each [loteSeleccionado] as fila (fila.emisionId)}
			{@const detalle = detalles[fila.emisionId]}
			{@const facturas = facturasDe(fila)}
			{@const faltantes = facturas.filter((factura) => !factura.numero || !factura.documentoId).length}
			{@const errorDrive =
				/drive|google/i.test(detalle?.lote.error ?? '') ||
				facturas.some((factura) => /drive|google/i.test(factura.detalleEstado ?? ''))}
			{@const estado = detalle?.lote.estado ?? fila.estado}
			{@const procesoListo = estado === 'CERRADO' && faltantes === 0}
			{@const paso = pasoDe(fila.emisionId, estado)}
			{@const contadores = contadoresDe(fila)}
			{@const lineas = lineasConsola(fila)}
			{@const corriendo = ESTADOS_CORRIENDO.has(estado)}
			{@const conActividad = Boolean(detalle?.actividad?.trim() || detalle?.lote.log?.trim())}
			<article class="emision">
				<header class="emision-cab">
					<div class="emision-cab-fila">
						<div class="emision-identidad">
							<span class="emision-icono">{@html iconos.capas}</span>
							<div class="emision-datos">
								<div class="titulo-linea">
									<h2>Emisión E-{fila.emisionId}</h2>
									<span class="insignia {claseEstado(faltantes > 0 ? 'ERROR' : estado)}">
							{faltantes > 0 ? 'A resolver' : etiquetaEstado(estado)}
						</span>
								</div>
								<p class="emision-meta">
									{fila.emision.cantidad} facturas · vía {fila.emision.via}
								</p>
							</div>
						</div>
						<div class="contadores" aria-label="Resumen de la captura">
							<span class="contador ok"><b>{contadores.ok}</b> OK</span>
							<span class="contador match"><b>{contadores.matched}</b> match</span>
							<span class="contador revisar" class:con-pendientes={contadores.revisar > 0}>
								<b>{contadores.revisar}</b> revisar
							</span>
						</div>
					</div>
				</header>

				<nav class="pasos" aria-label={`Pasos de la emisión E-${fila.emisionId}`}>
					<div class="pasos-segmentado" role="tablist" aria-label="Etapas de la emisión">
						<button
							type="button"
							role="tab"
							aria-selected={paso === 'proceso'}
							class="paso-segmento"
							class:activo={paso === 'proceso'}
							disabled={paso === 'envio'}
							title={paso === 'envio'
								? 'El proceso de comprobantes ya fue resuelto'
								: 'Proceso de comprobantes'}
							onclick={() => irAPaso(fila.emisionId, 'proceso')}
						>
							1. Proceso de comprobantes
						</button>
						<button
							type="button"
							role="tab"
							aria-selected={paso === 'envio'}
							class="paso-segmento"
							class:activo={paso === 'envio'}
							disabled={!procesoListo}
							title={!procesoListo
								? 'Primero resolvé el proceso de comprobantes'
								: 'Envío por mail'}
							onclick={() => irAPaso(fila.emisionId, 'envio')}
						>
							2. Envío por mail
						</button>
					</div>

					{#if paso === 'proceso'}
						{@const conteosF = conteosFiltro(facturas)}
						{@const filtroActual = filtroDe(fila.emisionId)}
						<div class="filtros" role="group" aria-label="Filtrar comprobantes">
							{#each OPCIONES_FILTRO as opcion (opcion.clave)}
								<button
									type="button"
									class="filtro"
									class:activo={filtroActual === opcion.clave}
									onclick={() => (filtros[fila.emisionId] = opcion.clave)}
								>
									{opcion.texto} <b>{conteosF[opcion.clave]}</b>
								</button>
							{/each}
						</div>
					{/if}
				</nav>

				{#if paso === 'proceso'}
					{@const filtroActual = filtroDe(fila.emisionId)}
					{@const visibles = filtrarFacturas(facturas, filtroActual)}
					{#if contadores.total > 0}
						{@const porcentaje = Math.min(
							100,
							Math.round((contadores.ok / contadores.total) * 100)
						)}
						<div class="barra-pantalla">
							<div class="barra-pantalla-cab">
								<span class="barra-pantalla-titulo">Avance de proceso de comprobantes</span>
								<span class="barra-pantalla-texto">
									{contadores.ok}/{contadores.total} PDFs · {porcentaje}%
								</span>
							</div>
							<div
								class="barra-pantalla-track"
								role="progressbar"
								aria-label="Avance del proceso de comprobantes"
								aria-valuemin="0"
								aria-valuemax={contadores.total}
								aria-valuenow={contadores.ok}
							>
								<span class:completo={porcentaje >= 100} style={`width: ${porcentaje}%`}></span>
							</div>
						</div>
					{/if}
					<div class="tabla-panel">
						<div class="tabla-scroll">
						<div class="tabla-facturas" role="table" aria-label={`Facturas de la emisión E-${fila.emisionId}`}>
							<div class="tabla-cabecera" role="row">
								<span role="columnheader">Cliente</span>
								<span role="columnheader">Servicio</span>
								<span class="num" role="columnheader">Ítems</span>
								<span class="num" role="columnheader">Neto</span>
								<span role="columnheader">Serie</span>
								<span role="columnheader">Número</span>
								<span role="columnheader">Moneda</span>
								<span role="columnheader">Estado</span>
								<span role="columnheader" aria-hidden="true"></span>
							</div>
							{#each visibles as factura, indice (factura.facturaId)}
								{@const conteo = conteosDocumentos[factura.facturaId]}
								<div
									class="fila"
									class:par={indice % 2 === 1}
									class:duplicada={factura.estadoProceso === 'Comprobante duplicado'}
									role="row"
								>
									<span class="celda cliente" role="cell" title={factura.contacto}>
										{factura.contacto}
									</span>
									<span class="celda servicio" role="cell">
										<span class="servicio-tipo">{factura.tipoComprobante ?? '—'}</span>
									</span>
									<span class="celda num" role="cell">{factura.items}</span>
									<span class="celda num neto" role="cell">{fmtMonto(factura.neto, factura.moneda)}</span>
									<span class="celda mono serie-celda" role="cell">{factura.serie ?? '—'}</span>
									<span class="celda mono numero-celda" role="cell">{factura.numero ?? '—'}</span>
									<span class="celda moneda-celda" role="cell">{factura.moneda}</span>
									<span class="celda estado-celda" role="cell">
										<span class="insignia {claseProceso(factura.estadoProceso)}">
											{etiquetaProceso(factura.estadoProceso)}
										</span>
										{#if factura.detalleEstado}
											<small class="detalle-estado" title={factura.detalleEstado}>{factura.detalleEstado}</small>
										{/if}
									</span>
									<span class="celda acciones-agrupadas" role="cell">
										<IndicadorEnvio envioFactura={factura.envioFactura} />
										<span class="archivos-fila">
											{#if soloLectura}
												<span class="archivos-solo">
													{@html iconos.clip}
													<b>{conteo?.total ?? 0}</b>
												</span>
											{:else}
												<button
													type="button"
													class="btn-archivos"
													class:pendiente={factura.llevaAdjuntos && (conteo?.manualesEnvio ?? 0) === 0}
													title={`Archivos de la factura: ${conteo?.total ?? 0} cargado(s). ${factura.llevaAdjuntos && (conteo?.manualesEnvio ?? 0) === 0 ? 'Falta un archivo manual marcado para enviar.' : 'Abrir para cargar, ver o marcar archivos.'}`}
													onclick={() => (archivosFactura = factura)}
												>
													{@html iconos.clip}
													<b>{conteo?.total ?? 0}</b>
													{#if factura.llevaAdjuntos && (conteo?.manualesEnvio ?? 0) === 0}
														<span class="alerta-adjunto">!</span>
													{/if}
												</button>
											{/if}
										</span>
										<span class="accion-fila">
											{#if !soloLectura && factura.filaId !== null && factura.matchTipo === 'REVISAR'}
												<button
													type="button"
													class="btn-accion"
													title="Ingresar serie, número y adjuntar el PDF"
													onclick={() => detalle && abrirRevision(detalle.lote.id, factura)}
												>
													{@html iconos.lapiz}<span>Resolver</span>
												</button>
											{:else if !soloLectura && factura.filaId !== null && factura.matchTipo === 'ORDEN'}
												<button
													type="button"
													class="btn-accion"
													class:activa={filaSeleccionada === factura.filaId}
													onclick={() => intercambiar(fila.emisionId, factura.filaId as number)}
												>
													{#if filaSeleccionada === factura.filaId}
														Elegí la otra…
													{:else}
														{@html iconos.orden}<span>Intercambiar</span>
													{/if}
												</button>
											{:else if factura.documentoId}
												<a
													class="btn-accion ver"
													href={`/api/documentos/${factura.documentoId}/archivo`}
													target="_blank"
													rel="noopener noreferrer"
												>
													{@html iconos.ojo}<span>Ver PDF</span>
												</a>
											{:else}
												<span class="sin-pdf">—</span>
											{/if}
										</span>
									</span>
								</div>
							{:else}
								<div class="fila-vacia">
									{filtroActual === 'TODAS'
										? 'Sin facturas cargadas para esta emisión.'
										: 'No hay comprobantes en este filtro.'}
								</div>
							{/each}
						</div>
					</div>

					<div class="emision-pie">
						<p class="totales">
							<span><b>{facturas.length}</b> facturas</span>
							<span class="separador">·</span>
							<span><b>{totalItems(facturas)}</b> ítems</span>
							<span class="separador">·</span>
							<span>neto <b>{fmtMonto(totalNeto(facturas), facturas[0]?.moneda ?? '$')}</b></span>
						</p>
						<div class="acciones-pie">
							{#if detalle && detalle.lote.estado !== 'ESPERA'}
								<p class="rango-usado">
									<span>Diario</span>
									<b>{fmtFecha(detalle.lote.fechaDesde)}</b>
									<span>→</span>
									<b>{fmtFecha(detalle.lote.fechaHasta ?? detalle.lote.fechaDesde)}</b>
								</p>
							{:else}
								<button
									type="button"
									class="btn-primario btn-iniciar"
									aria-haspopup="dialog"
									onclick={() => abrirModalFechas(fila)}
									disabled={iniciando === fila.emisionId || faltanRequisitos}
									title={faltanRequisitos ? 'Configurá Zureo y conectá Drive para iniciar' : 'Procesar el lote'}
								>
									<span class="icono-boton">
										{@html iniciando === fila.emisionId ? iconos.reloj : iconos.rayo}
									</span>
									{iniciando === fila.emisionId ? 'Iniciando…' : 'Procesar lote'}
								</button>
							{/if}
							{#if !soloLectura && procesoListo}
								<button
									type="button"
									class="btn-primario"
									onclick={() => irAPaso(fila.emisionId, 'envio')}
								>
									<span class="icono-boton">{@html iconos.enviar}</span>
									Continuar al envío
								</button>
							{:else if !soloLectura && faltantes > 0}
								<button
									type="button"
									class="btn-primario btn-iniciar"
									aria-haspopup="dialog"
									onclick={() => abrirModalFechas(fila, { reprocesar: true })}
									disabled={iniciando === fila.emisionId || corriendo || faltanRequisitos}
									title={faltanRequisitos
										? 'Configurá Zureo y conectá Drive para procesar'
										: 'Reprocesar la emisión con un rango de fechas'}
								>
									<span class="icono-boton">
										{@html iniciando === fila.emisionId ? iconos.reloj : iconos.rayo}
									</span>
									{iniciando === fila.emisionId ? 'Procesando…' : 'Procesar'}
								</button>
							{/if}
						</div>
					</div>
					</div>

					{#if detalle?.lote.error || faltantes > 0}
						<div class="aviso error">
							<span class="aviso-icono">{@html iconos.alerta}</span>
							<div class="aviso-error-cuerpo">
								<p>
									{detalle?.lote.error ??
										`Faltan ${faltantes} comprobante(s) sin PDF. Resolvelos antes de pasar al envío.`}
								</p>
								<div class="aviso-acciones">
									{#if errorDrive}
										<a class="btn-secundario compacto" href="/configuracion?seccion=documentos">
											{@html iconos.config}<span>Reconectar Drive</span>
										</a>
									{/if}
									{#if !soloLectura && (estado === 'ERROR' || faltantes > 0)}
										<button type="button" class="btn-secundario compacto" onclick={reintentarError}>
											{@html iconos.recargar}<span>
												{faltantes > 0
													? `Reintentar pendientes (${faltantes})`
													: 'Reintentar captura'}
											</span>
										</button>
									{/if}
								</div>
							</div>
						</div>
					{/if}

					<div class="actividad">
						<header class="actividad-cab">
							<span class="actividad-titulo">
								<span class="punto-vivo" class:latir={corriendo} aria-hidden="true"></span>
								Actividad
								{#if conActividad}
									<span class="actividad-meta">· {lineas.length} líneas</span>
								{/if}
								{#if corriendo}<span class="en-vivo">en vivo</span>{/if}
							</span>
							{#if conActividad}
								<button
									type="button"
									class="btn-actividad"
									onclick={() => (actividadVisible[fila.emisionId] = !actividadDe(fila.emisionId))}
								>
									{actividadDe(fila.emisionId) ? 'Ocultar ⌃' : 'Mostrar ⌄'}
								</button>
							{/if}
						</header>
						{#if conActividad && actividadDe(fila.emisionId)}
							<pre class="consola" use:seguirConsola={fila.emisionId}>{#each lineas as linea}<span class="linea {linea.clase}">{#if linea.hora}<span class="hora">{linea.hora}</span> {/if}{linea.texto}</span>{/each}</pre>
						{:else if !conActividad}
							<div class="actividad-vacia">
								<span class="actividad-vacia-icono">{@html iconos.reloj}</span>
								<p>
									Sin actividad todavía. Al iniciar el proceso vas a ver acá el login en
									Zureo, el diario, el matcheo y los PDFs.
								</p>
							</div>
						{/if}
					</div>
				{:else if detalle}
					<EnvioComprobantes
						loteCapturaId={detalle.lote.id}
						emisionId={fila.emisionId}
						soloLectura={soloLectura}
					/>
				{/if}
			</article>
		{/each}
		{/if}
	{/if}

	{#if modalFechas}
		{@const emisionId = modalFechas.emisionId}
		{@const fechasFijadas =
			!modoReproceso && modalFechas.id !== null && Boolean(borradorFechas.desde && borradorFechas.hasta)}
		<div
			class="fondo-modal"
			role="presentation"
			tabindex="-1"
			use:cerrarAlClicFondo={cerrarModalFechas}
			onkeydown={(evento) => {
				if (evento.key === 'Escape') cerrarModalFechas();
			}}
		>
			<div
				class="modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby="titulo-modal-fechas"
				tabindex="-1"
				onclick={(evento) => evento.stopPropagation()}
				onkeydown={(evento) => evento.stopPropagation()}
			>
				<header class="modal-cab">
					<div>
						<p class="kicker">FECHAS DEL DIARIO</p>
						<h2 id="titulo-modal-fechas">Procesar emisión E-{emisionId}</h2>
						<p class="modal-sub">{modalFechas.emision.cantidad} facturas · vía {modalFechas.emision.via}</p>
					</div>
					<button
						type="button"
						class="btn-cerrar"
						aria-label="Cerrar"
						onclick={cerrarModalFechas}
						disabled={iniciando !== null}
					>
						×
					</button>
				</header>

				<div class="modal-cuerpo">
					<p class="modal-descripcion">
						Elegí el rango que Zureo va a leer del diario de ventas.
						<b>Las dos fechas son obligatorias.</b>
					</p>

					<div class="campos-fecha">
						<label class="campo-fecha">
							<span>Desde <b class="obligatorio" aria-hidden="true">*</b></span>
							<input
								type="date"
								bind:value={borradorFechas.desde}
								required
								disabled={iniciando !== null || fechasFijadas}
							/>
						</label>
						<label class="campo-fecha">
							<span>Hasta <b class="obligatorio" aria-hidden="true">*</b></span>
							<input
								type="date"
								bind:value={borradorFechas.hasta}
								required
								disabled={iniciando !== null || fechasFijadas}
							/>
						</label>
					</div>

					{#if fechasFijadas}
						<p class="modal-nota">
							Este lote ya fue creado; las fechas quedaron fijadas en ese momento.
						</p>
					{:else if modoReproceso}
						<p class="modal-nota">
							Se reinicia la captura con el nuevo rango y se reemplazan los resultados del
							diario anterior.
						</p>
					{/if}

					{#if errores[emisionId]}
						<div class="aviso error" role="alert">
							<span class="aviso-icono">{@html iconos.alerta}</span>
							<p>{errores[emisionId]}</p>
						</div>
					{/if}
				</div>

				<footer class="modal-pie">
					<button
						type="button"
						class="btn-secundario"
						onclick={cerrarModalFechas}
						disabled={iniciando !== null}
					>
						Cancelar
					</button>
					<button
						type="button"
						class="btn-primario"
						onclick={confirmarInicio}
						disabled={iniciando !== null || !borradorFechas.desde || !borradorFechas.hasta}
					>
						<span class="icono-boton">
							{@html iniciando === emisionId ? iconos.reloj : iconos.rayo}
						</span>
						{iniciando === emisionId
							? modoReproceso
								? 'Procesando…'
								: 'Iniciando…'
							: modoReproceso
								? 'Procesar'
								: 'Comenzar'}
					</button>
				</footer>
			</div>
		</div>
	{/if}

	{#if revisionManual}
		{@const factura = revisionManual.factura}
		<div
			class="fondo-modal"
			role="presentation"
			tabindex="-1"
			use:cerrarAlClicFondo={cerrarRevision}
			onkeydown={(evento) => {
				if (evento.key === 'Escape') cerrarRevision();
			}}
		>
			<div
				class="modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby="titulo-modal-revision"
				tabindex="-1"
				onclick={(evento) => evento.stopPropagation()}
				onkeydown={(evento) => evento.stopPropagation()}
			>
				<header class="modal-cab">
					<div>
						<p class="kicker">MATCHEO MANUAL</p>
						<h2 id="titulo-modal-revision">Resolver revisión</h2>
						<p class="modal-sub">
							{factura.contacto} · {fmtMonto(factura.neto, factura.moneda)}
						</p>
					</div>
					<button
						type="button"
						class="btn-cerrar"
						aria-label="Cerrar"
						onclick={cerrarRevision}
						disabled={guardandoManual}
					>
						×
					</button>
				</header>

				<div class="modal-cuerpo">
					{#if factura.detalleEstado}
						<p class="modal-motivo">
							<span>{@html iconos.alerta}</span>
							{factura.detalleEstado}
						</p>
					{/if}

					<p class="modal-descripcion">
						Buscá el comprobante en Zureo o en el diario y cargá la serie y el número.
						Si tenés el PDF, adjuntalo y queda archivado en Drive.
					</p>

					<div class="campos-fecha">
						<label class="campo-fecha">
							<span>Serie <b class="obligatorio" aria-hidden="true">*</b></span>
							<input
								type="text"
								maxlength="20"
								placeholder="A"
								value={borradorManual.serie}
								oninput={(evento) => actualizarBorradorManual('serie', evento.currentTarget.value)}
								disabled={guardandoManual}
							/>
						</label>
						<label class="campo-fecha">
							<span>Número <b class="obligatorio" aria-hidden="true">*</b></span>
							<input
								type="text"
								maxlength="40"
								placeholder="41080"
								value={borradorManual.numero}
								oninput={(evento) => actualizarBorradorManual('numero', evento.currentTarget.value)}
								disabled={guardandoManual}
							/>
						</label>
					</div>

					{#if verificacionComprobante.estado === 'verificando'}
						<p class="verificacion-comprobante verificando" role="status">
							Verificando disponibilidad del comprobante…
						</p>
					{:else if verificacionComprobante.estado === 'disponible'}
						<p class="verificacion-comprobante disponible" role="status">
							Comprobante disponible.
						</p>
					{:else if verificacionComprobante.estado === 'conflicto'}
						<div class="aviso error verificacion-conflicto" role="alert">
							<span class="aviso-icono">{@html iconos.alerta}</span>
							<p>{verificacionComprobante.mensaje}</p>
						</div>
					{:else if verificacionComprobante.estado === 'error'}
						<p class="verificacion-comprobante error-verificacion" role="status">
							No se pudo verificar ahora: {verificacionComprobante.mensaje}. Se validará al guardar.
						</p>
					{/if}

					<label class="campo-archivo">
						<span>PDF del comprobante <small>(opcional)</small></span>
						<input
							type="file"
							accept="application/pdf,.pdf"
							onchange={elegirArchivo}
							disabled={guardandoManual}
						/>
					</label>

					{#if errorManual}
						<div class="aviso error" role="alert">
							<span class="aviso-icono">{@html iconos.alerta}</span>
							<p>{errorManual}</p>
						</div>
					{/if}
				</div>

				<footer class="modal-pie">
					<button
						type="button"
						class="btn-secundario"
						onclick={cerrarRevision}
						disabled={guardandoManual}
					>
						Cancelar
					</button>
					<button
						type="button"
						class="btn-primario"
						onclick={guardarRevision}
						disabled={guardandoManual ||
							!borradorManual.serie.trim() ||
							!borradorManual.numero.trim() ||
							verificacionComprobante.estado === 'conflicto' ||
							verificacionComprobante.estado === 'verificando'}
					>
						<span class="icono-boton">{@html iconos.tilda}</span>
						{guardandoManual ? 'Guardando…' : 'Guardar revisión'}
					</button>
				</footer>
			</div>
		</div>
	{/if}
</section>

{#if archivosFactura}
	<ModalDocumentosFactura
		facturaId={archivosFactura.facturaId}
		contacto={archivosFactura.contacto}
		referencia={archivosFactura.serie && archivosFactura.numero
			? `${archivosFactura.serie}-${archivosFactura.numero}`
			: null}
		obligatorio={archivosFactura.llevaAdjuntos}
		onCerrar={() => (archivosFactura = null)}
		onCambio={refrescarArchivosFactura}
	/>
{/if}

<style>
	.pantalla {
		display: grid;
		gap: 1.25rem;
		min-width: 0;
		color: var(--texto);
	}

	/* Cabecera de la pantalla */
	.cabecera-pantalla {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 1.5rem;
	}
	.titulo-bloque {
		min-width: 0;
	}
	.kicker {
		margin: 0;
		color: var(--texto-suave);
		font-size: 0.62rem;
		font-weight: 850;
		letter-spacing: 0.13em;
	}
	h1 {
		margin: 0.3rem 0 0.5rem;
		font-size: 1.55rem;
		letter-spacing: -0.01em;
	}
	h2 {
		margin: 0;
		font-size: 1rem;
	}
	.descripcion {
		margin: 0;
		max-width: 68ch;
		color: var(--texto-suave);
		font-size: 0.82rem;
		line-height: 1.55;
	}

	/* Configuración y cola: chips compactos alineados a la derecha. */
	.cabecera-derecha {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.55rem;
		min-width: 0;
	}
	.conexiones {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
		justify-content: flex-end;
		min-width: 0;
	}
	.conexion {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		min-width: 0;
		padding: 0.42rem 0.7rem;
		border: 1px solid var(--borde);
		border-radius: 0.85rem;
		background: var(--superficie-panel);
		box-shadow: 0 8px 20px rgba(0, 0, 0, 0.14);
	}
	.conexion-icono {
		display: grid;
		place-items: center;
		width: 1.75rem;
		height: 1.75rem;
		border-radius: 0.55rem;
		background: var(--primario-tenue);
		color: var(--primario-texto);
		font-size: 0.85rem;
		flex: 0 0 auto;
	}
	.conexion-datos {
		display: grid;
		gap: 0;
		min-width: 0;
	}
	.conexion-etiqueta {
		color: var(--texto-suave);
		font-size: 0.52rem;
		font-weight: 850;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	.conexion-datos strong {
		font-size: 0.69rem;
		font-weight: 700;
		max-width: 15rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.conexion.falta .conexion-icono {
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
	}
	.conexion.falta .conexion-datos strong {
		color: var(--peligro-texto);
	}
	.semaforo {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: var(--exito);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--exito) 22%, transparent);
		flex: 0 0 auto;
	}
	.semaforo.apagado {
		background: var(--peligro);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--peligro) 22%, transparent);
	}
	.resumen-cola {
		display: flex;
		align-items: baseline;
		gap: 0.4rem;
		color: var(--texto-suave);
		font-size: 0.68rem;
	}
	.resumen-cola strong {
		color: var(--texto);
		font-size: 1rem;
		font-weight: 800;
		font-variant-numeric: tabular-nums;
	}

	/* Botones base */
	.btn-primario,
	.btn-secundario {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		font: inherit;
		font-weight: 700;
		border: none;
		border-radius: 0.7rem;
		padding: 0.62rem 1rem;
		font-size: 0.72rem;
		cursor: pointer;
		white-space: nowrap;
	}
	.btn-primario {
		background: var(--primario);
		color: var(--texto-inverso);
		box-shadow: 0 8px 16px rgba(80, 72, 245, 0.25);
	}
	.btn-primario:not(:disabled):hover {
		filter: brightness(1.06);
	}
	.btn-primario:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.btn-secundario {
		background: var(--superficie-alta);
		border: 1px solid var(--borde);
		color: var(--texto-suave);
	}
	.btn-secundario:hover {
		border-color: var(--borde-fuerte);
		color: var(--texto);
	}
	.btn-secundario.activa {
		border-color: var(--primario);
		color: var(--primario-texto);
		background: var(--primario-tenue);
	}
	.btn-secundario.compacto {
		padding: 0.35rem 0.6rem;
		font-size: 0.66rem;
		border-radius: 0.55rem;
	}
	.btn-secundario.compacto :global(svg) {
		font-size: 0.85rem;
	}
	.btn-secundario.compacto.resolver {
		border-color: var(--primario-borde);
		background: var(--primario-tenue);
		color: var(--primario-texto);
	}
	.icono-boton {
		display: grid;
		place-items: center;
		font-size: 0.95rem;
	}
	.icono-boton.girando {
		animation: girar 1s linear infinite;
	}

	/* Avisos */
	.aviso {
		display: flex;
		align-items: flex-start;
		gap: 0.6rem;
		padding: 0.7rem 0.9rem;
		border-radius: 0.75rem;
		font-size: 0.78rem;
		line-height: 1.45;
	}
	.aviso p {
		margin: 0;
	}
	.aviso-icono {
		flex: 0 0 auto;
		display: grid;
		place-items: center;
		font-size: 1rem;
		margin-top: 0.05rem;
	}
	.aviso.ok {
		border: 1px solid var(--exito-borde);
		background: var(--exito-tenue);
		color: var(--exito-texto);
	}
	.aviso.error {
		border: 1px solid var(--peligro-borde);
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
	}
	.aviso a {
		color: inherit;
		font-weight: 700;
	}

	/* Estados vacíos y de carga */
	.estado-vacio {
		display: grid;
		place-items: center;
		gap: 0.5rem;
		min-height: 18rem;
		padding: 2.5rem 1.5rem;
		border: 1px solid var(--borde);
		border-radius: 1rem;
		background: var(--superficie-panel);
		text-align: center;
	}
	.estado-vacio h2 {
		margin: 0.2rem 0 0;
		font-size: 1.2rem;
	}
	.estado-vacio p {
		margin: 0;
		max-width: 46ch;
		color: var(--texto-suave);
		font-size: 0.82rem;
		line-height: 1.5;
	}
	.estado-icono {
		display: grid;
		place-items: center;
		width: 3.2rem;
		height: 3.2rem;
		border-radius: 50%;
		background: var(--primario-tenue);
		color: var(--primario-texto);
		font-size: 1.5rem;
	}
	.cargando-punto {
		width: 0.6rem;
		height: 0.6rem;
		border-radius: 50%;
		background: var(--primario);
		animation: latir 1.2s ease-in-out infinite;
	}

	/* Tarjeta de emisión */
	.emision {
		border: 1px solid var(--borde);
		border-radius: 1rem;
		background: var(--superficie-panel);
		box-shadow: 0 12px 30px rgba(49, 64, 129, 0.08);
		overflow: hidden;
	}
	.emision-cab {
		display: grid;
		gap: 0.75rem;
		padding: 1rem 1.15rem;
		border-bottom: 1px solid var(--borde-suave);
		background: linear-gradient(120deg, color-mix(in srgb, var(--primario) 9%, transparent), transparent 62%);
	}
	.emision-cab-fila {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.emision-identidad {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-width: 0;
	}
	.emision-icono {
		display: grid;
		place-items: center;
		width: 2.6rem;
		height: 2.6rem;
		border-radius: 0.75rem;
		border: 1px solid var(--primario-borde);
		background: var(--primario-tenue);
		color: var(--primario-texto);
		font-size: 1.2rem;
		flex: 0 0 auto;
	}
	.emision-datos {
		display: grid;
		gap: 0.2rem;
		min-width: 0;
	}
	.titulo-linea {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		flex-wrap: wrap;
	}
	.emision-meta {
		margin: 0;
		color: var(--texto-suave);
		font-size: 0.72rem;
	}

	/* Contadores segmentados */
	.contadores {
		display: flex;
		gap: 0.4rem;
		flex-wrap: wrap;
	}
	.contador {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.32rem 0.65rem;
		border: 1px solid var(--borde);
		border-radius: 0.6rem;
		background: var(--superficie-alta);
		color: var(--texto-suave);
		font-size: 0.64rem;
		font-weight: 700;
		letter-spacing: 0.02em;
		white-space: nowrap;
	}
	.contador::before {
		content: '';
		width: 0.4rem;
		height: 0.4rem;
		border-radius: 50%;
		background: currentColor;
		opacity: 0.85;
	}
	.contador b {
		color: var(--texto);
		font-size: 0.82rem;
		font-weight: 800;
		font-variant-numeric: tabular-nums;
	}
	.contador.ok {
		border-color: var(--exito-borde);
		background: var(--exito-tenue);
		color: var(--exito-texto);
	}
	.contador.match {
		border-color: var(--info-borde);
		background: var(--info-tenue);
		color: var(--info-texto);
	}
	.contador.revisar.con-pendientes {
		border-color: var(--alerta-borde);
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
	}

	/* Navegación segmentada de la emisión: proceso → envío por mail. */
	.pasos {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.8rem;
		flex-wrap: wrap;
		padding: 0;
		margin-bottom: 0.75rem;
		border: 0;
		border-radius: 0;
		background: transparent;
	}
	.pasos-segmentado {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		padding: 0.22rem;
		border: 1px solid #263a61;
		border-radius: 999px;
		background: linear-gradient(135deg, #07142c, #0b1d3d);
		box-shadow: 0 8px 20px rgba(2, 8, 23, 0.35);
	}
	.paso-segmento {
		border: 0;
		background: transparent;
		color: #c7d2e6;
		font: inherit;
		font-size: 0.72rem;
		font-weight: 800;
		padding: 0.42rem 0.95rem;
		border-radius: 999px;
		cursor: pointer;
		white-space: nowrap;
		transition:
			background 180ms ease,
			color 180ms ease,
			opacity 180ms ease;
	}
	.paso-segmento:hover:not(:disabled):not(.activo) {
		color: #ffffff;
		background: rgba(255, 255, 255, 0.06);
	}
	.paso-segmento.activo {
		background: var(--accion-gradiente);
		color: #ffffff;
		box-shadow: 0 6px 16px rgba(124, 58, 237, 0.38);
	}
	.paso-segmento:disabled {
		opacity: 0.42;
		cursor: not-allowed;
	}
	.paso-segmento.activo:disabled {
		opacity: 1;
		cursor: default;
	}

	/* Tabla de facturas */
	.tabla-scroll {
		overflow-x: auto;
	}
	.tabla-facturas {
		min-width: 84rem;
	}
	.tabla-cabecera,
	.fila {
		display: grid;
		grid-template-columns:
			minmax(10rem, 1.4fr) minmax(7rem, 0.9fr) 3rem 6.5rem 3.2rem 4.2rem 3.2rem
			minmax(9rem, 1fr) 10.5rem;
		align-items: center;
		gap: 0.65rem;
		padding: 0 1.1rem;
	}
	.tabla-cabecera {
		min-height: 2.7rem;
		background: linear-gradient(90deg, #06152f 0%, #0c2553 100%);
		color: #f4f7ff;
		border-bottom: 1px solid #264b8f;
		font-size: 0.6rem;
		font-weight: 850;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		box-shadow: inset 0 -1px 0 rgba(255, 255, 255, 0.05);
	}
	.fila {
		min-height: 3rem;
		padding-top: var(--fila-padding-y, 2px);
		padding-bottom: var(--fila-padding-y, 2px);
		border-bottom: var(--tabla-linea-grosor, 1px) solid
			var(--tabla-linea-color, var(--borde-suave));
		background: var(--fila-impar-fondo, var(--superficie));
		color: var(--fila-impar-texto, var(--texto));
		font-size: 0.72rem;
	}
	.fila.par {
		background: var(--fila-par-fondo, var(--superficie-suave));
		color: var(--fila-par-texto, var(--texto));
	}
	.fila.duplicada {
		background: var(--alerta-tenue);
		box-shadow: inset 3px 0 0 var(--alerta-borde);
	}
	.fila:hover {
		background-image: linear-gradient(var(--fila-hover-fondo), var(--fila-hover-fondo));
	}
	.fila:last-child {
		border-bottom: 0;
	}
	.fila .celda {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.num {
		text-align: right;
	}
	.cliente {
		font-weight: 650;
	}
	.mono {
		font-family: ui-monospace, Consolas, monospace;
		font-size: 0.7rem;
	}
	.neto {
		font-family: ui-monospace, Consolas, monospace;
		font-size: 0.72rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.serie-celda,
	.numero-celda {
		font-variant-numeric: tabular-nums;
	}
	.serie-celda {
		color: var(--texto-suave);
	}
	.numero-celda {
		font-weight: 700;
	}
	.moneda-celda {
		color: var(--texto-suave);
		font-size: 0.66rem;
		font-weight: 800;
	}
	.fila .celda.acciones-agrupadas {
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: flex-end;
		gap: 3px;
		overflow: visible;
	}
	.archivos-fila,
	.accion-fila {
		display: inline-flex;
		align-items: center;
	}
	.detalle-estado {
		display: block;
		margin-top: 0.15rem;
		max-width: 24ch;
		color: var(--texto-suave);
		font-size: 0.62rem;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.fila-vacia {
		padding: 1rem 1.15rem;
		color: var(--texto-suave);
		font-size: 0.75rem;
	}

	/* Insignias de estado con punto */
	.insignia {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.24rem 0.62rem;
		border: 1px solid var(--borde);
		border-radius: 999px;
		background: var(--superficie-suave);
		color: var(--texto-suave);
		font-size: 0.62rem;
		font-weight: 700;
		white-space: nowrap;
	}
	.insignia::before {
		content: '';
		width: 0.38rem;
		height: 0.38rem;
		border-radius: 50%;
		background: currentColor;
	}
	.insignia.corriendo {
		border-color: var(--info-borde);
		background: var(--info-tenue);
		color: var(--info-texto);
	}
	.insignia.corriendo::before {
		animation: latir 1.4s ease-in-out infinite;
	}
	.insignia.ok {
		border-color: var(--exito-borde);
		background: var(--exito-tenue);
		color: var(--exito-texto);
	}
	.insignia.error {
		border-color: var(--peligro-borde);
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
	}

	/* Enlaces de PDF */
	.pdf-botones {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		flex-wrap: wrap;
	}
	.enlace-pdf {
		display: inline-flex;
		align-items: center;
		gap: 0.28rem;
		padding: 0.25rem 0.5rem;
		border: 1px solid var(--primario-borde);
		border-radius: 0.45rem;
		background: var(--primario-tenue);
		color: var(--primario-texto);
		font-size: 0.62rem;
		font-weight: 700;
		text-decoration: none;
	}
	.enlace-pdf:hover {
		filter: brightness(1.12);
	}
	.enlace-pdf.drive {
		border-color: var(--borde);
		background: var(--superficie-alta);
		color: var(--texto-suave);
	}
	.enlace-pdf :global(svg) {
		font-size: 0.78rem;
	}
	.sin-pdf {
		color: var(--texto-tenue);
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
	.btn-archivos:hover {
		border-color: var(--primario-borde);
		color: var(--primario-texto);
	}
	.btn-archivos.pendiente {
		border-color: var(--alerta-borde);
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
	}
	.btn-archivos :global(svg) {
		font-size: 0.8rem;
	}
	.alerta-adjunto {
		display: grid;
		place-items: center;
		width: 0.9rem;
		height: 0.9rem;
		border-radius: 50%;
		background: var(--alerta-texto);
		color: var(--superficie);
		font-size: 0.6rem;
		font-weight: 900;
	}

	/* Pie: totales + fechas + iniciar */
	.emision-pie {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		padding: 0.85rem 1.15rem;
		border-top: 1px solid var(--borde-suave);
		background: var(--superficie-alta);
	}
	.totales {
		display: flex;
		align-items: baseline;
		gap: 0.45rem;
		flex-wrap: wrap;
		margin: 0;
		color: var(--texto-suave);
		font-size: 0.72rem;
	}
	.totales b {
		color: var(--texto);
		font-weight: 800;
		font-variant-numeric: tabular-nums;
	}
	.separador {
		color: var(--texto-tenue);
	}
	.acciones-pie {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		flex-wrap: wrap;
	}
	.rango-usado {
		display: flex;
		align-items: baseline;
		gap: 0.4rem;
		margin: 0;
		color: var(--texto-suave);
		font-size: 0.72rem;
	}
	.rango-usado span {
		font-size: 0.6rem;
		font-weight: 800;
		letter-spacing: 0.07em;
		text-transform: uppercase;
	}
	.rango-usado b {
		color: var(--texto);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.campo-fecha {
		display: grid;
		gap: 1px;
	}
	.campo-fecha span {
		color: var(--texto-suave);
		font-size: 0.58rem;
		font-weight: 800;
		letter-spacing: 0.07em;
		text-transform: uppercase;
	}
	.campo-fecha input {
		font: inherit;
		font-size: 0.72rem;
		padding: 0.45rem 0.55rem;
		border: 1px solid var(--borde);
		border-radius: 0.55rem;
		background: var(--superficie);
		color: var(--texto);
	}
	.campo-fecha input:focus-visible {
		outline: 2px solid var(--foco);
		outline-offset: 1px;
	}
	.campo-fecha input:disabled {
		opacity: 0.6;
		color: var(--texto-suave);
	}
	.obligatorio {
		color: var(--peligro-texto);
	}
	.btn-iniciar :global(svg) {
		font-size: 0.9rem;
	}

	/* Actividad */
	.actividad {
		margin: 1rem 1.15rem 1.15rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.75rem;
		overflow: hidden;
	}
	.actividad-cab {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.55rem 0.8rem;
		background: var(--superficie-alta);
	}
	.actividad-titulo {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		color: var(--texto-suave);
		font-size: 0.62rem;
		font-weight: 850;
		letter-spacing: 0.09em;
		text-transform: uppercase;
	}
	.punto-vivo {
		width: 0.45rem;
		height: 0.45rem;
		border-radius: 50%;
		background: var(--texto-tenue);
	}
	.punto-vivo.latir {
		background: var(--exito);
		animation: latir 1.4s ease-in-out infinite;
	}
	.en-vivo {
		padding: 0.08rem 0.4rem;
		border-radius: 999px;
		background: var(--exito-tenue);
		color: var(--exito-texto);
		font-size: 0.56rem;
		font-weight: 800;
		letter-spacing: 0.05em;
	}
	.actividad-meta {
		color: var(--texto-suave);
		font-size: 0.66rem;
		font-variant-numeric: tabular-nums;
	}
	.consola {
		margin: 0;
		padding: 0.8rem 0.95rem;
		max-height: 300px;
		overflow: auto;
		background: #070d1a;
		color: #cbd5e1;
		font-family: ui-monospace, Consolas, monospace;
		font-size: 0.74rem;
		line-height: 1.6;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.linea {
		display: block;
	}
	.linea.ok {
		color: #6ee7b7;
	}
	.linea.accion {
		color: #93c5fd;
	}
	.linea.alerta {
		color: #fcd34d;
	}
	.linea.error {
		color: #fca5a5;
	}
	.hora {
		color: #64748b;
	}
	.actividad-vacia {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.9rem 0.95rem;
		background: var(--superficie-suave);
		color: var(--texto-suave);
		font-size: 0.74rem;
		line-height: 1.5;
	}
	.actividad-vacia p {
		margin: 0;
	}
	.actividad-vacia-icono {
		display: grid;
		place-items: center;
		color: var(--texto-tenue);
		font-size: 1rem;
		flex: 0 0 auto;
	}

	/* Modal de fechas del diario */
	.fondo-modal {
		position: fixed;
		inset: 0;
		z-index: 80;
		display: grid;
		place-items: center;
		padding: 1.5rem;
		background: var(--velo-modal);
	}
	.modal {
		display: grid;
		width: min(29rem, 100%);
		border-radius: 1rem;
		background: var(--modal-fondo);
		box-shadow: var(--sombra-modal);
		overflow: hidden;
	}
	.modal-cab {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		padding: 1.1rem 1.25rem 0.9rem;
		border-bottom: 1px solid var(--borde-suave);
		background: var(--modal-cabecera-fondo);
	}
	.modal-cab h2 {
		margin: 0.25rem 0 0;
		font-size: 1rem;
	}
	.modal-sub {
		margin: 0.2rem 0 0;
		color: var(--texto-suave);
		font-size: 0.7rem;
	}
	.btn-cerrar {
		border: 0;
		background: transparent;
		color: var(--texto-suave);
		font-size: 1.35rem;
		line-height: 1;
		cursor: pointer;
	}
	.btn-cerrar:hover:not(:disabled) {
		color: var(--texto);
	}
	.btn-cerrar:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}
	.modal-cuerpo {
		display: grid;
		gap: 0.9rem;
		padding: 1.1rem 1.25rem;
	}
	.modal-descripcion {
		margin: 0;
		color: var(--texto-suave);
		font-size: 0.78rem;
		line-height: 1.5;
	}
	.modal-descripcion b {
		color: var(--texto);
	}
	.campos-fecha {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.7rem;
	}
	.modal-nota {
		margin: 0;
		padding: 0.55rem 0.7rem;
		border-left: 3px solid var(--primario-borde);
		border-radius: 0.45rem;
		background: var(--superficie-alta);
		color: var(--texto-suave);
		font-size: 0.7rem;
		line-height: 1.45;
	}
	.modal-motivo {
		display: flex;
		align-items: flex-start;
		gap: 0.45rem;
		margin: 0;
		padding: 0.55rem 0.7rem;
		border: 1px solid var(--alerta-borde);
		border-radius: 0.5rem;
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
		font-size: 0.7rem;
		line-height: 1.45;
	}
	.modal-motivo :global(svg) {
		flex: 0 0 auto;
		margin-top: 0.1rem;
	}
	.verificacion-comprobante {
		margin: 0;
		padding: 0.5rem 0.65rem;
		border: 1px solid var(--borde);
		border-radius: 0.5rem;
		background: var(--superficie-suave);
		color: var(--texto-suave);
		font-size: 0.7rem;
		line-height: 1.4;
	}
	.verificacion-comprobante.disponible {
		border-color: var(--exito-borde);
		background: var(--exito-tenue);
		color: var(--exito-texto);
	}
	.verificacion-comprobante.error-verificacion {
		border-color: var(--alerta-borde);
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
	}
	.verificacion-conflicto {
		margin: 0;
	}
	.campo-archivo {
		display: grid;
		gap: 0.35rem;
	}
	.campo-archivo > span {
		color: var(--texto-suave);
		font-size: 0.58rem;
		font-weight: 800;
		letter-spacing: 0.07em;
		text-transform: uppercase;
	}
	.campo-archivo small {
		color: var(--texto-tenue);
		font-size: 0.58rem;
		font-weight: 600;
		letter-spacing: 0;
		text-transform: none;
	}
	.campo-archivo input[type='file'] {
		font: inherit;
		font-size: 0.7rem;
		color: var(--texto-suave);
	}
	.campo-archivo input[type='file']::file-selector-button {
		margin-right: 0.6rem;
		padding: 0.4rem 0.65rem;
		border: 1px solid var(--borde);
		border-radius: 0.5rem;
		background: var(--superficie-alta);
		color: var(--texto);
		font: inherit;
		font-size: 0.66rem;
		font-weight: 700;
		cursor: pointer;
	}
	.campo-archivo input[type='file']:disabled::file-selector-button {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.modal-pie {
		display: flex;
		justify-content: flex-end;
		gap: 0.55rem;
		padding: 1rem 1.25rem;
		border-top: 1px solid var(--borde-suave);
		background: var(--modal-cabecera-fondo);
	}

	@keyframes latir {
		0%,
		100% {
			opacity: 1;
		}
		50% {
			opacity: 0.3;
		}
	}
	@keyframes girar {
		to {
			transform: rotate(360deg);
		}
	}

	@media (max-width: 72rem) {
		.cabecera-pantalla {
			flex-direction: column;
			align-items: stretch;
		}
		.cabecera-derecha {
			align-items: flex-start;
		}
		.conexiones {
			justify-content: flex-start;
		}
	}
	@media (max-width: 48rem) {
		.acciones-pie {
			width: 100%;
		}
		.campos-fecha {
			grid-template-columns: 1fr;
		}
		.actividad {
			margin: 0 0.75rem 0.75rem;
		}
	}
	/* Rediseño emisión: tarjeta, pasos con filtros y tabla compacta */
	.emision {
		display: grid;
		gap: 0.7rem;
		border: 0;
		border-radius: 0;
		background: transparent;
		box-shadow: none;
		overflow: visible;
	}
	.emision-cab {
		padding: 1rem 1.2rem 0.9rem;
		border: 1px solid var(--primario-borde);
		border-radius: 0.8rem;
		background: var(--superficie-panel);
	}
	.emision-icono {
		width: 3rem;
		height: 3rem;
		border-radius: 0.8rem;
		font-size: 1.35rem;
	}
	.titulo-linea h2 {
		font-size: 1.15rem;
		letter-spacing: 0.01em;
	}
	.contador {
		border-radius: 999px;
		padding: 0.3rem 0.7rem;
		font-size: 0.66rem;
	}
	.pasos-segmentado {
		padding: 0.24rem;
	}
	.paso-segmento {
		font-size: 0.74rem;
		padding: 0.44rem 1rem;
	}
	.filtros {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		flex-wrap: wrap;
	}
	.filtro {
		padding: 0.3rem 0.55rem;
		border: 1px solid var(--borde);
		border-radius: 0.45rem;
		background: transparent;
		color: var(--texto-suave);
		font: inherit;
		font-size: 0.64rem;
		font-weight: 600;
		cursor: pointer;
	}
	.filtro b {
		color: var(--texto);
		font-weight: 800;
	}
	.filtro.activo {
		border-color: var(--borde-fuerte);
		background: var(--superficie-alta);
		color: var(--texto);
	}
	.filtro:hover {
		border-color: var(--primario-borde);
		color: var(--texto);
	}
	.tabla-facturas {
		min-width: 84rem;
	}
	.tabla-cabecera,
	.fila {
		grid-template-columns:
			minmax(10rem, 1.4fr) minmax(6.5rem, 0.9fr) 3rem 6.5rem 3rem 4rem 3rem
			minmax(8rem, 1fr) 10rem;
		gap: 0.65rem;
	}
	.tabla-cabecera {
		background: linear-gradient(90deg, #06152f 0%, #0c2553 100%);
		color: #f4f7ff;
		border-bottom: 1px solid #264b8f;
		font-size: 0.58rem;
		letter-spacing: 0.08em;
	}
	.fila {
		min-height: 3.2rem;
	}
	.fila .celda {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.15rem;
		min-width: 0;
		overflow: visible;
		text-overflow: clip;
	}
	.fila .celda.num {
		align-items: flex-end;
	}
	.celda.cliente {
		font-weight: 700;
		font-size: 0.74rem;
	}
	.servicio-tipo {
		font-size: 0.72rem;
		color: var(--texto);
	}
	.estado-celda {
		gap: 0.25rem;
	}
	.insignia {
		padding: 0.28rem 0.6rem;
		font-size: 0.64rem;
	}

	.btn-accion {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.32rem 0.6rem;
		border: 1px solid var(--borde-fuerte);
		border-radius: 0.45rem;
		background: var(--superficie-alta);
		color: var(--texto);
		font: inherit;
		font-size: 0.64rem;
		font-weight: 700;
		cursor: pointer;
		text-decoration: none;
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
	.btn-accion.activa {
		border-color: var(--primario);
		background: var(--primario-tenue);
		color: var(--primario-texto);
	}
	.btn-accion :global(svg) {
		font-size: 0.8rem;
	}
	.tabla-panel {
		border: 1px solid var(--primario-borde);
		border-radius: 0.8rem;
		background: var(--superficie-panel);
		overflow: hidden;
	}
	.emision-pie {
		padding: 0.8rem 1.2rem;
		border-top: 1px solid var(--borde-suave);
		background: var(--superficie-suave);
	}
	.actividad {
		margin: 0;
		border: 1px solid var(--primario-borde);
		border-radius: 0.8rem;
		background: var(--superficie-panel);
	}
	.actividad-cab {
		padding: 0.55rem 0.8rem;
	}
	.actividad-titulo {
		font-size: 0.62rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	.actividad-meta {
		color: var(--texto-suave);
		font-size: 0.64rem;
		font-weight: 600;
		letter-spacing: 0;
		text-transform: none;
	}
	.btn-actividad {
		margin-left: auto;
		border: 0;
		background: transparent;
		color: var(--texto-suave);
		font: inherit;
		font-size: 0.64rem;
		font-weight: 700;
		cursor: pointer;
	}
	.btn-actividad:hover {
		color: var(--texto);
	}
	.consola {
		padding: 0.7rem 0.9rem 1rem;
		font-size: 0.66rem;
		line-height: 1.55;
	}
	/* Bandeja de lotes */
	.bandeja-herramientas {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 0.55rem;
		flex-wrap: wrap;
	}
	.filtros-bandeja {
		display: flex;
		gap: 0.3rem;
		flex-wrap: wrap;
		align-items: center;
	}
	.switch-ver-todos {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		color: var(--texto-suave);
		font-size: 0.64rem;
		font-weight: 700;
		cursor: pointer;
		user-select: none;
		white-space: nowrap;
	}
	.switch-ver-todos input {
		position: absolute;
		width: 1px;
		height: 1px;
		opacity: 0;
		margin: 0;
	}
	.switch-pista {
		position: relative;
		width: 1.85rem;
		height: 1rem;
		border: 1px solid var(--borde);
		border-radius: 999px;
		background: var(--superficie-alta);
		transition: background-color 0.15s ease, border-color 0.15s ease;
		flex: 0 0 auto;
	}
	.switch-pista::after {
		content: '';
		position: absolute;
		top: 50%;
		left: 0.12rem;
		width: 0.72rem;
		height: 0.72rem;
		border-radius: 50%;
		background: var(--texto-suave);
		transform: translateY(-50%);
		transition: left 0.15s ease, background-color 0.15s ease;
	}
	.switch-ver-todos input:checked + .switch-pista {
		border-color: var(--primario-borde);
		background: var(--primario-tenue);
	}
	.switch-ver-todos input:checked + .switch-pista::after {
		left: 0.95rem;
		background: var(--primario-fuerte);
	}
	.switch-ver-todos input:focus-visible + .switch-pista {
		outline: 2px solid var(--foco);
		outline-offset: 2px;
	}
	.bandeja {
		display: grid;
		gap: 0.8rem;
	}
	.bandeja-lista {
		display: grid;
		gap: 0.6rem;
	}
	.union-barra {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.8rem;
		flex-wrap: wrap;
		padding: 0.7rem 0.9rem;
		border: 1px dashed var(--primario-borde);
		border-radius: 0.8rem;
		background: var(--superficie-panel);
	}
	.union-barra.activa {
		border-style: solid;
		background: var(--primario-tenue);
	}
	.union-info {
		margin: 0;
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
		color: var(--texto-suave);
		font-size: 0.72rem;
		line-height: 1.45;
	}
	.union-info strong {
		color: var(--texto);
		font-variant-numeric: tabular-nums;
	}
	.union-icono {
		display: grid;
		place-items: center;
		color: var(--primario-texto);
		font-size: 0.95rem;
	}
	.union-acciones {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		flex-wrap: wrap;
	}
	.btn-unir {
		padding: 0.45rem 0.75rem;
		font-size: 0.68rem;
	}
	.lote-fila {
		display: grid;
		grid-template-columns: 1.35rem 3rem minmax(0, 1fr) auto auto;
		align-items: center;
		gap: 0.9rem;
		padding: 0.8rem 0.9rem;
		border: 1px solid var(--primario-borde);
		border-radius: 0.8rem;
		background: var(--superficie-panel);
	}
	.lote-fila.cerrado {
		border-color: var(--borde);
		background: var(--superficie);
	}
	.lote-fila.seleccionado {
		border-color: var(--primario);
		background: color-mix(in srgb, var(--primario) 7%, var(--superficie-panel));
	}
	.lote-check {
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.lote-check.no-unible {
		cursor: not-allowed;
	}
	.lote-check input {
		width: 1.05rem;
		height: 1.05rem;
		margin: 0;
		accent-color: var(--primario);
		cursor: pointer;
	}
	.lote-check.no-unible input {
		cursor: not-allowed;
		opacity: 0.4;
	}
	.lote-icono {
		display: grid;
		place-items: center;
		width: 2.6rem;
		height: 2.6rem;
		border-radius: 0.7rem;
		border: 1px solid var(--primario-borde);
		background: var(--primario-tenue);
		color: var(--primario-texto);
		font-size: 1.1rem;
	}
	.lote-icono.ok {
		border-color: var(--exito-borde);
		background: var(--exito-tenue);
		color: var(--exito-texto);
	}
	.lote-icono.error {
		border-color: var(--peligro-borde);
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
	}
	.lote-icono.alerta {
		border-color: var(--alerta-borde);
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
	}
	.lote-icono.corriendo,
	.lote-icono.listo {
		border-color: var(--info-borde);
		background: var(--info-tenue);
		color: var(--info-texto);
	}
	.lote-titulo {
		display: flex;
		align-items: baseline;
		gap: 0.45rem;
		flex-wrap: wrap;
	}
	.lote-titulo h3 {
		margin: 0;
		font-size: 0.92rem;
	}
	.lote-via {
		color: var(--texto-suave);
		font-size: 0.58rem;
		font-weight: 800;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}
	.lote-meta {
		margin: 0.15rem 0 0;
		color: var(--texto-suave);
		font-size: 0.68rem;
	}
	.lote-errores {
		color: var(--alerta-texto);
		font-weight: 700;
	}
	.lote-fecha {
		color: var(--texto-suave);
	}
	.btn-lote {
		padding: 0.45rem 0.75rem;
		font-size: 0.68rem;
		white-space: nowrap;
	}
	.detalle-cab {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		margin-bottom: 0.6rem;
	}
	.btn-volver {
		border: 1px solid var(--borde);
		border-radius: 0.5rem;
		padding: 0.35rem 0.6rem;
		background: var(--superficie-alta);
		color: var(--texto-suave);
		font: inherit;
		font-size: 0.66rem;
		font-weight: 700;
		cursor: pointer;
	}
	.btn-volver:hover {
		color: var(--texto);
		border-color: var(--borde-fuerte);
	}
	.chip-solo-lectura {
		padding: 0.2rem 0.55rem;
		border: 1px solid var(--borde);
		border-radius: 999px;
		color: var(--texto-suave);
		font-size: 0.6rem;
		font-weight: 700;
	}
	.insignia.alerta {
		border-color: var(--alerta-borde);
		background: var(--alerta-tenue);
		color: var(--alerta-texto);
	}
	.insignia.listo {
		border-color: var(--info-borde);
		background: var(--info-tenue);
		color: var(--info-texto);
	}
	.aviso-error-cuerpo {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		flex-wrap: wrap;
	}
	.aviso-error-cuerpo p {
		margin: 0;
		flex: 1 1 100%;
	}
	.aviso-acciones {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.aviso-acciones a {
		text-decoration: none;
	}
	.archivos-solo {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		color: var(--texto-suave);
		font-size: 0.68rem;
	}
</style>
