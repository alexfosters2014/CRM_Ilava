import type { FacturaListado, LineaFactura } from '#lib/servicios-datos-api/facturas.ts';
import type { FilaImportacion } from './importacion.ts';

/**
 * Capa: Servicios (frontend) — importación "a la inversa" de multifactura.
 *
 * La planilla es la MISMA que levanta las plantillas (`leerPlantillasDesdeExcel`
 * devuelve `FilaImportacion[]`). Acá se agrupan las filas por factura, se calculan
 * las diferencias contra la factura del Facturador y se puntúa la similitud para
 * proponer la factura más parecida. Funciones puras: tests unitarios.
 */

export interface FacturaImportada {
	/** Clave estable para seleccionar/actualizar en la UI. */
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
	grupoFacturacion: string | null;
	lineas: LineaImportada[];
}

export interface LineaImportada {
	codigo: string;
	/** Descripción del artículo: `Artículo: comentario` (o el nombre). */
	detalle: string;
	cantidad: number;
	importeUnitario: number;
}

/**
 * Agrupa las filas de la planilla en facturas.
 *
 * La planilla repite en cada fila los datos del documento. Se agrupa por
 * `contacto + agrupador` (el número simbólico del exportador); la cabecera sale
 * de la primera fila del grupo y las líneas conservan el orden de la planilla.
 */
export function agruparEnFacturas(filas: FilaImportacion[]): FacturaImportada[] {
	const grupos = new Map<string, FacturaImportada>();

	for (const fila of filas) {
		const agrupador = (fila.agrupador ?? '').trim() || '1';
		const clave = `${normalizarTexto(fila.contacto)}|${normalizarTexto(agrupador)}`;
		let factura = grupos.get(clave);

		if (!factura) {
			factura = {
				clave,
				contacto: fila.contacto.trim(),
				agrupador,
				fecha: fila.fecha ?? null,
				serie: fila.serie ?? null,
				numero: null,
				moneda: fila.moneda ?? null,
				tipoComprobante: fila.tipoComprobante ?? null,
				tipoPrecio: fila.tipoPrecio ?? null,
				comentario: fila.comentario ?? null,
				detalleAuxiliar: null,
				informacionAdicional: fila.informacionAdicional ?? null,
				idCompra: fila.idCompra ?? null,
				vencimiento: fila.vencimiento ?? null,
				idCliente: fila.idCliente ?? null,
				grupoFacturacion: fila.grupoFacturacion ?? null,
				lineas: []
			};
			grupos.set(clave, factura);
		}

		factura.lineas.push({
			codigo: fila.articuloCodigo.trim(),
			detalle: (fila.detalle ?? '').trim(),
			cantidad: fila.cantidad ?? 0,
			importeUnitario: fila.importeUnitario ?? 0
		});
	}

	return [...grupos.values()];
}

/* ------------------------------------------------------------------ */
/* Diferencias                                                         */
/* ------------------------------------------------------------------ */

export type TipoLinea = 'igual' | 'cambio' | 'nueva' | 'falta';

export interface CambioCampo {
	campo: string;
	antes: string;
	despues: string;
	/** `true` si el valor efectivamente cambia (en la UI va en rojo). */
	cambiado?: boolean;
}

export interface LineaComparada {
	tipo: TipoLinea;
	/** Campos que cambiaron (cód./descripción/cantidad/precio). */
	cambios: Array<'codigo' | 'detalle' | 'cantidad' | 'precio'>;
	antes: LineaImportada | null;
	despues: LineaImportada | null;
	/** Línea del Facturador que se actualiza / quita, si aplica. */
	lineaOriginalId: number | null;
	lineaOriginalArticuloId: number | null;
}

export interface DiferenciasFactura {
	general: CambioCampo[];
	anda: CambioCampo | null;
	auxiliares: CambioCampo[];
	lineas: LineaComparada[];
}

export interface FacturaComparada {
	importada: FacturaImportada;
	/** Factura del Facturador más parecida (si hay alguna). */
	original: FacturaListado | null;
	puntaje: number;
	nivel: 'alta' | 'media' | 'revisar' | 'baja';
	motivo: string | null;
	diferencias: DiferenciasFactura;
	/** ¿Se puede sustituir? (baja confianza no se marca desde el check general). */
	aplicable: boolean;
}

