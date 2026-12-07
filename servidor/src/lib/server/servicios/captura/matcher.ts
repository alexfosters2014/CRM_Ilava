/**
 * Matcher del diario de ventas de Zureo (Fase 2).
 *
 * Pura lógica, sin base de datos: recibe las filas del diario (ya parseadas
 * por el worker en `diario.json`) y las facturas de la emisión, y devuelve el
 * resultado por fila.
 *
 * Niveles (gana el primero que queda 1:1):
 *   1. CONTACTO   nombre de facturación + tipo + moneda + neto.
 *   2. RUT        RUT + tipo + moneda + neto, solo si el RUT no es compartido
 *                 con otra sucursal y el nombre del diario no coincide.
 *   3. COMENTARIO desempate entre candidatos del mismo cliente.
 *   4. ORDEN      número ascendente del diario.
 *   5. REVISAR    tipo o importe que no coinciden, o ambigüedad no resuelta.
 *
 * El nombre de facturación es la identidad de la sucursal; el RUT es un
 * atributo de la empresa y puede repetirse entre sucursales. El importe neto
 * es un filtro duro: una factura nunca se queda con un comprobante de otro
 * importe.
 */

import { normalizarRut } from '../normalizar.ts';

export interface FilaDiario {
	/** Número concatenado del diario, ej. `A-41136`. */
	n: string;
	/** Tipo de comprobante con la abreviatura de Zureo, ej. `eF VCre`. */
	t: string;
	/** Nombre del contacto. */
	c: string;
	/** Identificador (RUT) del comprador; vacío en e-Tickets sin RUT. */
	r: string;
	/** Moneda (`$` o `USD`). */
	m: string;
	net: number | null;
	iv: number | null;
	red: number | null;
	/** Comentario (el texto que nosotros enviamos). */
	co: string;
}

export interface FacturaLote {
	facturaId: number;
	orden: number;
	contactoFacturacion: string;
	numeracion: string | null;
	/** Neto esperado: suma de cantidad × importe unitario de la factura. */
	neto: number | null;
	moneda: string;
	/** Abreviatura del tipo de comprobante según NUESTRO catálogo. */
	tipoAbreviatura: string | null;
	comentarioGeneral: string | null;
}

export type MatchTipo = 'RUT' | 'CONTACTO' | 'COMENTARIO' | 'ORDEN' | 'REVISAR' | 'NOTA_CREDITO';

export interface ResultadoMatch {
	/** Número concatenado del diario (serie-numero). */
	n: string;
	serie: string;
	numero: string;
	facturaId: number | null;
	matchTipo: MatchTipo;
	motivo: string | null;
	tipoVerificado: boolean;
	esNotaCredito: boolean;
	/** Para notas de crédito que anulan una factura del lote. */
	facturaAnuladaId: number | null;
	/** Serie-número de la factura anulada (solo notas de crédito). */
	anuladaPorNota: string | null;
	tipoZureo: string;
	moneda: string | null;
	iva: number | null;
	redondeo: number | null;
	contacto: string;
}

/**
 * Tipos de Zureo aceptados según NUESTRA abreviatura de catálogo.
 * `null` = sin mapeo conocido: se acepta cualquiera (solo informativo).
 * Ojo: "Venta Crédito" puede salir como e-Factura (con RUT) o e-Ticket.
 */
const TIPOS_ACEPTADOS: Record<string, string[]> = {
	// Abreviaturas "técnicas" usadas en pruebas/prototipo.
	EFVC: ['eF VCre'],
	ETVC: ['eT VCre'],
	EFVT: ['eF VCrT'],
	EFVD: ['eF VtaCrD'],
	EFVN: ['eF Ventaa'],
	ETVD: ['eT VtaCrD'],
	// Abreviaturas reales del catálogo del CRM.
	'VTA CRED': ['eF VCre', 'eT VCre'],
	'VTA CONT': ['eF VCrT', 'eF VtaCrD', 'eT VtaCrD'],
	'VC EXENT': ['eF VCre', 'eT VCre'],
	'VC AL $': ['eF VCrT', 'eT VCre'],
	'VC TECNO': ['eF VCre', 'eT VCre'],
	'VC MAN': ['eF VCre', 'eT VCre']
};

