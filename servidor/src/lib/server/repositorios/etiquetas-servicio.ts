import { and, asc, count, eq, isNull } from 'drizzle-orm';
import {
	auditoriaCobranza,
	db,
	plantillas,
	servicios,
	serviciosEmails,
	serviciosEmailsEtiquetas,
	serviciosEtiquetas
} from '../base-datos/index.ts';
import {
	ETIQUETA_GENERAL,
	claveEtiqueta,
	etiquetaDuplicada,
	normalizarNombreEtiqueta,
	siguienteOrden,
	validarNombreEtiqueta
} from '../servicios/etiquetas.ts';

/**
 * Repositorio: etiquetas de destino de un servicio.
 *
 * Una etiqueta agrupa los mails de un destino (MELO, RIVERA). No se borran:
 * se desactivan, para que las plantillas y facturas que las referencian sigan
 * siendo válidas y el servicio conserve sus destinatarios si se reactiva.
 */

export interface EtiquetaServicioListado {
	id: number;
	servicioId: number;
	nombre: string;
	orden: number;
	activo: boolean;
	/** Mails activos que cuelgan de la etiqueta. */
	mails: number;
}

type DbOrTx = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

const columnas = {
	id: serviciosEtiquetas.id,
	servicioId: serviciosEtiquetas.servicioId,
	nombre: serviciosEtiquetas.nombre,
	orden: serviciosEtiquetas.orden,
	activo: serviciosEtiquetas.activo
};

/** Todas las etiquetas del servicio (incluidas las inactivas) con su conteo. */
export async function listarEtiquetasServicio(servicioId: number): Promise<EtiquetaServicioListado[]> {
	const [etiquetas, conteos] = await Promise.all([
		db
			.select(columnas)
			.from(serviciosEtiquetas)
			.where(eq(serviciosEtiquetas.servicioId, servicioId))
			.orderBy(asc(serviciosEtiquetas.orden), asc(serviciosEtiquetas.nombre)),
		db
			.select({ etiquetaId: serviciosEmailsEtiquetas.etiquetaId, total: count() })
			.from(serviciosEmailsEtiquetas)
			.innerJoin(serviciosEmails, eq(serviciosEmailsEtiquetas.emailId, serviciosEmails.id))
			.where(and(eq(serviciosEmails.servicioId, servicioId), eq(serviciosEmails.activo, true)))
			.groupBy(serviciosEmailsEtiquetas.etiquetaId)
	]);
	const porEtiqueta = new Map(conteos.map((fila) => [fila.etiquetaId, Number(fila.total)]));
	return etiquetas.map((etiqueta) => ({
		...etiqueta,
		mails: porEtiqueta.get(etiqueta.id) ?? 0
	}));
}

/**
 * Devuelve el id de la etiqueta "General" del servicio, creándola si falta.
 *
 * Es la etiqueta por defecto: todo mail tiene una y los servicios existentes
 * quedaron ahí en la migración.
 */
export async function etiquetaGeneralPara(
	servicioId: number,
	ejecutor: DbOrTx = db
): Promise<number> {
	const filas = await ejecutor
		.select({ id: serviciosEtiquetas.id, nombre: serviciosEtiquetas.nombre })
		.from(serviciosEtiquetas)
		.where(eq(serviciosEtiquetas.servicioId, servicioId))
		.orderBy(asc(serviciosEtiquetas.orden), asc(serviciosEtiquetas.id));
	const existente = filas.find((fila) => claveEtiqueta(fila.nombre) === claveEtiqueta(ETIQUETA_GENERAL));
	if (existente) return existente.id;

	const [creada] = await ejecutor
		.insert(serviciosEtiquetas)
		.values({ servicioId, nombre: ETIQUETA_GENERAL, orden: 0 })
		.onConflictDoNothing()
		.returning({ id: serviciosEtiquetas.id });
	if (creada) return creada.id;

	// Otro proceso la creó entre el select y el insert: se relee por nombre.
	const relectura = await ejecutor
		.select({ id: serviciosEtiquetas.id, nombre: serviciosEtiquetas.nombre })
		.from(serviciosEtiquetas)
		.where(eq(serviciosEtiquetas.servicioId, servicioId))
		.orderBy(asc(serviciosEtiquetas.orden), asc(serviciosEtiquetas.id));
	const general = relectura.find(
		(fila) => claveEtiqueta(fila.nombre) === claveEtiqueta(ETIQUETA_GENERAL)
	);
	if (!general) throw new Error('No se pudo crear la etiqueta General del servicio');
	return general.id;
}

/** Etiqueta con ese nombre (normalizado) dentro del servicio, o `null`. */
export async function resolverEtiquetaPorNombre(
	servicioId: number,
	nombre: string
): Promise<{ id: number; nombre: string; activo: boolean } | null> {
	const filas = await db
		.select({ id: serviciosEtiquetas.id, nombre: serviciosEtiquetas.nombre, activo: serviciosEtiquetas.activo })
		.from(serviciosEtiquetas)
		.where(eq(serviciosEtiquetas.servicioId, servicioId));
	const clave = claveEtiqueta(nombre);
	if (!clave) return null;
	return filas.find((fila) => claveEtiqueta(fila.nombre) === clave) ?? null;
}

