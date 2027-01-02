/**
 * Capa: ServiciosDatosAPI (facturas)
 *
 * Único punto del frontend que habla con los endpoints del Facturador y de las
 * variables. Las pantallas no llaman a `fetch` directamente.
 */

export type EstadoFactura =
	| 'PROCESO'
	| 'PENDIENTE'
	| 'BANDEJA'
	| 'FACTURADO'
	| 'COBRADO'
	| 'ELIMINADO';

export interface LineaFactura {
	id: number;
	articuloId: number;
	codigo: string;
	descripcion: string;
	cantidad: string;
	importeUnitario: string;
	detalle: string | null;
	comentario: string | null;
}

export interface FacturaListado {
	id: number;
	grupoId: number;
	grupoNombre: string;
	grupoColorFondo: string;
	grupoColorTexto: string;
	plantillaId: number;
	servicioId: number | null;
	periodo: string;
	contactoFacturacion: string;
	nombreFantasia: string | null;
	numeracion: string | null;
	tipoNumeracion: string;
	tipoGestion: string;
	tipoCliente: string;
	modalidadCobranza: string;
	tipoGestionFacturacion: string;
	comentarioGestionFacturacion: string | null;
	moneda: string;
	tipoComprobante: string | null;
	tipoPrecio: string | null;
	idCliente: number | null;
	fecha: string | null;
	estado: EstadoFactura;
	/** ¿Se envía esta factura por mail? Snapshot de la plantilla; editable por factura. */
	envioFactura: 'SIEMPRE' | 'NUNCA';
	/** Facturada manualmente: pasa por Bandeja pero no se exporta en la planilla. */
	facturadoManual: boolean;
	/** La plantilla exige al menos un adjunto manual marcado para enviar. */
	llevaAdjuntos: boolean;
	motivoPendiente: string | null;
	facturadoEn: string | null;
	facturadoPor: 'MULTIFACTURACION' | 'API' | 'MANUAL' | null;
	facturadoVisto: boolean;
	serie: string | null;
	numero: string | null;
	comentarioGeneral: string | null;
	/** Nota interna operativa de la factura; no se imprime ni se envía. */
	novedad: string | null;
	ordenManual: number | null;
	idCompra: string | null;
	detalleAuxiliar: string | null;
	uteVencimiento: string | null;
	informacionAdicional: string | null;
	/** Etiqueta de destino que resuelve los mails del envío. */
	etiquetaId: number | null;
	etiquetaNombre: string | null;
	lineas: LineaFactura[];
}

export interface ResumenCopia {
	facturasCreadas: number;
	omitidas: number;
}

export interface Variable {
	id: number;
	nombre: string;
	/** Último valor usado, persistido como preferencia de trabajo. */
	valor: string | null;
}

async function leerError(res: Response, respaldo: string): Promise<string> {
	const datos = await res.json().catch(() => ({}));
	const detalle = Array.isArray(datos?.detalles) && datos.detalles.length > 0
		? ` (${datos.detalles[0].campo}: ${datos.detalles[0].mensaje})`
		: '';
	return `${datos?.error ?? respaldo}${detalle}`;
}

/** Lista las facturas vivas, opcionalmente filtradas por estado. */
export async function listarFacturas(estado?: EstadoFactura): Promise<FacturaListado[]> {
	const url = estado ? `/api/facturas?estado=${encodeURIComponent(estado)}` : '/api/facturas';
	const res = await fetch(url);
	if (!res.ok) throw new Error('No se pudieron cargar las facturas');
	return res.json();
}

/** Copia las plantillas seleccionadas al Facturador para el período indicado. */
export async function enviarAlFacturador(
	plantillaIds: number[],
	periodo: string,
	fecha: string
): Promise<ResumenCopia> {
	const res = await fetch('/api/facturas', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ plantillaIds, periodo, fecha })
	});

	if (!res.ok) throw new Error(await leerError(res, 'No se pudieron enviar las plantillas'));
	return res.json();
}

