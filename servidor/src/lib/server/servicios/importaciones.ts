import { normalizarTexto } from './normalizar.ts';
import { emailsInvalidos, normalizarEmails } from './emails.ts';
import { validarNombreEtiqueta } from './etiquetas.ts';
import type { TipoNumeracion } from '../base-datos/esquemas/servicios.ts';

/**
 * Capa: Servicios — reglas puras de las importaciones (sin base de datos).
 *
 * - Los catálogos NO se auto-crean: se validan contra los valores existentes y
 *   se informan los faltantes.
 * - Los servicios no se duplican: nombre normalizado como identidad.
 * - La numeración (RUT/CI) es texto; sin numeración el tipo es SIN_NUMERACION.
 */

export interface FaltantesCatalogos {
	[catalogo: string]: string[];
}

/** El archivo referencia valores de catálogo que todavía no existen. */
export class ErrorCatalogosFaltantes extends Error {
	readonly faltantes: FaltantesCatalogos;

	constructor(faltantes: FaltantesCatalogos) {
		super('Hay valores de catálogo que no están ingresados');
		this.name = 'ErrorCatalogosFaltantes';
		this.faltantes = faltantes;
	}
}

/** Alguna fila no cumple las reglas de la numeración u otro campo. */
export class ErrorFilasInvalidas extends Error {
	readonly detalles: { fila: number; mensaje: string }[];

	constructor(detalles: { fila: number; mensaje: string }[]) {
		super('El archivo tiene filas inválidas');
		this.name = 'ErrorFilasInvalidas';
		this.detalles = detalles;
	}
}

interface FilaServicio {
	contacto: string;
	numeracion?: string | null;
	tipo?: string | null;
	tipoGestion?: string | null;
	tipoCliente?: string | null;
	modalidadCobranza?: string | null;
	grupo?: string | null;
	tipoGestionFacturacion?: string | null;
	/** Mails de cobranza separados por `;`; opcional al crear el servicio. */
	emails?: string | null;
	/** Mails que solo reciben facturas. */
	emailsFacturacion?: string | null;
	/** Mails que reciben facturas y estados de cuenta. */
	emailsCompartidos?: string | null;
	/** Etiqueta de destino de los mails de la fila. */
	etiqueta?: string | null;
}

/** Mails de cobranza de una fila, normalizados; la celda puede venir vacía. */
export function emailsDeFila(fila: { emails?: string | null }): string[] {
	return normalizarEmails((fila.emails ?? '').split(/[,;\n]/));
}

/** Destino de un mail según la columna de la planilla. */
export type UsoMailFila = 'COBRANZA' | 'FACTURACION' | 'COMPARTIDO';

export interface MailDeFila {
	email: string;
	uso: UsoMailFila;
}

/**
 * Resuelve los mails de una fila con su destino.
 *
 * Las tres columnas son explícitas; si el mismo mail aparece en más de una, se
 * guarda como COMPARTIDO (la unión nunca pierde un destino). El campo legacy
 * `emails` cuenta como cobranza.
 */
export function destinosDeFila(fila: {
	emails?: string | null;
	emailsFacturacion?: string | null;
	emailsCompartidos?: string | null;
}): MailDeFila[] {
	const columnas: [UsoMailFila, string[]][] = [
		['COBRANZA', emailsDeFila({ emails: fila.emails })],
		['FACTURACION', emailsDeFila({ emails: fila.emailsFacturacion })],
		['COMPARTIDO', emailsDeFila({ emails: fila.emailsCompartidos })]
	];
	const porMail = new Map<string, UsoMailFila>();
	for (const [uso, lista] of columnas) {
		for (const email of lista) {
			const previo = porMail.get(email);
			if (!previo) porMail.set(email, uso);
			else if (previo !== uso) porMail.set(email, 'COMPARTIDO');
		}
	}
	return [...porMail.entries()].map(([email, uso]) => ({ email, uso }));
}

/** Regla de numeración: sin numeración → SIN_NUMERACION; con numeración, tipo obligatorio. */
export function normalizarNumeracion(
	numeracion: string | null | undefined,
	tipo: string | null | undefined
): { numeracion: string | null; tipo: TipoNumeracion; error: string | null } {
	const numeracionLimpia = (numeracion ?? '').trim();
	const tipoLimpio = (tipo ?? '').trim().toUpperCase();

	if (!numeracionLimpia) {
		return { numeracion: null, tipo: 'SIN_NUMERACION', error: null };
	}

	const validos: TipoNumeracion[] = ['RUT', 'CEDULA', 'OTROS'];
	if (!tipoLimpio) {
		return {
			numeracion: null,
			tipo: 'SIN_NUMERACION',
			error: 'Hay numeración sin TIPO: indicá RUT, CEDULA u OTROS'
		};
	}
	if (!validos.includes(tipoLimpio as TipoNumeracion)) {
		return {
			numeracion: null,
			tipo: 'SIN_NUMERACION',
			error: `TIPO desconocido: "${tipo?.trim()}". Los valores válidos son RUT, CEDULA u OTROS`
		};
	}

	return { numeracion: numeracionLimpia, tipo: tipoLimpio as TipoNumeracion, error: null };
}

