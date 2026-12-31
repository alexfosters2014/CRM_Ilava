import type { FacturaListado } from '#lib/server/repositorios/facturas.ts';

/**
 * Capa: Servicios (servidor) — comparación para la importación "a la inversa"
 * de multifactura desde Excel.
 *
 * El frontend parsea el `.xlsx` con SheetJS (mismo lector que plantillas) y
 * manda las filas normalizadas; acá se agrupan por factura, se emparejan con
 * las facturas del Facturador por similitud y se calculan SOLO las diferencias
 * (cabecera, adenda, auxiliares y líneas).
 */

export interface FilaPlanillaImportada {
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
	grupoFacturacion?: string | null;
}

export interface LineaImportada {
	codigo: string;
	detalle: string;
	cantidad: number;
	importeUnitario: number;
}

export interface FacturaImportada {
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

export interface CambioCampo {
	campo: string;
	antes: string;
	despues: string;
	/** `true` si el valor efectivamente cambia (en la UI va en rojo). */
	cambiado?: boolean;
}

export interface LineaComparada {
	tipo: 'igual' | 'cambio' | 'nueva' | 'falta';
	cambios: Array<'codigo' | 'detalle' | 'cantidad' | 'precio'>;
	antes: LineaImportada | null;
	despues: LineaImportada | null;
	lineaOriginalId: number | null;
}

export interface DiferenciasFactura {
	general: CambioCampo[];
	anda: CambioCampo | null;
	auxiliares: CambioCampo[];
	lineas: LineaComparada[];
}

export interface FacturaComparada {
	importada: FacturaImportada;
	/**
	 * Acción sugerida: `SUSTITUIR` cuando hay una factura original parecida y
	 * es viable; `ALTA` cuando no hay match y se propone crear una factura nueva
	 * con los datos de la planilla; `REVISAR` cuando el match es dudoso o la
	 * factura original no está disponible (no se marca por el check general).
	 */
	accion: 'SUSTITUIR' | 'ALTA' | 'REVISAR';
	/** Servicio del catálogo que se usaría si se da de alta (solo `ALTA`). */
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
	diferencias: DiferenciasFactura;
	aplicable: boolean;
}

export function normalizarTexto(valor: string | null | undefined): string {
	return (valor ?? '')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.trim();
}

function numeroIgual(a: number | string | null | undefined, b: number | string | null | undefined): boolean {
	const na = Number(a ?? 0);
	const nb = Number(b ?? 0);
	return Number.isFinite(na) && Number.isFinite(nb) && Math.abs(na - nb) < 0.005;
}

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

/** Agrupa las filas de la planilla en facturas (contacto + agrupador). */
export function agruparEnFacturas(filas: FilaPlanillaImportada[]): FacturaImportada[] {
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

function formatearFechaCorta(iso: string | null | undefined): string {
	if (!iso) return '';
	const [anio, mes, dia] = iso.slice(0, 10).split('-');
	if (!anio || !mes || !dia) return iso;
	return `${dia}/${mes}/${anio}`;
}

/**
 * Diferencias entre la factura importada y la original.
 *
 * Se devuelven TODOS los campos de General, Adenda y Campos auxiliares (los que
 * no cambian con `cambiado: false`) y todas las líneas; la UI marca en rojo
 * solo los cambios efectivos. Así se ve de un vistazo qué cambia y qué no.
 */
export function calcularDiferencias(importada: FacturaImportada, original: FacturaListado): DiferenciasFactura {
	const general: CambioCampo[] = [];
	const auxiliares: CambioCampo[] = [];
	let anda: CambioCampo | null = null;

	/**
	 * `siempre` = el campo se pisa aunque la planilla venga vacía (auxiliares).
	 * Sin `siempre` (cabecera general): un valor vacío en la planilla NO se
	 * aplica, así que tampoco cuenta como cambio efectivo.
	 */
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

	agregar(general, 'Contacto', original.contactoFacturacion, importada.contacto);
	agregar(general, 'Fecha', formatearFechaCorta(original.fecha), formatearFechaCorta(importada.fecha));
	agregar(general, 'Tipo de comprobante', original.tipoComprobante ?? '', importada.tipoComprobante ?? '');
	agregar(general, 'Tipo de precio', original.tipoPrecio ?? '', importada.tipoPrecio ?? '');
	agregar(general, 'Serie', original.serie ?? '', importada.serie ?? '');
	agregar(general, 'Moneda', original.moneda, importada.moneda ?? '');
	agregar(general, 'ID Cliente', original.idCliente != null ? String(original.idCliente) : '', importada.idCliente ?? '');
	agregar(general, 'Grupo Facturación', original.grupoNombre, importada.grupoFacturacion ?? '');

	// La adenda se muestra siempre (cambie o no).
	{
		const a = original.comentarioGeneral ?? '';
		const d = importada.comentario ?? '';
		anda = { campo: 'Adenda', antes: a, despues: d, cambiado: normalizarTexto(a) !== normalizarTexto(d) };
	}

	// Auxiliares: se pisan con lo que traiga la planilla, incluso vacío (regla de piso).
	// Se muestran siempre los cuatro, cambien o no.
	agregar(auxiliares, 'EFactura: ID Compra', original.idCompra ?? '', importada.idCompra ?? '', { siempre: true });
	agregar(auxiliares, 'UTE fecha vencimiento', formatearFechaCorta(original.uteVencimiento), formatearFechaCorta(importada.vencimiento), { siempre: true });
	agregar(auxiliares, 'Detalle', original.detalleAuxiliar ?? '', importada.detalleAuxiliar ?? '', { siempre: true });
	agregar(auxiliares, 'Información adicional', original.informacionAdicional ?? '', importada.informacionAdicional ?? '', { siempre: true });

	const usadasOrig = new Set<number>();
	const usadasImp = new Set<number>();
	const pares: Array<{ imp: LineaImportada; orig: (typeof original.lineas)[number] | null }> = [];

	importada.lineas.forEach((imp, i) => {
		const porCodigo = original.lineas.find((o) => !usadasOrig.has(o.id) && numeroIgual(imp.codigo, o.codigo));
		if (porCodigo) {
			usadasOrig.add(porCodigo.id);
			usadasImp.add(i);
			pares.push({ imp, orig: porCodigo });
		}
	});

	importada.lineas.forEach((imp, i) => {
		if (usadasImp.has(i)) return;
		let mejor: { orig: (typeof original.lineas)[number]; score: number } | null = null;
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
			return { tipo: 'nueva', cambios: [], antes: null, despues: imp, lineaOriginalId: null };
		}
		const antes: LineaImportada = {
			codigo: orig.codigo,
			detalle: orig.detalle || orig.descripcion || '',
			cantidad: Number(orig.cantidad),
			importeUnitario: Number(orig.importeUnitario)
		};
		const cambios: LineaComparada['cambios'] = [];
		if (!numeroIgual(antes.codigo, imp.codigo)) cambios.push('codigo');
		if (similitudTexto(antes.detalle, imp.detalle) < 1) cambios.push('detalle');
		if (!numeroIgual(antes.cantidad, imp.cantidad)) cambios.push('cantidad');
		if (!numeroIgual(antes.importeUnitario, imp.importeUnitario)) cambios.push('precio');
		return {
			tipo: cambios.length ? 'cambio' : 'igual',
			cambios,
			antes,
			despues: imp,
			lineaOriginalId: orig.id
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
			lineaOriginalId: o.id
		});
	}

	return { general, anda, auxiliares, lineas };
}

/**
 * Puntaje de similitud (0..100): comprobante (20), moneda (10), cantidad de
 * líneas (10) y líneas emparejadas (60).
 *
 * Una línea solo se considera emparejada si comparte código o descripción con
 * la de la planilla (si no, "Pago diferente" contra "Vigilancia" no es match
 * sólo por tener la misma cantidad o precio).
 */
export function puntuarSimilitud(importada: FacturaImportada, original: FacturaListado): number {
	let puntaje = 0;
	if (normalizarTexto(importada.tipoComprobante) === normalizarTexto(original.tipoComprobante)) puntaje += 20;
	if (normalizarTexto(importada.moneda) === normalizarTexto(original.moneda)) puntaje += 10;
	if (importada.lineas.length === original.lineas.length) puntaje += 10;

	const usadas = new Set<number>();
	for (const linea of importada.lineas) {
		let mejor: { linea: (typeof original.lineas)[number]; score: number } | null = null;
		for (const orig of original.lineas) {
			if (usadas.has(orig.id)) continue;
			const mismoCodigo = numeroIgual(linea.codigo, orig.codigo);
			const simDetalle = similitudTexto(linea.detalle, orig.detalle || orig.descripcion || '');
			const score =
				(mismoCodigo ? 0.4 : 0) +
				0.3 * simDetalle +
				0.2 * (numeroIgual(linea.cantidad, orig.cantidad) ? 1 : 0) +
				0.1 * (numeroIgual(linea.importeUnitario, orig.importeUnitario) ? 1 : 0);
			if (!mejor || score > mejor.score) mejor = { linea: orig, score };
		}
		if (!mejor) continue;
		const coincide =
			numeroIgual(linea.codigo, mejor.linea.codigo) ||
			similitudTexto(linea.detalle, mejor.linea.detalle || mejor.linea.descripcion || '') >= 0.5;
		if (mejor.score >= 0.35 && coincide) {
			usadas.add(mejor.linea.id);
			puntaje += 60 * (mejor.score / Math.max(importada.lineas.length, original.lineas.length));
		}
	}
	return Math.min(100, Math.round(puntaje * 10) / 10);
}

function nivelDe(puntaje: number): { nivel: FacturaComparada['nivel']; aplicable: boolean } {
	if (puntaje >= 85) return { nivel: 'alta', aplicable: true };
	if (puntaje >= 70) return { nivel: 'media', aplicable: true };
	if (puntaje >= 50) return { nivel: 'revisar', aplicable: true };
	return { nivel: 'baja', aplicable: false };
}

/** Grupo de facturación del catálogo (para resolver el nombre de la planilla). */
export interface GrupoCandidato {
	id: number;
	nombre: string;
	activo: boolean;
}

/**
 * Resuelve el grupo de facturación de la planilla contra el catálogo: match
 * exacto normalizado (sin tildes, minúsculas) solo entre grupos activos. Los
 * catálogos no se auto-crean: si no existe se devuelve `null` y el endpoint
 * avisa en vez de adivinar.
 */
export function resolverGrupoFacturacion(
	nombre: string | null | undefined,
	grupos: GrupoCandidato[]
): { id: number; nombre: string } | null {
	const objetivo = normalizarTexto(nombre);
	if (!objetivo) return null;
	const encontrado = grupos.find((g) => g.activo && normalizarTexto(g.nombre) === objetivo);
	return encontrado ? { id: encontrado.id, nombre: encontrado.nombre } : null;
}

/** Servicio del catálogo que se sugiere para un alta (match exacto por nombre). */
export interface ServicioCandidato {
	id: number;
	nombre: string;
	contactoFacturacion: string;
	grupoId: number;
}

/**
 * Servicio sugerido para un alta: el contacto de la planilla debe coincidir
 * EXACTO (normalizado) con el nombre o el contacto de facturación del servicio.
 * Si no hay coincidencia exacta no se adivina: el alta queda para elegir a mano.
 */
export function sugerirServicio(
	importada: FacturaImportada,
	servicios: ServicioCandidato[]
): ServicioCandidato | null {
	const objetivo = normalizarTexto(importada.contacto);
	if (!objetivo) return null;
	return (
		servicios.find(
			(servicio) =>
				normalizarTexto(servicio.nombre) === objetivo ||
				normalizarTexto(servicio.contactoFacturacion) === objetivo
		) ?? null
	);
}

/**
 * Compara la planilla contra las facturas editables del Facturador.
 *
 * - Con factura parecida → `SUSTITUIR` (o `REVISAR` si la confianza es baja).
 * - Sin factura parecida → `ALTA`: se propone crear una factura nueva con los
 *   valores de la planilla; si el contacto coincide con un servicio del
 *   catálogo queda `aplicable`, si no, se debe elegir el servicio a mano.
 */
export function compararFacturas(
	importadas: FacturaImportada[],
	originales: FacturaListado[],
	servicios: ServicioCandidato[] = []
): FacturaComparada[] {
	const resultado: FacturaComparada[] = [];
	const usadas = new Set<number>();
	const candidatas = originales.filter((f) => f.estado === 'PROCESO' || f.estado === 'PENDIENTE');

	for (const importada of importadas) {
		const libres = candidatas.filter((f) => !usadas.has(f.id));
		let mejor: { original: FacturaListado; puntaje: number } | null = null;
		for (const original of libres) {
			const puntaje = puntuarSimilitud(importada, original);
			if (!mejor || puntaje > mejor.puntaje) mejor = { original, puntaje };
		}
		if (!mejor) {
			const sugerido = sugerirServicio(importada, servicios);
			resultado.push({
				importada,
				accion: 'ALTA',
				servicioSugerido: sugerido
					? { id: sugerido.id, nombre: sugerido.nombre, grupoId: sugerido.grupoId }
					: null,
				original: null,
				puntaje: 0,
				nivel: 'baja',
				motivo: sugerido
					? 'No hay factura parecida en el Facturador: se propone darla de alta con el servicio sugerido.'
					: 'No hay factura parecida ni servicio que coincida: elegí el servicio para darla de alta.',
				diferencias: { general: [], anda: null, auxiliares: [], lineas: [] },
				// El alta se puede marcar solo si se resolvió el servicio del catálogo.
				aplicable: sugerido !== null
			});
			continue;
		}
		const { nivel, aplicable } = nivelDe(mejor.puntaje);

		// Confianza baja: la factura parecida NO sirve para sustituir. Se trata
		// como "sin match": se propone darla de alta (si hay servicio que
		// coincida) y luego revisar.
		if (nivel === 'baja') {
			const sugerido = sugerirServicio(importada, servicios);
			resultado.push({
				importada,
				accion: 'ALTA',
				servicioSugerido: sugerido
					? { id: sugerido.id, nombre: sugerido.nombre, grupoId: sugerido.grupoId }
					: null,
				original: null,
				puntaje: mejor.puntaje,
				nivel,
				motivo: sugerido
					? 'No hay factura parecida en el Facturador: se propone darla de alta con el servicio sugerido.'
					: 'No hay factura parecida ni servicio que coincida: elegí el servicio para darla de alta.',
				diferencias: calcularDiferencias(importada, mejor.original),
				aplicable: sugerido !== null
			});
			usadas.add(mejor.original.id);
			continue;
		}

		usadas.add(mejor.original.id);
		resultado.push({
			importada,
			accion: 'SUSTITUIR',
			servicioSugerido: null,
			original: {
				id: mejor.original.id,
				contactoFacturacion: mejor.original.contactoFacturacion,
				grupoNombre: mejor.original.grupoNombre,
				tipoComprobante: mejor.original.tipoComprobante,
				moneda: mejor.original.moneda,
				tipoPrecio: mejor.original.tipoPrecio,
				fecha: mejor.original.fecha,
				serie: mejor.original.serie,
				comentarioGeneral: mejor.original.comentarioGeneral
			},
			puntaje: mejor.puntaje,
			nivel,
			motivo: null,
			diferencias: calcularDiferencias(importada, mejor.original),
			aplicable
		});
	}
	return resultado;
}
