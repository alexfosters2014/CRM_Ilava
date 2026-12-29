import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
	db,
	documentos,
	enviosFacturacion,
	enviosFacturacionAdjuntos,
	enviosFacturacionComprobantes,
	facturas,
	loteCapturaFilas,
	lotesEnvioFacturacion,
	servicios,
	serviciosEmails,
	serviciosEmailsEtiquetas,
	serviciosEtiquetas,
	type EstadoEnvioFactura,
	type EstadoLoteEnvio
} from '../base-datos/index.ts';
import { claveEtiqueta } from '../servicios/etiquetas.ts';
import type { FacturaEnvio, GrupoEnvio, ServicioEnvio } from '../servicios/envio-facturas/agrupar.ts';

/**
 * Repositorio: envío de comprobantes por mail (Fase 2b).
 *
 * El lote de envío nace de un lote de captura cerrado y agrupa un mail por
 * servicio + destino. La cola reclama un grupo a la vez con `FOR UPDATE SKIP
 * LOCKED`, igual que la cola de cobranza.
 */

export class ErrorEnvioFacturacion extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ErrorEnvioFacturacion';
	}
}

// ---------- Lectura para preparar ----------

export interface FilaParaEnvio {
	filaId: number;
	facturaId: number | null;
	/** Factura a la que pertenecen los adjuntos (la anulada, en una NC). */
	facturaDestinoId: number | null;
	servicioId: number | null;
	etiquetaEnvio: string | null;
	/** Etiqueta del servicio que resuelve los mails (null = mails del servicio). */
	etiquetaId: number | null;
	/** Nombre de la etiqueta resuelta, listo para mostrar. */
	etiquetaNombre: string | null;
	correoEnvio: string | null;
	serie: string | null;
	numero: string | null;
	documentoId: number | null;
	estadoDescarga: string;
	esNotaCredito: boolean;
	/** Decisión de envío de la factura (o de la anulada, en una nota de crédito). */
	envioFactura: 'SIEMPRE' | 'NUNCA';
}

export async function filasParaEnvio(loteCapturaId: number): Promise<FilaParaEnvio[]> {
	const resultado = await db.execute(sql`
		select
			lcf.id as "filaId",
			lcf.factura_id as "facturaId",
			coalesce(lcf.factura_id, lcf.factura_anulada_id) as "facturaDestinoId",
			coalesce(fac.servicio_id, anu.servicio_id) as "servicioId",
			coalesce(fac.etiqueta_envio, anu.etiqueta_envio) as "etiquetaEnvio",
			coalesce(fac.etiqueta_id, anu.etiqueta_id) as "etiquetaId",
			coalesce(ef.nombre, ea.nombre) as "etiquetaNombre",
			coalesce(fac.correo_envio, anu.correo_envio) as "correoEnvio",
			lcf.serie as "serie",
			lcf.numero as "numero",
			lcf.documento_id as "documentoId",
			lcf.estado_descarga as "estadoDescarga",
			lcf.es_nota_credito as "esNotaCredito",
			coalesce(fac.envio_factura, anu.envio_factura, 'SIEMPRE') as "envioFactura"
		from lote_captura_filas lcf
		left join facturas fac on fac.id = lcf.factura_id
		left join facturas anu on anu.id = lcf.factura_anulada_id
		left join servicios_etiquetas ef on ef.id = fac.etiqueta_id
		left join servicios_etiquetas ea on ea.id = anu.etiqueta_id
		where lcf.lote_id = ${loteCapturaId}
		order by lcf.id
	`);
	return resultado.rows as unknown as FilaParaEnvio[];
}

/** Servicios con sus mails de facturación, indexados por id. */
export async function serviciosParaEnvio(ids: number[]): Promise<Map<number, ServicioEnvio>> {
	const mapa = new Map<number, ServicioEnvio>();
	if (ids.length === 0) return mapa;

	const filas = await db
		.select({
			id: servicios.id,
			nombre: servicios.contactoFacturacion
		})
		.from(servicios)
		.where(inArray(servicios.id, ids));

	const mails = await db
		.select({
			servicioId: serviciosEmails.servicioId,
			etiquetaId: serviciosEmailsEtiquetas.etiquetaId,
			email: serviciosEmails.email
		})
		.from(serviciosEmails)
		.innerJoin(
			serviciosEmailsEtiquetas,
			eq(serviciosEmailsEtiquetas.emailId, serviciosEmails.id)
		)
		.where(
			and(
				inArray(serviciosEmails.servicioId, ids),
				eq(serviciosEmails.activo, true),
				inArray(serviciosEmails.uso, ['COMPARTIDO', 'FACTURACION'])
			)
		)
		.orderBy(asc(serviciosEmails.email), asc(serviciosEmailsEtiquetas.etiquetaId));

	// Etiquetas del servicio: la "General" es la que define el destino por
	// omisión cuando la factura no eligió una etiqueta propia.
	const etiquetas = await db
		.select({
			id: serviciosEtiquetas.id,
			servicioId: serviciosEtiquetas.servicioId,
			nombre: serviciosEtiquetas.nombre
		})
		.from(serviciosEtiquetas)
		.where(inArray(serviciosEtiquetas.servicioId, ids));
	const generalPorServicio = new Map<number, number>();
	for (const etiqueta of etiquetas) {
		if (claveEtiqueta(etiqueta.nombre) === claveEtiqueta('General')) {
			generalPorServicio.set(etiqueta.servicioId, etiqueta.id);
		}
	}

	for (const fila of filas) {
		const delServicio = mails.filter((mail) => mail.servicioId === fila.id);
		const porEtiqueta = new Map<number, string[]>();
		const todos = new Set<string>();
		for (const mail of delServicio) {
			todos.add(mail.email);
			const lista = porEtiqueta.get(mail.etiquetaId) ?? [];
			if (!lista.includes(mail.email)) lista.push(mail.email);
			porEtiqueta.set(mail.etiquetaId, lista);
		}
		const generalId = generalPorServicio.get(fila.id);
		mapa.set(fila.id, {
			id: fila.id,
			nombre: fila.nombre,
			mails: [...todos],
			mailsPorEtiqueta: porEtiqueta,
			mailsGenerales: generalId ? (porEtiqueta.get(generalId) ?? []) : []
		});
	}
	return mapa;
}