/** Normaliza texto: sin tildes, minúsculas, espacios colapsados. */
export function normalizarTexto(valor: string | null | undefined): string {
	return (valor ?? '')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.trim();
}

function textoIgual(a: string | null | undefined, b: string | null | undefined): boolean {
	return normalizarTexto(a) === normalizarTexto(b);
}

function numeroIgual(a: number | string | null | undefined, b: number | string | null | undefined): boolean {
	const na = Number(a ?? 0);
	const nb = Number(b ?? 0);
	return Number.isFinite(na) && Number.isFinite(nb) && Math.abs(na - nb) < 0.005;
}

function formatearNumero(valor: number | string | null | undefined): string {
	const n = Number(valor ?? 0);
	if (!Number.isFinite(n)) return String(valor ?? '');
	return n.toLocaleString('es-UY', { maximumFractionDigits: 2 });
}

/** Similitud 0..1 entre dos textos (bigramas + prefijo). */
export function similitudTexto(a: string, b: string): number {
	const na = normalizarTexto(a);
	const nb = normalizarTexto(b);
	if (!na && !nb) return 1;
	if (!na || !nb) return 0;
	if (na === nb) return 1;
	if (na.includes(nb) || nb.includes(na)) return 0.85;

	const bigramas = (texto: string) => {
		const set = new Set<string>();
		for (let i = 0; i < texto.length - 1; i++) set.add(texto.slice(i, i + 2));
		return set;
	};
	const aSet = bigramas(na);
	const bSet = bigramas(nb);
	if (aSet.size === 0 || bSet.size === 0) return 0;
	let comunes = 0;
	for (const b of bSet) if (aSet.has(b)) comunes++;
	return (2 * comunes) / (aSet.size + bSet.size);
}

/**
 * Puntúa la similitud entre una factura importada y una del Facturador (0..100).
 * Pesos: comprobante 20, moneda 10, cantidad de líneas 10, líneas 60 (código,
 * descripción y precio por línea emparejada).
 */
export function puntuarSimilitud(
	importada: FacturaImportada,
	original: FacturaListado
): { puntaje: number; emparejadas: Array<{ imp: LineaImportada; orig: LineaFactura }> } {
	let puntaje = 0;
	if (textoIgual(importada.tipoComprobante, original.tipoComprobante)) puntaje += 20;
	if (textoIgual(importada.moneda, original.moneda)) puntaje += 10;
	if (importada.lineas.length === original.lineas.length) puntaje += 10;

	const usadas = new Set<number>();
	const emparejadas: Array<{ imp: LineaImportada; orig: LineaFactura }> = [];

	for (const linea of importada.lineas) {
		let mejor: { linea: LineaFactura; score: number } | null = null;
		for (const orig of original.lineas) {
			if (usadas.has(orig.id)) continue;
			let score = 0;
			if (numeroIgual(linea.codigo, orig.codigo)) score += 0.4;
			score += 0.3 * similitudTexto(linea.detalle || '', orig.detalle || orig.descripcion || '');
			score += 0.2 * (numeroIgual(linea.cantidad, orig.cantidad) ? 1 : 0);
			score += 0.1 * (numeroIgual(linea.importeUnitario, orig.importeUnitario) ? 1 : 0);
			if (!mejor || score > mejor.score) mejor = { linea: orig, score };
		}
		/* Umbral mínimo para considerar que dos líneas se corresponden. */
		if (mejor && mejor.score >= 0.35) {
			usadas.add(mejor.linea.id);
			emparejadas.push({ imp: linea, orig: mejor.linea });
			puntaje += 60 * (mejor.score / Math.max(importada.lineas.length, original.lineas.length));
		}
	}

	return { puntaje: Math.min(100, Math.round(puntaje * 10) / 10), emparejadas };
}

/** Fortalezas y motivos que pueden llevar a "revisar". */
function nivelDe(puntaje: number): { nivel: FacturaComparada['nivel']; aplicable: boolean } {
	if (puntaje >= 85) return { nivel: 'alta', aplicable: true };
	if (puntaje >= 70) return { nivel: 'media', aplicable: true };
	if (puntaje >= 50) return { nivel: 'revisar', aplicable: true };
	return { nivel: 'baja', aplicable: false };
}

