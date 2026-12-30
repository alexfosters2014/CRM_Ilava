/**
 * Capa: Servicios (frontend) — Detalles automáticos.
 *
 * Cruza los archivos elegidos desde una carpeta local con las facturas del
 * Facturador usando el nombre del servicio, el nombre de fantasía, la etiqueta
 * de envío y el período de la factura, y expone el selector de carpetas nativo
 * del navegador (File System Access API).
 */

export const MAX_BYTES_ADJUNTO = 20 * 1024 * 1024;

const MIMES_ADJUNTO = new Set([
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

const EXTENSIONES_ADJUNTO = new Set([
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

const PALABRAS_IGNORADAS = new Set([
	'de',
	'del',
	'la',
	'el',
	'los',
	'las',
	'y',
	'e',
	'o',
	'a',
	'al',
	'en',
	'con',
	'por',
	'para',
	'se',
	'su',
	'un',
	'una',
	'servicio',
	'servicios',
	'factura',
	'facturas',
	'documento',
	'documentos',
	'archivo',
	'archivos',
	'pdf',
	'img',
	'imagen',
	'sa',
	'sas',
	'srl',
	'ltda',
	'cia',
	'sociedad',
	'anonima',
	'limitada',
	'mes',
	'anio',
	'ano',
	'periodo',
	'enero',
	'febrero',
	'marzo',
	'abril',
	'mayo',
	'junio',
	'julio',
	'agosto',
	'setiembre',
	'septiembre',
	'octubre',
	'noviembre',
	'diciembre'
]);

export function extensionDeArchivo(nombre: string): string {
	return nombre.trim().toLowerCase().match(/\.[a-z0-9]{2,6}$/)?.[0] ?? '';
}

export function validarArchivoAdjunto(archivo: File): string | null {
	const extension = extensionDeArchivo(archivo.name);
	const permitido = MIMES_ADJUNTO.has(archivo.type) || EXTENSIONES_ADJUNTO.has(extension);
	if (!permitido) return `${archivo.name}: formato no permitido`;
	if (archivo.size > MAX_BYTES_ADJUNTO) return `${archivo.name}: supera el máximo de 20 MB`;
	return null;
}

export function normalizarNombre(valor: string): string {
	return valor
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
}

function sinExtension(nombre: string): string {
	return nombre.replace(/\.[a-z0-9]{2,6}$/i, '');
}

export function tokensSignificativos(valor: string): string[] {
	return normalizarNombre(valor)
		.split(' ')
		.filter((token) => token.length >= 3 && !PALABRAS_IGNORADAS.has(token));
}

export interface FacturaParaDetalles {
	id: number;
	contactoFacturacion: string;
	nombreFantasia: string | null;
	/** Etiqueta de destino del envío (p. ej. MELO / DURAZNO). */
	etiquetaEnvio?: string | null;
	/** Etiqueta resuelta de la etiqueta del servicio, si vino en el listado. */
	etiquetaNombre?: string | null;
	/** Período de la factura (`YYYY-MM`). */
	periodo?: string | null;
	/** Las obligatorias tienen prioridad en el reconocimiento y en la lista. */
	llevaAdjuntos?: boolean;
}

const MESES_PERIODO: Record<string, number> = {
	enero: 1,
	febrero: 2,
	marzo: 3,
	abril: 4,
	mayo: 5,
	junio: 6,
	julio: 7,
	agosto: 8,
	setiembre: 9,
	septiembre: 9,
	octubre: 10,
	noviembre: 11,
	diciembre: 12
};

/**
 * Período (`YYYY-MM`) que el nombre del archivo menciona, o null si no
 * menciona ninguno. Acepta `2026-12`, `12-2026`, `12/2026`, `2026_12`,
 * `diciembre 2026` y `diciembre de 2026`.
 */
export function periodoEnNombre(nombreArchivo: string): string | null {
	const base = normalizarNombre(sinExtension(nombreArchivo));
	if (!base) return null;

	const numerico = base.match(/(?:^|\s)(\d{4})\s+(\d{1,2})(?:\s|$)/);
	if (numerico) {
		const mes = Number(numerico[2]);
		if (mes >= 1 && mes <= 12) return `${numerico[1]}-${String(mes).padStart(2, '0')}`;
	}
	const invertido = base.match(/(?:^|\s)(\d{1,2})\s+(\d{4})(?:\s|$)/);
	if (invertido) {
		const mes = Number(invertido[1]);
		if (mes >= 1 && mes <= 12) return `${invertido[2]}-${String(mes).padStart(2, '0')}`;
	}

	const palabras = base.split(' ');
	for (let i = 0; i < palabras.length; i++) {
		const mes = MESES_PERIODO[palabras[i]];
		if (!mes) continue;
		// El año puede estar justo después o a una palabra de distancia ("diciembre de 2026").
		for (const salto of [1, 2]) {
			const anio = palabras[i + salto];
			if (anio && /^\d{4}$/.test(anio)) {
				return `${anio}-${String(mes).padStart(2, '0')}`;
			}
		}
	}
	return null;
}

/** Tokens de la etiqueta de envío de una factura (sin genéricos). */
function tokensEtiqueta(factura: FacturaParaDetalles): string[] {
	const vistos = new Set<string>();
	for (const etiqueta of [factura.etiquetaEnvio, factura.etiquetaNombre]) {
		if (!etiqueta?.trim()) continue;
		for (const token of tokensSignificativos(etiqueta)) vistos.add(token);
	}
	return [...vistos];
}

/** ¿El nombre del archivo menciona la etiqueta de la factura? */
export function coincideEtiqueta(nombreArchivo: string, factura: FacturaParaDetalles): boolean {
	const etiquetaTokens = tokensEtiqueta(factura);
	if (etiquetaTokens.length === 0) return false;
	const archivoTokens = new Set(tokensSignificativos(sinExtension(nombreArchivo)));
	return etiquetaTokens.every((token) => archivoTokens.has(token));
}

/** ¿El nombre del archivo menciona el período de la factura? */
export function coincidePeriodo(nombreArchivo: string, factura: FacturaParaDetalles): boolean {
	if (!factura.periodo) return false;
	return periodoEnNombre(nombreArchivo) === factura.periodo;
}

export interface ArchivoParaDetalles {
	file: File;
	nombre: string;
	rutaRelativa?: string;
}

/** Puntaje de coincidencia entre el nombre de un archivo y una factura. */
export function puntajeCoincidencia(
	nombreArchivo: string,
	factura: FacturaParaDetalles
): number {
	// Cada una vale menos que el nombre del servicio: si un archivo coincide con
	// varias facturas del mismo servicio, gana la que también coincide en etiqueta.
	const PUNTAJE_ETIQUETA = 80;
	const PUNTAJE_PERIODO = 40;

	const nombre = normalizarNombre(sinExtension(nombreArchivo));
	if (!nombre) return 0;
	const tokensArchivo = new Set(tokensSignificativos(sinExtension(nombreArchivo)));

	let mejor = 0;
	for (const campo of [factura.contactoFacturacion, factura.nombreFantasia ?? '']) {
		const objetivo = normalizarNombre(campo);
		if (!objetivo) continue;

		if (nombre === objetivo) {
			mejor = Math.max(mejor, 1000);
		} else if (nombre.includes(objetivo) || objetivo.includes(nombre)) {
			mejor = Math.max(mejor, 500 + objetivo.length);
		}

		const tokensObjetivo = tokensSignificativos(campo);
		if (tokensObjetivo.length === 0) continue;
		let coincidencias = 0;
		let caracteres = 0;
		for (const token of tokensObjetivo) {
			if (tokensArchivo.has(token)) {
				coincidencias += 1;
				caracteres += token.length;
			}
		}
		if (coincidencias > 0) {
			const proporcion = coincidencias / tokensObjetivo.length;
			mejor = Math.max(mejor, 100 * coincidencias + caracteres + proporcion * 50);
		}
	}

	// Etiqueta y período no crean coincidencia por sí solos: solo desempatan
	// facturas del mismo servicio.
	if (mejor === 0) return 0;
	if (coincideEtiqueta(nombreArchivo, factura)) mejor += PUNTAJE_ETIQUETA;
	if (coincidePeriodo(nombreArchivo, factura)) mejor += PUNTAJE_PERIODO;
	return mejor;
}

/**
 * Asigna cada archivo a la factura con mejor coincidencia. Primero intenta
 * con las facturas obligatorias y, con los archivos que no encontraron
 * obligatoria, prueba con el resto de las facturas.
 */
export function asociarArchivos<T extends ArchivoParaDetalles>(
	facturas: FacturaParaDetalles[],
	archivos: T[]
): { asignados: Map<number, T[]>; sinCoincidencia: T[] } {
	const asignados = new Map<number, T[]>();
	const prioridad = facturas.filter((factura) => factura.llevaAdjuntos === true);
	const resto = facturas.filter((factura) => factura.llevaAdjuntos !== true);

	let pendientes = [...archivos];
	for (const grupo of [prioridad, resto]) {
		if (grupo.length === 0 || pendientes.length === 0) continue;
		const siguientes: T[] = [];
		for (const archivo of pendientes) {
			let mejorFactura: FacturaParaDetalles | null = null;
			let mejorPuntaje = 0;
			let mejorEtiqueta = false;
			let mejorPeriodo = false;
			for (const factura of grupo) {
				const puntaje = puntajeCoincidencia(archivo.nombre, factura);
				if (puntaje === 0) continue;
				const etiqueta = coincideEtiqueta(archivo.nombre, factura);
				const periodo = coincidePeriodo(archivo.nombre, factura);
				// En empates: primero la que coincide en etiqueta, después período.
				const gana =
					puntaje > mejorPuntaje ||
					(puntaje === mejorPuntaje &&
						((etiqueta && !mejorEtiqueta) ||
							(etiqueta === mejorEtiqueta && periodo && !mejorPeriodo)));
				if (gana) {
					mejorPuntaje = puntaje;
					mejorFactura = factura;
					mejorEtiqueta = etiqueta;
					mejorPeriodo = periodo;
				}
			}
			if (!mejorFactura) {
				siguientes.push(archivo);
				continue;
			}
			const lista = asignados.get(mejorFactura.id) ?? [];
			lista.push(archivo);
			asignados.set(mejorFactura.id, lista);
		}
		pendientes = siguientes;
	}

	return { asignados, sinCoincidencia: pendientes };
}

// ---------- Selector de carpeta local (File System Access API) ----------

type EstadoPermiso = 'granted' | 'denied' | 'prompt';

interface ArchivoHandleLocal {
	kind: 'file';
	name: string;
	getFile(): Promise<File>;
}

interface DirectorioHandleLocal {
	kind: 'directory';
	name: string;
	entries(): AsyncIterableIterator<[string, ArchivoHandleLocal | DirectorioHandleLocal]>;
	queryPermission?(descripcion?: { mode?: 'read' | 'readwrite' }): Promise<EstadoPermiso>;
	requestPermission?(descripcion?: { mode?: 'read' | 'readwrite' }): Promise<EstadoPermiso>;
}

type VentanaConSelector = Window & {
	showDirectoryPicker?: (opciones?: {
		id?: string;
		mode?: 'read' | 'readwrite';
	}) => Promise<DirectorioHandleLocal>;
};

export interface ArchivoLocal extends ArchivoParaDetalles {
	file: File;
	nombre: string;
	rutaRelativa: string;
}

export interface CarpetaElegida {
	nombre: string;
	archivos: ArchivoLocal[];
	ignorados: number;
}

export function soportaSelectorCarpetas(): boolean {
	return (
		typeof window !== 'undefined' &&
		typeof (window as VentanaConSelector).showDirectoryPicker === 'function'
	);
}

export async function elegirCarpetaLocal(): Promise<CarpetaElegida | null> {
	const selector = (window as VentanaConSelector).showDirectoryPicker;
	if (!selector) {
		throw new Error('Este navegador no permite elegir carpetas locales. Usá Chrome o Edge.');
	}

	let raiz: DirectorioHandleLocal;
	try {
		raiz = await selector.call(window, { id: 'crm-detalles-automaticos', mode: 'read' });
	} catch (error) {
		if ((error as { name?: string })?.name === 'AbortError') return null;
		throw new Error('No se pudo abrir la carpeta seleccionada.');
	}

	const archivos: ArchivoLocal[] = [];
	let ignorados = 0;
	const MAX_ARCHIVOS = 500;
	const MAX_PROFUNDIDAD = 3;

	const recorrer = async (
		directorio: DirectorioHandleLocal,
		prefijo: string,
		profundidad: number
	) => {
		for await (const [nombre, handle] of directorio.entries()) {
			if (archivos.length >= MAX_ARCHIVOS) return;
			if (handle.kind === 'file') {
				try {
					const file = await handle.getFile();
					if (validarArchivoAdjunto(file)) {
						ignorados += 1;
						continue;
					}
					archivos.push({
						file,
						nombre: file.name,
						rutaRelativa: prefijo ? `${prefijo}/${file.name}` : file.name
					});
				} catch {
					ignorados += 1;
				}
				continue;
			}
			if (
				handle.kind === 'directory' &&
				profundidad < MAX_PROFUNDIDAD &&
				!nombre.startsWith('.') &&
				nombre.toLowerCase() !== 'node_modules'
			) {
				await recorrer(
					handle,
					prefijo ? `${prefijo}/${handle.name}` : handle.name,
					profundidad + 1
				);
			}
		}
	};

	await recorrer(raiz, '', 0);
	return { nombre: raiz.name, archivos, ignorados };
}