export interface DocumentoParaEnvio {
	documentoId: number;
	facturaId: number;
	nombre: string;
	mime: string;
	bytes: number;
	enviarPorCorreo: boolean;
}

/**
 * Documentos activos de las facturas del lote. Se filtran después: viaja el
 * PDF capturado de cada comprobante y los manuales marcados para envío.
 */
export async function documentosParaEnvio(
	loteCapturaId: number
): Promise<Map<number, DocumentoParaEnvio[]>> {
	const filas = await db
		.select({
			documentoId: documentos.id,
			facturaId: documentos.entidadId,
			nombre: documentos.nombreDrive,
			mime: documentos.mime,
			bytes: documentos.bytes,
			enviarPorCorreo: documentos.enviarPorCorreo
		})
		.from(documentos)
		.where(
			and(
				eq(documentos.modulo, 'FACTURACION'),
				eq(documentos.entidadTipo, 'FACTURA'),
				eq(documentos.estado, 'ACTIVO'),
				sql`${documentos.entidadId} in (
					select coalesce(factura_id, factura_anulada_id)
					from lote_captura_filas
					where lote_id = ${loteCapturaId}
						and coalesce(factura_id, factura_anulada_id) is not null
				)`
			)
		);

	const mapa = new Map<number, DocumentoParaEnvio[]>();
	for (const fila of filas) {
		const lista = mapa.get(fila.facturaId) ?? [];
		lista.push(fila);
		mapa.set(fila.facturaId, lista);
	}
	return mapa;
}

/** Comprobantes ya enviados en cualquier lote (serie-número). */
export async function comprobantesYaEnviados(): Promise<Set<string>> {
	const resultado = await db.execute(sql`
		select c.serie, c.numero
		from envios_facturacion_comprobantes c
		inner join envios_facturacion e on e.id = c.envio_id
		where e.estado = 'ENVIADO' and c.incluida = true
			and c.serie is not null and c.numero is not null
	`);
	const claves = new Set<string>();
	for (const fila of resultado.rows as { serie: string; numero: string }[]) {
		claves.add(`${fila.serie}-${fila.numero}`);
	}
	return claves;
}

// ---------- Lote ----------

export interface LoteEnvioResumen {
	id: number;
	emisionId: number;
	loteCapturaId: number | null;
	cuentaId: number | null;
	aliasId: number | null;
	asunto: string;
	mensaje: string;
	estado: EstadoLoteEnvio;
	total: number;
	creadoEn: Date;
	finalizadoEn: Date | null;
}

export async function obtenerLoteDeCaptura(loteCapturaId: number): Promise<LoteEnvioResumen | null> {
	const [fila] = await db
		.select()
		.from(lotesEnvioFacturacion)
		.where(eq(lotesEnvioFacturacion.loteCapturaId, loteCapturaId))
		.orderBy(desc(lotesEnvioFacturacion.id))
		.limit(1);
	return fila ?? null;
}

export async function obtenerLote(id: number): Promise<LoteEnvioResumen | null> {
	const [fila] = await db.select().from(lotesEnvioFacturacion).where(eq(lotesEnvioFacturacion.id, id));
	return fila ?? null;
}

export async function crearBorrador(datos: {
	emisionId: number;
	loteCapturaId: number;
	asunto: string;
	mensaje: string;
	cuentaId: number | null;
	aliasId: number | null;
	usuarioId: string | null;
}): Promise<LoteEnvioResumen> {
	const existente = await obtenerLoteDeCaptura(datos.loteCapturaId);

	if (existente) {
		if (existente.estado !== 'BORRADOR') {
			throw new ErrorEnvioFacturacion('El envío de este lote ya está en curso o terminado');
		}
		const [actualizado] = await db
			.update(lotesEnvioFacturacion)
			.set({
				asunto: datos.asunto,
				mensaje: datos.mensaje,
				cuentaId: datos.cuentaId,
				aliasId: datos.aliasId
			})
			.where(eq(lotesEnvioFacturacion.id, existente.id))
			.returning();
		return actualizado;
	}

	const [creado] = await db
		.insert(lotesEnvioFacturacion)
		.values({
			emisionId: datos.emisionId,
			loteCapturaId: datos.loteCapturaId,
			asunto: datos.asunto,
			mensaje: datos.mensaje,
			cuentaId: datos.cuentaId,
			aliasId: datos.aliasId,
			creadoPor: datos.usuarioId
		})
		.returning();
	return creado;
}

