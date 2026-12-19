import { createHash } from 'node:crypto';
import { emailsInvalidos, normalizarEmails } from '../emails.ts';

/**
 * Capa: Servicios — agrupación del envío de comprobantes.
 *
 * Un mail = un servicio + un destino efectivo. Todas las facturas del mismo
 * servicio y mismo destino viajan juntas; si un cliente factura a varios
 * destinos (por ejemplo UTEC con MELO/MONTEVIDEO/RIVERA), cada destino es un
 * envío aparte.
 *
 * Lógica pura, sin base de datos, para poder testearla.
 */

export type EnvioFacturaCliente = 'SIEMPRE' | 'NUNCA';

export interface AdjuntoEnvio {
	documentoId: number;
	nombre: string;
	mime: string;
	bytes: number;
}

export interface FacturaEnvio {
	/** Fila del lote de captura que originó este comprobante. */
	filaId: number;
	/** PDF capturado + documentos manuales marcados para envío. */
	adjuntos: AdjuntoEnvio[];
	/** null en notas de crédito que no matchean una factura nueva. */
	facturaId: number | null;
	servicioId: number;
	/** Snapshot del destino propio de la plantilla (null = hereda del servicio). */
	etiquetaEnvio: string | null;
	/** Etiqueta del servicio que resuelve los mails (null = mails del servicio). */
	etiquetaId: number | null;
	correoEnvio: string | null;
	serie: string | null;
	numero: string | null;
	documentoId: number | null;
	/** false cuando la descarga o el archivado del PDF falló. */
	pdfDisponible: boolean;
	esNotaCredito: boolean;
	/** Decisión de envío por mail propia de la factura (snapshot de la plantilla). */
	envioFactura: EnvioFacturaCliente;
}

export interface ServicioEnvio {
	id: number;
	nombre: string;
	/** Mails activos de FACTURACION/COMPARTIDO del servicio (unión de etiquetas). */
	mails: string[];
	/** Mails por etiqueta: la etiqueta de la factura manda sobre la unión. */
	mailsPorEtiqueta: Map<number, string[]>;
	/** Mails de la etiqueta "General": el destino por omisión. */
	mailsGenerales: string[];
}

export type EstadoInicialEnvio = 'PENDIENTE' | 'SIN_MAIL' | 'INCOMPLETO' | 'OMITIDO';

export interface GrupoEnvio {
	servicioId: number;
	servicio: string;
	etiqueta: string | null;
	destinoHash: string;
	destinatarios: string[];
	facturas: FacturaEnvio[];
	/** false = el envío no se manda (cliente NUNCA). */
	incluida: boolean;
	estadoInicial: EstadoInicialEnvio;
	motivo: string | null;
	/** Ajustes manuales a conservar cuando se regenera el borrador. */
	destinatariosBase?: string[];
	destinatariosOverride?: boolean;
	asunto?: string | null;
	mensaje?: string | null;
	excluidaManual?: boolean;
}

/** Separa `mail1; mail2`, normaliza y deduplica. */
export function normalizarDestinos(valor: string | string[] | null | undefined): string[] {
	if (!valor) return [];
	const partes = Array.isArray(valor) ? valor : String(valor).split(/[;,]/);
	return normalizarEmails(partes);
}

/** Destinos inválidos de un texto/campo de correo. */
export function destinosInvalidos(valor: string | string[] | null | undefined): string[] {
	return emailsInvalidos(normalizarDestinos(valor));
}

/**
 * Clave estable del destino: los mails ordenados y en minúsculas.
 * Dos plantillas del mismo servicio con el mismo mail caen en el mismo grupo.
 */
export function hashDestino(mails: string[]): string {
	const clave = normalizarEmails(mails).sort().join(',');
	return createHash('sha256').update(clave).digest('hex');
}

/**
 * Destino efectivo: el correo propio de la factura (override de la plantilla),
 * si no los mails de su etiqueta y, si la factura no tiene etiqueta, los mails
 * de la etiqueta "General". La unión del servicio queda como último recurso:
 * evita dejar un cliente sin factura y el motivo del SIN_MAIL lo deja visible.
 */