export interface CrearFacturaManualDatos {
	servicioId: number;
	periodo: string;
	fecha: string;
	tipoComprobante: string;
	tipoPrecio: string;
	serie: string;
	moneda: '$' | 'USD';
	comentarioGeneral: string;
	idCliente?: number | null;
	idCompra?: string | null;
	detalleAuxiliar?: string | null;
	uteVencimiento?: string | null;
	informacionAdicional?: string | null;
	etiquetaId?: number | null;
	envioFactura?: 'SIEMPRE' | 'NUNCA';
	lineas: {
		codigo: string;
		cantidad: number;
		importeUnitario: number;
		detalle?: string | null;
		comentario?: string | null;
	}[];
}

/** Crea una factura desde cero en el Facturador (sin plantilla). */
export async function crearFacturaManual(datos: CrearFacturaManualDatos): Promise<FacturaListado> {
	const res = await fetch('/api/facturas/manual', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(datos)
	});

	if (!res.ok) throw new Error(await leerError(res, 'No se pudo crear la factura'));
	return res.json();
}

/** Copia una factura del Facturador: mismos datos y líneas, sin adjuntos. */
export async function copiarFactura(id: number): Promise<FacturaListado> {
	const res = await fetch(`/api/facturas/${id}/copiar`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: '{}'
	});

	if (!res.ok) throw new Error(await leerError(res, 'No se pudo copiar la factura'));
	return res.json();
}

/**
 * Sincroniza la factura con su plantilla de origen: actualiza cabecera,
 * snapshot del servicio y líneas con lo que la plantilla tiene hoy.
 */
export async function sincronizarFacturaConPlantilla(id: number): Promise<FacturaListado> {
	const res = await fetch(`/api/facturas/${id}/sincronizar-plantilla`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: '{}'
	});

	if (!res.ok) throw new Error(await leerError(res, 'No se pudo sincronizar la factura con la plantilla'));
	const datos = (await res.json()) as { ok: boolean; factura: FacturaListado };
	return datos.factura;
}

/**
 * Importación "a la inversa" de multifactura desde Excel.
 *
 * El `.xlsx` se lee en el navegador con `leerPlantillasDesdeExcel` (mismo
 * formato que plantillas) y esas filas se mandan acá para comparar / sustituir.
 */
export interface FilaPlanillaFactura {
	contacto: string;
	agrupador: string;
	fecha?: string | null;
	serie?: string | null;
	moneda?: string | null;
	tipoComprobante?: string | null;
	tipoPrecio?: string | null;
	articuloCodigo: string;
	cantidad?: number | null;
	importeUnitario?: number | null;
	comentario?: string | null;
	detalle?: string | null;
	informacionAdicional?: string | null;
	idCompra?: string | null;
	vencimiento?: string | null;
	idCliente?: string | null;
}

export interface FacturaImportadaComparada {
	clave: string;
	contacto: string;
	agrupador: string;
	fecha: string | null;
	serie: string | null;
	numero: string | null;
	moneda: string | null;
	tipoComprobante: string | null;
	tipoPrecio: string | null;
	comentario: string | null;
	detalleAuxiliar: string | null;
	informacionAdicional: string | null;
	idCompra: string | null;
	vencimiento: string | null;
	idCliente: string | null;
	lineas: LineaImportadaFactura[];
}

export interface LineaImportadaFactura {
	codigo: string;
	detalle: string;
	cantidad: number;
	importeUnitario: number;
}

export interface FacturaComparadaImport {
	importada: FacturaImportadaComparada;
	/** Acción sugerida: sustituir la original, dar de alta una nueva o revisar. */
	accion: 'SUSTITUIR' | 'ALTA' | 'REVISAR';
	/** Servicio del catálogo sugerido para un alta (si el contacto coincide). */
	servicioSugerido: { id: number; nombre: string; grupoId: number } | null;
	original: {
		id: number;
		contactoFacturacion: string;
		grupoNombre: string;
		tipoComprobante: string | null;
		moneda: string;
		tipoPrecio: string | null;
		fecha: string | null;
		serie: string | null;
		comentarioGeneral: string | null;
	} | null;
	puntaje: number;
	nivel: 'alta' | 'media' | 'revisar' | 'baja';
	motivo: string | null;
	diferencias: DiferenciasFacturaImport;
	aplicable: boolean;
}

export interface CambioCampoImport {
	campo: string;
	antes: string;
	despues: string;
	/** `true` si el valor efectivamente cambia (en la UI va en rojo). */
	cambiado?: boolean;
}