/**
 * Empareja cada factura importada con la factura más parecida del Facturador y
 * calcula sus diferencias. Cada factura original se usa como máximo una vez.
 */
export function compararFacturas(
	importadas: FacturaImportada[],
	originales: FacturaListado[]
): FacturaComparada[] {
	const resultado: FacturaComparada[] = [];
	const usadas = new Set<number>();
	const candidatas = originales.filter((f) => f.estado === 'PROCESO' || f.estado === 'PENDIENTE');

	for (const importada of importadas) {
		const libres = candidatas.filter((f) => !usadas.has(f.id));
		let mejor: { original: FacturaListado; puntaje: number } | null = null;
		for (const original of libres) {
			const { puntaje } = puntuarSimilitud(importada, original);
			if (!mejor || puntaje > mejor.puntaje) mejor = { original, puntaje };
		}

		if (!mejor) {
			resultado.push({
				importada,
				original: null,
				puntaje: 0,
				nivel: 'baja',
				motivo: 'No hay factura del Facturador disponible para sustituir.',
				diferencias: { general: [], anda: null, auxiliares: [], lineas: [] },
				aplicable: false
			});
			continue;
		}

		usadas.add(mejor.original.id);
		const { nivel, aplicable } = nivelDe(mejor.puntaje);
		resultado.push({
			importada,
			original: mejor.original,
			puntaje: mejor.puntaje,
			nivel,
			motivo: null,
			diferencias: calcularDiferencias(importada, mejor.original),
			aplicable
		});
	}

	return resultado;
}

