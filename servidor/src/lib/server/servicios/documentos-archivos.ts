import { createHash } from 'node:crypto';
import type {
	EntidadDocumento,
	ModuloDocumento
} from '../base-datos/esquemas/documentos.ts';
import type { ClienteDrive } from '../drive/cliente.ts';
import type { DriveConexion } from '../repositorios/drive.ts';
import type {
	DocumentoVista,
	NuevoDocumento,
	RepositorioDocumentos
} from '../repositorios/documentos.ts';
import {
	resolverCarpetaDocumento,
	segmentosDePeriodo,
	type AlmacenCarpetas
} from './documentos.ts';

/**
 * Capa: Servicios — subida de documentos.
 *
 * Valida el PDF antes de tocar Drive, deduplica por hash, resuelve la carpeta
 * y compensa si la metadata no se puede guardar. No conoce HTTP: las rutas le
 * pasan el archivo ya leído y las dependencias.
 */

export const MAX_BYTES_PDF = 20 * 1024 * 1024;

const PARES_ENTIDAD: Record<ModuloDocumento, EntidadDocumento> = {
	FACTURACION: 'FACTURA',
	COBRANZA: 'COMPROBANTE',
	ORDENES_COMPRA: 'ORDEN_COMPRA',
	REPORTES: 'SERVICIO'
};

export class ErrorDocumento extends Error {
	constructor(
		message: string,
		readonly codigo?: 'PDF_INVALIDO' | 'PDF_GRANDE' | 'ENTIDAD' | 'PERIODO' | 'VERSION'
	) {
		super(message);
		this.name = 'ErrorDocumento';
	}
}

export interface DatosSubida {
	contenido: Buffer;
	nombreOriginal: string;
	mime?: string | null;
	modulo: ModuloDocumento;
	entidadTipo: EntidadDocumento;
	entidadId: number;
	periodo?: string | null;
	usuarioId: string;
	reemplazaA?: number | null;
}

export interface DependenciasSubida {
	conexion: DriveConexion;
	cliente: ClienteDrive;
	almacenCarpetas: AlmacenCarpetas;
	documentos: RepositorioDocumentos;
	existeEntidad: (
		modulo: ModuloDocumento,
		entidadTipo: EntidadDocumento,
		entidadId: number
	) => Promise<boolean>;
}

export function validarPdf(
	contenido: Buffer,
	opciones: { mime?: string | null; nombre?: string } = {}
): void {
	if (opciones.mime && opciones.mime !== 'application/pdf') {
		throw new ErrorDocumento('El archivo debe ser un PDF', 'PDF_INVALIDO');
	}
	if (contenido.length === 0) {
		throw new ErrorDocumento('El archivo está vacío', 'PDF_INVALIDO');
	}
	if (contenido.length > MAX_BYTES_PDF) {
		throw new ErrorDocumento('El PDF supera el máximo de 20 MB', 'PDF_GRANDE');
	}
	if (contenido.subarray(0, 5).toString('latin1') !== '%PDF-') {
		throw new ErrorDocumento('El archivo no tiene la firma de un PDF', 'PDF_INVALIDO');
	}
}

export function hashPdf(contenido: Buffer): string {
	return createHash('sha256').update(contenido).digest('hex');
}

