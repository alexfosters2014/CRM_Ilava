<script lang="ts">
	/**
	 * Componente: ModalDocumento.
	 *
	 * Modal único para editar una plantilla o una factura completa:
	 * cabecera, campos auxiliares de EFactura y líneas de facturación. Cada
	 * campo guarda al salir (blur) o al cambiar (select), así lo que se ve en el
	 * modal es lo que quedó persistido.
	 *
	 * Alta y baja de líneas son inmediatas y definitivas: las maneja el padre
	 * contra la API (POST/DELETE).
	 */
	import CampoArticulo from './CampoArticulo.svelte';
	import DocumentosEntidad from './DocumentosEntidad.svelte';
	import ModalServicio from './ModalServicio.svelte';
	import { cerrarAlClicFondo } from './cerrar-fondo.ts';
	import { iconos } from './iconos.ts';
	import { confirmar } from './confirmacion.svelte.ts';
	import { notificar } from './notificaciones.svelte.ts';
	import type { ServicioListado } from '#lib/servicios-datos-api/index.ts';
	import { crearVariable, type Variable } from '#lib/servicios-datos-api/index.ts';
	import type {
		Articulo,
		CampoDocumento,
		CambiosLineaDocumento,
		DocumentoEditable,
		LineaDocumento
	} from './documento.ts';
	import { formatearFecha, parsearFecha } from '#lib/servicios/fechas.ts';
	import { formatearNumero } from '#lib/servicios/numeros.ts';
	import { buscarServicios } from '#lib/servicios/busqueda-servicios.ts';

	interface Props {
		documento: DocumentoEditable;
		articulos: Articulo[];
		opcionesMoneda: string[];
		opcionesComprobante: string[];
		opcionesPrecio: string[];
		/** Etiquetas de destino propias del servicio (sin "General"). */
		opcionesEtiqueta?: { id: number; nombre: string }[];
		/** Nombres de variables de facturación disponibles para insertar en la adenda. */
		variables?: string[];
		/** Notifica al padre cuando se crea una variable nueva desde el modal. */
		onVariableCreada?: (variable: Variable) => void;
		/** Servicio asociado al documento; habilita el acceso a editar etiquetas y mails. */
		servicio?: ServicioListado | null;
		/** Se llama cuando cambian etiquetas o mails del servicio desde el modal. */
		onServicioCambiado?: () => void | Promise<void>;
		/** Se llama después de guardar los datos generales del servicio. */
		onServicioGuardado?: () => void | Promise<void>;
		soloLectura?: boolean;
		ocupado?: boolean;
		error?: string | null;
		onCerrar: () => void;
		onCabecera: (campo: CampoDocumento, valor: string | number | null) => void;
		onLinea: (lineaId: number, cambios: CambiosLineaDocumento) => void;
		onAgregar: (datos: {
			codigo: string;
			cantidad: number;
			importeUnitario: number;
			detalle?: string | null;
			comentario?: string | null;
		}) => void | Promise<void>;
		onEliminar: (lineaId: number) => void;
		/** Datos de contexto de solo lectura (gestión, cliente, cobranza, etc.). */
		etiquetas?: { etiqueta: string; valor: string }[];
		/** Si se pasa, muestra la sección de documentos de esa entidad. */
		documentosEntidad?: {
			modulo: 'FACTURACION' | 'COBRANZA' | 'ORDENES_COMPRA' | 'REPORTES';
			entidadTipo: 'FACTURA' | 'COMPROBANTE' | 'ORDEN_COMPRA' | 'SERVICIO';
			entidadId: number;
			periodo?: string | null;
			mostrarEnvioPorCorreo?: boolean;
			onCambio?: () => void;
		};
		/** La plantilla no maneja fecha: la define el envío al Facturador. */
		mostrarFecha?: boolean;
		/** Acciones extra del pie (solo en el Facturador). */
		onMarcarPendiente?: () => void;
		onFacturadoManual?: () => Promise<void> | void;
		onEliminarDocumento?: () => void;
		/**
		 * Sincroniza la factura con su plantilla de origen (solo Facturador).
		 * Devuelve `true` si aplicó la sincronización; `false` si se canceló o falló.
		 */
		onSincronizarPlantilla?: () => boolean | Promise<boolean>;
		sincronizandoPlantilla?: boolean;
		/** Muestra el título tachado (factura facturada manualmente). */
		tituloTachado?: boolean;
		/** Muestra el switch "Adjunto obligatorio" (solo en facturas). */
		mostrarAdjuntoObligatorio?: boolean;
		/**
		 * Modo alta desde cero (factura manual): el título se reemplaza por un
		 * buscador de servicios y el pie muestra "Crear factura".
		 */
		modoCreacion?: boolean;
		/** Servicios donde buscar el cliente de la factura manual. */
		servicios?: ServicioListado[];
		servicioSeleccionadoId?: number | null;
		onSeleccionarServicio?: (servicio: ServicioListado) => void;
		/** Configuración de facturación vigente: periodo en proceso. */
		periodoFacturacion?: string | null;
		/** Persiste el alta. La valida el padre contra la API. */
		onCrear?: () => void | Promise<void>;
		/**
		 * Si se omite, las líneas en modo creación son estado local del modal y
		 * viajan en `documento.lineas` al llamar a `onCrear`.
		 */
		onLineaBorrador?: (linea: { key: number; codigo: string }, cambios: CambiosLineaDocumento) => void;
		/** Agrega una línea borrador del alta (copiar línea). */
		onAgregarBorrador?: (datos: {
			codigo: string;
			cantidad: number;
			importeUnitario: number;
			detalle?: string | null;
			comentario?: string | null;
		}) => void;
		/** Quita una línea borrador del alta. */
		onQuitarBorrador?: (linea: { key: number }) => void;
		/** El alta está en curso: deshabilita botones. */
		creando?: boolean;
	}

	let {
		documento: documentoProp,
		articulos,
		opcionesMoneda,
		opcionesComprobante,
		opcionesPrecio,
		opcionesEtiqueta = [],
		variables = [],
		onVariableCreada,
		servicio = null,
		onServicioCambiado,
		onServicioGuardado,
		soloLectura = false,
		ocupado = false,
		error = null,
		onCerrar,
		onCabecera,
		onLinea,
		onAgregar,
		onEliminar,
		etiquetas = [],
		mostrarFecha = true,
		onMarcarPendiente,
		onFacturadoManual,
		onEliminarDocumento,
		onSincronizarPlantilla,
		sincronizandoPlantilla = false,
		tituloTachado = false,
		mostrarAdjuntoObligatorio = false,
		documentosEntidad,
		modoCreacion = false,
		servicios = [],
		servicioSeleccionadoId = null,
		onSeleccionarServicio,
		periodoFacturacion = null,
		onCrear,
		onLineaBorrador,
		onAgregarBorrador,
		onQuitarBorrador,
		creando = false
	}: Props = $props();

	let documento = $derived(documentoProp);

	// Estado del buscador de servicios (solo modo creación).
	let consultaServicio = $state('');
	let listaAbierta = $state(false);
	let indiceSugerencia = $state(0);
	let servicioElegido = $derived(
		servicios.find((servicio) => servicio.id === servicioSeleccionadoId) ?? null
	);
	let sugerenciasServicio = $derived(
		buscarServicios(servicios, consultaServicio, 40, true)
	);

	let documentoVista = $derived.by((): DocumentoEditable => {
		if (!modoCreacion) return documento;
		return {
			...documento,
			comentarioGeneral:
				borradoresComentario !== null ? borradoresComentario : documento.comentarioGeneral,
			lineas: borradoresCreacion.map((borrador) => ({
				id: borrador.key,
				codigo: borrador.codigo,
				descripcion: '',
				detalle: borrador.detalle,
				comentario: borrador.comentario ?? null,
				cantidad: borrador.cantidad,
				importeUnitario: borrador.importeUnitario
			}))
		};
	});

	$effect(() => {
		if (!listaAbierta) return;
		if (indiceSugerencia >= sugerenciasServicio.length) {
			indiceSugerencia = Math.max(0, sugerenciasServicio.length - 1);
		}
	});

	function escribirConsulta(valor: string) {
		consultaServicio = valor;
		indiceSugerencia = 0;
		listaAbierta = true;
	}

	function elegirServicio(servicio: ServicioListado) {
		consultaServicio = servicio.contactoFacturacion;
		listaAbierta = false;
		errorAlta = null;
		onSeleccionarServicio?.(servicio);
	}

	function cerrarBusquedaServicio() {
		// Al salir sin elegir una coincidencia, vuelve el último servicio elegido.
		consultaServicio = servicioElegido?.contactoFacturacion ?? '';
		listaAbierta = false;
	}

	function tecladoBusquedaServicio(evento: KeyboardEvent) {
		if (evento.key === 'ArrowDown') {
			evento.preventDefault();
			listaAbierta = true;
			if (sugerenciasServicio.length > 0) {
				indiceSugerencia = Math.min(indiceSugerencia + 1, sugerenciasServicio.length - 1);
			}
			return;
		}
		if (evento.key === 'ArrowUp') {
			evento.preventDefault();
			indiceSugerencia = Math.max(indiceSugerencia - 1, 0);
			return;
		}
		if (evento.key === 'Enter') {
			evento.preventDefault();
			const elegido = sugerenciasServicio[indiceSugerencia];
			if (elegido) elegirServicio(elegido);
			return;
		}
		if (evento.key === 'Escape') {
			evento.stopPropagation();
			listaAbierta = false;
		}
	}

	function textoCreacion(
		campo: 'serie' | 'comentarioGeneral',
		valor: string,
		obligatorio = false
	) {
		if (soloLectura) return;
		const limpio = valor.trim();
		if (obligatorio && !limpio) {
			errorAlta = campo === 'serie' ? 'La serie es obligatoria' : 'La adenda / comentario general es obligatoria';
			return;
		}
		errorAlta = null;
		aplicarCabecera(campo, limpio === '' ? null : limpio);
	}

	let textareaAdenda: HTMLTextAreaElement | undefined = $state();
	let variablesExtra = $state<string[]>([]);
	let variablesDisponibles = $derived([
		...variables,
		...variablesExtra.filter(
			(nombre) => !variables.some((existente) => existente.toLowerCase() === nombre.toLowerCase())
		)
	]);
	let modalVariableAbierta = $state(false);
	let modalServicioAbierta = $state(false);
	let nombreVariableNueva = $state('');
	let errorVariableNueva = $state<string | null>(null);
	let creandoVariable = $state(false);

	// Líneas nuevas: borradores locales editables como una planilla. Se
	// persisten al cerrar el modal si todo el documento es válido.
	export interface LineaBorrador {
		key: number;
		codigo: string;
		detalle: string;
		cantidad: string;
		importeUnitario: string;
		comentario?: string | null;
	}
	let borradores = $state<LineaBorrador[]>([]);
	let borradoresCreacion = $state<LineaBorrador[]>([]);
	let siguienteBorrador = -1;
	let cerrando = $state(false);
	let huboCambios = $state(false);
	let errorAlta = $state<string | null>(null);
	let modalFacturadoManual = $state(false);
	let errorFacturadoManual = $state<string | null>(null);
	let procesandoFacturadoManual = $state(false);

	/** Pide al padre sincronizar la factura y descarta borradores solo si aplicó. */
	async function sincronizarPlantilla() {
		if (!onSincronizarPlantilla || ocupado || sincronizandoPlantilla || cerrando) return;
		errorAlta = null;
		try {
			const aplicada = await onSincronizarPlantilla();
			if (aplicada) {
				borradores = [];
				huboCambios = false;
			}
		} catch (e) {
			errorAlta = (e as Error).message || 'No se pudo sincronizar la factura con la plantilla';
		}
	}

	/** Marca que el documento cambió y delega el guardado granular al padre. */
	function aplicarCabecera(campo: CampoDocumento, valor: string | number | null) {
		huboCambios = true;
		if (modoCreacion && campo === 'comentarioGeneral') {
			borradoresComentario = String(valor ?? '');
		}
		onCabecera(campo, valor);
	}

	let borradoresComentario = $state<string | null>(null);

	function aplicarLinea(lineaId: number, cambios: CambiosLineaDocumento) {
		huboCambios = true;
		if (modoCreacion) {
			const indice = borradoresCreacion.findIndex((item) => item.key === lineaId);
			if (indice >= 0) {
				const actual = borradoresCreacion[indice];
				const actualizado: LineaBorrador = {
					...actual,
					...(cambios.codigo !== undefined ? { codigo: cambios.codigo } : {}),
					...(cambios.detalle !== undefined ? { detalle: cambios.detalle ?? '' } : {}),
					...(cambios.comentario !== undefined ? { comentario: cambios.comentario } : {}),
					...(cambios.cantidad !== undefined ? { cantidad: String(cambios.cantidad) } : {}),
					...(cambios.importeUnitario !== undefined
						? { importeUnitario: String(cambios.importeUnitario) }
						: {})
				};
				borradoresCreacion = borradoresCreacion.map((item, i) =>
					i === indice ? actualizado : item
				);
				onLineaBorrador?.(actual, cambios);
			}
			return;
		}
		onLinea(lineaId, cambios);
	}

	let total = $derived.by(() => {
		let suma = 0;
		for (const linea of documentoVista.lineas) {
			const cantidad = Number(linea.cantidad);
			const importe = Number(linea.importeUnitario);
			if (Number.isFinite(cantidad) && Number.isFinite(importe)) suma += cantidad * importe;
		}
		for (const borrador of borradores) {
			const cantidad = Number(borrador.cantidad.replace(',', '.'));
			const importe = Number(borrador.importeUnitario.replace(',', '.'));
			if (Number.isFinite(cantidad) && Number.isFinite(importe)) suma += cantidad * importe;
		}
		return suma;
	});

	let simbolo = $derived(documento.moneda === 'USD' ? 'US$' : '$');

	function formatearImporte(valor: number): string {
		return `${simbolo} ${formatearNumero(valor)}`;
	}

	function etiquetaPeriodo(periodo: string | null): string {
		if (!periodo || !/^\d{4}-\d{2}$/.test(periodo)) return 'Sin período configurado';
		const [anio, mes] = periodo.split('-');
		const meses = [
			'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
			'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
		];
		return `${meses[Number(mes) - 1] ?? mes} ${anio}`;
	}

	/** Inserta `{{nombre}}` en la adenda, en la posición del cursor. */
	function insertarVariable(nombre: string) {
		if (soloLectura || ocupado) return;
		const token = `{{${nombre}}}`;
		const textarea = textareaAdenda;
		if (!textarea) {
			const actual = documento.comentarioGeneral ?? '';
			aplicarCabecera('comentarioGeneral', `${actual}${token}`);
			return;
		}
		const inicio = textarea.selectionStart ?? textarea.value.length;
		const fin = textarea.selectionEnd ?? inicio;
		const nuevo = `${textarea.value.slice(0, inicio)}${token}${textarea.value.slice(fin)}`;
		textarea.value = nuevo;
		const cursor = inicio + token.length;
		textarea.focus();
		textarea.setSelectionRange(cursor, cursor);
		aplicarCabecera('comentarioGeneral', nuevo);
	}

	function abrirModalServicio() {
		if (!servicio || soloLectura || ocupado || cerrando) return;
		modalServicioAbierta = true;
	}

	function cerrarModalServicio() {
		modalServicioAbierta = false;
	}

	async function guardarServicioDesdeModal() {
		modalServicioAbierta = false;
		await onServicioGuardado?.();
	}

	function abrirModalVariable() {
		if (soloLectura || ocupado || cerrando) return;
		nombreVariableNueva = '';
		errorVariableNueva = null;
		modalVariableAbierta = true;
	}

	function cerrarModalVariable() {
		if (creandoVariable) return;
		modalVariableAbierta = false;
		nombreVariableNueva = '';
		errorVariableNueva = null;
	}

	async function crearVariableDesdeModal() {
		if (creandoVariable) return;
		const nombre = nombreVariableNueva.trim();
		errorVariableNueva = null;
		if (!nombre) {
			errorVariableNueva = 'Escribí el nombre de la variable';
			return;
		}
		if (!/^[\w-]+$/.test(nombre)) {
			errorVariableNueva = 'El nombre solo admite letras, números, guion y guion bajo';
			return;
		}
		if (
			variablesDisponibles.some((existente) => existente.toLowerCase() === nombre.toLowerCase())
		) {
			errorVariableNueva = 'Esa variable ya existe';
			return;
		}

		creandoVariable = true;
		try {
			const creada = await crearVariable(nombre);
			if (
				!variablesDisponibles.some(
					(existente) => existente.toLowerCase() === creada.nombre.toLowerCase()
				)
			) {
				variablesExtra = [...variablesExtra, creada.nombre];
			}
			onVariableCreada?.(creada);
			creandoVariable = false;
			cerrarModalVariable();
		} catch (e) {
			errorVariableNueva = (e as Error).message;
		} finally {
			creandoVariable = false;
		}
	}

	/** Guarda un texto al salir, solo si cambió. */
	function guardarTexto(campo: CampoDocumento, valor: string, original: string | null) {
		if (soloLectura) return;
		const limpio = valor.trim();
		if (limpio === (original ?? '').trim()) return;
		aplicarCabecera(campo, limpio === '' ? null : limpio);
	}

	/** Guarda una fecha dd/mm/aaaa al salir. */
	function guardarFecha(valor: string, original: string | null) {
		if (soloLectura) return;
		if (valor.trim() === formatearFecha(original)) return;
		const fecha = parsearFecha(valor);
		if (fecha.error) {
			errorAlta = fecha.error;
			return;
		}
		aplicarCabecera('fecha', fecha.iso);
	}

	/** Guarda la UTE fecha de vencimiento (dd/mm/aaaa). */
	function guardarVencimiento(valor: string, original: string | null) {
		if (soloLectura) return;
		if (valor.trim() === formatearFecha(original)) return;
		const fecha = parsearFecha(valor);
		if (fecha.error) {
			errorAlta = fecha.error;
			return;
		}
		aplicarCabecera('uteVencimiento', fecha.iso);
	}

	function guardarNumeroTexto(
		campo: 'cantidad' | 'importeUnitario' | 'detalle',
		lineaId: number,
		valor: string,
		original: string | null
	) {
		if (soloLectura) return;
		if (campo === 'detalle') {
			const limpio = valor.trim();
			if (limpio === (original ?? '').trim()) return;
			aplicarLinea(lineaId, { detalle: limpio === '' ? null : limpio });
			return;
		}
		const numero = Number(valor.replace(',', '.'));
		if (!Number.isFinite(numero) || numero < 0) {
			errorAlta = 'El valor debe ser un número mayor o igual a 0';
			return;
		}
		if (numero === Number(original)) return;
		aplicarLinea(lineaId, campo === 'cantidad' ? { cantidad: numero } : { importeUnitario: numero });
	}

	function agregarBorrador() {
		if (soloLectura || ocupado || cerrando) return;
		errorAlta = null;
		const nuevo: LineaBorrador = {
			key: siguienteBorrador--,
			codigo: '',
			detalle: '',
			cantidad: '1',
			importeUnitario: '0'
		};
		if (modoCreacion) {
			borradoresCreacion = [...borradoresCreacion, nuevo];
			return;
		}
		borradores = [...borradores, nuevo];
	}

	function quitarBorrador(key: number) {
		if (soloLectura || cerrando) return;
		if (modoCreacion) {
			const borrador = borradoresCreacion.find((item) => item.key === key);
			borradoresCreacion = borradoresCreacion.filter((item) => item.key !== key);
			errorAlta = null;
			if (borrador) onQuitarBorrador?.(borrador);
			return;
		}
		borradores = borradores.filter((item) => item.key !== key);
		errorAlta = null;
	}

	/** Duplica una línea existente como una línea nueva al final. */
	async function copiarLinea(linea: LineaDocumento) {
		if (soloLectura || ocupado || cerrando) return;
		errorAlta = null;
		const cantidad = Number(linea.cantidad);
		const importe = Number(linea.importeUnitario);
		if (!Number.isFinite(cantidad) || !Number.isFinite(importe)) {
			errorAlta = 'La línea tiene valores inválidos y no se puede copiar';
			return;
		}
		if (modoCreacion) {
			const key = siguienteBorrador--;
			const duplicada: LineaBorrador = {
				key,
				codigo: linea.codigo,
				detalle: linea.detalle ?? linea.descripcion ?? '',
				cantidad: String(linea.cantidad),
				importeUnitario: String(linea.importeUnitario),
				comentario: linea.comentario
			};
			borradoresCreacion = [...borradoresCreacion, duplicada];
			onAgregarBorrador?.({
				codigo: duplicada.codigo,
				cantidad,
				importeUnitario: importe,
				detalle: duplicada.detalle,
				comentario: duplicada.comentario
			});
			return;
		}
		try {
			await onAgregar({
				codigo: linea.codigo,
				cantidad,
				importeUnitario: importe,
				detalle: linea.detalle,
				comentario: linea.comentario
			});
			huboCambios = true;
		} catch (e) {
			errorAlta = (e as Error).message || 'No se pudo copiar la línea';
		}
	}

	/** Valida cabecera y todas las líneas antes de cerrar el modal. */
	function validarDocumento(): string | null {
		if (modoCreacion) {
			if (!servicioElegido) return 'Elegí un servicio con el buscador.';
			if (!documento.comentarioGeneral?.trim()) {
				return 'Completá la adenda / comentario general.';
			}
			if (!documento.tipoComprobante?.trim()) return 'Elegí el tipo de comprobante.';
			if (!documento.tipoPrecio?.trim()) return 'Elegí el tipo de precio.';
			if (!documento.moneda?.trim()) return 'Elegí la moneda.';
		}
		const faltantesCabecera: string[] = [];
		if (mostrarFecha && !documento.fecha) faltantesCabecera.push('Fecha');
		if (!documento.tipoComprobante?.trim()) faltantesCabecera.push('Tipo de comprobante');
		if (!documento.tipoPrecio?.trim()) faltantesCabecera.push('Tipo de precio');
		if (!documento.serie?.trim()) faltantesCabecera.push('Serie');
		if (!documento.moneda?.trim()) faltantesCabecera.push('Moneda');
		if (faltantesCabecera.length > 0) {
			return `Completá en Datos de facturación: ${faltantesCabecera.join(', ')}.`;
		}

		const totalLineas = documento.lineas.length + borradores.length;
		if (totalLineas === 0) return 'Agregá al menos una línea de facturación.';

		const revisarLinea = (
			numero: number,
			codigo: string,
			detalle: string | null,
			cantidad: string,
			importe: string
		): string | null => {
			const faltantes: string[] = [];
			if (!codigo.trim()) faltantes.push('Código');
			if (!detalle?.trim()) faltantes.push('Detalle');
			const cantidadLimpia = String(cantidad ?? '').trim();
			const importeLimpio = String(importe ?? '').trim();
			const cantidadNumero = Number(cantidadLimpia.replace(',', '.'));
			const importeNumero = Number(importeLimpio.replace(',', '.'));
			if (!cantidadLimpia || !Number.isFinite(cantidadNumero) || cantidadNumero < 0) {
				faltantes.push('Cantidad válida');
			}
			if (!importeLimpio || !Number.isFinite(importeNumero) || importeNumero < 0) {
				faltantes.push('Importe válido');
			}
			if (faltantes.length > 0) {
				return `Completá la línea ${numero}: ${faltantes.join(', ')}.`;
			}
			return null;
		};

		if (modoCreacion) {
			let hayImportePositivo = false;
			for (let i = 0; i < documentoVista.lineas.length; i++) {
				const linea = documentoVista.lineas[i];
				const problema = revisarLinea(
					i + 1,
					linea.codigo,
					linea.detalle,
					linea.cantidad,
					linea.importeUnitario
				);
				if (problema) return problema;
				const cantidad = Number(linea.cantidad.replace(',', '.'));
				const importe = Number(linea.importeUnitario.replace(',', '.'));
				if (importe < 0 || cantidad < 0) {
					return `Completá la línea ${i + 1}: valores no negativos.`;
				}
				const existe = articulos.some(
					(articulo) =>
						articulo.codigo.trim().toLowerCase() === linea.codigo.trim().toLowerCase()
				);
				if (!existe) {
					return `El código "${linea.codigo.trim()}" de la línea ${i + 1} no existe en artículos.`;
				}
				if (importe > 0) hayImportePositivo = true;
			}
			if (!hayImportePositivo) {
				return 'Al menos una línea debe tener un importe unitario mayor a 0.';
			}
			return null;
		}

		for (let i = 0; i < documento.lineas.length; i++) {
			const linea = documento.lineas[i];
			const problema = revisarLinea(
				i + 1,
				linea.codigo,
				linea.detalle,
				linea.cantidad,
				linea.importeUnitario
			);
			if (problema) return problema;
		}
		for (let i = 0; i < borradores.length; i++) {
			const borrador = borradores[i];
			const numero = documento.lineas.length + i + 1;
			const problema = revisarLinea(
				numero,
				borrador.codigo,
				borrador.detalle,
				borrador.cantidad,
				borrador.importeUnitario
			);
			if (problema) return problema;
			const existe = articulos.some(
				(articulo) => articulo.codigo.trim().toLowerCase() === borrador.codigo.trim().toLowerCase()
			);
			if (!existe) {
				return `El código "${borrador.codigo.trim()}" de la línea ${numero} no existe en artículos.`;
			}
		}
		return null;
	}

	/** Alta de factura manual: valida el documento completo y pide crear. */
	async function intentarCrear() {
		if (creando || ocupado || cerrando) return;
		errorAlta = null;
		const problema = validarDocumento();
		if (problema) {
			errorAlta = problema;
			notificar(problema, 'advertencia', 4000);
			return;
		}
		await onCrear?.();
	}

	/** Valida y, si todo está bien, persiste borradores y cierra el modal. */
	async function intentarCerrar() {
		if (cerrando || modalFacturadoManual || procesandoFacturadoManual || modalServicioAbierta) return;
		if (soloLectura) {
			onCerrar();
			return;
		}
		if (modoCreacion) {
			// En alta no se valida al cerrar: si el usuario cancela, se descarta.
			onCerrar();
			return;
		}
		const problema = validarDocumento();
		if (problema) {
			notificar(problema, 'advertencia', 4000);
			return;
		}
		const hayCambios = huboCambios || borradores.length > 0;
		if (borradores.length === 0) {
			onCerrar();
			if (hayCambios) notificar('Cambios guardados.', 'exito', 4000);
			return;
		}
		cerrando = true;
		try {
			for (const borrador of [...borradores]) {
				await onAgregar({
					codigo: borrador.codigo.trim(),
					cantidad: Number(borrador.cantidad.replace(',', '.')),
					importeUnitario: Number(borrador.importeUnitario.replace(',', '.')),
					detalle: borrador.detalle.trim()
				});
				borradores = borradores.filter((item) => item.key !== borrador.key);
			}
			onCerrar();
			if (hayCambios) notificar('Cambios guardados.', 'exito', 4000);
		} catch (e) {
			notificar(
				(e as Error).message || 'No se pudieron guardar las líneas nuevas.',
				'advertencia',
				4000
			);
		} finally {
			cerrando = false;
		}
	}

	// ---------- Facturado manual ----------

	function abrirModalFacturadoManual() {
		if (!onFacturadoManual || procesandoFacturadoManual) return;
		errorFacturadoManual = null;
		modalFacturadoManual = true;
	}

	function cerrarModalFacturadoManual() {
		if (procesandoFacturadoManual) return;
		modalFacturadoManual = false;
		errorFacturadoManual = null;
	}

	/**
	 * Valida y guarda las líneas nuevas pendientes antes de avisar al padre
	 * que la factura se facturó manualmente. Si algo falla, el aviso queda
	 * abierto con el error para corregir y reintentar.
	 */
	async function proseguirFacturadoManual() {
		if (!onFacturadoManual || procesandoFacturadoManual) return;
		errorFacturadoManual = null;

		const problema = validarDocumento();
		if (problema) {
			errorFacturadoManual = problema;
			return;
		}

		procesandoFacturadoManual = true;
		try {
			for (const borrador of [...borradores]) {
				await onAgregar({
					codigo: borrador.codigo.trim(),
					cantidad: Number(borrador.cantidad.replace(',', '.')),
					importeUnitario: Number(borrador.importeUnitario.replace(',', '.')),
					detalle: borrador.detalle.trim()
				});
				borradores = borradores.filter((item) => item.key !== borrador.key);
			}
			await onFacturadoManual();
			modalFacturadoManual = false;
		} catch (e) {
			errorFacturadoManual =
				(e as Error).message || 'No se pudo marcar la factura como facturada manualmente';
		} finally {
			procesandoFacturadoManual = false;
		}
	}

	async function confirmarBaja(linea: LineaDocumento) {
		if (soloLectura) return;
		if (documento.lineas.length <= 1) {
			errorAlta = 'El documento tiene que tener al menos una línea';
			return;
		}
		const confirmado = await confirmar({
			titulo: 'Eliminar línea',
			mensaje: `¿Eliminar definitivamente la línea ${linea.codigo}? Esta acción no se puede deshacer.`,
			tono: 'peligro',
			etiquetaConfirmar: 'Eliminar'
		});
		if (confirmado) {
			huboCambios = true;
			onEliminar(linea.id);
		}
	}
