/**
 * Matcher del diario de ventas de Zureo (Fase 2).
 *
 * Pura lógica, sin base de datos: recibe las filas del diario (ya parseadas
 * por el worker en `diario.json`) y las facturas de la emisión, y devuelve el
 * resultado por fila. Niveles: RUT → CONTACTO → COMENTARIO → ORDEN → REVISAR.
 */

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

const TOLERANCIA = 0.01;

function rutNormalizado(valor: string | null | undefined): string {
	return (valor ?? '').toString().replace(/\D/g, '');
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

/**
 * Matchea las filas del diario contra las facturas de la emisión.
 *
 * Clave: contacto normalizado (o RUT cuando nuestra numeración coincide con
 * el Identificador del diario) + moneda. El neto y el tipo desempatan.
 * Devuelve una entrada por fila del diario relevante.
 */
export function matchearDiario(diario: FilaDiario[], facturas: FacturaLote[]): ResultadoMatch[] {
	const resultados: ResultadoMatch[] = [];
	const usadas = new Set<number>();

	const porContacto = new Map<string, { fila: FilaDiario; indice: number }[]>();
	const porRut = new Map<string, { fila: FilaDiario; indice: number }[]>();

	diario.forEach((fila, indice) => {
		if (esNotaCredito(fila)) return;
		const claveC = nombreNormalizado(fila.c);
		const listaC = porContacto.get(claveC) ?? [];
		listaC.push({ fila, indice });
		porContacto.set(claveC, listaC);

		const rut = rutNormalizado(fila.r);
		if (rut) {
			const listaR = porRut.get(rut) ?? [];
			listaR.push({ fila, indice });
			porRut.set(rut, listaR);
		}
	});

	for (const factura of facturas) {
		const candidatosIndices = new Set<number>();

		for (const { indice } of porContacto.get(nombreNormalizado(factura.contactoFacturacion)) ?? []) {
			candidatosIndices.add(indice);
		}
		const rutFactura = rutNormalizado(factura.numeracion);
		if (rutFactura) {
			for (const { indice } of porRut.get(rutFactura) ?? []) candidatosIndices.add(indice);
		}

		const candidatos = [...candidatosIndices]
			.map((indice) => ({ fila: diario[indice], indice }))
			.filter(({ fila, indice }) => !usadas.has(indice) && fila.m === factura.moneda);

		if (candidatos.length === 0) {
			resultados.push(sinFactura(factura));
			continue;
		}

		const aceptados = tiposZureoAceptados(factura.tipoAbreviatura);
		const conTipo = aceptados
			? candidatos.filter(({ fila }) => aceptados.some((tipo) => tipo.toUpperCase() === fila.t.toUpperCase()))
			: candidatos;
		const tipoMal = aceptados
			? candidatos.filter(({ fila }) => !aceptados.some((tipo) => tipo.toUpperCase() === fila.t.toUpperCase()))
			: [];

		if (aceptados && conTipo.length === 0) {
			resultados.push({
				n: '',
				serie: '',
				numero: '',
				facturaId: factura.facturaId,
				matchTipo: 'REVISAR',
				motivo: `Tipo de comprobante no coincide (esperado ${aceptados.join('/')}, emitido ${tipoMal.map(({ fila }) => fila.t).join('/')})`,
				tipoVerificado: false,
				esNotaCredito: false,
				facturaAnuladaId: null,
				anuladaPorNota: null,
				tipoZureo: tipoMal[0]?.fila.t ?? '',
				moneda: null,
				iva: null,
				redondeo: null,
				contacto: factura.contactoFacturacion
			});
			continue;
		}

		if (conTipo.length === 1) {
			const { fila, indice } = conTipo[0];
			usadas.add(indice);
			resultados.push(
				armarMatch(fila, factura, rutFactura ? 'RUT' : 'CONTACTO', null, Boolean(aceptados))
			);
			continue;
		}

		// Varios candidatos: desempate por comentario normalizado.
		const porComentario = conTipo.filter(
			({ fila }) => nombreNormalizado(fila.co) === nombreNormalizado(factura.comentarioGeneral)
		);
		if (porComentario.length === 1) {
			const { fila, indice } = porComentario[0];
			usadas.add(indice);
			resultados.push(armarMatch(fila, factura, 'COMENTARIO', null, Boolean(aceptados)));
			continue;
		}

		// ORDEN determinista: diario por número ascendente ↔ orden de la Bandeja.
		const ordenados = conTipo.slice().sort((a, b) => Number(numeroDe(a.fila.n)) - Number(numeroDe(b.fila.n)));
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

function sinFactura(factura: FacturaLote): ResultadoMatch {
	return {
		n: '',
		serie: '',
		numero: '',
		facturaId: factura.facturaId,
		matchTipo: 'REVISAR',
		motivo: 'Sin fila en el diario (fallida o anulada en Zureo)',
		tipoVerificado: false,
		esNotaCredito: false,
		facturaAnuladaId: null,
		anuladaPorNota: null,
		tipoZureo: '',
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