/** Fija la cuenta SMTP del lote (si el borrador se creó sin ella). */
export async function asignarCuenta(id: number, cuentaId: number): Promise<void> {
	await db
		.update(lotesEnvioFacturacion)
		.set({ cuentaId })
		.where(eq(lotesEnvioFacturacion.id, id));
}

/** Actualiza solo el asunto/mensaje global de un borrador. */
export async function actualizarMensajeLote(
	id: number,
	datos: {
		asunto?: string;
		mensaje?: string;
		cuentaId?: number;
		aliasId?: number | null;
	}
): Promise<boolean> {
	const [lote] = await db
		.update(lotesEnvioFacturacion)
		.set({ ...datos })
		.where(
			and(
				eq(lotesEnvioFacturacion.id, id),
				sql`${lotesEnvioFacturacion.estado} = 'BORRADOR'`
			)
		)
		.returning({ id: lotesEnvioFacturacion.id });
	return Boolean(lote);
}

/** Reemplaza los grupos de un borrador (idempotente). */
export async function reemplazarGrupos(loteId: number, grupos: GrupoEnvio[]): Promise<void> {
	await db.transaction(async (tx) => {
		await tx.delete(enviosFacturacion).where(eq(enviosFacturacion.loteEnvioId, loteId));

		const [lote] = await tx
			.select({ loteCapturaId: lotesEnvioFacturacion.loteCapturaId })
			.from(lotesEnvioFacturacion)
			.where(eq(lotesEnvioFacturacion.id, loteId))
			.limit(1);
		if (lote?.loteCapturaId) {
			await tx
				.update(loteCapturaFilas)
				.set({ envioId: null, incluidaEnvio: true })
				.where(eq(loteCapturaFilas.loteId, lote.loteCapturaId));
		}

		for (const grupo of grupos) {
			const [envio] = await tx
				.insert(enviosFacturacion)
				.values({
					loteEnvioId: loteId,
					servicioId: grupo.servicioId,
					destinoHash: grupo.destinoHash,
					etiqueta: grupo.etiqueta,
					destinatarios: grupo.destinatarios,
					destinatariosBase: grupo.destinatariosBase ?? grupo.destinatarios,
					destinatariosOverride: grupo.destinatariosOverride ?? false,
					asunto: grupo.asunto ?? null,
					mensaje: grupo.mensaje ?? null,
					excluidaManual: grupo.excluidaManual ?? false,
					estado: grupo.estadoInicial,
					error: grupo.motivo
				})
				.returning({ id: enviosFacturacion.id });

			if (grupo.facturas.length > 0) {
				await tx.insert(enviosFacturacionComprobantes).values(
					grupo.facturas.map((factura) => ({
						envioId: envio.id,
						facturaId: factura.facturaId,
						serie: factura.serie,
						numero: factura.numero,
						documentoId: factura.documentoId,
						incluida: grupo.incluida
					}))
				);
				await tx
					.update(loteCapturaFilas)
					.set({ envioId: envio.id, incluidaEnvio: grupo.incluida })
					.where(inArray(loteCapturaFilas.id, grupo.facturas.map((f) => f.filaId)));
			}

			// Adjuntos: el PDF capturado de cada comprobante y los manuales
			// marcados. Se deduplican por documento dentro del envío.
			const adjuntos = [
				...new Map(
					grupo.facturas
						.flatMap((factura) => factura.adjuntos)
						.map((adjunto) => [adjunto.documentoId, adjunto])
				).values()
			];
			if (adjuntos.length > 0) {
				await tx.insert(enviosFacturacionAdjuntos).values(
					adjuntos.map((adjunto) => ({
						envioId: envio.id,
						documentoId: adjunto.documentoId,
						nombre: adjunto.nombre,
						mime: adjunto.mime,
						bytes: adjunto.bytes
					}))
				);
			}
		}

		await tx
			.update(lotesEnvioFacturacion)
			.set({ total: grupos.length })
			.where(eq(lotesEnvioFacturacion.id, loteId));
	});
}

// ---------- Detalle para la pantalla ----------

export interface ComprobanteVista {
	id: number;
	facturaId: number | null;
	serie: string | null;
	numero: string | null;
	documentoId: number | null;
	incluida: boolean;
	motivoOmision: string | null;
}

export interface EnvioVista {
	id: number;
	servicioId: number;
	servicio: string;
	etiqueta: string | null;
	destinatarios: string[];
	destinatariosBase: string[] | null;
	destinatariosOverride: boolean;
	excluidaManual: boolean;
	/** false para clientes NUNCA: no se pueden incluir en el envío. */
	incluible: boolean;
	periodo: string | null;
	asunto: string | null;
	mensaje: string | null;
	estado: EstadoEnvioFactura;
	intentos: number;
	error: string | null;
	errorTipo: string | null;
	comprobantes: ComprobanteVista[];
	adjuntos: { id: number; nombre: string; mime: string }[];
}