/** Calcula solo las diferencias (para el panel "solo lo que cambia"). */
export function calcularDiferencias(
	importada: FacturaImportada,
	original: FacturaListado
): DiferenciasFactura {
	const general: CambioCampo[] = [];
	const auxiliares: CambioCampo[] = [];
	let anda: CambioCampo | null = null;

	// TODOS los campos se devuelven (cambien o no): la UI muestra el set completo
	// y pinta en rojo solo los que cambian efectivamente. Un valor vacío en la
	// planilla de cabecera (General) no se pisa, así que no cuenta como cambio;
	// los auxiliares sí se pisan aunque vengan vacíos (`siempre`).
	const agregar = (
		destino: CambioCampo[],
		campo: string,
		antes: string,
		despues: string,
		opciones?: { siempre?: boolean }
	) => {
		const a = antes.trim();
		const d = despues.trim();
		const distinto = normalizarTexto(a) !== normalizarTexto(d);
		const cambiado = opciones?.siempre ? distinto : d !== '' && distinto;
		destino.push({ campo, antes: a, despues: d, cambiado });
	};

	const fecha = (iso: string | null | undefined) => formatearFechaCorta(iso);

	agregar(general, 'Contacto', original.contactoFacturacion, importada.contacto);
	agregar(general, 'Fecha', fecha(original.fecha), fecha(importada.fecha));
	agregar(general, 'Tipo de comprobante', original.tipoComprobante ?? '', importada.tipoComprobante ?? '');
	agregar(general, 'Tipo de precio', original.tipoPrecio ?? '', importada.tipoPrecio ?? '');
	agregar(general, 'Serie', original.serie ?? '', importada.serie ?? '');
	agregar(general, 'Moneda', original.moneda, importada.moneda ?? '');
	agregar(general, 'ID Cliente', original.idCliente != null ? String(original.idCliente) : '', importada.idCliente ?? '');
	agregar(general, 'Grupo Facturación', original.grupoNombre, importada.grupoFacturacion ?? '');

	const adendaAntes = original.comentarioGeneral ?? '';
	const adendaDespues = importada.comentario ?? '';
	anda = {
		campo: 'Adenda',
		antes: adendaAntes,
		despues: adendaDespues,
		cambiado: normalizarTexto(adendaAntes) !== normalizarTexto(adendaDespues)
	};

	// Auxiliares: se muestran siempre los cuatro (cambien o no); la regla de piso
	// es que se pisan aunque la planilla venga vacía.
	agregar(auxiliares, 'EFactura: ID Compra', original.idCompra ?? '', importada.idCompra ?? '', { siempre: true });
	agregar(auxiliares, 'UTE fecha vencimiento', fecha(original.uteVencimiento), fecha(importada.vencimiento), { siempre: true });
	agregar(auxiliares, 'Detalle', original.detalleAuxiliar ?? '', importada.detalleAuxiliar ?? '', { siempre: true });
	agregar(auxiliares, 'Información adicional', original.informacionAdicional ?? '', importada.informacionAdicional ?? '', { siempre: true });

	/* Líneas: emparejar por código exacto, luego por mejor puntaje, luego por orden. */
	const usadasOrig = new Set<number>();
	const usadasImp = new Set<number>();
	const pares: Array<{ imp: LineaImportada; orig: LineaFactura | null }> = [];

	importada.lineas.forEach((imp, i) => {
		const porCodigo = original.lineas.find(
			(o) => !usadasOrig.has(o.id) && numeroIgual(imp.codigo, o.codigo)
		);
		if (porCodigo) {
			usadasOrig.add(porCodigo.id);
			usadasImp.add(i);
			pares.push({ imp, orig: porCodigo });
		}
	});

	importada.lineas.forEach((imp, i) => {
		if (usadasImp.has(i)) return;
		let mejor: { orig: LineaFactura; score: number } | null = null;
		for (const o of original.lineas) {
			if (usadasOrig.has(o.id)) continue;
			const score =
				0.5 * similitudTexto(imp.detalle, o.detalle || o.descripcion || '') +
				0.3 * (numeroIgual(imp.importeUnitario, o.importeUnitario) ? 1 : 0) +
				0.2 * (numeroIgual(imp.cantidad, o.cantidad) ? 1 : 0);
			if (!mejor || score > mejor.score) mejor = { orig: o, score };
		}
		if (mejor && mejor.score >= 0.35) {
			usadasOrig.add(mejor.orig.id);
			usadasImp.add(i);
			pares.push({ imp, orig: mejor.orig });
		} else {
			pares.push({ imp, orig: null });
		}
	});

	const lineas: LineaComparada[] = pares.map(({ imp, orig }) => {
		if (!orig) {
			return {
				tipo: 'nueva' as const,
				cambios: [],
				antes: null,
				despues: imp,
				lineaOriginalId: null,
				lineaOriginalArticuloId: null
			};
		}
		const antes: LineaImportada = {
			codigo: orig.codigo,
			detalle: orig.detalle || orig.descripcion || '',
			cantidad: Number(orig.cantidad),
			importeUnitario: Number(orig.importeUnitario)
		};
		const cambios: LineaComparada['cambios'] = [];
		if (numeroIgual(antes.codigo, imp.codigo) === false) cambios.push('codigo');
		if (similitudTexto(antes.detalle, imp.detalle) < 1) cambios.push('detalle');
		if (!numeroIgual(antes.cantidad, imp.cantidad)) cambios.push('cantidad');
		if (!numeroIgual(antes.importeUnitario, imp.importeUnitario)) cambios.push('precio');
		return {
			tipo: cambios.length ? ('cambio' as const) : ('igual' as const),
			cambios,
			antes,
			despues: imp,
			lineaOriginalId: orig.id,
			lineaOriginalArticuloId: orig.articuloId
		};
	});

	for (const o of original.lineas) {
		if (usadasOrig.has(o.id)) continue;
		lineas.push({
			tipo: 'falta',
			cambios: [],
			antes: {
				codigo: o.codigo,
				detalle: o.detalle || o.descripcion || '',
				cantidad: Number(o.cantidad),
				importeUnitario: Number(o.importeUnitario)
			},
			despues: null,
			lineaOriginalId: o.id,
			lineaOriginalArticuloId: o.articuloId
		});
	}

	return { general, anda, auxiliares, lineas };
}

function formatearFechaCorta(iso: string | null | undefined): string {
	if (!iso) return '';
	const [anio, mes, dia] = iso.slice(0, 10).split('-');
	if (!anio || !mes || !dia) return iso;
	return `${dia}/${mes}/${anio}`;
}

/** Cantidad de cambios efectivos de una comparación (para contadores de la UI). */
export function contarCambios(d: DiferenciasFactura): number {
	return (
		d.general.filter((c) => c.cambiado).length +
		(d.anda?.cambiado ? 1 : 0) +
		d.auxiliares.filter((c) => c.cambiado).length +
		d.lineas.filter((l) => l.tipo !== 'igual').length
	);
}