/** Tolerancia de comparación de importes (redondeos de la planilla). */
const TOLERANCIA = 0.01;

/** ¿El neto emitido en el diario coincide con el esperado por la factura? */
function montoCoincide(
	esperado: number | null | undefined,
	emitido: number | null | undefined
): boolean {
	// Sin dato de un lado no se puede descartar: el neto solo filtra cuando existe.
	if (esperado === null || esperado === undefined) return true;
	if (emitido === null || emitido === undefined) return true;
	// Se compara en centavos para que el ±0,01 no dependa del error de coma flotante.
	const centavos = (valor: number) => Math.round(valor * 100);
	return Math.abs(centavos(esperado) - centavos(emitido)) <= Math.round(TOLERANCIA * 100);
}

function montoTexto(valor: number | null | undefined): string {
	return valor === null || valor === undefined ? '—' : valor.toFixed(2);
}

function nombreNormalizado(valor: string | null | undefined): string {
	return (valor ?? '').toString().trim().toUpperCase().replace(/\s+/g, ' ');
}

function redondear2(valor: number | null | undefined): number | null {
	if (valor === null || valor === undefined) return null;
	return Math.round(valor * 100) / 100;
}

function serieDe(n: string): string {
	return n.split('-')[0] ?? '';
}

function numeroDe(n: string): string {
	return n.split('-')[1] ?? '';
}

function esNotaCredito(fila: FilaDiario): boolean {
	return /^Ne/i.test(fila.t) || (fila.net !== null && fila.net < 0);
}

/** Tipos de Zureo aceptados para nuestra abreviatura (null = sin mapeo). */
export function tiposZureoAceptados(abreviatura: string | null): string[] | null {
	if (!abreviatura) return null;
	const limpia = abreviatura.trim();
	// Lista del campo "abreviatura Zureo" del catálogo (varias separadas por coma).
	if (limpia.includes(',')) {
		const partes = limpia
			.split(',')
			.map((parte) => parte.trim())
			.filter(Boolean);
		if (partes.length > 0) return partes;
	}
	const clave = limpia.toUpperCase();
	const mapeados = TIPOS_ACEPTADOS[clave];
	if (mapeados) return mapeados;
	// Si la abreviatura YA es un tipo de Zureo (eF/eT/NeF/NeT...), se usa tal cual.
	if (/^(eF|eT|NeF|NeT|DeF)\b/i.test(limpia)) return [limpia];
	return null;
}

/** Opciones del matcheo: RUTs que el maestro comparte entre sucursales. */
export interface OpcionesMatch {
	/** RUT (solo dígitos) que identifican a más de un servicio del maestro. */
	rutsCompartidos?: Set<string>;
}

/**
 * Matchea las filas del diario contra las facturas de la emisión.
 *
 * Resuelve por jerarquía: nombre de facturación → RUT (si es inequívoco) →
 * comentario → orden determinista. El tipo de comprobante, la moneda y el neto
 * son filtros previos. Devuelve una entrada por factura del lote y una por nota
 * de crédito relevante.
 */