export async function gruposDelLote(loteId: number): Promise<EnvioVista[]> {
	const filas = await db
		.select({
			id: enviosFacturacion.id,
			servicioId: enviosFacturacion.servicioId,
			servicio: servicios.contactoFacturacion,
			etiqueta: enviosFacturacion.etiqueta,
			destinatarios: enviosFacturacion.destinatarios,
			destinatariosBase: enviosFacturacion.destinatariosBase,
			destinatariosOverride: enviosFacturacion.destinatariosOverride,
			excluidaManual: enviosFacturacion.excluidaManual,
			periodo: sql<
				string | null
			>`(select max(f.periodo) from envios_facturacion_comprobantes c join facturas f on f.id = c.factura_id where c.envio_id = ${enviosFacturacion.id})`,
			asunto: enviosFacturacion.asunto,
			mensaje: enviosFacturacion.mensaje,
			estado: enviosFacturacion.estado,
			intentos: enviosFacturacion.intentos,
			error: enviosFacturacion.error,
			errorTipo: enviosFacturacion.errorTipo,
			enviadoEn: enviosFacturacion.enviadoEn
		})
		.from(enviosFacturacion)
		.innerJoin(servicios, eq(servicios.id, enviosFacturacion.servicioId))
		.where(eq(enviosFacturacion.loteEnvioId, loteId))
		.orderBy(asc(enviosFacturacion.servicioId), asc(enviosFacturacion.id));

	if (filas.length === 0) return [];

	// Grupos con alguna factura marcada NO ENVIAR: no se pueden incluir.
	const noEnviables = await db
		.selectDistinct({ envioId: enviosFacturacionComprobantes.envioId })
		.from(enviosFacturacionComprobantes)
		.innerJoin(facturas, eq(facturas.id, enviosFacturacionComprobantes.facturaId))
		.where(
			and(
				inArray(
					enviosFacturacionComprobantes.envioId,
					filas.map((fila) => fila.id)
				),
				eq(facturas.envioFactura, 'NUNCA')
			)
		);
	const enviosNoEnviables = new Set(noEnviables.map((fila) => fila.envioId));

	const comprobantes = await db
		.select({
			id: enviosFacturacionComprobantes.id,
			envioId: enviosFacturacionComprobantes.envioId,
			facturaId: enviosFacturacionComprobantes.facturaId,
			serie: enviosFacturacionComprobantes.serie,
			numero: enviosFacturacionComprobantes.numero,
			documentoId: enviosFacturacionComprobantes.documentoId,
			incluida: enviosFacturacionComprobantes.incluida,
			motivoOmision: enviosFacturacionComprobantes.motivoOmision
		})
		.from(enviosFacturacionComprobantes)
		.where(
			inArray(
				enviosFacturacionComprobantes.envioId,
				filas.map((fila) => fila.id)
			)
		)
		.orderBy(asc(enviosFacturacionComprobantes.id));

	const porEnvio = new Map<number, ComprobanteVista[]>();
	for (const comprobante of comprobantes) {
		const lista = porEnvio.get(comprobante.envioId) ?? [];
		lista.push({
			id: comprobante.id,
			facturaId: comprobante.facturaId,
			serie: comprobante.serie,
			numero: comprobante.numero,
			documentoId: comprobante.documentoId,
			incluida: comprobante.incluida,
			motivoOmision: comprobante.motivoOmision
		});
		porEnvio.set(comprobante.envioId, lista);
	}

	const adjuntos = await db
		.select({
			id: enviosFacturacionAdjuntos.id,
			envioId: enviosFacturacionAdjuntos.envioId,
			nombre: enviosFacturacionAdjuntos.nombre,
			mime: enviosFacturacionAdjuntos.mime,
			bytes: enviosFacturacionAdjuntos.bytes
		})
		.from(enviosFacturacionAdjuntos)
		.where(
			inArray(
				enviosFacturacionAdjuntos.envioId,
				filas.map((fila) => fila.id)
			)
		)
		.orderBy(asc(enviosFacturacionAdjuntos.id));

	const adjuntosPorEnvio = new Map<number, { id: number; nombre: string; mime: string; bytes: number }[]>();
	for (const adjunto of adjuntos) {
		const lista = adjuntosPorEnvio.get(adjunto.envioId) ?? [];
		lista.push({ id: adjunto.id, nombre: adjunto.nombre, mime: adjunto.mime, bytes: adjunto.bytes });
		adjuntosPorEnvio.set(adjunto.envioId, lista);
	}

	return filas.map(({ enviadoEn, ...fila }) => ({
		...fila,
		enviadoEn: enviadoEn ? enviadoEn.toISOString() : null,
		incluible: !enviosNoEnviables.has(fila.id),
		comprobantes: porEnvio.get(fila.id) ?? [],
		adjuntos: adjuntosPorEnvio.get(fila.id) ?? []
	}));
}

/**
 * Refresca la foto de adjuntos de un borrador desde los documentos actuales
 * de las facturas del lote. No toca grupos ni ajustes manuales: solo alinea
 * `envios_facturacion_adjuntos` para que los archivos nuevos o desmarcados se
 * vean y viajen al enviar. Devuelve true si hubo cambios.
 */