export function destinoEfectivo(
	factura: Pick<FacturaEnvio, 'correoEnvio' | 'etiquetaId'>,
	servicio: ServicioEnvio
): string[] {
	const propio = normalizarDestinos(factura.correoEnvio);
	if (propio.length > 0) return propio;
	const deEtiqueta =
		factura.etiquetaId !== null && factura.etiquetaId !== undefined
			? (servicio.mailsPorEtiqueta.get(factura.etiquetaId) ?? [])
			: servicio.mailsGenerales;
	const normalizados = normalizarEmails(deEtiqueta);
	if (normalizados.length > 0) return normalizados;
	return normalizarEmails(servicio.mails);
}

/** Etiqueta visible del destino: la de la plantilla o el nombre del servicio. */
export function etiquetaDestino(factura: Pick<FacturaEnvio, 'etiquetaEnvio'>, servicio: ServicioEnvio): string | null {
	const etiqueta = factura.etiquetaEnvio?.trim();
	return etiqueta ? etiqueta : null;
}

/**
 * Agrupa las facturas de una emisión en envíos por servicio + destino.
 *
 * La decisión de enviar o no es por factura: las marcadas NUNCA se separan en
 * su propio grupo OMITIDO (aunque compartan servicio y destino con otras que
 * sí se envían) y nunca se incluyen en un mail. El estado inicial se decide
 * acá: OMITIDO (factura NUNCA o sin servicio), SIN_MAIL (sin destinatarios),
 * INCOMPLETO (falta algún PDF) o PENDIENTE.
 */
export function agruparEnvios(
	facturas: FacturaEnvio[],
	servicios: Map<number, ServicioEnvio>
): GrupoEnvio[] {
	const grupos = new Map<string, GrupoEnvio>();
	const sinServicio: GrupoEnvio[] = [];

	for (const factura of facturas) {
		const servicio = servicios.get(factura.servicioId);
		if (!servicio) {
			sinServicio.push({
				servicioId: factura.servicioId,
				servicio: 'Servicio desconocido',
				etiqueta: factura.etiquetaEnvio,
				destinoHash: hashDestino([]),
				destinatarios: [],
				facturas: [factura],
				incluida: false,
				estadoInicial: 'OMITIDO',
				motivo: 'La factura no tiene un servicio válido'
			});
			continue;
		}

		const destinatarios = destinoEfectivo(factura, servicio);
		const enviable = factura.envioFactura !== 'NUNCA';
		const clave = servicio.id + '|' + hashDestino(destinatarios) + '|' + (enviable ? 'S' : 'N');

		let grupo = grupos.get(clave);
		if (!grupo) {
			grupo = {
				servicioId: servicio.id,
				servicio: servicio.nombre,
				etiqueta: etiquetaDestino(factura, servicio),
				destinoHash: hashDestino(destinatarios),
				destinatarios,
				facturas: [],
				incluida: enviable,
				estadoInicial: 'PENDIENTE',
				motivo: null
			};
			grupos.set(clave, grupo);
		}

		grupo.facturas.push(factura);
	}

	const resultado = [...grupos.values(), ...sinServicio];

	for (const grupo of resultado) {
		if (!grupo.incluida) {
			grupo.estadoInicial = 'OMITIDO';
			grupo.motivo = 'La factura está marcada NO ENVIAR (DGI directo)';
		} else if (grupo.destinatarios.length === 0) {
			grupo.estadoInicial = 'SIN_MAIL';
			grupo.motivo = grupo.etiqueta
				? `Sin mails de facturación en la etiqueta ${grupo.etiqueta} ni en el servicio`
				: 'El servicio no tiene mails de facturación';
		} else if (grupo.facturas.some((factura) => !factura.pdfDisponible)) {
			grupo.estadoInicial = 'INCOMPLETO';
			grupo.motivo = 'Falta el PDF de captura de algún comprobante';
		}
	}

	return resultado;
}

/** El mismo servicio con más de un destino: conviene revisarlo antes de enviar. */
export function serviciosDivididos(grupos: GrupoEnvio[]): Set<number> {
	const porServicio = new Map<number, number>();
	for (const grupo of grupos) {
		if (!grupo.incluida) continue;
		porServicio.set(grupo.servicioId, (porServicio.get(grupo.servicioId) ?? 0) + 1);
	}
	return new Set([...porServicio.entries()].filter(([, cantidad]) => cantidad > 1).map(([id]) => id));
}