/** Nombre legible y seguro para Drive. Conserva el original en la base. */
export function nombreSeguroPdf(nombre: string): string {
	let base = nombre
		.normalize('NFC')
		.replace(/[\\/:*?"<>|]+/g, '-')
		.replace(/[\u0000-\u001f\u007f]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/[. ]+$/g, '')
		.slice(0, 175);
	if (!base) base = 'documento';
	if (!/\.pdf$/i.test(base)) base += '.pdf';
	return base;
}

function esDuplicado(error: unknown): boolean {
	return (
		typeof error === 'object' &&
		error !== null &&
		'code' in error &&
		(error as { code?: string }).code === '23505'
	);
}

export async function subirDocumento(
	datos: DatosSubida,
	deps: DependenciasSubida
): Promise<DocumentoVista> {
	const esperada = PARES_ENTIDAD[datos.modulo];
	if (!esperada || esperada !== datos.entidadTipo) {
		throw new ErrorDocumento(
			`El módulo ${datos.modulo} no admite la entidad ${datos.entidadTipo}`,
			'ENTIDAD'
		);
	}
	if (!Number.isInteger(datos.entidadId) || datos.entidadId <= 0) {
		throw new ErrorDocumento('La entidad del documento es inválida', 'ENTIDAD');
	}
	if (datos.periodo && !/^\d{4}-\d{2}$/.test(datos.periodo)) {
		throw new ErrorDocumento('El período debe tener el formato AAAA-MM', 'PERIODO');
	}

	validarPdf(datos.contenido, {
		mime: datos.mime,
		nombre: datos.nombreOriginal
	});

	if (!(await deps.existeEntidad(datos.modulo, datos.entidadTipo, datos.entidadId))) {
		throw new ErrorDocumento('La entidad a la que querés asociar el documento no existe', 'ENTIDAD');
	}

	const sha256 = hashPdf(datos.contenido);
	const existente = await deps.documentos.buscarActivoPorHash(
		datos.modulo,
		datos.entidadTipo,
		datos.entidadId,
		sha256
	);
	if (existente) return existente;

	let version = 1;
	let reemplazaA: number | null = null;
	if (datos.reemplazaA) {
		const anterior = await deps.documentos.obtener(datos.reemplazaA);
		if (
			!anterior ||
			anterior.estado !== 'ACTIVO' ||
			anterior.modulo !== datos.modulo ||
			anterior.entidadTipo !== datos.entidadTipo ||
			anterior.entidadId !== datos.entidadId
		) {
			throw new ErrorDocumento(
				'El documento que querés reemplazar no pertenece a esta entidad',
				'VERSION'
			);
		}
		version = anterior.version + 1;
		reemplazaA = anterior.id;
	}

	const carpeta = await resolverCarpetaDocumento(
		deps.conexion,
		deps.cliente,
		datos.modulo,
		segmentosDePeriodo(datos.periodo),
		deps.almacenCarpetas
	);

	const subido = await deps.cliente.subirPdf({
		nombre: nombreSeguroPdf(datos.nombreOriginal),
		padreId: carpeta.driveFolderId,
		contenido: datos.contenido
	});

	const nuevo: NuevoDocumento = {
		conexionId: deps.conexion.id,
		carpetaId: carpeta.id,
		modulo: datos.modulo,
		entidadTipo: datos.entidadTipo,
		entidadId: datos.entidadId,
		periodo: datos.periodo ?? null,
		driveFileId: subido.id,
		nombreOriginal: datos.nombreOriginal.slice(0, 255),
		nombreDrive: subido.name || nombreSeguroPdf(datos.nombreOriginal),
		mime: 'application/pdf',
		bytes: datos.contenido.length,
		sha256,
		version,
		reemplazaA,
		creadoPor: datos.usuarioId
	};

	try {
		return await deps.documentos.insertar(nuevo);
	} catch (error) {
		// Si otra request ganó la carrera por el mismo hash, el archivo subido
		// sobra: se elimina y se devuelve el documento ya registrado.
		if (esDuplicado(error)) {
			const otro = await deps.documentos.buscarActivoPorHash(
				datos.modulo,
				datos.entidadTipo,
				datos.entidadId,
				sha256
			);
			if (otro) {
				await borrarSilencioso(deps.cliente, subido.id);
				return otro;
			}
		}
		await borrarSilencioso(deps.cliente, subido.id);
		throw error;
	}
}

async function borrarSilencioso(cliente: ClienteDrive, archivoId: string): Promise<void> {
	try {
		await cliente.eliminarArchivo(archivoId);
	} catch (error) {
		console.error('[drive] no se pudo eliminar el archivo huérfano:', error);
	}
}