export function matchearDiario(
	diario: FilaDiario[],
	facturas: FacturaLote[],
	opciones: OpcionesMatch = {}
): ResultadoMatch[] {
	const resultados: ResultadoMatch[] = [];
	const usadas = new Set<number>();
	const rutsCompartidos = opciones.rutsCompartidos ?? new Set<string>();

	const porContacto = new Map<string, { fila: FilaDiario; indice: number }[]>();
	const porRut = new Map<string, { fila: FilaDiario; indice: number }[]>();

	diario.forEach((fila, indice) => {
		if (esNotaCredito(fila)) return;
		const claveC = nombreNormalizado(fila.c);
		const listaC = porContacto.get(claveC) ?? [];
		listaC.push({ fila, indice });
		porContacto.set(claveC, listaC);

		const rut = normalizarRut(fila.r);
		if (rut) {
			const listaR = porRut.get(rut) ?? [];
			listaR.push({ fila, indice });
			porRut.set(rut, listaR);
		}
	});

	for (const factura of facturas) {
		const contactoFactura = nombreNormalizado(factura.contactoFacturacion);
		const rutFactura = normalizarRut(factura.numeracion);
		const candidatosIndices = new Set<number>();

		for (const { indice } of porContacto.get(contactoFactura) ?? []) candidatosIndices.add(indice);
		if (rutFactura) {
			for (const { indice } of porRut.get(rutFactura) ?? []) candidatosIndices.add(indice);
		}

		const candidatos = [...candidatosIndices]
			.map((indice) => ({ fila: diario[indice], indice }))
			.filter(({ fila, indice }) => !usadas.has(indice) && fila.m === factura.moneda);

		if (candidatos.length === 0) {
			resultados.push(revisar(factura, 'Sin fila en el diario (fallida o anulada en Zureo)'));
			continue;
		}

		// 1. Tipo de comprobante: si hay mapeo, la fila tiene que coincidir.
		const aceptados = tiposZureoAceptados(factura.tipoAbreviatura);
		const coincideTipo = ({ fila }: { fila: FilaDiario }) =>
			!aceptados || aceptados.some((tipo) => tipo.toUpperCase() === fila.t.toUpperCase());
		const conTipo = candidatos.filter(coincideTipo);
		const tipoMal = candidatos.filter((candidato) => !coincideTipo(candidato));

		if (aceptados && conTipo.length === 0) {
			resultados.push(
				revisar(
					factura,
					`Tipo de comprobante no coincide (esperado ${aceptados.join('/')}, emitido ${tipoMal.map(({ fila }) => fila.t).join('/')})`,
					tipoMal[0]?.fila.t ?? ''
				)
			);
			continue;
		}

		// 2. Importe neto: filtro duro. Nunca se acepta un comprobante de otro importe.
		const conImporte = conTipo.filter(({ fila }) => montoCoincide(factura.neto, fila.net));
		if (conImporte.length === 0) {
			const emitidos = [...new Set(conTipo.map(({ fila }) => fila.net))].filter(
				(neto): neto is number => neto !== null
			);
			resultados.push(
				revisar(
					factura,
					`El importe neto no coincide (esperado ${montoTexto(factura.neto)}, diario ${emitidos.map(montoTexto).join('/')})`,
					conTipo[0]?.fila.t ?? ''
				)
			);
			continue;
		}

		// 3. Nombre de facturación: identidad de la sucursal. Gana si es 1:1.
		const porNombre = conImporte.filter(({ fila }) => nombreNormalizado(fila.c) === contactoFactura);
		if (porNombre.length === 1) {
			const { fila, indice } = porNombre[0];
			usadas.add(indice);
			resultados.push(armarMatch(fila, factura, 'CONTACTO', null, Boolean(aceptados)));
			continue;
		}

		// 4. RUT compartido entre sucursales y sin nombre que confirme cuál es:
		// no se decide a ciegas ni por RUT ni por comentario/orden.
		if (rutFactura && rutsCompartidos.has(rutFactura) && porNombre.length === 0) {
			resultados.push(
				revisar(
					factura,
					'RUT compartido entre varios servicios y el nombre del diario no coincide: revisá a qué sucursal pertenece',
					conImporte[0]?.fila.t ?? ''
				)
			);
			continue;
		}

		// 5. RUT: respaldo cuando el nombre del diario no coincide con el maestro.
		if (rutFactura) {
			const porRutFactura = conImporte.filter(({ fila }) => normalizarRut(fila.r) === rutFactura);
			if (porRutFactura.length === 1) {
				const { fila, indice } = porRutFactura[0];
				usadas.add(indice);
				resultados.push(armarMatch(fila, factura, 'RUT', null, Boolean(aceptados)));
				continue;
			}
		}

		// 6. Comentario: desempate entre varios candidatos del mismo cliente.
		const porComentario = conImporte.filter(
			({ fila }) => nombreNormalizado(fila.co) === nombreNormalizado(factura.comentarioGeneral)
		);
		if (porComentario.length === 1) {
			const { fila, indice } = porComentario[0];
			usadas.add(indice);
			resultados.push(armarMatch(fila, factura, 'COMENTARIO', null, Boolean(aceptados)));
			continue;
		}

		// 7. ORDEN determinista: diario por número ascendente ↔ orden de la Bandeja.
		const ordenados = conImporte
			.slice()
			.sort((a, b) => Number(numeroDe(a.fila.n)) - Number(numeroDe(b.fila.n)));
		const { fila, indice } = ordenados[0];
		usadas.add(indice);
		resultados.push(armarMatch(fila, factura, 'ORDEN', null, Boolean(aceptados)));
	}

	// Filas del diario sin factura del lote: ajenas → se ignoran (no son REVISAR).
	// Notas de crédito: flujo propio.
	diario.forEach((fila) => {
		if (!esNotaCredito(fila)) return;
		const m = /ANULA\s+(?:FACTURA|TICKET|COMPROBANTE)?\s*([A-Z]{1,4})-(\d+)/i.exec(fila.co);
		let facturaAnuladaId: number | null = null;
		let anuladaPorNota: string | null = null;
		if (m) {
			anuladaPorNota = `${m[1]}-${m[2]}`;
			const match = resultados.find((r) => r.serie === m[1] && r.numero === m[2] && !r.esNotaCredito);
			facturaAnuladaId = match?.facturaId ?? null;
		}
		resultados.push({
			n: fila.n,
			serie: serieDe(fila.n),
			numero: numeroDe(fila.n),
			facturaId: null,
			matchTipo: 'NOTA_CREDITO',
			motivo: facturaAnuladaId ? `Anula la factura del lote` : 'Nota de crédito sin factura original ubicada',
			tipoVerificado: true,
			esNotaCredito: true,
			facturaAnuladaId,
			anuladaPorNota,
			tipoZureo: fila.t,
			moneda: fila.m,
			iva: fila.iv,
			redondeo: fila.red,
			contacto: fila.c
		});
	});

	return resultados;
}

