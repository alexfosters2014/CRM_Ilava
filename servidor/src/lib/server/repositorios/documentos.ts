import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../base-datos/conexion.ts';
import { documentos, type OrigenDocumento } from '../base-datos/esquemas/documentos.ts';

/**
 * Capa: Repositorios — documentos.
 *
 * El archivo vive en Drive; esta tabla es la fuente de verdad de la metadata,
 * la relación con la entidad y el historial de versiones.
 */

export interface DocumentoVista {
	id: number;
	conexionId: number;
	carpetaId: number;
	modulo: string;
	entidadTipo: string;
	entidadId: number;
	periodo: string | null;
	driveFileId: string;
	nombreOriginal: string;
	nombreDrive: string;
	mime: string;
	bytes: number;
	sha256: string;
	version: number;
	reemplazaA: number | null;
	estado: string;
	enviarPorCorreo: boolean;
	origen: OrigenDocumento;
	creadoPor: string | null;
	creadoEn: Date;
	eliminadoEn: Date | null;
}

export interface NuevoDocumento {
	conexionId: number;
	carpetaId: number;
	modulo: string;
	entidadTipo: string;
	entidadId: number;
	periodo: string | null;
	driveFileId: string;
	nombreOriginal: string;
	nombreDrive: string;
	mime: string;
	bytes: number;
	sha256: string;
	version: number;
	reemplazaA: number | null;
	enviarPorCorreo: boolean;
	origen: OrigenDocumento;
	creadoPor: string;
}

export interface ConteoDocumentos {
	entidadId: number;
	total: number;
	envio: number;
	manualesEnvio: number;
}

export interface RepositorioDocumentos {
	buscarActivoPorHash(
		modulo: string,
		entidadTipo: string,
		entidadId: number,
		sha256: string
	): Promise<DocumentoVista | undefined>;
	obtener(id: number): Promise<DocumentoVista | undefined>;
	insertar(datos: NuevoDocumento): Promise<DocumentoVista>;
	listarPorEntidad(
		modulo: string,
		entidadTipo: string,
		entidadId: number
	): Promise<DocumentoVista[]>;
	contarPorEntidades(
		modulo: string,
		entidadTipo: string,
		entidadIds: number[]
	): Promise<ConteoDocumentos[]>;
	actualizarEnvioPorCorreo(
		id: number,
		enviarPorCorreo: boolean
	): Promise<DocumentoVista | undefined>;
	marcarEliminado(id: number, usuarioId: string): Promise<DocumentoVista | undefined>;
}

function vista(fila: typeof documentos.$inferSelect): DocumentoVista {
	return {
		id: fila.id,
		conexionId: fila.conexionId,
		carpetaId: fila.carpetaId,
		modulo: fila.modulo,
		entidadTipo: fila.entidadTipo,
		entidadId: fila.entidadId,
		periodo: fila.periodo,
		driveFileId: fila.driveFileId,
		nombreOriginal: fila.nombreOriginal,
		nombreDrive: fila.nombreDrive,
		mime: fila.mime,
		bytes: fila.bytes,
		sha256: fila.sha256,
		version: fila.version,
		reemplazaA: fila.reemplazaA,
		estado: fila.estado,
		enviarPorCorreo: fila.enviarPorCorreo,
		origen: fila.origen,
		creadoPor: fila.creadoPor,
		creadoEn: fila.creadoEn,
		eliminadoEn: fila.eliminadoEn
	};
}

export function repositorioDocumentosDrizzle(): RepositorioDocumentos {
	return {
		async buscarActivoPorHash(modulo, entidadTipo, entidadId, sha256) {
			const [fila] = await db
				.select()
				.from(documentos)
				.where(
					and(
						eq(documentos.modulo, modulo),
						eq(documentos.entidadTipo, entidadTipo),
						eq(documentos.entidadId, entidadId),
						eq(documentos.sha256, sha256),
						eq(documentos.estado, 'ACTIVO')
					)
				)
				.limit(1);
			return fila ? vista(fila) : undefined;
		},

		async obtener(id) {
			const [fila] = await db.select().from(documentos).where(eq(documentos.id, id)).limit(1);
			return fila ? vista(fila) : undefined;
		},

		async insertar(datos) {
			const [fila] = await db.insert(documentos).values(datos).returning();
			return vista(fila);
		},

		async listarPorEntidad(modulo, entidadTipo, entidadId) {
			const filas = await db
				.select()
				.from(documentos)
				.where(
					and(
						eq(documentos.modulo, modulo),
						eq(documentos.entidadTipo, entidadTipo),
						eq(documentos.entidadId, entidadId),
						eq(documentos.estado, 'ACTIVO')
					)
				)
				.orderBy(desc(documentos.version), desc(documentos.creadoEn));
			return filas.map(vista);
		},

		async contarPorEntidades(modulo, entidadTipo, entidadIds) {
			if (entidadIds.length === 0) return [];
			const filas = await db
				.select({
					entidadId: documentos.entidadId,
					enviarPorCorreo: documentos.enviarPorCorreo,
					origen: documentos.origen
				})
				.from(documentos)
				.where(
					and(
						eq(documentos.modulo, modulo),
						eq(documentos.entidadTipo, entidadTipo),
						eq(documentos.estado, 'ACTIVO'),
						inArray(documentos.entidadId, entidadIds)
					)
				);

			const mapa = new Map<number, ConteoDocumentos>();
			for (const fila of filas) {
				const conteo = mapa.get(fila.entidadId) ?? {
					entidadId: fila.entidadId,
					total: 0,
					envio: 0,
					manualesEnvio: 0
				};
				conteo.total += 1;
				if (fila.enviarPorCorreo) {
					conteo.envio += 1;
					if (fila.origen === 'MANUAL') conteo.manualesEnvio += 1;
				}
				mapa.set(fila.entidadId, conteo);
			}
			return [...mapa.values()];
		},

		async actualizarEnvioPorCorreo(id, enviarPorCorreo) {
			const [fila] = await db
				.update(documentos)
				.set({ enviarPorCorreo, actualizadoEn: new Date() })
				.where(and(eq(documentos.id, id), eq(documentos.estado, 'ACTIVO')))
				.returning();
			return fila ? vista(fila) : undefined;
		},

		async marcarEliminado(id, usuarioId) {
			const [fila] = await db
				.update(documentos)
				.set({
					estado: 'ELIMINADO',
					eliminadoEn: new Date(),
					eliminadoPor: usuarioId,
					actualizadoEn: new Date()
				})
				.where(and(eq(documentos.id, id), eq(documentos.estado, 'ACTIVO')))
				.returning();
			return fila ? vista(fila) : undefined;
		}
	};
}