export async function sincronizarAdjuntosBorrador(
	loteEnvioId: number,
	loteCapturaId: number
): Promise<boolean> {
	const [lote] = await db
		.select({ estado: lotesEnvioFacturacion.estado })
		.from(lotesEnvioFacturacion)
		.where(eq(lotesEnvioFacturacion.id, loteEnvioId))
		.limit(1);
	if (!lote || lote.estado !== 'BORRADOR') return false;

	const envios = await db
		.select({ id: enviosFacturacion.id })
		.from(enviosFacturacion)
		.where(eq(enviosFacturacion.loteEnvioId, loteEnvioId));
	if (envios.length === 0) return false;
	const envioIds = envios.map((envio) => envio.id);

	const [comprobantes, actuales, docsPorFactura, filasLote] = await Promise.all([
		db
			.select({
				id: enviosFacturacionComprobantes.id,
				envioId: enviosFacturacionComprobantes.envioId,
				facturaId: enviosFacturacionComprobantes.facturaId,
				serie: enviosFacturacionComprobantes.serie,
				numero: enviosFacturacionComprobantes.numero,
				documentoId: enviosFacturacionComprobantes.documentoId
			})
			.from(enviosFacturacionComprobantes)
			.where(inArray(enviosFacturacionComprobantes.envioId, envioIds)),
		db
			.select({
				id: enviosFacturacionAdjuntos.id,
				envioId: enviosFacturacionAdjuntos.envioId,
				documentoId: enviosFacturacionAdjuntos.documentoId,
				nombre: enviosFacturacionAdjuntos.nombre,
				mime: enviosFacturacionAdjuntos.mime,
				bytes: enviosFacturacionAdjuntos.bytes
			})
			.from(enviosFacturacionAdjuntos)
			.where(inArray(enviosFacturacionAdjuntos.envioId, envioIds))
			.orderBy(asc(enviosFacturacionAdjuntos.id)),
		documentosParaEnvio(loteCapturaId),
		db
			.select({
				facturaId: loteCapturaFilas.facturaId,
				facturaAnuladaId: loteCapturaFilas.facturaAnuladaId,
				serie: loteCapturaFilas.serie,
				numero: loteCapturaFilas.numero
			})
			.from(loteCapturaFilas)
			.where(eq(loteCapturaFilas.loteId, loteCapturaId))
	]);

	const filaPorClave = new Map<string, (typeof filasLote)[number]>();
	for (const fila of filasLote) {
		if (fila.serie && fila.numero) filaPorClave.set(`${fila.serie}-${fila.numero}`, fila);
	}

	const esperadosPorEnvio = new Map<
		number,
		{ documentoId: number; nombre: string; mime: string; bytes: number }[]
	>();
	for (const envio of envios) {
		const porDocumento = new Map<
			number,
			{ documentoId: number; nombre: string; mime: string; bytes: number }
		>();
		for (const comprobante of comprobantes.filter((item) => item.envioId === envio.id)) {
			const fila =
				comprobante.serie && comprobante.numero
					? filaPorClave.get(`${comprobante.serie}-${comprobante.numero}`)
					: undefined;
			const destinoId =
				comprobante.facturaId ?? fila?.facturaAnuladaId ?? fila?.facturaId ?? null;
			if (destinoId === null) continue;
			for (const documento of docsPorFactura.get(destinoId) ?? []) {
				if (documento.enviarPorCorreo || documento.documentoId === comprobante.documentoId) {
					porDocumento.set(documento.documentoId, {
						documentoId: documento.documentoId,
						nombre: documento.nombre,
						mime: documento.mime,
						bytes: documento.bytes
					});
				}
			}
		}
		esperadosPorEnvio.set(
			envio.id,
			[...porDocumento.values()].sort((a, b) => a.documentoId - b.documentoId)
		);
	}

	const actualesPorEnvio = new Map<number, typeof actuales>();
	for (const actual of actuales) {
		const lista = actualesPorEnvio.get(actual.envioId) ?? [];
		lista.push(actual);
		actualesPorEnvio.set(actual.envioId, lista);
	}

	const cambios: number[] = [];
	for (const envio of envios) {
		const actualesEnvio = [...(actualesPorEnvio.get(envio.id) ?? [])].sort(
			(a, b) => (a.documentoId ?? 0) - (b.documentoId ?? 0)
		);
		const esperados = esperadosPorEnvio.get(envio.id) ?? [];
		const firmaActual = JSON.stringify(
			actualesEnvio.map((item) => [item.documentoId, item.nombre, item.mime, item.bytes])
		);
		const firmaEsperada = JSON.stringify(
			esperados.map((item) => [item.documentoId, item.nombre, item.mime, item.bytes])
		);
		if (firmaActual !== firmaEsperada) cambios.push(envio.id);
	}
	if (cambios.length === 0) return false;

	await db.transaction(async (tx) => {
		await tx
			.delete(enviosFacturacionAdjuntos)
			.where(inArray(enviosFacturacionAdjuntos.envioId, cambios));
		const nuevos = cambios.flatMap((envioId) =>
			(esperadosPorEnvio.get(envioId) ?? []).map((doc) => ({
				envioId,
				documentoId: doc.documentoId,
				nombre: doc.nombre,
				mime: doc.mime,
				bytes: doc.bytes
			}))
		);
		if (nuevos.length > 0) await tx.insert(enviosFacturacionAdjuntos).values(nuevos);
	});
	return true;
}