function armarMatch(
	fila: FilaDiario,
	factura: FacturaLote,
	matchTipo: MatchTipo,
	motivo: string | null,
	tipoVerificado = true
): ResultadoMatch {
	return {
		n: fila.n,
		serie: serieDe(fila.n),
		numero: numeroDe(fila.n),
		facturaId: factura.facturaId,
		matchTipo,
		motivo,
		tipoVerificado,
		esNotaCredito: false,
		facturaAnuladaId: null,
		anuladaPorNota: null,
		tipoZureo: fila.t,
		moneda: fila.m,
		iva: fila.iv,
		redondeo: fila.red,
		contacto: fila.c
	};
}

/** Factura del lote que no pudo matchearse: siempre se resuelve a mano. */
function revisar(factura: FacturaLote, motivo: string, tipoZureo = ''): ResultadoMatch {
	return {
		n: '',
		serie: '',
		numero: '',
		facturaId: factura.facturaId,
		matchTipo: 'REVISAR',
		motivo,
		tipoVerificado: false,
		esNotaCredito: false,
		facturaAnuladaId: null,
		anuladaPorNota: null,
		tipoZureo,
		moneda: null,
		iva: null,
		redondeo: null,
		contacto: factura.contactoFacturacion
	};
}

/** Facturas del lote sin fila del diario (fallidas en Zureo → REVISAR). */
export function facturasPendientes(resultados: ResultadoMatch[], facturas: FacturaLote[]): FacturaLote[] {
	const conMatch = new Set(
		resultados
			.filter((r) => r.facturaId !== null && r.matchTipo !== 'REVISAR' && r.n !== '')
			.map((r) => r.facturaId)
	);
	return facturas.filter((f) => !conMatch.has(f.facturaId));
}
