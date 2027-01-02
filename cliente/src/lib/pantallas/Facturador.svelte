<script lang="ts">
	import { onMount } from 'svelte';
	import { cerrarAlClicFondo } from '#lib/componentes/cerrar-fondo.ts';
	import { iconos } from '#lib/componentes/iconos.ts';
	import { confirmar } from '#lib/componentes/confirmacion.svelte.ts';
	import { notificar } from '#lib/componentes/notificaciones.svelte.ts';
	import {
		actualizarFactura,
		actualizarLineaFactura,
		agregarLineaFactura,
		cambiarEstadoFactura,
		contarDocumentos,
		copiarFactura,
		crearFacturaManual,
		crearVariable,
		devolverAFacturador,
		eliminarFacturas,
		eliminarLineaFactura,
		guardarConfiguracionFacturacion,
		guardarVariables,
		listarCatalogos,
		listarEtiquetasServicio,
		listarFacturas,
		listarServicios,
		listarVariables,
		marcarFacturadas,
		obtenerConfiguracionFacturacion,
		sincronizarFacturaConPlantilla,
		type Catalogos,
		type ConteoDocumentos,
		type EstadoFactura,
		type EtiquetaServicio,
		type FacturaListado,
		type ServicioListado,
		type Variable
	} from '#lib/servicios-datos-api/index.ts';
	import { formatearFecha, hoyIso, parsearFecha } from '#lib/servicios/fechas.ts';
	import { formatearNumero } from '#lib/servicios/numeros.ts';
	import { etiquetasPropias, esEtiquetaGeneral } from '#lib/servicios/etiquetas.ts';
	import { fondoGrupo } from '#lib/servicios/grupos.ts';
	import { tieneCamposAuxiliares } from '#lib/servicios/auxiliares.ts';
	import { descargarPlanilla, nombreArchivo } from '#lib/servicios/multifacturacion.ts';
	import ChipSelect from '#lib/componentes/ChipSelect.svelte';
	import ChipAuxiliar from '#lib/componentes/ChipAuxiliar.svelte';
	import TooltipTexto from '#lib/componentes/TooltipTexto.svelte';
	import BarraLotes from '#lib/componentes/BarraLotes.svelte';
	import BotonColapsar from '#lib/componentes/BotonColapsar.svelte';
	import BotonNovedad from '#lib/componentes/BotonNovedad.svelte';
	import PuntoAuxiliar from '#lib/componentes/PuntoAuxiliar.svelte';
	import IndicadorEnvio from '#lib/componentes/IndicadorEnvio.svelte';
	import ModalDocumento from '#lib/componentes/ModalDocumento.svelte';
	import ModalDocumentosFactura from '#lib/componentes/ModalDocumentosFactura.svelte';
	import ModalDetallesAutomaticos from '#lib/componentes/ModalDetallesAutomaticos.svelte';
	import ModalEnviadosFacturar from '#lib/componentes/ModalEnviadosFacturar.svelte';
	import ModalImportarFacturas from '#lib/componentes/ModalImportarFacturas.svelte';
	import { leerPlantillasDesdeExcel } from '#lib/servicios/importacion.ts';
	import { descargarModeloMultifacturacion } from '#lib/servicios/multifacturacion.ts';
	import {
		compararImportacionFacturas,
		sustituirFacturasImportadas,
		type CambioImportacionFactura,
		type FacturaComparadaImport
	} from '#lib/servicios-datos-api/index.ts';
	import ModalPanel from '#lib/componentes/ModalPanel.svelte';
	import type {
		CambiosLineaDocumento,
		CampoDocumento,
		DocumentoEditable
	} from '#lib/componentes/documento.ts';

	/**
	 * Pantalla: Facturador / Bandeja.
	 *
	 * Misma tabla que Plantillas, pero cada fila es una FACTURA (copia de la
	 * plantilla). En el Facturador se edita; en la Bandeja solo se consulta y se
	 * mueve el estado.
	 */

	interface Props {
		vista?: 'facturador' | 'bandeja';
	}

	let { vista = 'facturador' }: Props = $props();

	type EditCampo = 'codigo' | 'detalle' | 'cantidad' | 'importe' | 'comentario';

	const ESTADOS_FACTURADOR: EstadoFactura[] = ['PROCESO', 'PENDIENTE'];
	// La Bandeja es la cola de trabajo: solo muestra lo pendiente de exportar.
	const ESTADOS_BANDEJA: EstadoFactura[] = ['BANDEJA'];

	let busqueda = $state('');
	let filtroEstado = $state<'todos' | EstadoFactura>('todos');
	let filtroAdjuntos = $state<
		'todos' | 'obligatorios_sin_adjuntos' | 'obligatorios' | 'con_archivos'
	>('todos');
	let filtroNovedades = $state(false);
	let gruposCerrados = $state<number[]>([]);
	let gruposCerradosPendientes = $state<number[]>([]);
	let seleccionadas = $state<number[]>([]);

	let facturas = $state<FacturaListado[]>([]);
	let catalogos = $state<Catalogos | null>(null);
	let variables = $state<Variable[]>([]);
	/** Serie configurada para la planilla de multifacturación. */
	let serie = $state('A');
	/** Período en proceso (`YYYY-MM`) y fecha general del envío (`YYYY-MM-DD`). */
	let periodoFacturacion = $state<string | null>(null);
	let fechaGeneralFacturacion = $state<string | null>(null);
	let cargando = $state(true);
	let ocupado = $state(false);
	let sincronizandoPlantilla = $state(false);
	let copiandoId = $state<number | null>(null);
	let error = $state<string | null>(null);
	let aviso = $state<string | null>(null);

	// Período y fecha general: visibles y editables desde el panel del Facturador.
	let borradorPeriodo = $state('');
	let borradorFechaGeneral = $state('');
	let configEditada = $state(false);

	// Panel flotante de variables
	let panelVariables = $state(false);
	let posicionPanel = $state({ x: 0, y: 0 });
	let posicionInicializada = $state(false);
	let arrastrandoPanel = $state(false);
	let variablesGuardadas = $state('[]');
	let guardandoVariables = $state(false);
	let avisoVariables = $state<string | null>(null);

	// Edición rápida
	let edicion = $state<{ facturaId: number; lineaId: number; campo: EditCampo } | null>(null);
	let edicionGeneral = $state<number | null>(null);
	let edicionFecha = $state<number | null>(null);
	let borradorFecha = $state('');
	let borrador = $state('');
	let popoverCodigo = $state(false);
	let editandoIdCliente = $state<number | null>(null);
	let borradorIdCliente = $state('');

	// Modales
	let modalFactura = $state<FacturaListado | null>(null);
	/** Modo alta: factura manual desde cero (sin plantilla). */
	let modalNueva = $state(false);
	let servicios = $state<ServicioListado[]>([]);
	let serviciosCargados = $state(false);
	let creandoFactura = $state(false);
	/** Borrador de la factura nueva mientras se edita en el modal compartido. */
	let borradorNueva = $state<DocumentoEditable | null>(null);
	let servicioNuevo = $state<ServicioListado | null>(null);
	let lineasBorradorNueva = $state<LineaBorradorNueva[]>([]);
	let duplicadorNueva = 100000;
	/** Etiquetas del servicio de la factura abierta (para el selector del modal). */
	let etiquetasFactura = $state<EtiquetaServicio[]>([]);
	let archivosFactura = $state<FacturaListado | null>(null);
	let conteosDocumentos = $state<Record<number, ConteoDocumentos>>({});
	let modalEnviados = $state(false);
	let modalDetallesAutomaticos = $state(false);
	let modalEnvio = $state(false);
	let modalPendiente = $state<FacturaListado | null>(null);
	let motivo = $state('');
	let nuevaVariable = $state('');
	let modalNuevaVariable = $state(false);
	let creandoVariable = $state(false);
	let errorVariable = $state<string | null>(null);
	let errorEnvio = $state<string | null>(null);

	// Importar multifactura desde Excel (a la inversa): planilla → facturas del Facturador.
	let inputImportar: HTMLInputElement | undefined = $state();
	let importandoPlanilla = $state(false);
	let errorImportacion = $state<string | null>(null);
	let modalImportar = $state(false);
	let importacion = $state<{ nombreArchivo: string; comparadas: FacturaComparadaImport[] } | null>(null);

	/* Catálogo de servicios para resolver el servicio de un alta sugerida. */
	$effect(() => {
		if (modalImportar && !serviciosCargados) {
			void cargarServiciosParaModal();
		}
	});

	onMount(() => {
		void cargar();
	});

	/** El modal ofrece dos caminos: descargar el modelo de 17 columnas o importar cambios. */
	function abrirImportacion() {
		modalImportar = true;
	}

	function descargarModeloPlanilla() {
		try {
			descargarModeloMultifacturacion();
			modalImportar = false;
			errorImportacion = null;
		} catch (e) {
			errorImportacion = e instanceof Error ? e.message : 'No se pudo descargar el modelo';
		}
	}

	function elegirArchivoImportar() {
		modalImportar = false;
		inputImportar?.click();
	}

	async function alElegirPlanilla(evento: Event) {
		const el = evento.currentTarget as HTMLInputElement;
		const archivo = el.files?.[0];
		el.value = '';
		if (!archivo || importandoPlanilla) return;
		errorImportacion = null;
		importandoPlanilla = true;
		try {
			const filas = await leerPlantillasDesdeExcel(archivo);
			const comparadas = await compararImportacionFacturas(filas);
			importacion = { nombreArchivo: archivo.name, comparadas };
		} catch (e) {
			errorImportacion = e instanceof Error ? e.message : 'No se pudo leer la planilla';
		} finally {
			importandoPlanilla = false;
		}
	}

	async function sustituirImportadas(cambios: CambioImportacionFactura[]) {
		const respuesta = await sustituirFacturasImportadas(cambios);
		importacion = null;
		await cargar(true);
		const fallidas = respuesta.resultados.filter((r) => !r.ok);
		const partes: string[] = [];
		if (respuesta.sustituidas > 0) partes.push(`se sustituyeron ${respuesta.sustituidas} factura(s)`);
		if (respuesta.creadas > 0) partes.push(`se dieron de alta ${respuesta.creadas} factura(s)`);
		aviso = fallidas.length > 0
			? `${partes.join(' y ') || 'Sin cambios'}; ${fallidas.length} no se pudieron aplicar: ${fallidas[0].error ?? ''}`
			: `${partes.join(' y ')} con los valores de la planilla.`;
	}

	/**
	 * Carga las facturas. `silencioso` evita desmontar la tabla al refrescar
	 * después de una edición: así la fila no se va al principio de la página.
	 */
	async function cargar(silencioso = false) {
		if (!silencioso) cargando = true;
		error = null;
		try {
			const estados = vista === 'facturador' ? ESTADOS_FACTURADOR : ESTADOS_BANDEJA;
			const [datos, catalogosApi, variablesApi, facturacion] = await Promise.all([
				listarFacturas(),
				listarCatalogos(),
				listarVariables(),
				obtenerConfiguracionFacturacion()
			]);
			facturas = datos.filter((factura) => estados.includes(factura.estado));
			catalogos = catalogosApi;
			if (!variablesSucias) {
				variables = variablesApi;
				variablesGuardadas = serializarVariables(variablesApi);
			}
			serie = facturacion.serie;
			periodoFacturacion = facturacion.periodo;
			fechaGeneralFacturacion = facturacion.fechaGeneral;
			if (!configEditada) {
				borradorPeriodo = facturacion.periodo ?? '';
				borradorFechaGeneral = formatearFecha(facturacion.fechaGeneral);
			}

			const vigentes = new Set(facturas.map((factura) => factura.id));
			seleccionadas = seleccionadas.filter((id) => vigentes.has(id));
			void cargarConteos(facturas.map((factura) => factura.id));
		} catch (e) {
			error = (e as Error).message;
		} finally {
			if (!silencioso) cargando = false;
		}
	}

	async function cargarConteos(ids: number[]) {
		const unicos = [...new Set(ids)];
		if (unicos.length === 0) {
			conteosDocumentos = {};
			return;
		}
		try {
			conteosDocumentos = await contarDocumentos({
				modulo: 'FACTURACION',
				entidadTipo: 'FACTURA',
				ids: unicos
			});
		} catch {
			// Si el módulo de documentos no está disponible, la tabla sigue igual.
			conteosDocumentos = {};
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
			// El conteo no debe romper la pantalla.
		}
	}

	function refrescarArchivosFactura() {
		if (archivosFactura) void refrescarConteo(archivosFactura.id);
	}

	function pasaEstado(factura: FacturaListado): boolean {
		return filtroEstado === 'todos' || factura.estado === filtroEstado;
	}

	function pasaAdjuntos(factura: FacturaListado): boolean {
		if (filtroAdjuntos === 'obligatorios_sin_adjuntos') {
			return factura.llevaAdjuntos && (conteosDocumentos[factura.id]?.total ?? 0) === 0;
		}
		if (filtroAdjuntos === 'obligatorios') return factura.llevaAdjuntos;
		if (filtroAdjuntos === 'con_archivos') {
			return (conteosDocumentos[factura.id]?.total ?? 0) > 0;
		}
		return true;
	}

	function pasaBusqueda(factura: FacturaListado): boolean {
		const texto = `${factura.contactoFacturacion} ${factura.comentarioGeneral ?? ''} ${factura.novedad ?? ''} ${factura.periodo} ${factura.idCompra ?? ''} ${factura.detalleAuxiliar ?? ''} ${factura.informacionAdicional ?? ''} ${factura.lineas
			.map((linea) => `${linea.codigo} ${linea.descripcion} ${linea.detalle ?? ''} ${linea.comentario ?? ''}`)
			.join(' ')}`.toLowerCase();
		return texto.includes(busqueda.trim().toLowerCase());
	}

	function pasaNovedades(factura: FacturaListado): boolean {
		return !filtroNovedades || Boolean(factura.novedad?.trim());
	}

	let visibles = $derived(
		facturas
			.filter(pasaEstado)
			.filter(pasaAdjuntos)
			.filter(pasaBusqueda)
			.filter(pasaNovedades)
	);

	/** Facturas del Facturador que todavía no tienen ningún adjunto subido. */
	let facturasSinAdjunto = $derived(
		facturas.filter((factura) => (conteosDocumentos[factura.id]?.total ?? 0) === 0).length
	);

	/** Conteos por estado: aplican el filtro de adjuntos y la búsqueda, no el estado. */
	let conteosEstado = $derived.by(() => {
		const conteos: Partial<Record<'todos' | EstadoFactura, number>> = { todos: 0 };
		for (const factura of facturas) {
			if (!pasaAdjuntos(factura) || !pasaBusqueda(factura)) continue;
			conteos.todos = (conteos.todos ?? 0) + 1;
			conteos[factura.estado] = (conteos[factura.estado] ?? 0) + 1;
		}
		return conteos;
	});

	interface GrupoFacturas {
		id: number;
		nombre: string;
		colorFondo: string;
		colorTexto: string;
		facturas: FacturaListado[];
	}

	/** Facturas agrupadas por grupo de facturación, igual que en Plantillas. */
	function agruparFacturas(lista: FacturaListado[], conPrioridad: boolean): GrupoFacturas[] {
		const mapa = new Map<number, GrupoFacturas>();

		// En la Bandeja, las facturas con orden manual forman el bloque "Prioridad"
		// arriba de todo. Las demás siguen en el orden actual, por grupo.
		if (conPrioridad) {
			const prioritarias = lista
				.filter((factura) => factura.ordenManual !== null)
				.sort(
					(a, b) =>
						(a.ordenManual ?? 0) - (b.ordenManual ?? 0) || a.id - b.id
				);

			if (prioritarias.length > 0) {
				mapa.set(-1, {
					id: -1,
					nombre: 'Prioridad',
					colorFondo: '#3346b8',
					colorTexto: '#ffffff',
					facturas: prioritarias
				});
			}
		}

		for (const factura of lista) {
			if (conPrioridad && factura.ordenManual !== null) continue;

			const grupo = mapa.get(factura.grupoId);
			if (grupo) {
				grupo.facturas.push(factura);
			} else {
				mapa.set(factura.grupoId, {
					id: factura.grupoId,
					nombre: factura.grupoNombre,
					colorFondo: factura.grupoColorFondo,
					colorTexto: factura.grupoColorTexto,
					facturas: [factura]
				});
			}
		}
		return [...mapa.values()];
	}

	interface TablaFacturas {
		id: 'proceso' | 'pendientes' | 'bandeja';
		pendiente: boolean;
		grupos: GrupoFacturas[];
	}

	/**
	 * En el Facturador las facturas en proceso van en la tabla principal y las
	 * pendientes en una segunda tabla debajo. En la Bandeja hay una sola tabla.
	 */
	let tablas = $derived.by((): TablaFacturas[] => {
		if (vista === 'bandeja') {
			const agrupadas = agruparFacturas(visibles, true);
			return agrupadas.length > 0
				? [{ id: 'bandeja', pendiente: false, grupos: agrupadas }]
				: [];
		}

		const enProceso = agruparFacturas(
			visibles.filter((factura) => factura.estado !== 'PENDIENTE'),
			false
		);
		const pendientes = agruparFacturas(
			visibles.filter((factura) => factura.estado === 'PENDIENTE'),
			false
		);
		const resultado: TablaFacturas[] = [];
		if (enProceso.length > 0) {
			resultado.push({ id: 'proceso', pendiente: false, grupos: enProceso });
		}
		if (pendientes.length > 0) {
			resultado.push({ id: 'pendientes', pendiente: true, grupos: pendientes });
		}
		return resultado;
	});

	/** Lista plana de grupos en el orden visible (para lotes y compatibilidad). */
	let grupos = $derived(tablas.flatMap((tabla) => tabla.grupos));

	let paridad = $derived.by(() => {
		const mapa = new Map<number, boolean>();
		for (const tabla of tablas) {
			let indice = 0;
			for (const grupo of tabla.grupos) {
				for (const factura of grupo.facturas) {
					mapa.set(factura.id, indice % 2 === 1);
					indice++;
				}
			}
		}
		return mapa;
	});

	function estaGrupoCerrado(tablaId: TablaFacturas['id'], grupoId: number): boolean {
		const lista = tablaId === 'pendientes' ? gruposCerradosPendientes : gruposCerrados;
		return lista.includes(grupoId);
	}

	function alternarGrupo(tablaId: TablaFacturas['id'], grupoId: number) {
		if (tablaId === 'pendientes') {
			gruposCerradosPendientes = gruposCerradosPendientes.includes(grupoId)
				? gruposCerradosPendientes.filter((id) => id !== grupoId)
				: [...gruposCerradosPendientes, grupoId];
			return;
		}
		gruposCerrados = gruposCerrados.includes(grupoId)
			? gruposCerrados.filter((id) => id !== grupoId)
			: [...gruposCerrados, grupoId];
	}

	function alternarSeleccion(id: number) {
		seleccionadas = seleccionadas.includes(id)
			? seleccionadas.filter((facturaId) => facturaId !== id)
			: [...seleccionadas, id];
	}

	function seleccionarGrupo(lista: FacturaListado[]) {
		const ids = lista.map((factura) => factura.id);
		const completo = ids.every((id) => seleccionadas.includes(id));
		seleccionadas = completo
			? seleccionadas.filter((id) => !ids.includes(id))
			: [...new Set([...seleccionadas, ...ids])];
	}

	function grupoSeleccionado(lista: FacturaListado[]) {
		return lista.length > 0 && lista.every((factura) => seleccionadas.includes(factura.id));
	}

	async function copiarFacturaFila(factura: FacturaListado) {
		if (copiandoId !== null) return;
		copiandoId = factura.id;
		error = null;
		aviso = null;
		try {
			const copia = await copiarFactura(factura.id);
			aviso = `Copia de ${factura.contactoFacturacion} creada (#${copia.id})`;
			await cargar(true);
		} catch (e) {
			error = (e as Error).message;
		} finally {
			copiandoId = null;
		}
	}

	function abrirModal(factura: FacturaListado) {
		modalFactura = factura;
		motivo = factura.motivoPendiente ?? '';
		if (factura.servicioId) {
			void cargarEtiquetasFactura(factura.servicioId);
			void cargarServiciosParaModal();
		} else {
			etiquetasFactura = [];
		}
	}

	function servicioDeFactura(factura: FacturaListado | null): ServicioListado | null {
		if (!factura?.servicioId) return null;
		return servicios.find((servicio) => servicio.id === factura.servicioId) ?? null;
	}

	async function cargarServiciosParaModal() {
		if (serviciosCargados) return;
		try {
			servicios = await listarServicios();
			serviciosCargados = true;
		} catch {
			// El modal de la factura funciona igual: solo se oculta el acceso al servicio.
		}
	}

	async function cargarEtiquetasFactura(servicioId: number) {
		etiquetasFactura = [];
		try {
			etiquetasFactura = await listarEtiquetasServicio(servicioId);
		} catch {
			// La factura se puede editar igual: sin etiquetas se usa General.
			etiquetasFactura = [];
		}
	}

	function opcionesEtiquetaFactura() {
		return etiquetasPropias(etiquetasFactura, modalFactura?.etiquetaId ?? null);
	}

	function nombreDestinoFactura(factura: FacturaListado): string | null {
		if (!factura.etiquetaId || !factura.etiquetaNombre) return null;
		if (esEtiquetaGeneral(factura.etiquetaNombre)) return null;
		return factura.etiquetaNombre;
	}

	// ---------- Nueva factura manual (desde cero) ----------

	interface LineaBorradorNueva {
		key: number;
		codigo: string;
		detalle: string;
		comentario: string;
		cantidad: string;
		importeUnitario: string;
	}

	function monedaFacturaPorDefecto(): '$' | 'USD' {
		if ((catalogos?.monedas ?? []).some((item) => item.codigo === '$' && item.activo)) return '$';
		const usd = (catalogos?.monedas ?? []).find((item) => item.codigo === 'USD' && item.activo);
		return usd ? 'USD' : '$';
	}

	function resolverPrecioPorDefecto(
		moneda: '$' | 'USD',
		comprobante: string,
		comprobantes: Catalogos['tiposComprobantes']
	): string | null {
		const precios = preciosParaMoneda(moneda).filter((opcion) => opcion.activo);
		if (precios.length === 0) return null;
		const abreviatura = comprobantes.find((item) => item.nombre === comprobante)?.abreviatura ?? '';
		const texto = `${comprobante} ${abreviatura}`.toLowerCase();
		// 30 días para venta crédito; al contado o resto, el primero disponible.
		const buscado = /cr[eé]dito|credito/.test(texto) ? /30\s*d/i : /contado/i;
		const encontrado = precios.find((precio) => buscado.test(precio.nombre));
		return (encontrado ?? precios[0]).nombre;
	}

	function lineasComoDocumento(lineas: LineaBorradorNueva[]): DocumentoEditable['lineas'] {
		const articulosCatalogo = catalogos?.articulos ?? [];
		return lineas.map((linea) => {
			const articulo = articulosCatalogo.find(
				(item) => item.codigo.trim().toLowerCase() === linea.codigo.trim().toLowerCase()
			);
			return {
				id: linea.key,
				codigo: linea.codigo,
				descripcion: articulo?.descripcion ?? '',
				detalle: linea.detalle || null,
				comentario: linea.comentario || null,
				cantidad: linea.cantidad,
				importeUnitario: linea.importeUnitario
			};
		});
	}

	let documentoNueva = $derived(
		borradorNueva ? { ...borradorNueva, lineas: lineasComoDocumento(lineasBorradorNueva) } : null
	);

	let periodoFacturacionNueva = $derived(periodoFacturacion ?? borradorPeriodo ?? null);

	function documentoNuevo(servicio: ServicioListado | null): DocumentoEditable {
		const comprobantes = (catalogos?.tiposComprobantes ?? []).filter((item) => item.activo);
		const tipoComprobantePorDefecto =
			comprobantes.find((item) => /cr[eé]dito/i.test(item.nombre))?.nombre ??
			comprobantes[0]?.nombre ??
			'';
		const moneda: '$' | 'USD' = monedaFacturaPorDefecto();
		const tipoPrecio =
			resolverPrecioPorDefecto(moneda, tipoComprobantePorDefecto, catalogos?.tiposComprobantes ?? []) ?? '';
		return {
			id: 0,
			titulo: servicio?.contactoFacturacion ?? '',
			subtitulo: 'Factura manual sin plantilla',
			moneda,
			tipoComprobante: tipoComprobantePorDefecto || null,
			tipoPrecio: tipoPrecio || null,
			idCliente: null,
			fecha: fechaGeneralFacturacion ?? hoyIso(),
			serie: serie || 'A',
			numero: null,
			comentarioGeneral: null,
			idCompra: null,
			detalleAuxiliar: null,
			uteVencimiento: null,
			informacionAdicional: null,
			etiquetaId: null,
			envioFactura: servicio?.envioFactura ?? 'SIEMPRE',
			lineas: []
		};
	}

	async function abrirNuevaFactura() {
		if (vista !== 'facturador') return;
		error = null;
		aviso = null;
		servicioNuevo = null;
		etiquetasFactura = [];
		lineasBorradorNueva = [];
		borradorNueva = documentoNuevo(null);
		modalNueva = true;
		modalFactura = null;
		try {
			if (!serviciosCargados) {
				servicios = await listarServicios();
				serviciosCargados = true;
			}
		} catch (e) {
			error = (e as Error).message;
		}
	}

	function elegirServicioNueva(servicio: ServicioListado) {
		if (!borradorNueva) return;
		servicioNuevo = servicio;
		borradorNueva = { ...documentoNuevo(servicio), idCliente: null };
		etiquetasFactura = [];
		if (servicio.id) {
			void listarEtiquetasServicio(servicio.id)
				.then((etiquetas) => {
					if (servicioNuevo?.id === servicio.id) {
						etiquetasFactura = etiquetas.filter((etiqueta) => etiqueta.activo);
					}
				})
				.catch(() => {
					if (servicioNuevo?.id === servicio.id) etiquetasFactura = [];
				});
		}
	}

	function cabeceraNueva(campo: CampoDocumento, valor: string | number | null) {
		if (!borradorNueva) return;
		if (campo === 'idCliente') {
			borradorNueva = { ...borradorNueva, idCliente: typeof valor === 'number' ? valor : null };
			return;
		}
		if (campo === 'moneda') {
			const moneda = valor === 'USD' ? 'USD' : '$';
			let tipoPrecio = borradorNueva.tipoPrecio;
			const precios = preciosParaMoneda(moneda);
			if (tipoPrecio && !precios.some((precio) => precio.nombre === tipoPrecio)) {
				tipoPrecio = null;
			}
			borradorNueva = { ...borradorNueva, moneda, tipoPrecio };
			return;
		}
		if (campo === 'comentarioGeneral') {
			borradorNueva = { ...borradorNueva, comentarioGeneral: textoOpcional(valor) };
			return;
		}
		if (campo === 'tipoComprobante' || campo === 'tipoPrecio' || campo === 'idCompra' || campo === 'detalleAuxiliar' || campo === 'uteVencimiento' || campo === 'informacionAdicional' || campo === 'serie' || campo === 'fecha') {
			borradorNueva = { ...borradorNueva, [campo]: textoOpcional(valor) };
			return;
		}
		if (campo === 'etiquetaId') {
			borradorNueva = { ...borradorNueva, etiquetaId: typeof valor === 'number' ? valor : null };
			return;
		}
		if (campo === 'envioFactura') {
			borradorNueva = { ...borradorNueva, envioFactura: valor === 'NUNCA' ? 'NUNCA' : 'SIEMPRE' };
		}
	}

	function lineaBorradorNueva(linea: { key: number }, cambios: CambiosLineaDocumento) {
		lineasBorradorNueva = lineasBorradorNueva.map((item) =>
			item.key !== linea.key
				? item
				: {
						...item,
						...(cambios.codigo !== undefined ? { codigo: cambios.codigo } : {}),
						...(cambios.cantidad !== undefined ? { cantidad: String(cambios.cantidad) } : {}),
						...(cambios.importeUnitario !== undefined
							? { importeUnitario: String(cambios.importeUnitario) }
							: {}),
						...(cambios.detalle !== undefined ? { detalle: cambios.detalle ?? '' } : {}),
						...(cambios.comentario !== undefined ? { comentario: cambios.comentario ?? '' } : {})
					}
		);
	}

	function agregarLineaBorradorNueva(datos: {
		codigo: string;
		cantidad: number;
		importeUnitario: number;
		detalle?: string | null;
		comentario?: string | null;
	}) {
		lineasBorradorNueva = [
			...lineasBorradorNueva,
			{
				key: duplicadorNueva++,
				codigo: datos.codigo,
				cantidad: String(datos.cantidad),
				importeUnitario: String(datos.importeUnitario),
				detalle: datos.detalle ?? '',
				comentario: datos.comentario ?? ''
			}
		];
	}

	function quitarLineaBorradorNueva(linea: { key: number }) {
		lineasBorradorNueva = lineasBorradorNueva.filter((item) => item.key !== linea.key);
	}

	async function crearFacturaDesdeModal() {
		const base = documentoNueva;
		if (!base || creandoFactura) return;
		const servicio = servicioNuevo;
		if (!servicio) {
			error = 'Elegí un servicio con el buscador';
			return;
		}
		if (!periodoFacturacion) {
			error = 'Configurá el período en proceso en el panel de variables antes de facturar';
			return;
		}
		if (!base.fecha) {
			error = 'Asigná la fecha de la factura';
			return;
		}
		creandoFactura = true;
		error = null;
		try {
			const creada = await crearFacturaManual({
				servicioId: servicio.id,
				periodo: periodoFacturacion,
				fecha: base.fecha,
				tipoComprobante: base.tipoComprobante ?? '',
				tipoPrecio: base.tipoPrecio ?? '',
				serie: base.serie ?? '',
				moneda: base.moneda === 'USD' ? 'USD' : '$',
				comentarioGeneral: base.comentarioGeneral ?? '',
				idCliente: base.idCliente,
				idCompra: base.idCompra,
				detalleAuxiliar: base.detalleAuxiliar,
				uteVencimiento: base.uteVencimiento,
				informacionAdicional: base.informacionAdicional,
				etiquetaId: base.etiquetaId,
				envioFactura: base.envioFactura,
				lineas: base.lineas.map((linea) => ({
					codigo: linea.codigo.trim(),
					cantidad: Number(linea.cantidad.replace(',', '.')),
					importeUnitario: Number(linea.importeUnitario.replace(',', '.')),
					detalle: linea.detalle?.trim() || null,
					comentario: linea.comentario?.trim() || null
				}))
			});
			modalNueva = false;
			borradorNueva = null;
			servicioNuevo = null;
			lineasBorradorNueva = [];
			aviso = `Factura manual de ${creada.contactoFacturacion} creada (#${creada.id})`;
			await cargar(true);
		} catch (e) {
			error = (e as Error).message;
		} finally {
			creandoFactura = false;
		}
	}

	function cerrarModales() {
		modalFactura = null;
		modalNueva = false;
		borradorNueva = null;
		servicioNuevo = null;
		lineasBorradorNueva = [];
		modalEnvio = false;
		modalPendiente = null;
		motivo = '';
		nuevaVariable = '';
		errorEnvio = null;
	}

	// ---------- Edición rápida ----------

	function empezarEdicion(facturaId: number, lineaId: number, campo: EditCampo, valor: string) {
		if (vista !== 'facturador') return;
		edicion = { facturaId, lineaId, campo };
		borrador = valor;
		popoverCodigo = campo === 'codigo';
	}

	function empezarComentarioGeneral(factura: FacturaListado) {
		if (vista !== 'facturador') return;
		edicionGeneral = factura.id;
		borrador = factura.comentarioGeneral ?? '';
	}

	async function guardarLinea(campo: EditCampo) {
		if (!edicion) return;
		const { facturaId, lineaId } = edicion;
		const valor = borrador;
		edicion = null;
		popoverCodigo = false;

		try {
			if (campo === 'codigo') {
				if (!valor.trim()) return;
				await actualizarLineaFactura(facturaId, lineaId, { codigo: valor });
			} else if (campo === 'detalle') {
				await actualizarLineaFactura(facturaId, lineaId, { detalle: valor.trim() || null });
			} else if (campo === 'comentario') {
				await actualizarLineaFactura(facturaId, lineaId, { comentario: valor.trim() || null });
			} else {
				const numero = Number(valor.replace(',', '.'));
				if (!Number.isFinite(numero) || numero < 0) {
					error = 'El valor debe ser un número mayor o igual a 0';
					return;
				}
				await actualizarLineaFactura(
					facturaId,
					lineaId,
					campo === 'cantidad' ? { cantidad: numero } : { importeUnitario: numero }
				);
			}
			await cargar(true);
		} catch (e) {
			error = (e as Error).message;
		}
	}

	async function guardarComentarioGeneral(facturaId: number) {
		const valor = borrador;
		edicionGeneral = null;
		try {
			await actualizarFactura(facturaId, { comentarioGeneral: valor.trim() || null });
			await cargar(true);
		} catch (e) {
			error = (e as Error).message;
		}
	}

	async function guardarFecha(facturaId: number, texto: string) {
		const fecha = parsearFecha(texto);
		if (fecha.error) {
			// Se descarta el valor inválido y se avisa el motivo.
			edicionFecha = null;
			error = fecha.error;
			return;
		}

		edicionFecha = null;
		try {
			await actualizarFactura(facturaId, { fecha: fecha.iso });
			await cargar(true);
		} catch (e) {
			error = (e as Error).message;
		}
	}

	// ---------- Chips (comprobante, moneda, precio, ID cliente) ----------

	/** Tipos de precio válidos para la moneda elegida (pares moneda→precio). */
	function preciosParaMoneda(codigoMoneda: string | null) {
		const precios = catalogos?.tiposPrecios ?? [];
		if (!codigoMoneda) return precios;

		const moneda = catalogos?.monedas.find((opcion) => opcion.codigo === codigoMoneda);
		if (!moneda) return precios;

		const validos = new Set(
			(catalogos?.monedasTiposPrecio ?? [])
				.filter((par) => par.monedaId === moneda.id)
				.map((par) => par.tipoPrecioId)
		);
		if (validos.size === 0) return precios;
		return precios.filter((precio) => validos.has(precio.id));
	}

	async function cambiarChipFactura(
		factura: FacturaListado,
		campo: 'tipoComprobante' | 'moneda' | 'tipoPrecio',
		valor: string
	) {
		error = null;
		try {
			await actualizarFactura(factura.id, { [campo]: valor });
			// Se refleja en pantalla sin esperar la recarga.
			aplicarCambioFactura(factura.id, { [campo]: valor });

			// Relación moneda → precio: si el precio actual deja de ser válido, se limpia.
			if (campo === 'moneda' && factura.tipoPrecio) {
				const valido = preciosParaMoneda(valor).some((precio) => precio.nombre === factura.tipoPrecio);
				if (!valido) {
					await actualizarFactura(factura.id, { tipoPrecio: null });
					aplicarCambioFactura(factura.id, { tipoPrecio: null });
				}
			}

			await cargar(true);
		} catch (e) {
			error = (e as Error).message;
		}
	}

	function aplicarCambioFactura(id: number, cambios: Partial<FacturaListado>) {
		facturas = facturas.map((factura) => (factura.id === id ? { ...factura, ...cambios } : factura));
	}

	async function alternarEnvioFactura(factura: FacturaListado) {
		if (vista !== 'facturador') return;
		const destino = factura.envioFactura === 'NUNCA' ? 'SIEMPRE' : 'NUNCA';
		const enviar = destino === 'SIEMPRE';
		const confirmado = await confirmar({
			titulo: enviar ? 'Enviar por mail' : 'No enviar por mail',
			mensaje: enviar
				? `¿Marcar la factura de ${factura.contactoFacturacion} para enviar por mail?`
				: `¿Marcar la factura de ${factura.contactoFacturacion} para NO enviar por mail?`,
			detalle: enviar
				? 'Solo cambia esta factura: pasa a "Enviar por mail".'
				: 'Solo cambia esta factura: pasa a "No enviar por mail (DGI directo)" y no se enviará.',
			etiquetaConfirmar: enviar ? 'Enviar por mail' : 'No enviar por mail'
		});
		if (!confirmado) return;

		const anterior = factura.envioFactura;
		error = null;
		aplicarCambioFactura(factura.id, { envioFactura: destino });
		try {
			await actualizarFactura(factura.id, { envioFactura: destino });
		} catch (e) {
			aplicarCambioFactura(factura.id, { envioFactura: anterior });
			error = (e as Error).message;
		}
	}

	async function guardarNovedadFactura(facturaId: number, novedad: string | null) {
		await actualizarFactura(facturaId, { novedad });
		aplicarCambioFactura(facturaId, { novedad });
	}

	/** Recarga sin desmontar la tabla y devuelve el scroll a donde estaba. */
	async function refrescarSinSalto() {
		const y = window.scrollY;
		await cargar(true);
		requestAnimationFrame(() => window.scrollTo({ top: y }));
	}

	function deseleccionarTodas() {
		seleccionadas = [];
	}

	// ---------- Orden manual (solo Bandeja) ----------

	async function guardarOrden(factura: FacturaListado, texto: string) {
		if (vista !== 'bandeja') return;
		const limpio = texto.trim();
		error = null;

		if (limpio === '') {
			if (factura.ordenManual === null) return;
			try {
				await actualizarFactura(factura.id, { ordenManual: null });
				await refrescarSinSalto();
			} catch (e) {
				error = (e as Error).message;
			}
			return;
		}

		const orden = Number(limpio);
		if (!Number.isInteger(orden) || orden < 1 || orden > 9999) {
			error = 'El orden debe ser un número entero entre 1 y 9999';
			return;
		}
		if (orden === factura.ordenManual) return;

		try {
			await actualizarFactura(factura.id, { ordenManual: orden });
			await refrescarSinSalto();
		} catch (e) {
			error = (e as Error).message;
		}
	}

	// ---------- Bandeja: devolver al facturador y exportar ----------

	async function devolverSeleccionadas() {
		if (seleccionadas.length === 0) return;
		const ids = [...seleccionadas];
		ocupado = true;
		error = null;
		aviso = null;
		try {
			const devueltas = await devolverAFacturador(ids);
			// Optimista: salen de la Bandeja sin esperar la recarga.
			facturas = facturas.filter((factura) => !ids.includes(factura.id));
			seleccionadas = [];
			aviso = `${devueltas} ${devueltas === 1 ? 'factura devuelta' : 'facturas devueltas'} al Facturador`;
			await refrescarSinSalto();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			ocupado = false;
		}
	}

	async function generarMultifacturacion() {
		if (seleccionadas.length === 0) return;
		const ids = [...seleccionadas];
		// Mismo orden que la tabla: bloque Prioridad y después los grupos.
		const ordenadas = grupos
			.flatMap((grupo) => grupo.facturas)
			.filter((factura) => ids.includes(factura.id));
		ocupado = true;
		error = null;
		aviso = null;

		try {
			const sinLineas = ordenadas.filter((factura) => factura.lineas.length === 0);
			if (sinLineas.length > 0) {
				throw new Error(`Hay ${sinLineas.length} factura(s) sin líneas`);
			}

			const manuales = ordenadas.filter((factura) => factura.facturadoManual);
			const exportables = ordenadas.filter((factura) => !factura.facturadoManual);
			let resumen: { filas: number; facturas: number } | null = null;
			if (exportables.length > 0) {
				if (!serie.trim()) throw new Error('Configurá la serie en Configuración → Facturación');
				const archivo = nombreArchivo(exportables, hoyIso());
				resumen = descargarPlanilla(exportables, { serie }, archivo);
			}
			const marcadas = await marcarFacturadas(ids);

			facturas = facturas.filter((factura) => !ids.includes(factura.id));
			seleccionadas = [];
			const detalle: string[] = [];
			if (resumen) detalle.push(`${resumen.facturas} factura(s) y ${resumen.filas} línea(s) exportadas`);
			if (manuales.length > 0) detalle.push(`${manuales.length} factura(s) manual(es) sin exportar`);
			detalle.push(`${marcadas} marcada(s) como FACTURADO`);
			aviso = `${detalle.join('. ')}.`;
			await refrescarSinSalto();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			ocupado = false;
		}
	}

	function empezarIdClienteFactura(factura: FacturaListado) {
		if (vista !== 'facturador') return;
		editandoIdCliente = factura.id;
		borradorIdCliente = factura.idCliente === null ? '' : String(factura.idCliente);
	}

	async function guardarIdClienteFactura(factura: FacturaListado) {
		const texto = borradorIdCliente.trim();
		editandoIdCliente = null;

		if (texto !== '' && !/^\d+$/.test(texto)) {
			error = 'El ID de cliente debe ser numérico';
			return;
		}

		try {
			await actualizarFactura(factura.id, { idCliente: texto === '' ? null : Number(texto) });
			aplicarCambioFactura(factura.id, { idCliente: texto === '' ? null : Number(texto) });
			await cargar(true);
		} catch (e) {
			error = (e as Error).message;
		}
	}

	/** Sugerencias de artículo para el popover de código. */
	let sugerenciasCodigo = $derived.by(() => {
		if (!popoverCodigo) return [];
		const texto = borrador.trim().toLowerCase();
		const articulos = (catalogos?.articulos ?? []).filter((articulo) => articulo.activo);
		const coincidencias = texto
			? articulos.filter(
					(articulo) =>
						articulo.codigo.toLowerCase().includes(texto) ||
						articulo.descripcion.toLowerCase().includes(texto)
				)
			: articulos;
		return coincidencias.slice(0, 6);
	});

	// ---------- Estados ----------

	function facturasSeleccionadas() {
		return facturas.filter((factura) => seleccionadas.includes(factura.id));
	}

	// ---------- Variables ----------

	/** Los nombres de variable no distinguen mayúsculas. */
	function claveVariable(nombre: string): string {
		return nombre.trim().toLowerCase();
	}

	function serializarVariables(lista: Variable[]): string {
		return JSON.stringify(
			lista.map((variable) => [claveVariable(variable.nombre), variable.valor ?? ''])
		);
	}

	let variablesSucias = $derived(serializarVariables(variables) !== variablesGuardadas);

	/** El período o la fecha del panel difieren de lo guardado. */
	let configSucias = $derived(
		borradorPeriodo.trim() !== (periodoFacturacion ?? '') ||
			borradorFechaGeneral.trim() !== formatearFecha(fechaGeneralFacturacion)
	);
	let panelSucio = $derived(variablesSucias || configSucias);

	/** Valor cargado para una variable ('' si no tiene). */
	function valorVariable(nombre: string): string {
		const clave = claveVariable(nombre);
		return variables.find((variable) => claveVariable(variable.nombre) === clave)?.valor ?? '';
	}

	/**
	 * Asigna un valor. Si la variable aparece en los textos pero no está en el
	 * catálogo, se agrega al borrador para poder completarla.
	 */
	function asignarValor(nombre: string, valor: string) {
		const clave = claveVariable(nombre);
		const existe = variables.some((variable) => claveVariable(variable.nombre) === clave);
		if (existe) {
			variables = variables.map((variable) =>
				claveVariable(variable.nombre) === clave ? { ...variable, valor } : variable
			);
			return;
		}
		variables = [...variables, { id: 0, nombre: nombre.trim(), valor }];
	}

	/** Variables usadas por las facturas seleccionadas: [clave, nombre visible]. */
	let variablesDelLote = $derived.by(() => {
		const nombres = new Map<string, string>();
		const patron = /\{\{\s*([^{}]+?)\s*\}\}/g;
		for (const factura of facturasSeleccionadas()) {
			const textos = [
				factura.comentarioGeneral,
				factura.detalleAuxiliar,
				factura.informacionAdicional,
				...factura.lineas.flatMap((linea) => [linea.detalle, linea.comentario])
			];
			for (const texto of textos) {
				if (!texto) continue;
				for (const coincidencia of texto.matchAll(patron)) {
					const nombre = coincidencia[1].trim();
					if (nombre) nombres.set(claveVariable(nombre), nombre);
				}
			}
		}
		return [...nombres.entries()].sort(([a], [b]) => a.localeCompare(b));
	});

	/** Variables del lote sin valor cargado. */
	let variablesFaltantesLote = $derived.by(() =>
		variablesDelLote.filter(([clave]) => !valorVariable(clave).trim())
	);

	/** Variables que muestra el panel: catálogo + las usadas por el lote. */
	let variablesPanel = $derived.by(() => {
		const lista = variables.map((variable) => ({
			nombre: variable.nombre,
			valor: variable.valor ?? ''
		}));
		const claves = new Set(lista.map((variable) => claveVariable(variable.nombre)));
		for (const [clave, nombre] of variablesDelLote) {
			if (!claves.has(clave)) lista.push({ nombre, valor: '' });
		}
		return lista;
	});

	function abrirPanelVariables() {
		avisoVariables = null;
		error = null;
		if (!configEditada) {
			borradorPeriodo = periodoFacturacion ?? '';
			borradorFechaGeneral = formatearFecha(fechaGeneralFacturacion);
		}
		if (!posicionInicializada) {
			// El panel mide como máximo 34rem (544px) o el 70% del alto visible.
			const altoPanel = Math.min(window.innerHeight * 0.7, 34 * 16);
			posicionPanel = {
				x: Math.max(12, window.innerWidth - 380),
				y: Math.max(12, window.innerHeight - altoPanel - 12)
			};
			posicionInicializada = true;
		}
		panelVariables = true;
	}

	function alternarPanelVariables() {
		if (panelVariables) {
			panelVariables = false;
			return;
		}
		abrirPanelVariables();
	}

	function iniciarArrastre(evento: PointerEvent) {
		evento.preventDefault();
		const ancho = 360;
		const inicioX = evento.clientX - posicionPanel.x;
		const inicioY = evento.clientY - posicionPanel.y;
		arrastrandoPanel = true;

		const mover = (movimiento: PointerEvent) => {
			posicionPanel = {
				x: Math.min(
					Math.max(0, movimiento.clientX - inicioX),
					Math.max(0, window.innerWidth - ancho)
				),
				y: Math.min(Math.max(0, movimiento.clientY - inicioY), Math.max(0, window.innerHeight - 48))
			};
		};
		const soltar = () => {
			arrastrandoPanel = false;
			window.removeEventListener('pointermove', mover);
			window.removeEventListener('pointerup', soltar);
		};

		window.addEventListener('pointermove', mover);
		window.addEventListener('pointerup', soltar);
	}

	function abrirModalNuevaVariable() {
		nuevaVariable = '';
		errorVariable = null;
		modalNuevaVariable = true;
	}

	function cerrarModalNuevaVariable() {
		modalNuevaVariable = false;
		nuevaVariable = '';
		errorVariable = null;
	}

	async function agregarVariable() {
		if (creandoVariable) return;
		const nombre = nuevaVariable.trim();
		errorVariable = null;

		if (!nombre) {
			errorVariable = 'Escribí el nombre de la variable';
			return;
		}
		if (!/^[\w-]+$/.test(nombre)) {
			errorVariable = 'El nombre solo admite letras, números, guion y guion bajo';
			return;
		}
		if (variables.some((variable) => claveVariable(variable.nombre) === claveVariable(nombre))) {
			errorVariable = 'Esa variable ya existe';
			return;
		}

		creandoVariable = true;
		try {
			// Se persiste al instante: si se recarga la página no se pierde el alta.
			const creada = await crearVariable(nombre);
			if (
				!variables.some(
					(variable) => claveVariable(variable.nombre) === claveVariable(creada.nombre)
				)
			) {
				variables = [
					...variables,
					{ id: creada.id, nombre: creada.nombre, valor: creada.valor ?? '' }
				];
				const previas = JSON.parse(variablesGuardadas) as [string, string][];
				variablesGuardadas = JSON.stringify([
					...previas,
					[claveVariable(creada.nombre), creada.valor ?? '']
				]);
			}
			cerrarModalNuevaVariable();
		} catch (e) {
			errorVariable = (e as Error).message;
		} finally {
			creandoVariable = false;
		}
	}

	function registrarVariableCreada(creada: Variable) {
		if (variables.some((variable) => claveVariable(variable.nombre) === claveVariable(creada.nombre))) {
			return;
		}
		variables = [...variables, { id: creada.id, nombre: creada.nombre, valor: creada.valor ?? '' }];
		const previas = JSON.parse(variablesGuardadas) as [string, string][];
		if (!previas.some(([clave]) => clave === claveVariable(creada.nombre))) {
			variablesGuardadas = JSON.stringify([
				...previas,
				[claveVariable(creada.nombre), creada.valor ?? '']
			]);
		}
	}

	function borrarVariable(nombre: string) {
		const clave = claveVariable(nombre);
		variables = variables.filter((variable) => claveVariable(variable.nombre) !== clave);
	}

	async function guardarPanel() {
		if (guardandoVariables) return;
		error = null;
		avisoVariables = null;

		const tienePeriodo = borradorPeriodo.trim() !== '';
		const tieneFecha = borradorFechaGeneral.trim() !== '';
		let fechaIso: string | null = null;

		if (tienePeriodo || tieneFecha) {
			if (!/^\d{4}-\d{2}$/.test(borradorPeriodo)) {
				error = 'Elegí el período en proceso';
				return;
			}
			const fecha = parsearFecha(borradorFechaGeneral);
			if (fecha.error) {
				error = fecha.error;
				return;
			}
			if (!fecha.iso) {
				error = 'Asigná la fecha general de facturación';
				return;
			}
			fechaIso = fecha.iso;
		}

		guardandoVariables = true;
		try {
			if (fechaIso) {
				const config = await guardarConfiguracionFacturacion({
					periodo: borradorPeriodo,
					fechaGeneral: fechaIso
				});
				periodoFacturacion = config.periodo;
				fechaGeneralFacturacion = config.fechaGeneral;
				borradorFechaGeneral = formatearFecha(config.fechaGeneral);
				configEditada = false;
			}

			const guardadas = await guardarVariables(
				variables.map((variable) => ({ nombre: variable.nombre, valor: variable.valor }))
			);
			variables = guardadas;
			variablesGuardadas = serializarVariables(guardadas);
			avisoVariables = 'Configuración guardada';
		} catch (e) {
			error = (e as Error).message;
		} finally {
			guardandoVariables = false;
		}
	}

	function abrirEnvioABandeja() {
		if (seleccionadas.length === 0) return;

		if (variablesFaltantesLote.length > 0) {
			abrirPanelVariables();
			avisoVariables = `Completá y guardá estas variables antes de enviar: ${variablesFaltantesLote
				.map(([, nombre]) => nombre)
				.join(', ')}`;
			return;
		}

		// La fecha ya viene desde Plantillas; si alguna factura no la tiene, se
		// corrige en la tabla antes de mover el lote.
		const sinFecha = facturasSeleccionadas().filter((factura) => !factura.fecha);
		if (sinFecha.length > 0) {
			error = `Falta la fecha en ${sinFecha.length} ${sinFecha.length === 1 ? 'factura' : 'facturas'}. Editala en la columna Fecha antes de enviar.`;
			return;
		}

		const sinAdjunto = facturasSeleccionadas().filter((factura) => {
			const conteo = conteosDocumentos[factura.id];
			return factura.llevaAdjuntos && conteo !== undefined && conteo.manualesEnvio === 0;
		});
		if (sinAdjunto.length > 0) {
			error = `Estas facturas llevan adjuntos obligatorios y no tienen un archivo manual marcado para enviar: ${sinAdjunto
				.map((factura) => factura.contactoFacturacion)
				.join(', ')}. Usá el botón Archivos de cada fila.`;
			return;
		}

		error = null;
		errorEnvio = null;
		modalEnvio = true;
	}

	async function enviarABandeja() {
		ocupado = true;
		error = null;
		errorEnvio = null;
		try {
			const valores: Record<string, string> = {};
			for (const variable of variables) {
				const valor = (variable.valor ?? '').trim();
				if (valor) valores[variable.nombre] = valor;
			}

			const ids = [...seleccionadas];
			for (const id of ids) {
				await cambiarEstadoFactura(id, { estado: 'BANDEJA', variables: valores });
			}
			seleccionadas = [];
			aviso = `${ids.length} ${ids.length === 1 ? 'factura enviada' : 'facturas enviadas'} a Bandeja`;
			cerrarModales();
			await cargar();
		} catch (e) {
			error = (e as Error).message;
			errorEnvio = (e as Error).message;
		} finally {
			ocupado = false;
		}
	}

	async function marcarPendiente() {
		if (!modalPendiente) return;
		if (!motivo.trim()) {
			error = 'Escribí el motivo por el que queda pendiente';
			return;
		}

		ocupado = true;
		error = null;
		try {
			await cambiarEstadoFactura(modalPendiente.id, { estado: 'PENDIENTE', motivo });
			cerrarModales();
			await cargar();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			ocupado = false;
		}
	}

	async function marcarFacturadoManual() {
		if (!modalFactura || vista !== 'facturador') return;
		const factura = modalFactura;
		const valores: Record<string, string> = {};
		for (const variable of variables) {
			const valor = (variable.valor ?? '').trim();
			if (valor) valores[variable.nombre] = valor;
		}
		await cambiarEstadoFactura(factura.id, {
			estado: 'BANDEJA',
			facturadoManual: true,
			variables: valores
		});
		cerrarModales();
		aviso = `${factura.contactoFacturacion} marcada como facturada manualmente y enviada a Bandeja`;
		await cargar();
	}

	async function alSubirDetallesAutomaticos(resultado: { subidos: number; errores: string[] }) {
		if (resultado.errores.length === 0) {
			modalDetallesAutomaticos = false;
			aviso = `${resultado.subidos} archivo(s) subidos a Drive desde Detalles automáticos.`;
		}
		await cargar(true);
	}

	async function eliminarSeleccionadas() {
		if (seleccionadas.length === 0) return;
		const cantidad = seleccionadas.length;
		const confirmado = await confirmar({
			titulo: 'Eliminar facturas',
			mensaje:
				cantidad === 1
					? '¿Eliminar la factura seleccionada?'
					: `¿Eliminar las ${cantidad} facturas seleccionadas?`,
			tono: 'peligro',
			etiquetaConfirmar: 'Eliminar'
		});
		if (!confirmado) return;

		ocupado = true;
		error = null;
		try {
			await eliminarFacturas(seleccionadas);
			seleccionadas = [];
			cerrarModales();
			await cargar();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			ocupado = false;
		}
	}

	// ---------- Modal de documento (cabecera + auxiliares + líneas) ----------

	/** Normaliza la factura a la forma que consume el modal compartido. */
	function documentoDe(factura: FacturaListado): DocumentoEditable {
		return {
			id: factura.id,
			titulo: factura.idCliente
				? `${factura.contactoFacturacion} (${factura.idCliente})`
				: factura.contactoFacturacion,
			subtitulo: `${etiquetaPeriodo(factura.periodo)} · ${etiquetaEstado(factura.estado)} · ${factura.tipoNumeracion} ${factura.numeracion ?? '—'}`,
			moneda: factura.moneda,
			tipoComprobante: factura.tipoComprobante,
			tipoPrecio: factura.tipoPrecio,
			idCliente: factura.idCliente,
			fecha: factura.fecha,
			serie: factura.serie,
			numero: factura.numero,
			comentarioGeneral: factura.comentarioGeneral,
			idCompra: factura.idCompra,
			detalleAuxiliar: factura.detalleAuxiliar,
			uteVencimiento: factura.uteVencimiento,
			informacionAdicional: factura.informacionAdicional,
			etiquetaId: nombreDestinoFactura(factura) ? factura.etiquetaId : null,
			envioFactura: factura.envioFactura,
			llevaAdjuntos: factura.llevaAdjuntos,
			lineas: factura.lineas.map((linea) => ({
				id: linea.id,
				codigo: linea.codigo,
				descripcion: linea.descripcion,
				detalle: linea.detalle,
				cantidad: linea.cantidad,
				importeUnitario: linea.importeUnitario,
				comentario: linea.comentario
			}))
		};
	}

	let documentoModal = $derived(modalFactura ? documentoDe(modalFactura) : null);

	function textoOpcional(valor: string | number | null): string | null {
		if (typeof valor !== 'string') return null;
		const limpio = valor.trim();
		return limpio === '' ? null : limpio;
	}

	/** Refresca la factura abierta en el modal después de guardar. */
	async function sincronizarModal() {
		await cargar(true);
		modalFactura = facturas.find((factura) => factura.id === modalFactura?.id) ?? null;
	}

	/**
	 * Sincroniza la factura abierta con su plantilla de origen: pide confirmación
	 * (pisa ediciones manuales) y recarga el modal con el resultado.
	 */
	async function sincronizarPlantillaDocumento(): Promise<boolean> {
		if (!modalFactura || vista !== 'facturador') return false;
		const facturaId = modalFactura.id;
		const confirmado = await confirmar({
			titulo: 'Sincronizar con la plantilla',
			mensaje:
				'Se reemplazan la cabecera y las líneas de la factura con los datos actuales de su plantilla de origen. Se pierden los cambios hechos a mano en esta factura.',
			etiquetaConfirmar: 'Sincronizar'
		});
		if (!confirmado) return false;

		sincronizandoPlantilla = true;
		ocupado = true;
		error = null;
		try {
			await sincronizarFacturaConPlantilla(facturaId);
			await sincronizarModal();
			notificar('Factura sincronizada con la plantilla', 'exito');
			return true;
		} catch (e) {
			error = (e as Error).message || 'No se pudo sincronizar la factura con la plantilla';
			return false;
		} finally {
			sincronizandoPlantilla = false;
			ocupado = false;
		}
	}

	async function guardarCabeceraDocumento(campo: CampoDocumento, valor: string | number | null) {
		if (!modalFactura || vista !== 'facturador') return;
		const id = modalFactura.id;
		ocupado = true;
		error = null;

		try {
			const cambios: Parameters<typeof actualizarFactura>[1] = {};
			switch (campo) {
				case 'moneda':
					cambios.moneda = valor === 'USD' ? 'USD' : '$';
					break;
				case 'idCliente':
					cambios.idCliente = typeof valor === 'number' ? valor : null;
					break;
				case 'tipoComprobante':
					cambios.tipoComprobante = textoOpcional(valor);
					break;
				case 'tipoPrecio':
					cambios.tipoPrecio = textoOpcional(valor);
					break;
				case 'fecha':
					cambios.fecha = textoOpcional(valor);
					break;
				case 'serie':
					cambios.serie = textoOpcional(valor);
					break;
				case 'numero':
					cambios.numero = textoOpcional(valor);
					break;
				case 'comentarioGeneral':
					cambios.comentarioGeneral = textoOpcional(valor);
					break;
				case 'idCompra':
					cambios.idCompra = textoOpcional(valor);
					break;
				case 'detalleAuxiliar':
					cambios.detalleAuxiliar = textoOpcional(valor);
					break;
				case 'uteVencimiento':
					cambios.uteVencimiento = textoOpcional(valor);
					break;
				case 'informacionAdicional':
					cambios.informacionAdicional = textoOpcional(valor);
					break;
				case 'etiquetaId':
					cambios.etiquetaId = typeof valor === 'number' ? valor : null;
					break;
				case 'envioFactura':
					cambios.envioFactura = valor === 'NUNCA' ? 'NUNCA' : 'SIEMPRE';
					break;
				case 'llevaAdjuntos':
					cambios.llevaAdjuntos = valor === 'SI';
					break;
			}

			await actualizarFactura(id, cambios);
			await sincronizarModal();

			// Relación moneda → precio: si el precio actual deja de ser válido, se limpia.
			if (campo === 'moneda' && modalFactura?.tipoPrecio) {
				const valido = preciosParaMoneda(modalFactura.moneda).some(
					(precio) => precio.nombre === modalFactura?.tipoPrecio
				);
				if (!valido) {
					await actualizarFactura(id, { tipoPrecio: null });
					await sincronizarModal();
				}
			}
		} catch (e) {
			error = (e as Error).message;
		} finally {
			ocupado = false;
		}
	}

	async function guardarLineaDocumento(lineaId: number, cambios: CambiosLineaDocumento) {
		if (!modalFactura || vista !== 'facturador') return;
		ocupado = true;
		error = null;
		try {
			await actualizarLineaFactura(modalFactura.id, lineaId, cambios);
			await sincronizarModal();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			ocupado = false;
		}
	}

	async function agregarLineaDocumento(datos: {
		codigo: string;
		cantidad: number;
		importeUnitario: number;
		detalle?: string | null;
		comentario?: string | null;
	}) {
		if (!modalFactura || vista !== 'facturador') return;
		ocupado = true;
		error = null;
		try {
			await agregarLineaFactura(modalFactura.id, datos);
			await sincronizarModal();
		} catch (e) {
			error = (e as Error).message;
			throw e;
		} finally {
			ocupado = false;
		}
	}

	async function eliminarLineaDocumento(lineaId: number) {
		if (!modalFactura || vista !== 'facturador') return;
		ocupado = true;
		error = null;
		try {
			await eliminarLineaFactura(modalFactura.id, lineaId);
			await sincronizarModal();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			ocupado = false;
		}
	}

	function marcarPendienteDesdeModal() {
		if (!modalFactura) return;
		modalPendiente = modalFactura;
		motivo = modalFactura.motivoPendiente ?? '';
	}

	function eliminarDesdeModal() {
		if (!modalFactura) return;
		seleccionadas = [modalFactura.id];
		void eliminarSeleccionadas();
	}

	// ---------- Período en proceso ----------

	/** Último día del mes de un período `YYYY-MM`, en ISO. */
	function ultimoDiaDelMes(periodo: string): string {
		const [anio, mes] = periodo.split('-').map(Number);
		if (!anio || !mes) return '';
		return new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10);
	}

	function cambiarBorradorPeriodo(valor: string) {
		const fechaSugeridaAnterior = formatearFecha(ultimoDiaDelMes(borradorPeriodo));
		borradorPeriodo = valor;
		configEditada = true;
		// Si la fecha estaba vacía o era el último día del mes anterior, se
		// propone el último día del mes elegido.
		if (!borradorFechaGeneral.trim() || borradorFechaGeneral.trim() === fechaSugeridaAnterior) {
			borradorFechaGeneral = formatearFecha(ultimoDiaDelMes(valor));
		}
	}

	// ---------- Formato ----------

	function formatearImporte(valor: string, moneda: string | null): string {
		const numero = Number(valor);
		if (!Number.isFinite(numero)) return valor;
		const simbolo = moneda === 'USD' ? 'US$' : '$';
		return `${simbolo} ${formatearNumero(numero)}`;
	}

	function formatearCantidad(valor: string): string {
		return formatearNumero(valor);
	}

	function etiquetaPeriodo(periodo: string): string {
		const [anio, mes] = periodo.split('-');
		const meses = [
			'ENERO',
			'FEBRERO',
			'MARZO',
			'ABRIL',
			'MAYO',
			'JUNIO',
			'JULIO',
			'AGOSTO',
			'SETIEMBRE',
			'OCTUBRE',
			'NOVIEMBRE',
			'DICIEMBRE'
		];
		return `${meses[Number(mes) - 1] ?? mes} ${anio}`;
	}

	/** Etiqueta legible del estado, como en la maqueta. */
	function etiquetaEstado(estado: EstadoFactura): string {
		const etiquetas: Record<EstadoFactura, string> = {
			PROCESO: 'En proceso',
			PENDIENTE: 'Pendiente',
			BANDEJA: 'En bandeja',
			FACTURADO: 'Facturado',
			COBRADO: 'Cobrado',
			ELIMINADO: 'Eliminado'
		};
		return etiquetas[estado] ?? estado;
	}