// ---------- Edición del borrador ----------

/** ¿El envío incluye alguna factura marcada NO ENVIAR? Nunca debe mandarse. */
export async function grupoConFacturasNoEnviables(envioId: number): Promise<boolean> {
	const resultado = await db.execute(sql`
		select exists (
			select 1
			from envios_facturacion_comprobantes c
			inner join facturas f on f.id = c.factura_id
			where c.envio_id = ${envioId} and f.envio_factura = 'NUNCA'
		) as hay
	`);
	return Boolean((resultado.rows[0] as { hay: boolean } | undefined)?.hay);
}

export async function actualizarOverride(
	id: number,
	datos: {
		destinatarios?: string[];
		resetDestinatarios?: boolean;
		/** Excluir o reincorporar este envío al lote. */
		incluir?: boolean;
		asunto?: string | null;
		mensaje?: string | null;
	}
): Promise<boolean> {
	const [fila] = await db
		.select({
			loteId: enviosFacturacion.loteEnvioId,
			estado: enviosFacturacion.estado,
			destinatariosBase: enviosFacturacion.destinatariosBase
		})
		.from(enviosFacturacion)
		.where(eq(enviosFacturacion.id, id))
		.limit(1);
	if (!fila) return false;

	const [lote] = await db
		.select({ estado: lotesEnvioFacturacion.estado })
		.from(lotesEnvioFacturacion)
		.where(eq(lotesEnvioFacturacion.id, fila.loteId))
		.limit(1);
	if (!lote || lote.estado !== 'BORRADOR') {
		throw new ErrorEnvioFacturacion('Solo se puede editar un envío en borrador');
	}

	// Una factura marcada NO ENVIAR no se puede reincorporar por API.
	if (datos.incluir === true && (await grupoConFacturasNoEnviables(id))) {
		throw new ErrorEnvioFacturacion('Las facturas de este envío están marcadas para no enviarse por mail');
	}

	await db
		.update(enviosFacturacion)
		.set({
			...(datos.resetDestinatarios
				? { destinatarios: fila.destinatariosBase, destinatariosOverride: false }
				: {}),
			...(datos.destinatarios !== undefined
				? {
						destinatarios: datos.destinatarios,
						destinatariosOverride: true,
						// Cargar un destino a un envío sin mail lo vuelve enviable.
						...(fila.estado === 'SIN_MAIL'
							? { estado: 'PENDIENTE' as EstadoEnvioFactura, error: null }
							: {})
					}
				: {}),
			...(datos.incluir === false
				? {
						excluidaManual: true,
						estado: 'OMITIDO' as EstadoEnvioFactura,
						error: 'Excluido para este envío'
					}
				: {}),
			...(datos.incluir === true
				? {
						excluidaManual: false,
						...(fila.estado === 'OMITIDO'
							? { estado: 'PENDIENTE' as EstadoEnvioFactura, error: null }
							: {})
					}
				: {}),
			...(datos.asunto !== undefined ? { asunto: datos.asunto } : {}),
			...(datos.mensaje !== undefined ? { mensaje: datos.mensaje } : {}),
			actualizadoEn: new Date()
		})
		.where(eq(enviosFacturacion.id, id));
	return true;
}

// ---------- Cola ----------

export async function marcarLoteEnviando(loteId: number): Promise<boolean> {
	const [lote] = await db
		.update(lotesEnvioFacturacion)
		.set({ estado: 'ENVIANDO', iniciadoEn: new Date() })
		.where(
			and(
				eq(lotesEnvioFacturacion.id, loteId),
				sql`${lotesEnvioFacturacion.estado} = 'BORRADOR'`
			)
		)
		.returning({ id: lotesEnvioFacturacion.id });
	return Boolean(lote);
}

/** Reclama atómicamente el próximo grupo pendiente de un lote en curso. */
export async function reclamarSiguienteGrupo(): Promise<number | null> {
	const resultado = await db.execute(sql`
		update envios_facturacion
		set estado = 'CONFECCIONANDO', actualizado_en = now()
		where id = (
			select e.id
			from envios_facturacion e
			inner join lotes_envio_facturacion l on l.id = e.lote_envio_id
			where e.estado = 'PENDIENTE' and l.estado = 'ENVIANDO'
			order by e.id
			limit 1
			for update skip locked
		)
		returning id
	`);
	const fila = resultado.rows[0] as { id: number } | undefined;
	return fila?.id ?? null;
}

export interface DatosEnvio {
	envio: {
		id: number;
		loteId: number;
		servicioId: number;
		servicio: string;
		etiqueta: string | null;
		destinatarios: string[];
		asunto: string | null;
		mensaje: string | null;
		intentos: number;
		periodo: string | null;
	};
	lote: {
		id: number;
		asunto: string;
		mensaje: string;
		cuentaId: number | null;
		aliasId: number | null;
		/** Casilla que autentica: recibe las respuestas. */
		cuentaEmail: string | null;
	};
	comprobantes: {
		id: number;
		serie: string | null;
		numero: string | null;
	}[];
	adjuntos: {
		documentoId: number | null;
		driveFileId: string;
		nombre: string;
		mime: string;
	}[];
}