/** ¿La etiqueta pertenece al servicio y está activa? */
export async function etiquetaPerteneceAServicio(
	etiquetaId: number,
	servicioId: number,
	opciones: { requerirActiva?: boolean } = {}
): Promise<boolean> {
	if (!Number.isInteger(etiquetaId) || etiquetaId <= 0) return false;
	const [fila] = await db
		.select({ activo: serviciosEtiquetas.activo })
		.from(serviciosEtiquetas)
		.where(and(eq(serviciosEtiquetas.id, etiquetaId), eq(serviciosEtiquetas.servicioId, servicioId)))
		.limit(1);
	if (!fila) return false;
	return opciones.requerirActiva === false ? true : fila.activo;
}

async function auditoria(servicioId: number, accion: string, detalle: unknown, usuario?: string) {
	await db.insert(auditoriaCobranza).values({ servicioId, accion, detalle, usuario: usuario ?? null });
}

/** Crea una etiqueta nueva para el servicio. */
export async function crearEtiquetaServicio(
	servicioId: number,
	nombre: string,
	usuario?: string
): Promise<EtiquetaServicioListado> {
	const error = validarNombreEtiqueta(nombre);
	if (error) throw new Error(error);
	const limpio = normalizarNombreEtiqueta(nombre);

	const [servicio] = await db
		.select({ id: servicios.id })
		.from(servicios)
		.where(and(eq(servicios.id, servicioId), isNull(servicios.eliminadoEn)))
		.limit(1);
	if (!servicio) throw new Error('El servicio no existe');

	const existentes = await db
		.select({ id: serviciosEtiquetas.id, nombre: serviciosEtiquetas.nombre, orden: serviciosEtiquetas.orden })
		.from(serviciosEtiquetas)
		.where(eq(serviciosEtiquetas.servicioId, servicioId));
	if (etiquetaDuplicada(limpio, existentes)) {
		throw new Error(`La etiqueta "${limpio}" ya existe en este servicio`);
	}

	const creada = await db
		.insert(serviciosEtiquetas)
		.values({
			servicioId,
			nombre: limpio,
			orden: siguienteOrden(existentes.map((fila) => fila.orden))
		})
		.returning(columnas)
		.catch(() => {
			throw new Error(`La etiqueta "${limpio}" ya existe en este servicio`);
		})
		.then((filas) => filas[0]);

	await auditoria(servicioId, 'ETIQUETA_CREADA', { etiquetaId: creada.id, nombre: limpio }, usuario);
	return { ...creada, mails: 0 };
}

/** Renombra una etiqueta. El texto histórico de las facturas no se toca. */
export async function renombrarEtiquetaServicio(
	id: number,
	nombre: string,
	usuario?: string
): Promise<EtiquetaServicioListado> {
	const error = validarNombreEtiqueta(nombre);
	if (error) throw new Error(error);
	const limpio = normalizarNombreEtiqueta(nombre);

	const [actual] = await db
		.select(columnas)
		.from(serviciosEtiquetas)
		.where(eq(serviciosEtiquetas.id, id))
		.limit(1);
	if (!actual) throw new Error('La etiqueta no existe');

	const existentes = await db
		.select({ id: serviciosEtiquetas.id, nombre: serviciosEtiquetas.nombre })
		.from(serviciosEtiquetas)
		.where(eq(serviciosEtiquetas.servicioId, actual.servicioId));
	if (etiquetaDuplicada(limpio, existentes, id)) {
		throw new Error(`La etiqueta "${limpio}" ya existe en este servicio`);
	}
	if (claveEtiqueta(actual.nombre) === claveEtiqueta(limpio)) {
		return { ...actual, mails: 0 };
	}

	await db.transaction(async (tx) => {
		await tx
			.update(serviciosEtiquetas)
			.set({ nombre: limpio, actualizadoEn: new Date() })
			.where(eq(serviciosEtiquetas.id, id));
		// La plantilla guarda el nombre como texto para las pantallas viejas:
		// se mantiene alineado con la etiqueta.
		await tx
			.update(plantillas)
			.set({ etiquetaEnvio: limpio })
			.where(eq(plantillas.etiquetaId, id));
	});
	await auditoria(
		actual.servicioId,
		'ETIQUETA_RENOMBRADA',
		{ etiquetaId: id, anterior: actual.nombre, nuevo: limpio },
		usuario
	);
	return { ...actual, nombre: limpio, mails: 0 };
}

/**
 * Activa o desactiva una etiqueta.
 *
 * No se puede desactivar la última activa del servicio: dejaría al servicio sin
 * destinos y el envío no tendría de dónde resolver los mails.
 */
export async function cambiarActivoEtiqueta(
	id: number,
	activo: boolean,
	usuario?: string
): Promise<EtiquetaServicioListado> {
	const [actual] = await db
		.select(columnas)
		.from(serviciosEtiquetas)
		.where(eq(serviciosEtiquetas.id, id))
		.limit(1);
	if (!actual) throw new Error('La etiqueta no existe');

	if (!activo) {
		const activas = await db
			.select({ id: serviciosEtiquetas.id })
			.from(serviciosEtiquetas)
			.where(
				and(eq(serviciosEtiquetas.servicioId, actual.servicioId), eq(serviciosEtiquetas.activo, true))
			);
		if (activas.length <= 1) {
			throw new Error('No podés desactivar la última etiqueta activa del servicio');
		}
	}

	await db
		.update(serviciosEtiquetas)
		.set({ activo, actualizadoEn: new Date() })
		.where(eq(serviciosEtiquetas.id, id));
	await auditoria(
		actual.servicioId,
		activo ? 'ETIQUETA_ACTIVADA' : 'ETIQUETA_DESACTIVADA',
		{ etiquetaId: id, nombre: actual.nombre },
		usuario
	);
	return { ...actual, activo, mails: 0 };
}