</script>

<svelte:head>
	<title>CRM — {vista === 'facturador' ? 'Facturador' : 'Bandeja'}</title>
</svelte:head>

<div class="periodo-banner" class:sin-configurar={!periodoFacturacion || !fechaGeneralFacturacion}>
	<div class="periodo-datos">
		<span class="periodo-etiqueta">Período en proceso</span>
		<strong class="periodo-valor">
			{periodoFacturacion ? etiquetaPeriodo(periodoFacturacion) : 'Sin configurar'}
		</strong>
		<span class="periodo-separador" aria-hidden="true">·</span>
		<span class="periodo-etiqueta">Fecha general</span>
		<strong class="periodo-valor">
			{fechaGeneralFacturacion ? formatearFecha(fechaGeneralFacturacion) : 'Sin configurar'}
		</strong>
	</div>
	{#if vista === 'facturador'}
		<button type="button" class="btn-periodo" onclick={abrirPanelVariables}>Cambiar período</button>
	{/if}
</div>

<div class="barra-herramientas">
	<label class="buscador">
		<span>{@html iconos.buscar}</span>
		<input bind:value={busqueda} placeholder="Buscar contacto, código o comentario..." aria-label="Buscar facturas" />
	</label>
	<div class="controles">
		{#if vista === 'facturador'}
			<label class="selector">
				<span class="etiqueta">Estado</span>
				<select bind:value={filtroEstado} aria-label="Filtrar por estado">
					<option value="todos">Todos los estados ({conteosEstado.todos ?? 0})</option>
					{#each ESTADOS_FACTURADOR as estado}
						<option value={estado}>{etiquetaEstado(estado)} ({conteosEstado[estado] ?? 0})</option>
					{/each}
				</select>
			</label>
		{/if}
		<label class="selector">
			<span class="etiqueta">Adjuntos</span>
			<select bind:value={filtroAdjuntos} aria-label="Filtrar por adjuntos">
				<option value="obligatorios_sin_adjuntos">Obligatorios sin adjuntos</option>
				<option value="todos">Todos</option>
				<option value="obligatorios">Solo obligatorios</option>
				<option value="con_archivos">Con 1+ archivos</option>
			</select>
		</label>
		<label class="switch-novedades">
			<input type="checkbox" bind:checked={filtroNovedades} />
			<span class="pista"></span>
			<span>Ver solo novedades</span>
		</label>
		{#if vista === 'facturador'}
			<button
				type="button"
				class="btn-suave detalles-automaticos-boton"
				title={`Facturas sin adjunto: ${facturasSinAdjunto}`}
				onclick={() => (modalDetallesAutomaticos = true)}
			>
				<span class="detalles-icono" aria-hidden="true">{@html iconos.clip}</span>
				Detalles automáticos
				<span class="conteo-sin-adjunto">{facturasSinAdjunto} sin adjunto</span>
			</button>
		{/if}
		{#if vista === 'facturador'}
			<button
				type="button"
				class="btn-suave variables-boton"
				class:con-cambios={variablesSucias}
				onclick={alternarPanelVariables}
			>
				Variables ({variables.length})
				{#if variablesSucias}<span class="punto-cambios" title="Cambios sin guardar"></span>{/if}
			</button>
		{/if}
		{#if vista === 'facturador'}
			<button
				type="button"
				class="btn-suave"
				disabled={importandoPlanilla}
				title="Descargar el modelo de planilla o importar cambios desde una planilla de multifactura"
				onclick={abrirImportacion}
			>
				{importandoPlanilla ? 'Leyendo planilla…' : 'Importar planilla'}
			</button>
			<input
				bind:this={inputImportar}
				type="file"
				accept=".xlsx,.xls"
				hidden
				onchange={alElegirPlanilla}
			/>
		{/if}
		{#if vista === 'bandeja'}
			<button type="button" class="btn-suave" onclick={() => (modalEnviados = true)}>
				Ver Enviados a facturar
			</button>
		{/if}
	</div>
</div>

{#if errorImportacion}
	<p class="mensaje error-mensaje" role="alert">{errorImportacion}</p>
{/if}

{#if error}
	<p class="mensaje error-mensaje" role="alert">{error}</p>
{/if}
{#if aviso}
	<p class="mensaje ok-mensaje" role="status">{aviso}</p>
{/if}

{#if cargando}
	<div class="estado-vacio"><p>Cargando facturas…</p></div>
{:else if tablas.length === 0}
	<div class="estado-vacio">
		<span class="estado-icono">{@html iconos.factura}</span>
		{#if facturas.length > 0}
			<h1>Sin resultados</h1>
			<p>No hay facturas que coincidan con los filtros seleccionados.</p>
		{:else}
			<h1>{vista === 'facturador' ? 'Sin facturas en proceso' : 'Bandeja vacía'}</h1>
			<p>
				{vista === 'facturador'
					? 'Enviá plantillas desde la pestaña Plantillas para generar las facturas del período.'
					: 'Las facturas enviadas desde el Facturador aparecen acá.'}
			</p>
		{/if}
	</div>
{:else}
	{#each tablas as tabla (tabla.id)}
		<div
			class="tabla"
			class:tabla-pendientes={tabla.pendiente}
			role="table"
			aria-label={tabla.pendiente
				? 'Facturas pendientes'
				: vista === 'facturador'
					? 'Facturas en proceso'
					: 'Bandeja de facturas'}
		>
			{#if tabla.pendiente}
				<div class="titulo-tabla-pendientes">Pendientes</div>
			{/if}
			<div class="cabecera-tabla" class:con-orden={vista === 'bandeja'} role="row">
				<span><input type="checkbox" aria-label="Seleccionar todas las facturas" /></span>
				{#if vista === 'bandeja'}<span>Orden</span>{/if}
				<span>Contacto</span>
				<span>Adenda / comentario general</span>
				<span>Código</span>
				<span>Artículo detalle</span>
				<span>Cantidad</span>
				<span>Importe unitario</span>
				<span>Fecha</span>
				<span aria-hidden="true"></span>
			</div>

			{#each tabla.grupos as grupo (grupo.id)}
				<div class="grupo">
					<div
						class="cabecera-grupo"
						style="background: {fondoGrupo(grupo.colorFondo)}; color: {grupo.colorTexto}"
					>
						<input
							type="checkbox"
							checked={grupoSeleccionado(grupo.facturas)}
							onchange={() => seleccionarGrupo(grupo.facturas)}
							aria-label={`Seleccionar grupo ${grupo.nombre}`}
						/>
						<BotonColapsar
							abierto={!estaGrupoCerrado(tabla.id, grupo.id)}
							etiqueta={`grupo ${grupo.nombre}`}
							onclick={() => alternarGrupo(tabla.id, grupo.id)}
						/>
						<span class="etiqueta-grupo">{grupo.nombre}</span>
						<span class="resumen-grupo">
							{grupo.facturas.length} {grupo.facturas.length === 1 ? 'factura' : 'facturas'} ·
							{grupo.facturas.reduce((total, factura) => total + factura.lineas.length, 0)}
							{grupo.facturas.reduce((total, factura) => total + factura.lineas.length, 0) === 1 ? ' línea' : ' líneas'}
						</span>
					</div>

					{#if !estaGrupoCerrado(tabla.id, grupo.id)}
					{#each grupo.facturas as factura (factura.id)}
						{@const conteo = conteosDocumentos[factura.id]}
						{@const conAuxiliares = tieneCamposAuxiliares(factura)}
						<div
							class="fila"
							class:con-orden={vista === 'bandeja'}
							class:seleccionada-fila={seleccionadas.includes(factura.id)}
							class:par={paridad.get(factura.id)}
							role="row"
						>
							<span class="celda">
								<input
									type="checkbox"
									checked={seleccionadas.includes(factura.id)}
									onchange={() => alternarSeleccion(factura.id)}
									aria-label={`Seleccionar ${factura.contactoFacturacion}`}
								/>
							</span>

							{#if vista === 'bandeja'}
								<span class="celda orden">
									<input
										type="text"
										inputmode="numeric"
										class="entrada-orden"
										value={factura.ordenManual ?? ''}
										placeholder="—"
										aria-label={`Orden de ${factura.contactoFacturacion}`}
										title="Número de orden en la Bandeja"
										onblur={(evento) => guardarOrden(factura, evento.currentTarget.value)}
										onkeydown={(evento) => {
											if (evento.key === 'Enter') evento.currentTarget.blur();
										}}
									/>
									{#if factura.ordenManual !== null}
										<button
											type="button"
											class="quitar-orden"
											aria-label={`Quitar el orden de ${factura.contactoFacturacion}`}
											title="Quitar orden"
											onclick={() => guardarOrden(factura, '')}
										>
											×
										</button>
									{/if}
								</span>
							{/if}

							<span class="celda">
								<strong
									class="contacto"
									class:tachado={factura.facturadoManual}
									title={factura.facturadoManual ? 'Facturada manualmente' : undefined}
								>{factura.contactoFacturacion}</strong>
								<span class="chips">
									<ChipSelect
										variante="comprobante"
										valor={factura.tipoComprobante ?? ''}
										opciones={(catalogos?.tiposComprobantes ?? [])
											.filter((opcion) => opcion.activo || opcion.nombre === factura.tipoComprobante)
											.map((opcion) => ({
												valor: opcion.nombre,
												etiqueta: opcion.nombre,
												abreviatura: opcion.abreviatura
											}))}
										placeholder="Comprobante"
										disabled={vista !== 'facturador'}
										ariaLabel={`Tipo de comprobante de ${factura.contactoFacturacion}`}
										onchange={(valor) => cambiarChipFactura(factura, 'tipoComprobante', valor)}
									/>
									<ChipSelect
										variante="moneda"
										valor={factura.moneda}
										opciones={(catalogos?.monedas ?? [])
											.filter((opcion) => opcion.activo || opcion.codigo === factura.moneda)
											.map((opcion) => ({
												valor: opcion.codigo,
												etiqueta: opcion.codigo,
												abreviatura: opcion.codigo
											}))}
										placeholder="Moneda"
										disabled={vista !== 'facturador'}
										ariaLabel={`Moneda de ${factura.contactoFacturacion}`}
										onchange={(valor) => cambiarChipFactura(factura, 'moneda', valor)}
									/>
									<ChipSelect
										variante="precio"
										valor={factura.tipoPrecio ?? ''}
										opciones={preciosParaMoneda(factura.moneda)
											.filter((opcion) => opcion.activo || opcion.nombre === factura.tipoPrecio)
											.map((opcion) => ({
												valor: opcion.nombre,
												etiqueta: opcion.nombre
											}))}
										placeholder="Precio"
										disabled={vista !== 'facturador'}
										ariaLabel={`Tipo de precio de ${factura.contactoFacturacion}`}
										onchange={(valor) => cambiarChipFactura(factura, 'tipoPrecio', valor)}
									/>
									{#if editandoIdCliente === factura.id}
										<input
											class="chip chip-cliente entrada-id"
											type="text"
											inputmode="numeric"
											bind:value={borradorIdCliente}
											placeholder="ID"
											onblur={() => guardarIdClienteFactura(factura)}
											onkeydown={(evento) => {
												if (evento.key === 'Enter') guardarIdClienteFactura(factura);
												if (evento.key === 'Escape') editandoIdCliente = null;
											}}
											aria-label={`ID de cliente de ${factura.contactoFacturacion}`}
										/>
									{:else}
										<button
											type="button"
											class="chip chip-cliente"
											class:sin-id={factura.idCliente === null}
											disabled={vista !== 'facturador'}
											onclick={() => empezarIdClienteFactura(factura)}
											title="Editar ID de cliente"
										>
											{factura.idCliente ?? 'Sin ID'}
										</button>
									{/if}
									{#if nombreDestinoFactura(factura)}
										<span
											class="chip chip-destino"
											title={`Destino del envío: ${nombreDestinoFactura(factura)}`}
										>{nombreDestinoFactura(factura)}</span>
									{/if}
									<ChipAuxiliar
										etiqueta="ID Compra"
										valor={factura.idCompra}
										onclick={() => abrirModal(factura)}
									/>
									<ChipAuxiliar
										etiqueta="Vence"
										valor={formatearFecha(factura.uteVencimiento) || null}
										onclick={() => abrirModal(factura)}
									/>
									<ChipAuxiliar
										etiqueta="Detalle"
										valor={factura.detalleAuxiliar}
										onclick={() => abrirModal(factura)}
									/>
									<ChipAuxiliar
										etiqueta="Info. adicional"
										valor={factura.informacionAdicional}
										onclick={() => abrirModal(factura)}
									/>
								</span>
								{#if factura.estado === 'PENDIENTE' && factura.motivoPendiente}
									<span class="meta motivo-pendiente" title={`Motivo pendiente: ${factura.motivoPendiente}`}>
										{factura.motivoPendiente}
									</span>
								{/if}
							</span>

							<span class="celda comentario">
								{#if edicionGeneral === factura.id}
									<input
										class="entrada"
										bind:value={borrador}
										onblur={() => guardarComentarioGeneral(factura.id)}
										onkeydown={(evento) => {
											if (evento.key === 'Enter') guardarComentarioGeneral(factura.id);
											if (evento.key === 'Escape') edicionGeneral = null;
										}}
										aria-label="Comentario general"
									/>
								{:else}
									<TooltipTexto texto={factura.comentarioGeneral} bloque>
										<button
											type="button"
											class="texto-editable"
											onclick={() => empezarComentarioGeneral(factura)}
											disabled={vista !== 'facturador'}
										>
											{factura.comentarioGeneral ?? '—'}
										</button>
									</TooltipTexto>
								{/if}
							</span>

							<div class="col-lineas">
								{#each factura.lineas as linea (linea.id)}
									{@const enEdicion =
										edicion?.facturaId === factura.id &&
										edicion?.lineaId === linea.id &&
										edicion?.campo === 'codigo'}
									<span class="sub celda-editable">
										{#if enEdicion}
											<input
												class="entrada"
												bind:value={borrador}
												oninput={() => (popoverCodigo = true)}
												onblur={() => guardarLinea('codigo')}
												onkeydown={(evento) => {
													if (evento.key === 'Enter') guardarLinea('codigo');
													if (evento.key === 'Escape') {
														edicion = null;
														popoverCodigo = false;
													}
												}}
												aria-label="Código de artículo"
											/>
											{#if popoverCodigo && sugerenciasCodigo.length > 0}
												<div class="popover">
													{#each sugerenciasCodigo as articulo (articulo.id)}
														<button
															type="button"
															onmousedown={(evento) => {
																evento.preventDefault();
																borrador = articulo.codigo;
																void guardarLinea('codigo');
															}}
														>
															<strong>{articulo.codigo}</strong>
															<span>{articulo.descripcion}</span>
														</button>
													{/each}
												</div>
											{/if}
										{:else}
											<button
												type="button"
												class="texto-editable codigo"
												title={linea.descripcion}
												onclick={() => empezarEdicion(factura.id, linea.id, 'codigo', linea.codigo)}
												disabled={vista !== 'facturador'}
											>
												{linea.codigo}
											</button>
										{/if}
									</span>
								{/each}
							</div>

							<div class="col-lineas">
								{#each factura.lineas as linea (linea.id)}
									{@const editando =
										edicion?.facturaId === factura.id &&
										edicion?.lineaId === linea.id &&
										edicion?.campo === 'detalle'}
									<span class="sub celda-editable">
										{#if editando}
											<input
												class="entrada"
												bind:value={borrador}
												onblur={() => guardarLinea('detalle')}
												onkeydown={(evento) => {
													if (evento.key === 'Enter') guardarLinea('detalle');
													if (evento.key === 'Escape') edicion = null;
												}}
												aria-label="Detalle del artículo"
											/>
										{:else}
											<button
												type="button"
												class="texto-editable"
												onclick={() => empezarEdicion(factura.id, linea.id, 'detalle', linea.detalle ?? '')}
												disabled={vista !== 'facturador'}
											>
												{linea.detalle ?? '—'}
											</button>
										{/if}
									</span>
								{/each}
							</div>

							<div class="col-lineas">
								{#each factura.lineas as linea (linea.id)}
									{@const editando =
										edicion?.facturaId === factura.id &&
										edicion?.lineaId === linea.id &&
										edicion?.campo === 'cantidad'}
									<span class="sub celda-editable">
										{#if editando}
											<input
												class="entrada numero"
												bind:value={borrador}
												onblur={() => guardarLinea('cantidad')}
												onkeydown={(evento) => {
													if (evento.key === 'Enter') guardarLinea('cantidad');
													if (evento.key === 'Escape') edicion = null;
												}}
												aria-label="Cantidad"
											/>
										{:else}
											<button
												type="button"
												class="texto-editable"
												onclick={() => empezarEdicion(factura.id, linea.id, 'cantidad', linea.cantidad)}
												disabled={vista !== 'facturador'}
											>
												{formatearCantidad(linea.cantidad)}
											</button>
										{/if}
									</span>
								{/each}
							</div>

							<div class="col-lineas">
								{#each factura.lineas as linea (linea.id)}
									{@const editando =
										edicion?.facturaId === factura.id &&
										edicion?.lineaId === linea.id &&
										edicion?.campo === 'importe'}
									<span class="sub celda-editable">
										{#if editando}
											<input
												class="entrada numero"
												bind:value={borrador}
												onblur={() => guardarLinea('importe')}
												onkeydown={(evento) => {
													if (evento.key === 'Enter') guardarLinea('importe');
													if (evento.key === 'Escape') edicion = null;
												}}
												aria-label="Importe unitario"
											/>
										{:else}
											<button
												type="button"
												class="texto-editable importe"
												onclick={() => empezarEdicion(factura.id, linea.id, 'importe', linea.importeUnitario)}
												disabled={vista !== 'facturador'}
											>
												{formatearImporte(linea.importeUnitario, factura.moneda)}
											</button>
										{/if}
									</span>
								{/each}
							</div>

							<span class="celda">
								{#if edicionFecha === factura.id}
									<input
										class="entrada"
										type="text"
										inputmode="numeric"
										bind:value={borradorFecha}
										placeholder="dd/mm/aaaa"
										onblur={() => guardarFecha(factura.id, borradorFecha)}
										onkeydown={(evento) => {
											if (evento.key === 'Enter') guardarFecha(factura.id, borradorFecha);
											if (evento.key === 'Escape') edicionFecha = null;
										}}
										aria-label="Fecha de la factura"
									/>
								{:else}
									<button
										type="button"
										class="texto-editable"
										onclick={() => {
											borradorFecha = formatearFecha(factura.fecha);
											edicionFecha = factura.id;
										}}
										disabled={vista !== 'facturador'}
										title="Editar fecha"
									>
										{formatearFecha(factura.fecha) || '—'}
									</button>
								{/if}
							</span>

							<span class="celda acciones-agrupadas">
								<BotonNovedad
									novedad={factura.novedad}
									titulo="Novedad de la factura"
									referencia={factura.contactoFacturacion}
									soloLectura={vista !== 'facturador'}
									onGuardar={(texto) => guardarNovedadFactura(factura.id, texto)}
								/>
								<span class="archivos-fila">
									{#if factura.llevaAdjuntos}
										<button
											type="button"
											class="btn-archivos obligatorio"
											class:pendiente={(conteo?.manualesEnvio ?? 0) === 0}
											title={`Archivos de la factura: ${conteo?.total ?? 0} cargado(s). ${(conteo?.manualesEnvio ?? 0) === 0 ? 'Falta un archivo manual marcado para enviar.' : 'Adjunto obligatorio listo.'}`}
											onclick={() => (archivosFactura = factura)}
										>
											{@html iconos.clip}
											<b>{conteo?.total ?? 0}</b>
											{#if (conteo?.manualesEnvio ?? 0) === 0}<span class="alerta-adjunto">!</span>{/if}
										</button>
									{:else if (conteo?.total ?? 0) > 0}
										<span
											class="badge-archivos"
											title={`${conteo?.total ?? 0} archivo(s) cargado(s) en el modal de la factura`}
										>
											{@html iconos.clip} {conteo?.total}
										</span>
									{:else}
										<span class="sin-archivos">—</span>
									{/if}
								</span>
								<IndicadorEnvio
									envioFactura={factura.envioFactura}
									alcance={vista === 'facturador' ? 'solo esta factura' : undefined}
									onToggle={vista === 'facturador' ? () => void alternarEnvioFactura(factura) : undefined}
								/>
								{#if vista === 'facturador'}
									<button
										type="button"
										class="btn-icono"
										aria-label={`Copiar ${factura.contactoFacturacion}`}
										title="Copiar factura"
										disabled={copiandoId === factura.id}
										onclick={() => void copiarFacturaFila(factura)}
									>
										{@html iconos.copiar}
									</button>
								{/if}
								<button
									type="button"
									class="btn-icono"
									class:con-auxiliares={conAuxiliares}
									aria-label={`Editar ${factura.contactoFacturacion}`}
									title="Editar factura"
									onclick={() => abrirModal(factura)}
								>
									{@html iconos.lapiz}
									{#if conAuxiliares}<PuntoAuxiliar />{/if}
								</button>
							</span>
						</div>
					{/each}
				{/if}
			</div>
		{/each}
		</div>
	{/each}
{/if}

{#if vista === 'facturador'}
	<button
		type="button"
		class="btn-nueva-factura"
		aria-label="Nueva factura"
		title="Nueva factura manual (sin plantilla)"
		onclick={() => void abrirNuevaFactura()}
	>
		{@html iconos.agregar}
	</button>
{/if}

{#if seleccionadas.length > 0}
	<BarraLotes
		etiqueta={`${seleccionadas.length} ${seleccionadas.length === 1 ? 'factura seleccionada' : 'facturas seleccionadas'}`}
	>
			{#if vista === 'facturador'}
				<button type="button" class="lote-accion" onclick={abrirEnvioABandeja} disabled={ocupado}>
					<span class="lote-icono">{@html iconos.enviar}</span>
					<span class="lote-etiqueta">Enviar a Bandeja</span>
				</button>
			{:else}
				<button type="button" class="lote-accion" onclick={devolverSeleccionadas} disabled={ocupado}>
					<span class="lote-icono">{@html iconos.enviar}</span>
					<span class="lote-etiqueta">Devolver a Facturador</span>
				</button>
				<button
					type="button"
					class="lote-accion"
					disabled
					title="Próximamente"
					aria-disabled="true"
				>
					<span class="lote-icono">{@html iconos.factura}</span>
					<span class="lote-etiqueta">Facturar API</span>
				</button>
				<button
					type="button"
					class="lote-accion"
					onclick={generarMultifacturacion}
					disabled={ocupado}
				>
					<span class="lote-icono">{@html iconos.descargar}</span>
					<span class="lote-etiqueta">Generar Multifacturación</span>
				</button>
				<button type="button" class="lote-accion" onclick={deseleccionarTodas}>
					<span class="lote-icono">{@html iconos.equis}</span>
					<span class="lote-etiqueta">Deseleccionar todos</span>
				</button>
			{/if}
			<button type="button" class="lote-accion" onclick={eliminarSeleccionadas} disabled={ocupado}>
				<span class="lote-icono">{@html iconos.papelera}</span>
				<span class="lote-etiqueta">Eliminar</span>
			</button>
	</BarraLotes>
{/if}

<!-- Importar multifactura desde Excel: descargar modelo o importar cambios -->
{#if modalImportar}
	<div
		class="fondo-importar"
		role="presentation"
		use:cerrarAlClicFondo={() => (modalImportar = false)}
		onclick={(evento) => evento.stopPropagation()}
		onkeydown={(evento) => evento.stopPropagation()}
	>
		<div class="modal-importar" role="dialog" aria-modal="true" tabindex="-1" aria-label="Importar planilla de facturación" onclick={(evento) => evento.stopPropagation()} onkeydown={(evento) => evento.stopPropagation()}>
			<header class="modal-importar-cab">
				<div>
					<span class="modal-importar-etq">MULTIFACTURACIÓN</span>
					<h2>Importar planilla de facturación</h2>
					<p>Descargá el modelo con ejemplos o subí tu planilla mensual.</p>
				</div>
				<button type="button" class="modal-importar-cerrar" aria-label="Cerrar" onclick={() => (modalImportar = false)}>×</button>
			</header>
			<div class="modal-importar-opciones">
				<button type="button" class="modal-importar-opcion" onclick={descargarModeloPlanilla}>
					<strong>Descargar modelo</strong>
					<small>Los 17 encabezados del modelo y 4 filas de ejemplo para completar.</small>
				</button>
				<button type="button" class="modal-importar-opcion" disabled={importandoPlanilla} onclick={elegirArchivoImportar}>
					<strong>Importar cambios</strong>
					<small>Seleccioná un archivo .xlsx o .xls de tu equipo. Se comparan las facturas y solo se aplican las diferencias.</small>
				</button>
			</div>
			<p class="modal-importar-nota">
				La primera hoja debe tener los encabezados del modelo (17 columnas). <strong>Contacto: nombre / Mostrar como</strong> y
				<strong>Artículo: código</strong> son obligatorios; <strong>Número</strong> agrupa las líneas de una misma
				factura. Si una factura de la planilla no tiene parecida en el Facturador se propone darla de alta.
			</p>
		</div>
	</div>
{/if}

<!-- Importar multifactura desde Excel: comparación y sustitución/alta -->
{#if importacion}
	<ModalImportarFacturas
		comparadas={importacion.comparadas}
		servicios={servicios.map((s) => ({ id: s.id, contactoFacturacion: s.contactoFacturacion }))}
		nombreArchivo={importacion.nombreArchivo}
		onCerrar={() => (importacion = null)}
		onAplicar={sustituirImportadas}
	/>
{/if}

<!-- Histórico de envíos a facturar (solo Bandeja) -->
{#if modalEnviados}
	<ModalEnviadosFacturar onCerrar={() => (modalEnviados = false)} />
{/if}

<!-- Modal de edición de la factura: cabecera, auxiliares y líneas -->
{#if documentoModal}
	<ModalDocumento
		documento={documentoModal}
		articulos={catalogos?.articulos ?? []}
		opcionesMoneda={(catalogos?.monedas ?? []).map((moneda) => moneda.codigo)}
		opcionesComprobante={(catalogos?.tiposComprobantes ?? []).map((comprobante) => comprobante.nombre)}
		opcionesPrecio={preciosParaMoneda(documentoModal.moneda).map((precio) => precio.nombre)}
		opcionesEtiqueta={opcionesEtiquetaFactura()}
		servicio={servicioDeFactura(modalFactura)}
		onServicioCambiado={() => {
			if (modalFactura?.servicioId) void cargarEtiquetasFactura(modalFactura.servicioId);
		}}
		variables={variables.map((variable) => variable.nombre)}
		onVariableCreada={registrarVariableCreada}
		soloLectura={vista !== 'facturador'}
		{ocupado}
		{error}
		etiquetas={[
			{ etiqueta: 'Gestión', valor: modalFactura?.tipoGestion ?? '' },
			{ etiqueta: 'Cliente', valor: modalFactura?.tipoCliente ?? '' },
			{ etiqueta: 'Cobranza', valor: modalFactura?.modalidadCobranza ?? '' },
			{ etiqueta: 'Facturación', valor: modalFactura?.tipoGestionFacturacion ?? '' }
		]}
		documentosEntidad={modalFactura
			? {
					modulo: 'FACTURACION',
					entidadTipo: 'FACTURA',
					entidadId: modalFactura.id,
					periodo: modalFactura.periodo,
					mostrarEnvioPorCorreo: true,
					onCambio: () => {
						if (modalFactura) void refrescarConteo(modalFactura.id);
					}
				}
			: undefined}
		onCerrar={cerrarModales}
		onCabecera={guardarCabeceraDocumento}
		onLinea={guardarLineaDocumento}
		onAgregar={agregarLineaDocumento}
		onEliminar={eliminarLineaDocumento}
		onMarcarPendiente={vista === 'facturador' && modalFactura?.estado !== 'PENDIENTE'
			? marcarPendienteDesdeModal
			: undefined}
		onFacturadoManual={vista === 'facturador' ? marcarFacturadoManual : undefined}
		onEliminarDocumento={vista === 'facturador' ? eliminarDesdeModal : undefined}
		onSincronizarPlantilla={vista === 'facturador' && modalFactura?.plantillaId != null
			? sincronizarPlantillaDocumento
			: undefined}
		{sincronizandoPlantilla}
		mostrarAdjuntoObligatorio={true}
		tituloTachado={modalFactura?.facturadoManual === true}
	/>
{/if}

{#if modalNueva && documentoNueva}
	<ModalDocumento
		documento={documentoNueva}
		articulos={catalogos?.articulos ?? []}
		opcionesMoneda={(catalogos?.monedas ?? []).map((moneda) => moneda.codigo)}
		opcionesComprobante={(catalogos?.tiposComprobantes ?? []).map((comprobante) => comprobante.nombre)}
		opcionesPrecio={preciosParaMoneda(documentoNueva.moneda).map((precio) => precio.nombre)}
		opcionesEtiqueta={etiquetasPropias(etiquetasFactura, documentoNueva.etiquetaId)}
		variables={variables.map((variable) => variable.nombre)}
		modoCreacion
		servicios={servicios}
		servicioSeleccionadoId={servicioNuevo?.id ?? null}
		periodoFacturacion={periodoFacturacionNueva}
		creando={creandoFactura}
		{ocupado}
		{error}
		onSeleccionarServicio={elegirServicioNueva}
		onCerrar={cerrarModales}
		onCabecera={cabeceraNueva}
		onLinea={() => {}}
		onAgregar={() => {}}
		onEliminar={() => {}}
		onLineaBorrador={lineaBorradorNueva}
		onAgregarBorrador={agregarLineaBorradorNueva}
		onQuitarBorrador={quitarLineaBorradorNueva}
		onCrear={crearFacturaDesdeModal}
	/>
{/if}

{#if archivosFactura}
	<ModalDocumentosFactura
		facturaId={archivosFactura.id}
		contacto={archivosFactura.contactoFacturacion}
		referencia={archivosFactura.serie && archivosFactura.numero
			? `${archivosFactura.serie}-${archivosFactura.numero}`
			: archivosFactura.periodo}
		periodo={archivosFactura.periodo}
		obligatorio={archivosFactura.llevaAdjuntos}
		onCerrar={() => (archivosFactura = null)}
		onCambio={refrescarArchivosFactura}
	/>
{/if}

{#if vista === 'facturador' && modalDetallesAutomaticos}
	<ModalDetallesAutomaticos
		{facturas}
		{conteosDocumentos}
		onCerrar={() => (modalDetallesAutomaticos = false)}
		onSubido={alSubirDetallesAutomaticos}
	/>
{/if}

<!-- Modal de envío a Bandeja -->
{#if modalEnvio}
	<div
		class="fondo-modal"
		role="presentation"
		tabindex="-1"
		use:cerrarAlClicFondo={cerrarModales}
		onkeydown={(evento) => {
			if (evento.key === 'Escape') cerrarModales();
		}}
	>
		<div class="modal" role="dialog" aria-modal="true" tabindex="-1" aria-label="Enviar a Bandeja" onclick={(evento) => evento.stopPropagation()} onkeydown={(evento) => evento.stopPropagation()}>
			<header class="modal-cabecera">
				<h2>Enviar a Bandeja</h2>
				<button type="button" class="btn-cerrar" aria-label="Cerrar" onclick={cerrarModales}>×</button>
			</header>

			<div class="modal-cuerpo">
				{#if errorEnvio}
					<p class="mensaje error-mensaje" role="alert">{errorEnvio}</p>
				{/if}

				<p class="meta">
					Se aplica la fecha de cada factura y se sustituyen las variables de los comentarios.
				</p>

				{#if variablesDelLote.length > 0}
					<p class="meta">
						Variables del lote ({variablesDelLote.length} de {variablesDelLote.length} completas):
					</p>
					<ul class="lista-variables-lote">
						{#each variablesDelLote as [clave, nombre] (clave)}
							<li>
								<span>{nombre}</span>
								<strong>{valorVariable(clave)}</strong>
							</li>
						{/each}
					</ul>
					<p class="meta">
						Si necesitás cambiarlas, cerrá este aviso y editá el panel de Variables.
					</p>
				{/if}
			</div>

			<footer class="modal-pie">
				<button type="button" class="btn-secundario" onclick={cerrarModales} disabled={ocupado}>Cancelar</button>
				<button type="button" class="btn-primario" onclick={enviarABandeja} disabled={ocupado}>
					{ocupado ? 'Enviando…' : 'Enviar a Bandeja'}
				</button>
			</footer>
		</div>
	</div>
{/if}

<!-- Modal de pendiente -->
{#if modalPendiente}
	<div
		class="fondo-modal"
		role="presentation"
		tabindex="-1"
		use:cerrarAlClicFondo={cerrarModales}
		onkeydown={(evento) => {
			if (evento.key === 'Escape') cerrarModales();
		}}
	>
		<div class="modal" role="dialog" aria-modal="true" tabindex="-1" aria-label="Marcar pendiente" onclick={(evento) => evento.stopPropagation()} onkeydown={(evento) => evento.stopPropagation()}>
			<header class="modal-cabecera">
				<h2>Marcar pendiente</h2>
				<button type="button" class="btn-cerrar" aria-label="Cerrar" onclick={cerrarModales}>×</button>
			</header>

			<div class="modal-cuerpo">
				<label class="campo ancho">
					<span>Motivo</span>
					<textarea rows="3" bind:value={motivo} placeholder="Por qué no se pudo facturar o qué trámite falta"></textarea>
				</label>
			</div>

			<footer class="modal-pie">
				<button type="button" class="btn-secundario" onclick={cerrarModales} disabled={ocupado}>Cancelar</button>
				<button type="button" class="btn-primario" onclick={marcarPendiente} disabled={ocupado}>Guardar</button>
			</footer>
		</div>
	</div>
{/if}

<!-- Panel flotante de variables: solo en el Facturador. -->
{#if vista === 'facturador' && panelVariables}
	<aside
		class="panel-variables"
		class:arrastrando={arrastrandoPanel}
		style="left: {posicionPanel.x}px; top: {posicionPanel.y}px"
		aria-label="Variables de la facturación"
	>
		<header class="panel-cabecera">
			<button
				type="button"
				class="panel-agarre"
				aria-label="Arrastrar para mover"
				title="Arrastrar para mover"
				onpointerdown={iniciarArrastre}
			>
				⠿
			</button>
			<h2>Variables y período</h2>
			<button
				type="button"
				class="btn-cerrar"
				aria-label="Cerrar variables"
				onclick={() => (panelVariables = false)}
				onpointerdown={(evento) => evento.stopPropagation()}
			>
				×
			</button>
		</header>

		<div class="panel-cuerpo">
			{#if error}
				<p class="panel-aviso aviso-error" role="alert">{error}</p>
			{:else if avisoVariables}
				<p class="panel-aviso" class:aviso-error={variablesFaltantesLote.length > 0} role="status">
					{avisoVariables}
				</p>
			{/if}

			<div class="panel-seccion">
				<span class="panel-seccion-titulo">Período en proceso</span>
				<label class="panel-campo">
					<span>Mes/año</span>
					<input
						type="month"
						value={borradorPeriodo}
						oninput={(evento) => cambiarBorradorPeriodo(evento.currentTarget.value)}
					/>
				</label>
				<label class="panel-campo">
					<span>Fecha general de facturación</span>
					<input
						type="text"
						inputmode="numeric"
						value={borradorFechaGeneral}
						oninput={(evento) => {
							borradorFechaGeneral = evento.currentTarget.value;
							configEditada = true;
						}}
						placeholder="dd/mm/aaaa"
					/>
				</label>
				<p class="panel-ayuda">
					Se aplican a las facturas que se envíen desde Plantillas y quedan guardados.
				</p>
			</div>

			<div class="panel-seccion">
				<span class="panel-seccion-titulo">Variables</span>
				<button
					type="button"
					class="btn-primario btn-agregar-variable"
					onclick={abrirModalNuevaVariable}
				>
					Agregar nuevo
				</button>

				<ul class="lista-variables">
					{#each variablesPanel as variable (variable.nombre)}
						{@const clave = claveVariable(variable.nombre)}
						{@const enLote = variablesDelLote.some(([claveLote]) => claveLote === clave)}
						{@const faltante = enLote && !variable.valor.trim()}
						<li class:faltante>
							<div class="variable-encabezado">
								<span class="nombre-variable">{variable.nombre}</span>
								{#if enLote}<span class="marca-lote">en el lote</span>{/if}
							</div>
							<div class="variable-fila">
								<input
									class="valor-variable"
									value={variable.valor}
									oninput={(evento) => asignarValor(variable.nombre, evento.currentTarget.value)}
									placeholder="Valor a sustituir"
									aria-label={`Valor de ${variable.nombre}`}
								/>
								<button
									type="button"
									class="btn-icono"
									aria-label={`Eliminar ${variable.nombre}`}
									onclick={() => borrarVariable(variable.nombre)}
								>
									{@html iconos.papelera}
								</button>
							</div>
						</li>
					{:else}
						<li class="vacio">Sin variables creadas.</li>
					{/each}
				</ul>
			</div>
		</div>

		<footer class="panel-pie">
			<span class="panel-estado" class:con-cambios={panelSucio}>
				{panelSucio ? 'Cambios sin guardar' : 'Guardado'}
			</span>
			<button
				type="button"
				class="btn-primario"
				onclick={guardarPanel}
				disabled={guardandoVariables || !panelSucio}
			>
				{guardandoVariables ? 'Guardando…' : 'Guardar'}
			</button>
		</footer>
	</aside>
{/if}

<!-- Modal para crear una variable nueva. -->
{#if modalNuevaVariable}
	<ModalPanel
		titulo="Agregar nueva variable"
		etiqueta="VARIABLES"
		compacto
		onCerrar={cerrarModalNuevaVariable}
	>
		{#snippet acciones()}
			<button type="button" class="btn-secundario" onclick={cerrarModalNuevaVariable}>
				Cancelar
			</button>
			<button type="button" class="btn-primario" disabled={creandoVariable} onclick={agregarVariable}>
				{creandoVariable ? 'Creando…' : 'Agregar'}
			</button>
		{/snippet}
		<div class="modal-variable">
			{#if errorVariable}
				<p class="panel-aviso aviso-error" role="alert">{errorVariable}</p>
			{/if}
			<p class="panel-ayuda">
				En los textos se escriben como <code>{'{{nombre}}'}</code> y no distinguen mayúsculas.
				Guardá los valores y se reutilizan en los próximos envíos.
			</p>
			<label class="panel-campo">
				<span>Nombre de la variable</span>
				<input
					bind:value={nuevaVariable}
					placeholder="nueva-variable"
					aria-label="Nombre de la variable"
					disabled={creandoVariable}
					onkeydown={(evento) => {
						if (evento.key === 'Enter') {
							evento.preventDefault();
							agregarVariable();
						}
					}}
				/>
			</label>
		</div>
	</ModalPanel>
{/if}

<style>
	.barra-herramientas { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-bottom: 1.15rem; padding: 1rem 1.15rem; border: 1px solid var(--borde); border-radius: 1rem; background: var(--superficie-panel); }
	.buscador { display: flex; align-items: center; gap: .65rem; width: min(22rem, 100%); padding: .68rem .8rem; border: 1px solid var(--borde); border-radius: .75rem; background: var(--superficie-alta); color: var(--texto); }
	.buscador span { display: grid; width: 1rem; place-items: center; font-size: .8rem; }
	.buscador input { width: 100%; border: 0; outline: 0; background: transparent; color: var(--texto); font: inherit; font-size: .75rem; }
	.controles { display: flex; align-items: center; gap: .8rem; color: var(--texto-suave); font-size: .68rem; white-space: nowrap; }
	.selector { display: grid; gap: 1px; padding: 0; border: 0; background: transparent; }
	.selector .etiqueta { color: var(--texto-suave); font-size: .6rem; font-weight: 800; letter-spacing: .07em; text-transform: uppercase; }
	.selector select { width: 100%; min-height: 2.5rem; appearance: none; padding: .5rem 2rem .5rem .7rem; border: 1px solid var(--borde); border-radius: .7rem; background-color: var(--superficie); background-image: var(--chevron-select); background-repeat: no-repeat; background-position: right .7rem center; background-size: .65rem; color: var(--texto); font: inherit; font-size: .72rem; cursor: pointer; }
	.btn-suave { border: 1px solid var(--borde); border-radius: .7rem; padding: .62rem .85rem; background: var(--superficie-alta); color: var(--texto-suave); font: inherit; font-size: .7rem; font-weight: 700; cursor: pointer; }
	/* Modal chico de importar multifactura: descargar modelo o importar cambios. */
	.fondo-importar { position: fixed; inset: 0; z-index: 94; display: grid; place-items: center; padding: 1rem; background: var(--velo-modal); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); }
	.modal-importar { width: min(560px, 100%); display: grid; gap: .9rem; padding: 1.1rem 1.2rem 1rem; border-radius: 1rem; background: var(--modal-fondo); box-shadow: var(--sombra-modal); }
	.modal-importar-cab { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
	.modal-importar-etq { font-size: .6rem; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: var(--primario-texto); }
	.modal-importar-cab h2 { margin: .15rem 0 0; font-size: 1.15rem; }
	.modal-importar-cab p { margin: .2rem 0 0; color: var(--texto-suave); font-size: .78rem; }
	.modal-importar-cerrar { width: 1.9rem; height: 1.9rem; border-radius: .55rem; border: 1px solid var(--borde); background: var(--superficie-suave); color: var(--texto-suave); cursor: pointer; font-size: 1.1rem; }
	.modal-importar-opciones { display: grid; gap: .6rem; }
	.modal-importar-opcion { display: grid; gap: .15rem; text-align: left; padding: .75rem .9rem; border: 1px solid var(--borde); border-radius: .75rem; background: var(--superficie-alta); cursor: pointer; }
	.modal-importar-opcion:hover { border-color: var(--primario); }
	.modal-importar-opcion:disabled { opacity: .5; cursor: default; }
	.modal-importar-opcion strong { font-size: .86rem; color: var(--texto); }
	.modal-importar-opcion small { font-size: .74rem; color: var(--texto-suave); }
	.modal-importar-nota { margin: 0; font-size: .74rem; line-height: 1.45; color: var(--texto-suave); }
	.modal-importar-nota strong { color: var(--texto); }
	.mensaje { margin: 0 0 1rem; padding: .7rem .9rem; border-radius: .7rem; font-size: .74rem; }
	.error-mensaje { border: 1px solid var(--peligro-borde); background: var(--peligro-tenue); color: var(--peligro-texto); }
	.ok-mensaje { border: 1px solid var(--exito-borde); background: var(--exito-tenue); color: var(--exito-texto); }
	.tabla { overflow: visible; border: 1px solid var(--borde); border-radius: 1rem 1rem 0 0; background: var(--superficie-panel); box-shadow: 0 12px 30px rgba(49, 64, 129, .08); }
	/* Segunda tabla (pendientes): debajo de la principal, separadas por 50px (20px + 30px extra) y con altura automática según su contenido. */
	.tabla + .tabla { margin-top: 50px; height: auto; }
	.titulo-tabla-pendientes { padding: .65rem .8rem; border-bottom: 1px solid var(--borde-suave); border-radius: 1rem 1rem 0 0; background: var(--superficie-alta); color: var(--texto); font-size: .78rem; font-weight: 800; }
	.tabla-pendientes .cabecera-tabla { border-radius: 0; }
	.cabecera-tabla, .fila { display: grid; grid-template-columns: 3.2rem minmax(15rem, 1.35fr) minmax(15rem, 1.6fr) 5.5rem minmax(11rem, 1fr) 5.5rem 8.5rem 7.5rem 10.5rem; align-items: center; }
	.cabecera-tabla.con-orden, .fila.con-orden { grid-template-columns: 3.2rem 3.4rem minmax(15rem, 1.35fr) minmax(15rem, 1.6fr) 5.5rem minmax(11rem, 1fr) 5.5rem 8.5rem 7.5rem 10.5rem; }
	.celda.orden { display: flex; align-items: center; gap: .1rem; }
	.entrada-orden { width: 2rem; padding: .18rem .2rem; border: 1px solid var(--borde-suave); border-radius: .35rem; background: var(--superficie); color: var(--texto); font: inherit; font-size: .68rem; text-align: center; }
	.entrada-orden::placeholder { color: var(--texto-tenue); }
	.quitar-orden { width: 1rem; height: 1rem; padding: 0; border: 0; background: transparent; color: var(--texto-tenue); font-size: .78rem; line-height: 1; cursor: pointer; }
	.quitar-orden:hover { color: var(--peligro-texto); }
	.cabecera-tabla { min-height: 3.1rem; padding: 0 .35rem; border-radius: 1rem 1rem 0 0; background: var(--tabla-gradiente); color: white; font-size: .62rem; font-weight: 800; text-transform: uppercase; }
	.cabecera-tabla span:not(:first-child) { padding-left: .45rem; }
	.cabecera-grupo { position: relative; display: flex; align-items: center; gap: .7rem; min-height: 3.25rem; padding: 0 .35rem; }
	.etiqueta-grupo { padding: .35rem .72rem; border-radius: .55rem; background: rgba(255,255,255,.18); color: inherit; font-size: .68rem; font-weight: 800; }
	.cabecera-grupo input[type='checkbox'] { accent-color: #fff; }
	.resumen-grupo { margin-left: auto; font-size: .68rem; }
	.fila { position: relative; min-height: 2.4rem; padding: var(--fila-padding-y, 2px) .35rem; border-bottom: var(--tabla-linea-grosor, 1px) solid var(--tabla-linea-color, var(--borde-suave)); font-size: .72rem; }
	.fila .celda, .fila .col-lineas { padding-left: .45rem; min-width: 0; }
	.fila { background: var(--fila-impar-fondo, var(--superficie)); color: var(--fila-impar-texto, var(--texto)); }
	.fila.par { background: var(--fila-par-fondo, var(--superficie-suave)); color: var(--fila-par-texto, var(--texto)); }
	/* La selección NO reemplaza el fondo: se marca con un velo tenue encima del
	   color alternado y un anillo interior, así la fila conserva su color. */
	.fila.seleccionada-fila { background-image: linear-gradient(rgba(80,72,245,.14), rgba(80,72,245,.14)); box-shadow: inset 0 0 0 2px var(--primario); }
	.contacto { display: block; font-weight: 700; font-size: .72rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.contacto.tachado { text-decoration: line-through; text-decoration-thickness: 1.5px; }
	/* Chips editables: comprobante, moneda, precio e ID de cliente. */
	.chips { display: flex; align-items: center; gap: .3rem; flex-wrap: wrap; margin-top: .3rem; }
	.chip {
		appearance: none;
		border: 1px solid;
		border-radius: 999px;
		padding: .16rem .55rem;
		background: transparent;
		font: inherit;
		font-size: .6rem;
		font-weight: 700;
		line-height: 1.2;
		cursor: pointer;
	}
	.chip:disabled { opacity: .75; cursor: default; }
	.chip-cliente { border-color: var(--primario-borde); background: var(--primario-tenue); color: var(--primario-texto); }
	.chip-cliente.sin-id { border-style: dashed; border-color: var(--borde); background: var(--superficie-alta); color: var(--texto-tenue); }
	.chip-destino { border-color: var(--marron-borde); background: var(--marron-tenue); color: var(--marron-texto); cursor: default; }

	.chip.entrada-id { width: 4.2rem; text-align: center; }
	.meta { display: block; color: var(--texto-suave); font-size: .62rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.motivo-pendiente { margin-top: .25rem; color: var(--alerta-texto); }
	.comentario { color: var(--texto-suave); font-size: .68rem; line-height: 1.35; overflow: hidden; text-overflow: ellipsis; }
	.col-lineas { display: flex; flex-direction: column; justify-content: center; }
	.sub { display: block; padding: 2px 0; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.celda-editable { position: relative; }
	.texto-editable { display: block; width: 100%; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: text; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.texto-editable:disabled { cursor: default; pointer-events: none; }
	.texto-editable:hover:not(:disabled) { color: var(--primario-texto); text-decoration: underline dotted rgba(80, 72, 245, .45); text-underline-offset: 3px; }
	.texto-editable.codigo { text-decoration: underline dotted rgba(80, 72, 245, .35); text-underline-offset: 3px; }
	.texto-editable.importe { font-size: .78rem; font-weight: 600; }
	.entrada { width: 100%; padding: .16rem .3rem; border: 1px solid var(--primario); border-radius: .35rem; background: var(--superficie); font: inherit; font-size: .7rem; }
	.entrada.numero { text-align: right; }
	.popover { position: absolute; top: 1.35rem; left: 0; z-index: 60; display: grid; width: 17rem; padding: .3rem; border: 1px solid var(--borde); border-radius: .6rem; background: var(--superficie); box-shadow: 0 14px 30px rgba(30, 43, 96, .18); }
	.popover button { display: grid; gap: .1rem; padding: .35rem .45rem; border: 0; border-radius: .4rem; background: transparent; color: var(--texto); text-align: left; font: inherit; font-size: .66rem; cursor: pointer; }
	.popover button:hover { background: var(--primario-tenue); }
	.popover button span { color: var(--texto-suave); }
	input[type='checkbox'] { width: 1rem; height: 1rem; accent-color: var(--foco); cursor: pointer; }
	.acciones-agrupadas { display: flex; align-items: center; justify-content: flex-end; gap: 3px; padding-left: .45rem; }
	.switch-novedades { display: inline-flex; align-items: center; gap: .38rem; color: var(--texto-suave); font-size: .66rem; font-weight: 700; cursor: pointer; user-select: none; white-space: nowrap; }
	.switch-novedades input { position: absolute; opacity: 0; pointer-events: none; }
	.switch-novedades .pista { position: relative; width: 1.8rem; height: 1rem; border-radius: 999px; background: var(--borde); transition: background 160ms ease; flex: 0 0 auto; }
	.switch-novedades .pista::after { content: ''; position: absolute; top: .14rem; left: .14rem; width: .72rem; height: .72rem; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.25); transition: transform 160ms ease; }
	.switch-novedades input:checked + .pista { background: #d97706; }
	.switch-novedades input:checked + .pista::after { transform: translateX(.8rem); }
	.switch-novedades input:focus-visible + .pista { outline: 2px solid var(--foco); outline-offset: 2px; }
	.archivos-fila { display: flex; justify-content: center; }
	.btn-archivos { display: inline-flex; align-items: center; gap: .28rem; min-height: 1.95rem; padding: .28rem .5rem; border: 1px solid var(--borde); border-radius: .55rem; background: var(--superficie-alta); color: var(--texto-suave); font: inherit; font-size: .66rem; font-weight: 800; cursor: pointer; }
	.btn-archivos:hover { border-color: var(--primario-borde); color: var(--primario-texto); }
	.btn-archivos.obligatorio { border-color: var(--primario-borde); background: var(--primario-tenue); color: var(--primario-texto); }
	.btn-archivos.pendiente { border-color: var(--alerta-borde); background: var(--alerta-tenue); color: var(--alerta-texto); }
	.btn-archivos :global(svg), .badge-archivos :global(svg) { width: .9rem; height: .9rem; }
	.badge-archivos { display: inline-flex; align-items: center; gap: .25rem; padding: .22rem .45rem; border-radius: 999px; background: var(--superficie-suave); color: var(--texto-suave); font-size: .62rem; font-weight: 750; }
	.sin-archivos { color: var(--texto-tenue); font-size: .65rem; }
	.alerta-adjunto { display: grid; place-items: center; width: .9rem; height: .9rem; border-radius: 50%; background: var(--alerta-texto); color: var(--superficie); font-size: .6rem; font-weight: 900; }
	.btn-icono { position: relative; display: grid; place-items: center; width: 2.15rem; height: 2.15rem; border: 1px solid var(--borde); border-radius: .65rem; background: transparent; color: var(--texto-suave); font-size: .95rem; cursor: pointer; transition: background 150ms ease, color 150ms ease, border-color 150ms ease; }
	.btn-icono:hover { background: var(--primario-tenue); border-color: var(--borde-fuerte); color: var(--primario-texto); }
	.btn-icono:focus-visible { outline: 2px solid var(--foco); outline-offset: 2px; }
	.btn-icono:disabled { opacity: .45; cursor: default; pointer-events: none; }
	.btn-nueva-factura { position: fixed; right: 1.5rem; bottom: 1.5rem; z-index: 50; display: grid; place-items: center; width: 3.4rem; height: 3.4rem; padding: 0; border: 0; border-radius: 50%; background: var(--primario); color: var(--texto-inverso); font-size: 1.65rem; box-shadow: 0 12px 28px rgba(49, 64, 129, .35); cursor: pointer; transition: transform 150ms ease, box-shadow 150ms ease; }
	.btn-nueva-factura:hover { transform: translateY(-2px); box-shadow: 0 16px 34px rgba(49, 64, 129, .42); }
	.btn-nueva-factura:focus-visible { outline: 2px solid var(--foco); outline-offset: 3px; }

	/* La barra flotante vive en BarraLotes.svelte. */








	.estado-vacio { display: grid; place-items: center; gap: .35rem; min-height: 20rem; padding: 2rem; border: 1px solid var(--borde); border-radius: 1rem; background: var(--superficie-panel); text-align: center; }
	.estado-icono { color: var(--primario-texto); font-size: 2rem; } .estado-vacio h1 { margin: .5rem 0 0; font-size: 1.4rem; } .estado-vacio p { color: var(--texto-suave); font-size: .85rem; }

	.fondo-modal { position: fixed; inset: 0; z-index: 70; display: grid; place-items: center; padding: 1.5rem; background: var(--velo-modal); }
	.modal { display: grid; width: min(44rem, 100%); max-height: 88vh; overflow: auto; border-radius: 1rem; background: var(--modal-fondo); box-shadow: var(--sombra-modal); }
	.modal-cabecera { display: flex; align-items: start; justify-content: space-between; gap: 1rem; padding: 1.1rem 1.25rem; border-bottom: 1px solid var(--borde-suave); }
	.modal-cabecera h2 { margin: 0; font-size: .95rem; }
	.btn-cerrar { border: 0; background: transparent; color: var(--texto-suave); font-size: 1.3rem; line-height: 1; cursor: pointer; }
	.modal-cuerpo { display: grid; gap: .85rem; padding: 1.1rem 1.25rem; }
	.campo { display: grid; gap: .3rem; }
	.campo span { color: var(--texto-suave); font-size: .66rem; font-weight: 700; text-transform: uppercase; }
	.campo textarea { padding: .55rem .65rem; border: 1px solid var(--borde); border-radius: .6rem; background: var(--superficie-alta); color: var(--texto); font: inherit; font-size: .74rem; }
	.campo.ancho { grid-column: 1 / -1; }
	.chip { padding: .3rem .55rem; border: 1px solid var(--borde-suave); border-radius: .5rem; background: var(--superficie-alta); color: var(--texto-suave); font-size: .62rem; }
	.modal-pie { display: flex; justify-content: flex-end; gap: .55rem; padding: 1rem 1.25rem; border-top: 1px solid var(--borde-suave); }
	.btn-primario { border: 0; border-radius: .7rem; padding: .62rem 1rem; background: var(--primario); color: var(--texto-inverso); font: inherit; font-size: .72rem; font-weight: 700; cursor: pointer; }
	.btn-secundario { border: 1px solid var(--borde); border-radius: .7rem; padding: .62rem 1rem; background: var(--superficie-alta); color: var(--texto-suave); font: inherit; font-size: .72rem; font-weight: 700; cursor: pointer; }
	.btn-primario:disabled, .btn-secundario:disabled { opacity: .55; cursor: progress; }
	.btn-agregar-variable { width: 100%; }
	.modal-variable { display: grid; gap: .7rem; }
	.modal-variable code { padding: .05rem .25rem; border-radius: .3rem; background: var(--superficie-alta); color: var(--texto); font-size: .68rem; }
	.lista-variables { display: grid; gap: .3rem; margin: 0; padding: 0; list-style: none; }
	.lista-variables li { display: flex; align-items: center; gap: .5rem; padding: .35rem .5rem; border: var(--lista-linea-grosor, 1px) solid var(--lista-linea-color, var(--borde-suave)); border-radius: .55rem; font-size: .72rem; }
	.nombre-variable { min-width: 7rem; font-weight: 700; }
	.valor-variable { flex: 1; min-width: 6rem; padding: .4rem .5rem; border: 1px solid var(--borde); border-radius: .5rem; background: var(--superficie-alta); color: var(--texto); font: inherit; font-size: .7rem; }
	.lista-variables li.vacio { justify-content: center; color: var(--texto-suave); font-size: .68rem; }
	code { padding: .1rem .3rem; border-radius: .3rem; background: var(--primario-tenue); font-family: ui-monospace, monospace; font-size: .68rem; }

	/* Período en proceso: visible en Facturador y Bandeja. */
	.periodo-banner { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-bottom: .9rem; padding: .75rem 1rem; border: 1px solid var(--primario-borde); border-radius: .9rem; background: var(--accion-gradiente); color: var(--texto-inverso); box-shadow: 0 10px 24px rgba(67, 56, 202, .18); }
	.periodo-datos { display: flex; align-items: center; gap: .55rem; flex-wrap: wrap; }
	.periodo-etiqueta { font-size: .62rem; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; opacity: .78; }
	.periodo-valor { font-size: .92rem; letter-spacing: .01em; }
	.periodo-separador { opacity: .5; }
	.btn-periodo { border: 1px solid rgba(255,255,255,.55); border-radius: .65rem; padding: .45rem .8rem; background: rgba(255,255,255,.12); color: var(--texto-inverso); font: inherit; font-size: .68rem; font-weight: 700; cursor: pointer; }
	.btn-periodo:hover { background: rgba(255,255,255,.22); }
	.periodo-banner.sin-configurar { background: var(--tabla-gradiente-aviso); box-shadow: 0 10px 24px rgba(180, 83, 9, .18); }

	.variables-boton { display: inline-flex; align-items: center; gap: .45rem; }
	.detalles-automaticos-boton { display: inline-flex; align-items: center; gap: .38rem; }
	.detalles-icono { display: grid; place-items: center; }
	.detalles-icono :global(svg) { width: .85rem; height: .85rem; }
	.conteo-sin-adjunto { padding: .1rem .38rem; border-radius: 999px; background: var(--alerta-tenue); color: var(--alerta-texto); font-size: .58rem; font-weight: 800; }
	.punto-cambios { width: .5rem; height: .5rem; border-radius: 50%; background: var(--alerta); }

	/* Panel flotante de variables */
	.panel-variables { position: fixed; z-index: 60; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; width: 22rem; max-height: min(70vh, 34rem); border: 1px solid var(--borde); border-radius: .9rem; background: var(--superficie); box-shadow: 0 22px 50px rgba(19, 27, 56, .3); overflow: hidden; }
	.panel-variables.arrastrando { user-select: none; cursor: grabbing; box-shadow: 0 28px 60px rgba(19, 27, 56, .38); }
	.panel-cabecera { display: flex; align-items: center; gap: .5rem; padding: .65rem .8rem; border-bottom: 1px solid var(--borde-suave); background: var(--superficie-alta); }
	.panel-cabecera h2 { margin: 0; font-size: .82rem; }
	.panel-agarre { padding: 0 .15rem; border: 0; background: transparent; color: var(--texto-tenue); font: inherit; font-size: .95rem; letter-spacing: -.08em; cursor: grab; touch-action: none; }
	.panel-agarre:active { cursor: grabbing; }
	.panel-cabecera .btn-cerrar { margin-left: auto; }
	.panel-cuerpo { display: grid; gap: .7rem; padding: .8rem; overflow: auto; min-height: 0; }
	.panel-seccion { display: grid; gap: .45rem; padding-bottom: .65rem; border-bottom: 1px solid var(--borde-suave); }
	.panel-seccion:last-child { padding-bottom: 0; border-bottom: 0; }
	.panel-seccion-titulo { color: var(--primario-texto); font-size: .6rem; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; }
	.panel-campo { display: grid; gap: .2rem; }
	.panel-campo span { color: var(--texto-suave); font-size: .6rem; font-weight: 700; text-transform: uppercase; }
	.panel-campo input { padding: .45rem .55rem; border: 1px solid var(--borde); border-radius: .55rem; background: var(--superficie-alta); color: var(--texto); font: inherit; font-size: .72rem; }
	.panel-ayuda { margin: 0; color: var(--texto-suave); font-size: .66rem; line-height: 1.45; }
	.panel-aviso { margin: 0; padding: .5rem .6rem; border: 1px solid var(--alerta-borde); border-radius: .55rem; background: var(--alerta-tenue); color: var(--alerta-texto); font-size: .68rem; line-height: 1.4; }
	.panel-aviso.aviso-error { border-color: var(--peligro-borde); background: var(--peligro-tenue); color: var(--peligro-texto); }
	.panel-variables .lista-variables li { display: grid; align-items: stretch; gap: .35rem; }
	.variable-encabezado { display: flex; align-items: center; gap: .4rem; }
	.marca-lote { padding: .08rem .35rem; border: 1px solid var(--primario-borde); border-radius: 999px; background: var(--primario-tenue); color: var(--primario-texto); font-size: .55rem; font-weight: 700; text-transform: uppercase; letter-spacing: .03em; }
	.lista-variables li.faltante { border-color: var(--peligro-borde); background: var(--peligro-tenue); }
	.variable-fila { display: flex; align-items: center; gap: .4rem; }
	.panel-pie { display: flex; align-items: center; justify-content: space-between; gap: .6rem; padding: .6rem .8rem; border-top: 1px solid var(--borde-suave); background: var(--superficie-alta); }
	.panel-estado { color: var(--exito-texto); font-size: .64rem; font-weight: 700; }
	.panel-estado.con-cambios { color: var(--alerta-texto); }
	.lista-variables-lote { display: grid; gap: .25rem; margin: 0; padding: 0; list-style: none; }
	.lista-variables-lote li { display: flex; justify-content: space-between; gap: .6rem; padding: .35rem .5rem; border: var(--lista-linea-grosor, 1px) solid var(--lista-linea-color, var(--borde-suave)); border-radius: .5rem; font-size: .7rem; }

	@media (max-width: 60rem) { .barra-herramientas { align-items: stretch; flex-direction: column; } .controles { justify-content: space-between; flex-wrap: wrap; } .tabla { overflow-x: auto; } .cabecera-tabla, .fila { min-width: 79.5rem; } }
</style>