export async function datosParaEnviar(envioId: number): Promise<DatosEnvio | null> {
	const resultado = await db.execute(sql`
		select
			e.id,
			e.lote_envio_id as "loteId",
			e.servicio_id as "servicioId",
			s.contacto_facturacion as "servicio",
			e.etiqueta,
			e.destinatarios,
			e.asunto,
			e.mensaje,
			e.intentos,
			l.asunto as "loteAsunto",
			l.mensaje as "loteMensaje",
			l.cuenta_id as "cuentaId",
			l.alias_id as "aliasId",
			(select email from cuentas_correo where id = l.cuenta_id) as "cuentaEmail",
			(select max(f.periodo) from envios_facturacion_comprobantes c
				join facturas f on f.id = c.factura_id where c.envio_id = e.id) as "periodo"
		from envios_facturacion e
		inner join lotes_envio_facturacion l on l.id = e.lote_envio_id
		inner join servicios s on s.id = e.servicio_id
		where e.id = ${envioId}
	`);
	const fila = resultado.rows[0] as
		| {
				id: number;
				loteId: number;
				servicioId: number;
				servicio: string;
				etiqueta: string | null;
				destinatarios: string[];
				asunto: string | null;
				mensaje: string | null;
				intentos: number;
				loteAsunto: string;
				loteMensaje: string;
				cuentaId: number | null;
				aliasId: number | null;
				cuentaEmail: string | null;
				periodo: string | null;
		  }
		| undefined;
	if (!fila) return null;

	const comprobantes = await db
		.select({
			id: enviosFacturacionComprobantes.id,
			serie: enviosFacturacionComprobantes.serie,
			numero: enviosFacturacionComprobantes.numero
		})
		.from(enviosFacturacionComprobantes)
		.where(
			and(
				eq(enviosFacturacionComprobantes.envioId, envioId),
				eq(enviosFacturacionComprobantes.incluida, true)
			)
		)
		.orderBy(asc(enviosFacturacionComprobantes.id));

	const adjuntos = await db
		.select({
			documentoId: enviosFacturacionAdjuntos.documentoId,
			driveFileId: documentos.driveFileId,
			nombre: enviosFacturacionAdjuntos.nombre,
			mime: enviosFacturacionAdjuntos.mime
		})
		.from(enviosFacturacionAdjuntos)
		.innerJoin(documentos, eq(documentos.id, enviosFacturacionAdjuntos.documentoId))
		.where(
			and(
				eq(enviosFacturacionAdjuntos.envioId, envioId),
				eq(documentos.estado, 'ACTIVO')
			)
		)
		.orderBy(asc(enviosFacturacionAdjuntos.id));

	return {
		envio: {
			id: fila.id,
			loteId: fila.loteId,
			servicioId: fila.servicioId,
			servicio: fila.servicio,
			etiqueta: fila.etiqueta,
			destinatarios: fila.destinatarios ?? [],
			asunto: fila.asunto,
			mensaje: fila.mensaje,
			intentos: fila.intentos,
			periodo: fila.periodo
		},
		lote: {
			id: fila.loteId,
			asunto: fila.loteAsunto,
			mensaje: fila.loteMensaje,
			cuentaId: fila.cuentaId,
			aliasId: fila.aliasId,
			cuentaEmail: fila.cuentaEmail
		},
		comprobantes,
		adjuntos
	};
}

export async function marcarEstado(
	id: number,
	estado: EstadoEnvioFactura,
	datos: {
		error?: string | null;
		errorTipo?: string | null;
		mensajeId?: string | null;
		asuntoFinal?: string | null;
		mensajeFinal?: string | null;
		enviado?: boolean;
		intentos?: number;
	} = {}
): Promise<void> {
	await db
		.update(enviosFacturacion)
		.set({
			estado,
			...(datos.error !== undefined ? { error: datos.error } : {}),
			...(datos.errorTipo !== undefined ? { errorTipo: datos.errorTipo } : {}),
			...(datos.mensajeId !== undefined ? { mensajeId: datos.mensajeId } : {}),
			...(datos.asuntoFinal !== undefined ? { asuntoFinal: datos.asuntoFinal } : {}),
			...(datos.mensajeFinal !== undefined ? { mensajeFinal: datos.mensajeFinal } : {}),
			...(datos.intentos !== undefined ? { intentos: datos.intentos } : {}),
			...(datos.enviado ? { enviadoEn: new Date() } : {}),
			actualizadoEn: new Date()
		})
		.where(eq(enviosFacturacion.id, id));
}

export async function sumarIntento(id: number): Promise<number> {
	const [fila] = await db
		.update(enviosFacturacion)
		.set({ intentos: sql`${enviosFacturacion.intentos} + 1`, actualizadoEn: new Date() })
		.where(eq(enviosFacturacion.id, id))
		.returning({ intentos: enviosFacturacion.intentos });
	return fila?.intentos ?? 0;
}