export interface LineaComparadaImport {
	tipo: 'igual' | 'cambio' | 'nueva' | 'falta';
	cambios: Array<'codigo' | 'detalle' | 'cantidad' | 'precio'>;
	antes: LineaImportadaFactura | null;
	despues: LineaImportadaFactura | null;
	lineaOriginalId: number | null;
}

export interface DiferenciasFacturaImport {
	general: CambioCampoImport[];
	anda: CambioCampoImport | null;
	auxiliares: CambioCampoImport[];
	lineas: LineaComparadaImport[];
}

export interface OpcionesCambiosImport {
	/**
	 * No cuenta la adenda general como cambio: la factura suele tener variables
	 * sin sustituir (`{{mes-anio}}`) y la planilla el texto ya sustituido.
	 */
	desestimarAdenda?: boolean;
}

/** Cantidad de cambios efectivos de una comparación (contadores del modal). */
export function contarCambiosImport(
	d: DiferenciasFacturaImport,
	opciones: OpcionesCambiosImport = {}
): number {
	return (
		d.general.filter((c) => c.cambiado).length +
		(opciones.desestimarAdenda ? 0 : d.anda?.cambiado ? 1 : 0) +
		d.auxiliares.filter((c) => c.cambiado).length +
		d.lineas.filter((l) => l.tipo !== 'igual').length
	);
}

/**
 * ¿Aplicar la factura cambia algo real? Una sustitución cuenta solo si tiene
 * diferencias efectivas; un alta siempre cuenta (crea una factura nueva aunque
 * el servidor no haya podido compararla contra una original).
 */
export function tieneCambiosImport(
	comp: FacturaComparadaImport,
	opciones: OpcionesCambiosImport = {}
): boolean {
	if (comp.accion === 'ALTA') return true;
	return contarCambiosImport(comp.diferencias, opciones) > 0;
}

/** Compara la planilla (filas ya leídas del Excel) contra las facturas del Facturador. */
export async function compararImportacionFacturas(
	filas: FilaPlanillaFactura[]
): Promise<FacturaComparadaImport[]> {
	const res = await fetch('/api/facturas/importar/comparar', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ filas })
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo comparar la planilla'));
	const datos = (await res.json()) as { comparadas: FacturaComparadaImport[] };
	return datos.comparadas;
}

export type CambioImportacionFactura =
	| {
			accion: 'SUSTITUIR';
			facturaId: number;
			importada: FacturaImportadaComparada;
			/** No pisa la adenda / comentario general de la factura original. */
			desestimarAdenda?: boolean;
		}
	| { accion: 'ALTA'; servicioId: number; importada: FacturaImportadaComparada };

export interface ResultadoSustitucion {
	sustituidas: number;
	creadas: number;
	resultados: Array<{
		accion: 'SUSTITUIR' | 'ALTA';
		clave: string;
		ok: boolean;
		facturaId?: number;
		error?: string;
	}>;
}

/** Aplica las facturas marcadas: sustituye originales y da de alta las nuevas. */
export async function sustituirFacturasImportadas(
	cambios: CambioImportacionFactura[]
): Promise<ResultadoSustitucion> {
	const res = await fetch('/api/facturas/importar', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ cambios })
	});
	if (!res.ok) throw new Error(await leerError(res, 'No se pudieron aplicar los cambios'));
	return res.json();
}

/** Edita la cabecera de una factura. */
export async function actualizarFactura(
	id: number,
	cambios: {
		comentarioGeneral?: string | null;
		novedad?: string | null;
		moneda?: '$' | 'USD';
		tipoComprobante?: string | null;
		tipoPrecio?: string | null;
		idCliente?: number | null;
		fecha?: string | null;
		serie?: string | null;
		numero?: string | null;
		ordenManual?: number | null;
		idCompra?: string | null;
		detalleAuxiliar?: string | null;
		uteVencimiento?: string | null;
		informacionAdicional?: string | null;
		etiquetaId?: number | null;
		envioFactura?: 'SIEMPRE' | 'NUNCA';
		llevaAdjuntos?: boolean;
	}
): Promise<void> {
	const res = await fetch(`/api/facturas/${id}`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(cambios)
	});

	if (!res.ok) throw new Error(await leerError(res, 'No se pudo guardar la factura'));
}