</script>

<svelte:window
	onkeydown={(evento) => {
		if (evento.key === 'Escape') {
			evento.preventDefault();
			if (modalServicioAbierta) {
				cerrarModalServicio();
				return;
			}
			if (modalFacturadoManual) {
				cerrarModalFacturadoManual();
				return;
			}
			if (modalVariableAbierta) cerrarModalVariable();
			else void intentarCerrar();
		}
	}}
/>

<div
	class="fondo-modal"
	role="presentation"
	use:cerrarAlClicFondo={() => void intentarCerrar()}
	onkeydown={(evento) => {
		if (evento.key === 'Escape') void intentarCerrar();
	}}
>
	<div
		class="modal"
		role="dialog"
		aria-modal="true"
		aria-label={`Editar ${documento.titulo}`}
		tabindex="-1"
		onclick={(evento) => evento.stopPropagation()}
		onkeydown={(evento) => {
			if (evento.key === 'Escape') {
				evento.stopPropagation();
				if (modalServicioAbierta) {
					cerrarModalServicio();
					return;
				}
				if (modalFacturadoManual) {
					cerrarModalFacturadoManual();
					return;
				}
				if (modalVariableAbierta) cerrarModalVariable();
				else void intentarCerrar();
			}
		}}
	>
		<header class="modal-cabecera" class:creacion={modoCreacion}>
			{#if modoCreacion}
				<div class="cabecera-creacion">
					<div class="buscador-servicio">
						<span class="buscador-icono" aria-hidden="true">{@html iconos.buscar}</span>
						<input
							type="text"
							value={consultaServicio}
							placeholder="Buscar servicio por nombre, contacto o parte..."
							aria-label="Buscar servicio"
							role="combobox"
							aria-autocomplete="list"
							aria-expanded={listaAbierta}
							aria-controls="sugerencias-servicio-nuevo"
							autocomplete="off"
							disabled={ocupado || creando}
							oninput={(evento) => escribirConsulta(evento.currentTarget.value)}
							onfocus={() => {
								listaAbierta = true;
								indiceSugerencia = 0;
							}}
							onblur={() => cerrarBusquedaServicio()}
							onkeydown={tecladoBusquedaServicio}
						/>
						{#if listaAbierta}
							<ul
								id="sugerencias-servicio-nuevo"
								class="sugerencias-servicio"
								role="listbox"
								aria-label="Servicios"
							>
								{#if sugerenciasServicio.length === 0}
									<li class="sugerencia-vacia" role="option" aria-selected="false">
										Sin coincidencias
									</li>
								{:else}
									{#each sugerenciasServicio as servicio, indice (servicio.id)}
										<li role="presentation">
											<button
												type="button"
												role="option"
												aria-selected={indice === indiceSugerencia}
												class:sugerencia-activa={indice === indiceSugerencia}
												class:sugerencia-elegida={servicio.id === servicioSeleccionadoId}
												class:sugerencia-inactivo={!servicio.habilitado}
												onmousedown={(evento) => evento.preventDefault()}
												onmouseenter={() => (indiceSugerencia = indice)}
												onclick={() => elegirServicio(servicio)}
											>
												<strong>{servicio.contactoFacturacion}</strong>
												<span>
													{#if servicio.nombreFantasia}{servicio.nombreFantasia} · {/if}
													{servicio.grupoNombre}
													{#if !servicio.habilitado} · Deshabilitado{/if}
												</span>
											</button>
										</li>
									{/each}
								{/if}
							</ul>
						{/if}
					</div>
					<p class="subtitulo">
						{servicioElegido
							? `${servicioElegido.contactoFacturacion} · ${servicioElegido.grupoNombre}`
							: 'Factura manual sin plantilla · elegí un servicio para facturar'}
					</p>
				</div>
			{:else}
				<div>
					<h2 class:tachado={tituloTachado}>{documento.titulo}</h2>
					<p class="subtitulo">{documento.subtitulo}</p>
				</div>
			{/if}
			<div class="cabecera-acciones">
				{#if onSincronizarPlantilla}
					<button
						type="button"
						class="btn-sincronizar-plantilla"
						disabled={ocupado || sincronizandoPlantilla || cerrando}
						onmousedown={(evento) => evento.preventDefault()}
						onclick={() => void sincronizarPlantilla()}
					>
						{sincronizandoPlantilla ? 'Sincronizando…' : 'Sincronizar plantilla'}
					</button>
				{/if}
				<button type="button" class="btn-cerrar" aria-label="Cerrar" onclick={() => void intentarCerrar()}>×</button>
			</div>
		</header>

		<div class="modal-cuerpo">
			{#if error}
				<p class="mensaje error" role="alert">{error}</p>
			{/if}
			{#if errorAlta}
				<p class="mensaje error" role="alert">{errorAlta}</p>
			{/if}

			{#if etiquetas.length > 0}
				<div class="etiquetas">
					{#each etiquetas as etiqueta (etiqueta.etiqueta)}
						<span class="etiqueta-info"><b>{etiqueta.etiqueta}</b> {etiqueta.valor}</span>
					{/each}
				</div>
			{/if}

			<section class="bloque datos">
				<h3>Datos de facturación</h3>
				<div class="grilla">
					{#if servicio || opcionesEtiqueta.length > 0}
						<div class="campo campo-destino">
							<span>Destino del envío</span>
							<select
								value={documento.etiquetaId ?? ''}
								disabled={soloLectura}
								onchange={(evento) =>
									aplicarCabecera(
										'etiquetaId',
										evento.currentTarget.value ? Number(evento.currentTarget.value) : null
									)}
							>
								<option value="">General (mails del servicio)</option>
								{#each opcionesEtiqueta as etiqueta (etiqueta.id)}
									<option value={etiqueta.id}>{etiqueta.nombre}</option>
								{/each}
							</select>
							{#if servicio && !soloLectura}
								<button
									type="button"
									class="btn-editar-servicio"
									disabled={ocupado || cerrando}
									onclick={abrirModalServicio}
								>
									Editar servicio (etiquetas y mails)
								</button>
							{/if}
						</div>
					{/if}

					{#if modoCreacion}
						<div class="campo">
							<span>Período de facturación</span>
							<div class="valor-periodo">{etiquetaPeriodo(periodoFacturacion)}</div>
						</div>
					{/if}

					<div class="campo">
						<span>Envío por mail</span>
						<label class="toggle-envio">
							<span class="interruptor">
								<input
									type="checkbox"
									checked={documento.envioFactura === 'SIEMPRE'}
									disabled={soloLectura}
									onchange={(evento) =>
										aplicarCabecera(
											'envioFactura',
											evento.currentTarget.checked ? 'SIEMPRE' : 'NUNCA'
										)}
									aria-label="Enviar por mail"
								/>
								<span class="pista"></span>
							</span>
							<strong class="texto-switch">
								{documento.envioFactura === 'SIEMPRE'
									? 'Enviar por mail'
									: 'No enviar por mail (DGI)'}
							</strong>
						</label>
					</div>

					{#if mostrarAdjuntoObligatorio}
						<div class="campo">
							<span>Adjunto obligatorio</span>
							<label class="toggle-envio">
								<span class="interruptor">
									<input
										type="checkbox"
										checked={documento.llevaAdjuntos === true}
										disabled={soloLectura}
										onchange={(evento) =>
											aplicarCabecera(
												'llevaAdjuntos',
												evento.currentTarget.checked ? 'SI' : 'NO'
											)}
										aria-label="Adjunto obligatorio"
									/>
									<span class="pista"></span>
								</span>
								<strong class="texto-switch">
									{documento.llevaAdjuntos === true
										? 'Adjunto obligatorio'
										: 'Sin adjunto obligatorio'}
								</strong>
							</label>
						</div>
					{/if}

					{#if mostrarFecha}
						<label class="campo">
							<span>Fecha</span>
							<input
								type="text"
								inputmode="numeric"
								value={formatearFecha(documento.fecha)}
								disabled={soloLectura}
								placeholder="dd/mm/aaaa"
								onblur={(evento) => guardarFecha(evento.currentTarget.value, documento.fecha)}
							/>
						</label>
					{/if}

					<label class="campo">
						<span>Tipo de comprobante</span>
						<select
							value={documento.tipoComprobante ?? ''}
							disabled={soloLectura}
							onchange={(evento) => aplicarCabecera('tipoComprobante', evento.currentTarget.value || null)}
						>
							<option value="">Sin comprobante</option>
							{#each opcionesComprobante as comprobante}
								<option value={comprobante}>{comprobante}</option>
							{/each}
						</select>
					</label>

					<label class="campo">
						<span>Tipo de precio</span>
						<select
							value={documento.tipoPrecio ?? ''}
							disabled={soloLectura}
							onchange={(evento) => aplicarCabecera('tipoPrecio', evento.currentTarget.value || null)}
						>
							<option value="">Sin precio</option>
							{#each opcionesPrecio as precio}
								<option value={precio}>{precio}</option>
							{/each}
						</select>
					</label>

					<label class="campo">
						<span>Serie</span>
						<input
							type="text"
							value={documento.serie ?? ''}
							disabled={soloLectura}
							onblur={(evento) =>
								modoCreacion
									? textoCreacion('serie', evento.currentTarget.value, true)
									: guardarTexto('serie', evento.currentTarget.value, documento.serie)}
						/>
					</label>

					<label class="campo">
						<span>Moneda</span>
						<select
							value={documento.moneda ?? ''}
							disabled={soloLectura}
							onchange={(evento) => aplicarCabecera('moneda', evento.currentTarget.value || null)}
						>
							{#each opcionesMoneda as moneda}
								<option value={moneda}>{moneda}</option>
							{/each}
						</select>
					</label>
				</div>

			</section>

			<section class="bloque ambar">
				<h3>Líneas de facturación</h3>
				<div class="tabla-lineas">
					<div class="fila-linea cabecera">
						<span>Código</span>
						<span>Detalle</span>
						<span class="numero">Cantidad</span>
						<span class="numero">Importe</span>
						<span aria-hidden="true"></span>
					</div>

					{#each documentoVista.lineas as linea (linea.id)}
						<div class="fila-linea" class:alta-fila={modoCreacion}>
							<span class="celda-codigo">
								<CampoArticulo
									codigo={linea.codigo}
									{articulos}
									disabled={soloLectura}
									ariaLabel={`Código de la línea ${linea.codigo}`}
									oncommit={(codigo) => aplicarLinea(linea.id, { codigo })}
								/>
							</span>
							<span>
								<input
									type="text"
									class="entrada"
									value={linea.detalle ?? ''}
									disabled={soloLectura}
									placeholder={linea.descripcion}
									onblur={(evento) =>
										guardarNumeroTexto('detalle', linea.id, evento.currentTarget.value, linea.detalle)}
								/>
							</span>
							<span>
								<input
									type="text"
									class="entrada numero"
									inputmode="decimal"
									value={linea.cantidad}
									disabled={soloLectura}
									onblur={(evento) =>
										guardarNumeroTexto('cantidad', linea.id, evento.currentTarget.value, linea.cantidad)}
								/>
							</span>
							<span>
								<input
									type="text"
									class="entrada numero"
									inputmode="decimal"
									value={linea.importeUnitario}
									disabled={soloLectura}
									onblur={(evento) =>
										guardarNumeroTexto(
											'importeUnitario',
											linea.id,
											evento.currentTarget.value,
											linea.importeUnitario
										)}
								/>
							</span>
							<span class="acciones">
								<button
									type="button"
									class="btn-copiar"
									aria-label={`Copiar la línea ${linea.codigo}`}
									title="Copiar línea"
									disabled={soloLectura || ocupado || creando}
									onclick={() => copiarLinea(linea)}
								>
									{@html iconos.copiar}
								</button>
								<button
									type="button"
									class="btn-baja"
									aria-label={modoCreacion ? `Quitar la línea ${linea.codigo}` : `Eliminar la línea ${linea.codigo}`}
									title={modoCreacion ? 'Quitar línea' : 'Eliminar línea definitivamente'}
									disabled={soloLectura || ocupado || creando}
									onclick={() =>
										modoCreacion ? quitarBorrador(linea.id) : confirmarBaja(linea)}
								>
									×
								</button>
							</span>
						</div>
					{/each}

					{#each modoCreacion ? [] : borradores as borrador (borrador.key)}
						<div class="fila-linea alta-fila">
							<span class="celda-codigo">
								<CampoArticulo
									codigo={borrador.codigo}
									{articulos}
									disabled={ocupado || cerrando}
									ariaLabel="Código de la nueva línea"
									oncommit={(codigo) => (borrador.codigo = codigo)}
								/>
							</span>
							<span>
								<input
									type="text"
									class="entrada"
									bind:value={borrador.detalle}
									disabled={ocupado || cerrando}
									placeholder="Detalle"
									aria-label="Detalle de la nueva línea"
								/>
							</span>
							<span>
								<input
									type="text"
									class="entrada numero"
									inputmode="decimal"
									bind:value={borrador.cantidad}
									disabled={ocupado || cerrando}
									aria-label="Cantidad de la nueva línea"
									placeholder="Cantidad"
								/>
							</span>
							<span>
								<input
									type="text"
									class="entrada numero"
									inputmode="decimal"
									bind:value={borrador.importeUnitario}
									disabled={ocupado || cerrando}
									aria-label="Importe unitario de la nueva línea"
									placeholder="Importe"
								/>
							</span>
							<span class="acciones">
								{#if modoCreacion}
								<button
									type="button"
									class="btn-copiar"
									aria-label={`Copiar la línea nueva ${borrador.codigo || ''}`.trim()}
									title="Copiar línea"
									disabled={ocupado || cerrando || creando}
									onclick={() =>
										copiarLinea({
											id: borrador.key,
											codigo: borrador.codigo,
											descripcion: '',
											detalle: borrador.detalle,
											cantidad: borrador.cantidad,
											importeUnitario: borrador.importeUnitario,
											comentario: borrador.comentario ?? null
										})}
								>
									{@html iconos.copiar}
								</button>
								{/if}
								<button
									type="button"
									class="btn-baja"
									aria-label="Quitar línea nueva"
									title="Quitar línea"
									disabled={ocupado || cerrando || creando}
									onclick={() => quitarBorrador(borrador.key)}
								>
									×
								</button>
							</span>
						</div>
					{/each}
				</div>

				{#if !soloLectura}
					<div class="alta">
						<button
							type="button"
							class="btn-agregar-linea"
							disabled={ocupado || cerrando}
							onclick={agregarBorrador}
						>
							{@html iconos.agregar}
							Agregar línea
						</button>
					</div>
				{/if}
			</section>

			<section class="bloque ambar adenda">
				<div class="campo-adenda">
					<label class="campo">
						<span>Adenda / comentario general</span>
						<textarea
							bind:this={textareaAdenda}
							rows="2"
							disabled={soloLectura}
							value={documento.comentarioGeneral ?? ''}
							onblur={(evento) =>
								modoCreacion
									? textoCreacion('comentarioGeneral', evento.currentTarget.value, true)
									: guardarTexto('comentarioGeneral', evento.currentTarget.value, documento.comentarioGeneral)}
						></textarea>
					</label>
					{#if !soloLectura}
						<div class="variables-adenda" aria-label="Variables disponibles">
							{#each variablesDisponibles as nombre (nombre)}
								<button
									type="button"
									class="chip-variable"
									disabled={ocupado}
									title={`Insertar {{${nombre}}}`}
									aria-label={`Insertar variable ${nombre}`}
									onmousedown={(evento) => evento.preventDefault()}
									onclick={() => insertarVariable(nombre)}
								>
									{nombre}
								</button>
							{/each}
							<button
								type="button"
								class="chip-variable chip-variable-agregar"
								disabled={ocupado || cerrando}
								title="Agregar nueva variable"
								aria-label="Agregar nueva variable"
								onmousedown={(evento) => evento.preventDefault()}
								onclick={abrirModalVariable}
							>
								+
							</button>
						</div>
					{/if}
				</div>
			</section>

			<section class="bloque auxiliares">
				<h3>Campos auxiliares</h3>
				<p class="ayuda">Se envían a EFactura y no se imprimen en el cuerpo de la factura.</p>
				<div class="grilla">
					<label class="campo">
						<span>EFactura: ID Compra</span>
						<input
							type="text"
							maxlength="80"
							value={documento.idCompra ?? ''}
							disabled={soloLectura}
							onblur={(evento) => guardarTexto('idCompra', evento.currentTarget.value, documento.idCompra)}
						/>
					</label>

					<label class="campo">
						<span>UTE fecha vencimiento</span>
						<input
							type="text"
							inputmode="numeric"
							value={formatearFecha(documento.uteVencimiento)}
							disabled={soloLectura}
							placeholder="dd/mm/aaaa"
							onblur={(evento) =>
								guardarVencimiento(evento.currentTarget.value, documento.uteVencimiento)}
						/>
					</label>

					<label class="campo">
						<span>Detalle</span>
						<input
							type="text"
							value={documento.detalleAuxiliar ?? ''}
							disabled={soloLectura}
							onblur={(evento) =>
								guardarTexto('detalleAuxiliar', evento.currentTarget.value, documento.detalleAuxiliar)}
						/>
					</label>

					<label class="campo">
						<span>Información adicional</span>
						<input
							type="text"
							value={documento.informacionAdicional ?? ''}
							disabled={soloLectura}
							onblur={(evento) =>
								guardarTexto(
									'informacionAdicional',
									evento.currentTarget.value,
									documento.informacionAdicional
								)}
						/>
					</label>
				</div>
			</section>

			{#if documentosEntidad}
				<section class="bloque documentos">
					<h3>Documentos</h3>
					<DocumentosEntidad {...documentosEntidad} {soloLectura} />
				</section>
			{/if}
		</div>

		<footer class="modal-pie">
			<span class="total">Total: <strong>{formatearImporte(total)}</strong></span>
			<div class="acciones-pie">
				{#if modoCreacion}
					<button
						type="button"
						class="btn-pie"
						disabled={creando || ocupado}
						onclick={() => void intentarCerrar()}
					>
						Cancelar
					</button>
					<button
						type="button"
						class="btn-pie primario"
						disabled={creando || ocupado || cerrando}
						onclick={() => void intentarCrear()}
					>
						{creando ? 'Creando…' : 'Crear factura'}
					</button>
				{/if}
				{#if onFacturadoManual}
					<button
						type="button"
						class="btn-pie"
						disabled={ocupado || cerrando}
						onclick={abrirModalFacturadoManual}
					>
						Facturado manual
					</button>
				{/if}
				{#if onMarcarPendiente}
					<button type="button" class="btn-pie" disabled={ocupado} onclick={onMarcarPendiente}>
						Marcar pendiente
					</button>
				{/if}
				{#if onEliminarDocumento}
					<button type="button" class="btn-pie peligro" disabled={ocupado} onclick={onEliminarDocumento}>
						Eliminar factura
					</button>
				{/if}
				{#if !modoCreacion}
					<button
						type="button"
						class="btn-cerrar-pie"
						disabled={cerrando}
						onclick={() => void intentarCerrar()}
					>
						{cerrando ? 'Guardando…' : 'Cerrar'}
					</button>
				{/if}
			</div>
		</footer>
	</div>
</div>

{#if modalFacturadoManual}
	<div
		class="fondo-confirmacion"
		role="presentation"
		tabindex="-1"
		onclick={(evento) => {
			if (evento.target === evento.currentTarget) cerrarModalFacturadoManual();
		}}
		onkeydown={(evento) => {
			if (evento.key === 'Escape') {
				evento.preventDefault();
				evento.stopPropagation();
				cerrarModalFacturadoManual();
			}
		}}
	>
		<div
			class="modal-confirmacion"
			role="dialog"
			aria-modal="true"
			aria-label="Facturado manual"
			tabindex="-1"
			onclick={(evento) => evento.stopPropagation()}
			onkeydown={(evento) => evento.stopPropagation()}
		>
			<header class="modal-confirmacion-cabecera">
				<div>
					<span class="confirmacion-kicker">ADVERTENCIA</span>
					<h2>Facturado manual</h2>
				</div>
				<button
					type="button"
					class="btn-cerrar"
					aria-label="Cerrar"
					disabled={procesandoFacturadoManual}
					onclick={cerrarModalFacturadoManual}
				>
					×
				</button>
			</header>
			<div class="modal-confirmacion-cuerpo">
				<p>
					Antes de continuar, asegurate de que las cantidades, montos y demás datos de esta factura
					estén completos e iguales a la factura realizada manualmente.
				</p>
				<p>Así el sistema podrá encontrar la numeración y la factura en PDF.</p>
				<p>
					Esta acción indica que la factura ya fue emitida manualmente: no se incluirá en el
					facturador externo, pero seguirá el circuito de captura hasta su cierre.
				</p>
				{#if errorFacturadoManual}
					<p class="mensaje error" role="alert">{errorFacturadoManual}</p>
				{/if}
			</div>
			<footer class="modal-confirmacion-pie">
				<button
					type="button"
					class="btn-pie"
					disabled={procesandoFacturadoManual}
					onclick={cerrarModalFacturadoManual}
				>
					Debo fijarme primero
				</button>
				<button
					type="button"
					class="btn-pie primario"
					disabled={procesandoFacturadoManual || ocupado}
					onclick={() => void proseguirFacturadoManual()}
				>
					{procesandoFacturadoManual ? 'Procesando…' : 'Ya lo hice, proseguir'}
				</button>
			</footer>
		</div>
	</div>
{/if}

{#if modalVariableAbierta}
	<div
		class="fondo-variable"
		role="presentation"
		onclick={(evento) => {
			if (evento.target === evento.currentTarget) cerrarModalVariable();
		}}
	>
		<div
			class="modal-variable"
			role="dialog"
			aria-modal="true"
			aria-label="Agregar nueva variable"
		>
			<header class="modal-variable-cabecera">
				<div>
					<span class="modal-variable-kicker">VARIABLES</span>
					<h3>Agregar nueva variable</h3>
				</div>
				<button
					type="button"
					class="btn-cerrar"
					aria-label="Cerrar"
					disabled={creandoVariable}
					onclick={cerrarModalVariable}
				>
					×
				</button>
			</header>
			<div class="modal-variable-cuerpo">
				{#if errorVariableNueva}
					<p class="mensaje error" role="alert">{errorVariableNueva}</p>
				{/if}
				<p class="ayuda-variable">
					En la adenda se inserta como <code>{'{{nombre}}'}</code>. También queda disponible en
					el panel de variables del Facturador.
				</p>
				<label class="campo">
					<span>Nombre de la variable</span>
					<input
						bind:value={nombreVariableNueva}
						placeholder="nueva-variable"
						aria-label="Nombre de la variable"
						disabled={creandoVariable}
						onkeydown={(evento) => {
							if (evento.key === 'Enter') {
								evento.preventDefault();
								void crearVariableDesdeModal();
							}
						}}
					/>
				</label>
			</div>
			<footer class="modal-variable-pie">
				<button
					type="button"
					class="btn-pie"
					disabled={creandoVariable}
					onclick={cerrarModalVariable}
				>
					Cancelar
				</button>
				<button
					type="button"
					class="btn-agregar"
					disabled={creandoVariable}
					onclick={() => void crearVariableDesdeModal()}
				>
					{creandoVariable ? 'Creando…' : 'Agregar'}
				</button>
			</footer>
		</div>
	</div>
{/if}

{#if modalServicioAbierta && servicio}
	<ModalServicio
		servicio={servicio}
		onCerrar={cerrarModalServicio}
		onCambio={onServicioCambiado}
		onGuardado={guardarServicioDesdeModal}
	/>
{/if}

<style>
	.fondo-modal {
		position: fixed;
		inset: 0;
		z-index: 70;
		display: grid;
		place-items: center;
		padding: 1.2rem;
		background: var(--velo-modal);
	}

	.modal {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		width: min(64rem, 100%);
		max-height: 92vh;
		border-radius: 1rem;
		background: var(--modal-fondo);
		box-shadow: var(--sombra-modal);
	}

	.modal-cabecera {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 1rem 1.25rem;
		border-bottom: 1px solid var(--borde-suave);
	}

	.modal-cabecera h2 {
		margin: 0;
		font-size: 0.98rem;
		color: var(--texto);
	}

	.subtitulo {
		margin: 0.15rem 0 0;
		font-size: 0.66rem;
		color: var(--texto-suave);
	}

	.modal-cabecera.creacion {
		align-items: flex-start;
	}

	.cabecera-acciones {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-shrink: 0;
	}

	.btn-sincronizar-plantilla {
		padding: 0.42rem 0.7rem;
		border: 1px solid var(--primario-borde);
		border-radius: 0.5rem;
		background: var(--primario-tenue);
		color: var(--primario-texto);
		font: inherit;
		font-size: 0.7rem;
		font-weight: 700;
		cursor: pointer;
		white-space: nowrap;
	}

	.btn-sincronizar-plantilla:hover:not(:disabled) {
		border-color: var(--primario);
	}

	.btn-sincronizar-plantilla:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.cabecera-creacion {
		display: grid;
		gap: 0.15rem;
		flex: 1;
		min-width: 0;
	}

	.buscador-servicio {
		position: relative;
		display: flex;
		align-items: center;
		gap: 0.45rem;
		width: min(32rem, 100%);
		padding: 0.35rem 0.55rem;
		border: 1px solid var(--primario-borde);
		border-radius: 0.6rem;
		background: var(--superficie);
	}

	.buscador-servicio:focus-within {
		outline: 2px solid var(--foco);
		outline-offset: 1px;
	}

	.buscador-icono {
		display: grid;
		place-items: center;
		color: var(--texto-suave);
		font-size: 0.8rem;
	}

	.buscador-servicio input {
		width: 100%;
		min-width: 0;
		border: 0;
		outline: 0;
		background: transparent;
		color: var(--texto);
		font: inherit;
		font-size: 0.82rem;
		font-weight: 700;
	}

	.sugerencias-servicio {
		position: absolute;
		top: calc(100% + 0.25rem);
		left: 0;
		right: 0;
		z-index: 80;
		display: grid;
		max-height: 16rem;
		margin: 0;
		padding: 0.25rem;
		overflow-y: auto;
		list-style: none;
		border: 1px solid var(--borde);
		border-radius: 0.6rem;
		background: var(--modal-fondo);
		box-shadow: 0 14px 30px rgba(30, 43, 96, 0.22);
	}

	.sugerencias-servicio li {
		display: block;
	}

	.sugerencias-servicio button {
		display: grid;
		gap: 0.1rem;
		width: 100%;
		padding: 0.4rem 0.5rem;
		border: 0;
		border-radius: 0.45rem;
		background: transparent;
		color: var(--texto);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.sugerencias-servicio button strong {
		font-size: 0.72rem;
	}

	.sugerencias-servicio button span {
		font-size: 0.58rem;
		color: var(--texto-suave);
	}

	.sugerencias-servicio button.sugerencia-activa,
	.sugerencias-servicio button:hover {
		background: var(--primario-tenue);
	}

	.sugerencias-servicio button.sugerencia-elegida {
		box-shadow: inset 2px 0 0 var(--primario);
	}

	.sugerencias-servicio button.sugerencia-inactivo {
		opacity: 0.6;
	}

	.sugerencia-vacia {
		padding: 0.45rem 0.5rem;
		font-size: 0.66rem;
		color: var(--texto-suave);
	}

	.valor-periodo {
		padding: 0.3rem 0.45rem;
		border: 1px dashed var(--borde);
		border-radius: 0.4rem;
		color: var(--texto);
		font-size: 0.72rem;
		font-weight: 700;
	}

	.btn-cerrar,
	.btn-cerrar-pie {
		border: 1px solid var(--borde-suave);
		border-radius: 0.5rem;
		background: var(--superficie);
		color: var(--texto-suave);
		cursor: pointer;
	}

	.btn-cerrar {
		width: 1.8rem;
		height: 1.8rem;
		font-size: 1rem;
		line-height: 1;
	}

	.btn-cerrar-pie {
		padding: 0.4rem 0.9rem;
		font-size: 0.72rem;
	}

	.modal-cuerpo {
		display: grid;
		gap: 1rem;
		padding: 1rem 1.25rem;
		overflow-y: auto;
	}

	.bloque {
		display: grid;
		gap: 0.55rem;
		padding: 0.8rem 0.9rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.7rem;
		background: var(--superficie-alta);
	}

	.bloque h3 {
		margin: 0;
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--texto-suave);
	}

	.bloque.auxiliares {
		background: var(--bloque-aux-fondo);
		border-color: var(--bloque-aux-borde);
	}

	.bloque.auxiliares h3 {
		color: var(--bloque-aux-texto);
	}

	.bloque.datos {
		background: var(--bloque-datos-fondo);
		border-color: var(--bloque-datos-borde);
	}

	.bloque.datos h3 {
		color: var(--bloque-datos-texto);
	}

	.bloque.datos .campo input,
	.bloque.datos .campo select {
		background-color: var(--bloque-datos-campo);
		border-color: var(--bloque-datos-campo-borde);
	}

	.bloque.ambar {
		background: var(--bloque-ambar-fondo);
		border-color: var(--bloque-ambar-borde);
	}

	.bloque.ambar h3 {
		color: var(--bloque-ambar-texto);
	}

	.bloque.ambar .campo textarea {
		background-color: var(--bloque-ambar-campo);
		border-color: var(--bloque-ambar-campo-borde);
	}

	.bloque.ambar .fila-linea.cabecera {
		color: var(--bloque-ambar-texto);
	}

	.bloque.ambar .btn-agregar-linea {
		border-color: var(--bloque-ambar-acento-borde);
		background: var(--bloque-ambar-acento-fondo);
		color: var(--bloque-ambar-acento-texto);
	}

	.bloque.ambar .chip-variable {
		border-color: var(--bloque-ambar-acento-borde);
		background: transparent;
		color: var(--bloque-ambar-acento-texto);
	}

	.bloque.ambar .chip-variable:hover {
		background: var(--bloque-ambar-acento-borde);
		color: #1a1408;
	}

	.bloque.ambar .btn-copiar {
		border-color: var(--bloque-ambar-acento-borde);
		background: transparent;
		color: var(--bloque-ambar-acento-texto);
	}

	.bloque.ambar .alta-fila {
		border-color: var(--bloque-ambar-acento-borde);
		background: var(--bloque-ambar-acento-fondo);
	}

	.bloque.ambar .fila-linea:not(.cabecera) .entrada {
		background: var(--bloque-ambar-campo);
		border-color: var(--bloque-ambar-campo-borde);
	}

	.bloque.documentos {
		background: var(--bloque-docs-fondo);
		border-color: var(--bloque-docs-borde);
	}

	.bloque.documentos h3 {
		color: var(--bloque-docs-texto);
	}

	.bloque.documentos :global(.btn-subir) {
		border-color: var(--bloque-docs-btn-borde);
		background: var(--bloque-docs-btn-fondo);
		color: var(--bloque-docs-btn-texto);
	}

	.bloque.documentos :global(.ayuda),
	.bloque.documentos :global(.estado) {
		color: var(--bloque-docs-ayuda);
	}

	.bloque.documentos :global(.lista li) {
		border-color: var(--bloque-docs-btn-borde);
		background: var(--bloque-docs-btn-fondo);
	}

	.ayuda {
		margin: 0;
		font-size: 0.6rem;
		color: var(--texto-suave);
	}

	.grilla {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
		gap: 0.55rem;
	}

	@media (max-width: 60rem) {
		.grilla {
			grid-auto-flow: row;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	.campo {
		display: grid;
		gap: 1px;
		min-width: 0;
	}

	.campo > span {
		font-size: 0.6rem;
		font-weight: 800;
		letter-spacing: 0.07em;
		text-transform: uppercase;
		color: var(--texto-suave);
	}

	.entrada,
	.campo input,
	.campo select,
	.campo textarea {
		width: 100%;
		min-width: 0;
		padding: 0.3rem 0.45rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.4rem;
		background: var(--superficie);
		color: var(--texto);
		font: inherit;
		font-size: 0.72rem;
	}

	.campo select {
		border-color: var(--borde);
		border-radius: 0.55rem;
		appearance: none;
		padding-right: 1.6rem;
		background-image: var(--chevron-select);
		background-repeat: no-repeat;
		background-position: right 0.4rem center;
		background-size: 0.6rem;
	}

	.campo textarea {
		resize: vertical;
	}

	.campo-destino {
		align-content: start;
	}

	.btn-editar-servicio {
		justify-self: start;
		margin-top: 0.15rem;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--primario-texto);
		font: inherit;
		font-size: 0.58rem;
		font-weight: 700;
		text-align: left;
		text-decoration: underline dotted;
		text-underline-offset: 2px;
		cursor: pointer;
	}

	.btn-editar-servicio:hover:not(:disabled) {
		text-decoration: underline;
	}

	.btn-editar-servicio:disabled {
		opacity: 0.55;
		cursor: default;
	}

	.entrada.numero {
		text-align: right;
	}

	.mensaje.error {
		margin: 0;
		padding: 0.5rem 0.65rem;
		border-radius: 0.45rem;
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
		font-size: 0.68rem;
	}

	.etiquetas {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}

	.etiqueta-info {
		padding: 0.15rem 0.45rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.4rem;
		background: var(--superficie-alta);
		color: var(--texto-suave);
		font-size: 0.58rem;
	}

	.etiqueta-info b {
		color: var(--texto);
	}

	.tabla-lineas {
		display: grid;
		gap: 0.2rem;
	}

	.fila-linea {
		display: grid;
		grid-template-columns: 1.4fr 1.7fr 0.6fr 0.85fr 2.9rem;
		gap: 0.35rem;
		align-items: start;
	}

	.fila-linea.cabecera {
		align-items: center;
		font-size: 0.56rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--texto-suave);
	}

	.fila-linea.cabecera .numero {
		text-align: right;
	}

	.celda-codigo {
		min-width: 0;
	}

	.acciones {
		display: flex;
		justify-content: center;
		gap: 0.2rem;
		padding-top: 0.15rem;
	}

	.btn-copiar {
		display: grid;
		place-items: center;
		width: 1.3rem;
		height: 1.3rem;
		padding: 0;
		border: 1px solid var(--borde-suave);
		border-radius: 0.35rem;
		background: var(--superficie-alta);
		color: var(--primario-texto);
		font-size: 0.7rem;
		cursor: pointer;
	}

	.btn-copiar:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.btn-baja {
		width: 1.3rem;
		height: 1.3rem;
		border: 1px solid var(--peligro-borde);
		border-radius: 0.35rem;
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
		font-size: 0.8rem;
		line-height: 1;
		cursor: pointer;
	}

	.btn-baja:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.campo-adenda {
		display: grid;
		gap: 0.35rem;
	}

	.variables-adenda {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
	}

	.chip-variable {
		padding: 0.18rem 0.55rem;
		border: 1px solid var(--primario-borde);
		border-radius: 999px;
		background: var(--primario-tenue);
		color: var(--primario-texto);
		font: inherit;
		font-size: 0.6rem;
		font-weight: 700;
		line-height: 1.3;
		cursor: pointer;
		transition: background 150ms ease, border-color 150ms ease;
	}

	.chip-variable:hover {
		border-color: var(--primario);
		background: var(--primario);
		color: var(--texto-inverso);
	}

	.chip-variable:disabled {
		opacity: 0.55;
		cursor: default;
	}

	.chip-variable-agregar {
		border-style: dashed;
		border-color: var(--primario);
		background: transparent;
		padding-inline: 0.6rem;
		font-size: 0.85rem;
		line-height: 1;
	}

	.fondo-variable {
		position: fixed;
		inset: 0;
		z-index: 95;
		display: grid;
		place-items: center;
		padding: 1.2rem;
		background: var(--velo-modal);
	}

	.modal-variable {
		display: grid;
		width: min(24rem, 100%);
		border: 1px solid var(--borde);
		border-radius: 0.9rem;
		background: var(--modal-fondo);
		box-shadow: var(--sombra-modal);
		overflow: hidden;
	}

	.modal-variable-cabecera {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		padding: 1rem 1.1rem 0.8rem;
		border-bottom: 1px solid var(--borde-suave);
		background: var(--modal-cabecera-fondo);
	}

	.modal-variable-kicker {
		display: block;
		margin-bottom: 0.15rem;
		color: var(--primario-texto);
		font-size: 0.58rem;
		font-weight: 800;
		letter-spacing: 0.08em;
	}

	.modal-variable-cabecera h3 {
		margin: 0;
		color: var(--texto);
		font-size: 0.92rem;
	}

	.modal-variable-cuerpo {
		display: grid;
		gap: 0.7rem;
		padding: 1rem 1.1rem;
	}

	.ayuda-variable {
		margin: 0;
		color: var(--texto-suave);
		font-size: 0.7rem;
		line-height: 1.45;
	}

	.ayuda-variable code {
		padding: 0.05rem 0.25rem;
		border-radius: 0.3rem;
		background: var(--superficie-alta);
		color: var(--texto);
		font-size: 0.68rem;
	}

	.modal-variable-pie {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		padding: 0.8rem 1.1rem;
		border-top: 1px solid var(--borde-suave);
	}

	.btn-agregar {
		padding: 0.4rem 0.85rem;
		border: 1px solid var(--primario);
		border-radius: 0.5rem;
		background: var(--primario);
		color: var(--texto-inverso);
		font: inherit;
		font-size: 0.72rem;
		font-weight: 700;
		cursor: pointer;
	}

	.btn-agregar:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.alta-fila {
		align-items: center;
		margin-top: 0.15rem;
		padding: 0.4rem 0.35rem;
		border: 1px solid var(--primario-borde);
		border-radius: 0.55rem;
		background: var(--primario-tenue);
	}

	.alta {
		display: flex;
		justify-content: center;
		margin-top: 0.45rem;
	}

	.btn-agregar-linea {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.4rem 0.85rem;
		border: 1px solid var(--primario-borde);
		border-radius: 0.5rem;
		background: var(--primario-tenue);
		color: var(--primario-texto);
		font: inherit;
		font-size: 0.7rem;
		font-weight: 700;
		cursor: pointer;
	}

	.btn-agregar-linea:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.modal-pie {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.85rem 1.25rem;
		border-top: 1px solid var(--borde-suave);
	}

	.total {
		font-size: 0.72rem;
		color: var(--texto-suave);
	}

	.total strong {
		color: var(--texto);
	}

	.acciones-pie {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.btn-pie {
		padding: 0.4rem 0.85rem;
		border: 1px solid var(--borde-suave);
		border-radius: 0.5rem;
		background: var(--superficie);
		color: var(--texto-suave);
		font-size: 0.72rem;
		cursor: pointer;
	}

	.btn-pie.peligro {
		border-color: var(--peligro-borde);
		background: var(--peligro-tenue);
		color: var(--peligro-texto);
	}

	.btn-pie.primario {
		border-color: var(--primario);
		background: var(--primario);
		color: var(--texto-inverso);
	}

	h2.tachado {
		text-decoration: line-through;
		text-decoration-thickness: 1.5px;
	}

	.fondo-confirmacion {
		position: fixed;
		inset: 0;
		z-index: 95;
		display: grid;
		place-items: center;
		padding: 1.2rem;
		background: var(--velo-modal);
	}

	.modal-confirmacion {
		display: grid;
		width: min(32rem, 100%);
		border-radius: 1rem;
		background: var(--modal-fondo);
		box-shadow: var(--sombra-modal);
		overflow: hidden;
	}

	.modal-confirmacion-cabecera {
		display: flex;
		align-items: start;
		justify-content: space-between;
		gap: 1rem;
		padding: 1.1rem 1.25rem;
		border-bottom: 1px solid var(--borde-suave);
	}

	.confirmacion-kicker {
		display: block;
		color: var(--alerta-texto);
		font-size: 0.56rem;
		font-weight: 800;
		letter-spacing: 0.08em;
	}

	.modal-confirmacion h2 {
		margin: 0.15rem 0 0;
		font-size: 0.95rem;
	}

	.modal-confirmacion-cuerpo {
		display: grid;
		gap: 0.6rem;
		padding: 1rem 1.25rem;
	}

	.modal-confirmacion-cuerpo p {
		margin: 0;
		color: var(--texto-suave);
		font-size: 0.76rem;
		line-height: 1.5;
	}

	.modal-confirmacion-pie {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		padding: 0.85rem 1.25rem;
		border-top: 1px solid var(--borde-suave);
	}

	.btn-pie:disabled,
	.btn-cerrar-pie:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.campo .toggle-envio {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		min-height: 2.05rem;
		cursor: pointer;
	}

	.campo .toggle-envio input {
		position: absolute;
		opacity: 0;
		width: 0;
		height: 0;
		padding: 0;
		border: 0;
	}

	.interruptor {
		position: relative;
		flex: 0 0 auto;
		width: 2.3rem;
		height: 1.25rem;
	}

	.interruptor .pista {
		position: absolute;
		inset: 0;
		border-radius: 999px;
		background: var(--borde-fuerte);
		transition: background 160ms ease;
	}

	.interruptor .pista::before {
		content: '';
		position: absolute;
		top: 0.15rem;
		left: 0.18rem;
		width: 0.95rem;
		height: 0.95rem;
		border-radius: 50%;
		background: var(--superficie);
		box-shadow: 0 1px 3px rgba(15, 23, 42, 0.35);
		transition: transform 160ms ease;
	}

	.interruptor input:checked + .pista {
		background: var(--exito);
	}

	.interruptor input:checked + .pista::before {
		transform: translateX(1.05rem);
	}

	.interruptor input:disabled + .pista {
		opacity: 0.6;
		cursor: default;
	}

	.interruptor input:focus-visible + .pista {
		outline: 2px solid var(--foco);
		outline-offset: 2px;
	}

	.texto-switch {
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--texto);
	}
</style>