export async function pendientesDelLote(loteId: number): Promise<number> {
	const resultado = await db.execute(sql`
		select count(*)::int as n
		from envios_facturacion
		where lote_envio_id = ${loteId}
			and estado in ('PENDIENTE', 'CONFECCIONANDO', 'ENVIANDO')
	`);
	return Number((resultado.rows[0] as { n: number }).n ?? 0);
}

export async function cerrarLoteSiCorresponde(loteId: number): Promise<boolean> {
	if ((await pendientesDelLote(loteId)) > 0) return false;
	await db
		.update(lotesEnvioFacturacion)
		.set({ estado: 'CERRADO', finalizadoEn: new Date() })
		.where(
			and(
				eq(lotesEnvioFacturacion.id, loteId),
				sql`${lotesEnvioFacturacion.estado} = 'ENVIANDO'`
			)
		);
	return true;
}

/** Cierra un borrador sin envíos (todas las filas omitidas manualmente). */
export async function cerrarLoteSinEnvios(loteId: number): Promise<boolean> {
	const [lote] = await db
		.update(lotesEnvioFacturacion)
		.set({ estado: 'CERRADO', finalizadoEn: new Date() })
		.where(
			and(
				eq(lotesEnvioFacturacion.id, loteId),
				sql`${lotesEnvioFacturacion.estado} = 'BORRADOR'`
			)
		)
		.returning({ id: lotesEnvioFacturacion.id });
	return Boolean(lote);
}

export async function fallarPendientes(loteId: number, mensaje: string, errorTipo: string): Promise<void> {
	await db
		.update(enviosFacturacion)
		.set({
			estado: 'FALLIDO',
			error: mensaje.slice(0, 500),
			errorTipo,
			actualizadoEn: new Date()
		})
		.where(
			and(
				eq(enviosFacturacion.loteEnvioId, loteId),
				eq(enviosFacturacion.estado, 'PENDIENTE')
			)
		);
}

/** Marca para reintento: fallidos o inciertos de un lote. */
export async function reintentar(id: number, estados: EstadoEnvioFactura[]): Promise<boolean> {
	const [fila] = await db
		.update(enviosFacturacion)
		.set({ estado: 'PENDIENTE', error: null, errorTipo: null, actualizadoEn: new Date() })
		.where(and(eq(enviosFacturacion.id, id), inArray(enviosFacturacion.estado, estados)))
		.returning({ loteId: enviosFacturacion.loteEnvioId });
	if (!fila) return false;

	await db
		.update(lotesEnvioFacturacion)
		.set({ estado: 'ENVIANDO', finalizadoEn: null })
		.where(eq(lotesEnvioFacturacion.id, fila.loteId));
	return true;
}

export async function reintentarFallidos(loteId: number): Promise<number> {
	const filas = await db
		.update(enviosFacturacion)
		.set({ estado: 'PENDIENTE', error: null, errorTipo: null, actualizadoEn: new Date() })
		.where(
			and(
				eq(enviosFacturacion.loteEnvioId, loteId),
				eq(enviosFacturacion.estado, 'FALLIDO')
			)
		)
		.returning({ id: enviosFacturacion.id });
	if (filas.length === 0) return 0;

	await db
		.update(lotesEnvioFacturacion)
		.set({ estado: 'ENVIANDO', finalizadoEn: null })
		.where(eq(lotesEnvioFacturacion.id, loteId));
	return filas.length;
}

/** Al arrancar: lo que quedó en vuelo no se reintenta solo. */
export async function reanudarEnvios(): Promise<{ inciertos: number; reencolados: number }> {
	const inciertos = await db
		.update(enviosFacturacion)
		.set({
			estado: 'INCIERTO',
			error: 'El servidor se reinició durante el envío. Revisá antes de reenviar.',
			actualizadoEn: new Date()
		})
		.where(eq(enviosFacturacion.estado, 'ENVIANDO'))
		.returning({ id: enviosFacturacion.id });

	const reencolados = await db
		.update(enviosFacturacion)
		.set({ estado: 'PENDIENTE', actualizadoEn: new Date() })
		.where(eq(enviosFacturacion.estado, 'CONFECCIONANDO'))
		.returning({ id: enviosFacturacion.id });

	await db.execute(sql`
		update lotes_envio_facturacion l
		set estado = 'CERRADO', finalizado_en = now()
		where l.estado = 'ENVIANDO'
			and not exists (
				select 1 from envios_facturacion e
				where e.lote_envio_id = l.id
					and e.estado in ('PENDIENTE', 'CONFECCIONANDO', 'ENVIANDO')
			)
	`);

	return { inciertos: inciertos.length, reencolados: reencolados.length };
}

/** Último lote de envío de una emisión (para la pantalla). */
export async function ultimoLoteDeEmision(emisionId: number): Promise<LoteEnvioResumen | null> {
	const [fila] = await db
		.select()
		.from(lotesEnvioFacturacion)
		.where(eq(lotesEnvioFacturacion.emisionId, emisionId))
		.orderBy(desc(lotesEnvioFacturacion.id))
		.limit(1);
	return fila ?? null;
}