/** Edición rápida de una línea. El código se valida contra el catálogo. */
export async function actualizarLineaFactura(
	facturaId: number,
	lineaId: number,
	cambios: {
		codigo?: string;
		cantidad?: number;
		importeUnitario?: number;
		detalle?: string | null;
		comentario?: string | null;
	}
): Promise<LineaFactura> {
	const res = await fetch(`/api/facturas/${facturaId}/lineas/${lineaId}`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(cambios)
	});

	if (!res.ok) throw new Error(await leerError(res, 'No se pudo guardar la línea'));
	return res.json();
}

/** Agrega una línea de facturación a la factura. */
export async function agregarLineaFactura(
	facturaId: number,
	datos: {
		codigo: string;
		cantidad: number;
		importeUnitario: number;
		detalle?: string | null;
		comentario?: string | null;
	}
): Promise<LineaFactura> {
	const res = await fetch(`/api/facturas/${facturaId}/lineas`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(datos)
	});

	if (!res.ok) throw new Error(await leerError(res, 'No se pudo agregar la línea'));
	return res.json();
}

/** Elimina una línea de la factura de forma definitiva. */
export async function eliminarLineaFactura(facturaId: number, lineaId: number): Promise<void> {
	const res = await fetch(`/api/facturas/${facturaId}/lineas/${lineaId}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' });
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo eliminar la línea'));
}

/** Devuelve facturas de la Bandeja al Facturador (BANDEJA → PROCESO). */
export async function devolverAFacturador(ids: number[]): Promise<number> {
	const res = await fetch('/api/facturas/devolver', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ ids })
	});

	const datos = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(datos?.error ?? 'No se pudieron devolver las facturas');
	return datos.devueltas ?? 0;
}

/** Marca como FACTURADO las facturas exportadas en la planilla. */
export async function marcarFacturadas(ids: number[]): Promise<number> {
	const res = await fetch('/api/facturas/facturado', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ ids })
	});

	const datos = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(datos?.error ?? 'No se pudieron marcar como facturadas');
	return datos.marcadas ?? 0;
}

/** Marca como vistos los envíos: dejan de mostrarse en el histórico. */
export async function marcarEnviosVistos(ids: number[]): Promise<number> {
	const res = await fetch('/api/facturas/envios/visto', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ ids })
	});

	const datos = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(datos?.error ?? 'No se pudieron limpiar los envíos');
	return datos.vistas ?? 0;
}

/** Cambia el estado de una factura. */
export async function cambiarEstadoFactura(	id: number,
	cambio: {
		estado: Exclude<EstadoFactura, 'ELIMINADO'>;
		motivo?: string | null;
		fecha?: string | null;
		variables?: Record<string, string>;
		facturadoManual?: boolean;
	}
): Promise<void> {
	const res = await fetch(`/api/facturas/${id}/estado`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(cambio)
	});

	if (!res.ok) throw new Error(await leerError(res, 'No se pudo cambiar el estado'));
}

/** Borrado lógico por lote. */
export async function eliminarFacturas(ids: number[]): Promise<number> {	const res = await fetch('/api/facturas/eliminar', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ ids })
	});

	const datos = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(datos?.error ?? 'No se pudieron eliminar las facturas');
	return datos.eliminadas ?? 0;
}

/** Lista las variables con su último valor usado. */
export async function listarVariables(): Promise<Variable[]> {
	const res = await fetch('/api/variables');
	if (!res.ok) throw new Error('No se pudieron cargar las variables');
	return res.json();
}

/** Guarda el catálogo completo de variables y sus últimos valores. */
export async function guardarVariables(
	variables: { nombre: string; valor?: string | null }[]
): Promise<Variable[]> {
	const res = await fetch('/api/variables', {
		method: 'PUT',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ variables })
	});

	if (!res.ok) throw new Error(await leerError(res, 'No se pudieron guardar las variables'));
	return res.json();
}

/** Crea una variable (idempotente). */
export async function crearVariable(nombre: string): Promise<Variable> {
	const res = await fetch('/api/variables', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ nombre })
	});

	if (!res.ok) throw new Error(await leerError(res, 'No se pudo crear la variable'));
	return res.json();
}

/** Elimina el nombre de una variable. */
export async function eliminarVariable(id: number): Promise<void> {
	const res = await fetch(`/api/variables/${id}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' });
	if (!res.ok) throw new Error(await leerError(res, 'No se pudo eliminar la variable'));
}