/** Valida las filas del archivo de servicios y devuelve los errores por fila. */
export function validarFilasServicios(filas: FilaServicio[]): { fila: number; mensaje: string }[] {
	const errores: { fila: number; mensaje: string }[] = [];

	filas.forEach((fila, indice) => {
		const numeroFila = indice + 1;
		if (!fila.contacto?.trim()) {
			errores.push({ fila: numeroFila, mensaje: 'Falta el contacto' });
			return;
		}

		const numeracion = normalizarNumeracion(fila.numeracion, fila.tipo);
		if (numeracion.error) {
			errores.push({ fila: numeroFila, mensaje: numeracion.error });
		}

		const columnas: [string, string | null | undefined][] = [
			['Mails de cobranza', fila.emails],
			['Mails de facturación', fila.emailsFacturacion],
			['Mails de facturación y cobranza', fila.emailsCompartidos]
		];
		for (const [columna, celda] of columnas) {
			const invalidos = emailsInvalidos(emailsDeFila({ emails: celda }));
			if (invalidos.length > 0) {
				errores.push({
					fila: numeroFila,
					mensaje: `Email inválido en "${columna}": ${invalidos.join(', ')}`
				});
			}
		}

		const errorEtiqueta = fila.etiqueta?.trim()
			? validarNombreEtiqueta(fila.etiqueta)
			: null;
		if (errorEtiqueta) {
			errores.push({ fila: numeroFila, mensaje: `Etiqueta: ${errorEtiqueta}` });
		}
	});

	return errores;
}

/** Nombres (normalizados) que aparecen más de una vez dentro del archivo. */
export function detectarDuplicadosEnArchivo(filas: { contacto: string }[]): string[] {
	const conteos = new Map<string, number>();
	for (const fila of filas) {
		const nombre = fila.contacto?.trim();
		if (!nombre) continue;
		const clave = normalizarTexto(nombre);
		conteos.set(clave, (conteos.get(clave) ?? 0) + 1);
	}
	return [...conteos.entries()].filter(([, total]) => total > 1).map(([clave]) => clave);
}

/** Acumula un valor faltante por catálogo sin repetirlo. */
function acumularFaltantes(faltantes: FaltantesCatalogos, catalogo: string, valor: string) {
	const lista = faltantes[catalogo] ?? (faltantes[catalogo] = []);
	const etiqueta = valor === '' ? '(vacío)' : valor;
	if (!lista.includes(etiqueta)) lista.push(etiqueta);
}

/** Catálogos que exige el archivo de SERVICIOS y los valores que faltan. */
export function faltantesCatalogosServicios(
	filas: FilaServicio[],
	disponibles: {
		gestion: Set<string>;
		cliente: Set<string>;
		cobranza: Set<string>;
		gestionFacturacion: Set<string>;
		grupo: Set<string>;
	}
): FaltantesCatalogos {
	const faltantes: FaltantesCatalogos = {};

	for (const fila of filas) {
		for (const [campo, catalogo, conjunto] of [
			[fila.tipoGestion, 'TIPO_GESTION', disponibles.gestion],
			[fila.tipoCliente, 'TIPO_CLIENTE', disponibles.cliente],
			[fila.modalidadCobranza, 'MODALIDAD_COBRANZA', disponibles.cobranza],
			[fila.tipoGestionFacturacion, 'GESTION_FACTURACION', disponibles.gestionFacturacion],
			[fila.grupo, 'GRUPO', disponibles.grupo]
		] as [string | null | undefined, string, Set<string>][]) {
			const valor = (campo ?? '').trim();
			if (!valor) {
				acumularFaltantes(faltantes, catalogo, '');
				continue;
			}
			if (!conjunto.has(normalizarTexto(valor))) {
				acumularFaltantes(faltantes, catalogo, valor);
			}
		}
	}

	return faltantes;
}

interface FilaPlantilla {
	moneda?: string | null;
	tipoComprobante?: string | null;
	tipoPrecio?: string | null;
	articuloCodigo: string;
}

/** Catálogos que exige el archivo de PLANTILLAS y los valores que faltan. */
export function faltantesCatalogosPlantillas(
	filas: FilaPlantilla[],
	disponibles: { moneda: Set<string>; comprobante: Set<string>; precio: Set<string>; articulo: Set<string> }
): FaltantesCatalogos {
	const faltantes: FaltantesCatalogos = {};

	for (const fila of filas) {
		for (const [campo, catalogo, conjunto] of [
			[fila.moneda, 'MONEDA', disponibles.moneda],
			[fila.tipoComprobante, 'TIPO_COMPROBANTE', disponibles.comprobante],
			[fila.tipoPrecio, 'TIPO_PRECIO', disponibles.precio],
			[fila.articuloCodigo, 'ARTICULO', disponibles.articulo]
		] as [string | null | undefined, string, Set<string>][]) {
			const valor = (campo ?? '').trim();
			if (!valor) {
				acumularFaltantes(faltantes, catalogo, '');
				continue;
			}
			if (!conjunto.has(normalizarTexto(valor))) {
				acumularFaltantes(faltantes, catalogo, valor);
			}
		}
	}

	return faltantes;
}
