import { createHash } from 'node:crypto';
import type {
	EntidadDocumento,
	ModuloDocumento,
	OrigenDocumento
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
 * Acepta PDF, Excel, Word e imágenes. Valida extensión, MIME y firma antes de
 * tocar Drive, deduplica por hash, resuelve la carpeta y compensa si la
 * metadata no se puede guardar.
 */

export const MAX_BYTES_DOCUMENTO = 20 * 1024 * 1024;

export const MIME_PERMITIDOS: Record<string, { extension: string; etiqueta: string }> = {
	'application/pdf': { extension: '.pdf', etiqueta: 'PDF' },
	'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
		extension: '.xlsx',
		etiqueta: 'Excel'
	},
	'application/vnd.ms-excel': { extension: '.xls', etiqueta: 'Excel' },
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
		extension: '.docx',
		etiqueta: 'Word'
	},
	'application/msword': { extension: '.doc', etiqueta: 'Word' },
	'image/jpeg': { extension: '.jpg', etiqueta: 'Imagen' },
	'image/png': { extension: '.png', etiqueta: 'Imagen' },
	'image/webp': { extension: '.webp', etiqueta: 'Imagen' },
	'image/gif': { extension: '.gif', etiqueta: 'Imagen' }
};

const EXTENSION_A_MIME: Record<string, string> = {
	'.pdf': 'application/pdf',
	'.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	'.xls': 'application/vnd.ms-excel',
	'.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	'.doc': 'application/msword',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.png': 'image/png',
	'.webp': 'image/webp',
	'.gif': 'image/gif'
};

const PARES_ENTIDAD: Record<ModuloDocumento, EntidadDocumento> = {
	FACTURACION: 'FACTURA',
	COBRANZA: 'COMPROBANTE',
	ORDENES_COMPRA: 'ORDEN_COMPRA',
	REPORTES: 'SERVICIO'
};

export class ErrorDocumento extends Error {
	constructor(
		message: string,
		readonly codigo?:
			| 'ARCHIVO_INVALIDO'
			| 'ARCHIVO_GRANDE'
			| 'ENTIDAD'
			| 'PERIODO'
			| 'VERSION'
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
	/** Se adjunta en el correo de la factura. */
	enviarPorCorreo?: boolean;
	/** MANUAL para subidas del usuario; CAPTURA para el PDF archivado por Zureo. */
	origen?: OrigenDocumento;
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

export function extensionDe(nombre: string): string {
	const match = nombre.trim().toLowerCase().match(/\.[a-z0-9]{2,6}$/);
	return match?.[0] ?? '';
}

export function mimeDeDocumento(
	nombre: string,
	mimeDeclarado?: string | null
): string {
	const extension = extensionDe(nombre);
	const mimeExtension = EXTENSION_A_MIME[extension] ?? null;
	const declarado = mimeDeclarado?.trim().toLowerCase() ?? '';
	const declaradoEsZip =
		declarado === 'application/zip' || declarado === 'application/x-zip-compressed';
	const candidato =
		declarado && declarado !== 'application/octet-stream' && !declaradoEsZip
			? declarado
			: mimeExtension;

	if (extension && !mimeExtension) {
		throw new ErrorDocumento(
			'La extensión del archivo no es válida para los formatos permitidos.',
			'ARCHIVO_INVALIDO'
		);
	}
	if (!candidato || !MIME_PERMITIDOS[candidato]) {
		throw new ErrorDocumento(
			'Formato no permitido. Usá PDF, Excel, Word o una imagen.',
			'ARCHIVO_INVALIDO'
		);
	}
	if (
		mimeExtension &&
		declarado &&
		declarado !== 'application/octet-stream' &&
		!declaradoEsZip &&
		declarado !== mimeExtension
	) {
		throw new ErrorDocumento(
			'La extensión del archivo no coincide con su tipo de contenido.',
			'ARCHIVO_INVALIDO'
		);
	}
	return candidato;
}

function firmaValida(contenido: Buffer, mime: string): boolean {
	if (mime === 'application/pdf') return contenido.subarray(0, 5).toString('latin1') === '%PDF-';
	if (mime === 'image/jpeg') {
		return (
			contenido.length >= 3 &&
			contenido[0] === 0xff &&
			contenido[1] === 0xd8 &&
			contenido[2] === 0xff
		);
	}
	if (mime === 'image/png') {
		return contenido.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
	}
	if (mime === 'image/gif') {
		const cabecera = contenido.subarray(0, 6).toString('latin1');
		return cabecera === 'GIF87a' || cabecera === 'GIF89a';
	}
	if (mime === 'image/webp') {
		return (
			contenido.subarray(0, 4).toString('latin1') === 'RIFF' &&
			contenido.subarray(8, 12).toString('latin1') === 'WEBP'
		);
	}
	if (
		mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
		mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
	) {
		return contenido.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
	}
	if (mime === 'application/vnd.ms-excel' || mime === 'application/msword') {
		return contenido
			.subarray(0, 8)
			.equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
	}
	return false;
}

/** Valida y devuelve el MIME normalizado que se guarda. */
export function validarDocumento(
	contenido: Buffer,
	opciones: { mime?: string | null; nombre?: string } = {}
): string {
	if (contenido.length === 0) {
		throw new ErrorDocumento('El archivo está vacío', 'ARCHIVO_INVALIDO');
	}
	if (contenido.length > MAX_BYTES_DOCUMENTO) {
		throw new ErrorDocumento('El archivo supera el máximo de 20 MB', 'ARCHIVO_GRANDE');
	}

	const mime = mimeDeDocumento(opciones.nombre ?? '', opciones.mime);
	if (!firmaValida(contenido, mime)) {
		throw new ErrorDocumento(
			'El contenido del archivo no coincide con el formato declarado.',
			'ARCHIVO_INVALIDO'
		);
	}
	return mime;
}

export function hashDocumento(contenido: Buffer): string {
	return createHash('sha256').update(contenido).digest('hex');
}

/** Nombre legible y seguro para Drive. Conserva el original en la base. */
export function nombreSeguroDocumento(nombre: string, mime: string): string {
	let base = nombre
		.normalize('NFC')
		.replace(/[\\/:*?"<>|]+/g, '-')
		.replace(/[\u0000-\u001f\u007f]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/[. ]+$/g, '')
		.slice(0, 175);
	if (!base) base = 'documento';
	if (!extensionDe(base)) {
		base += MIME_PERMITIDOS[mime]?.extension ?? '';
	}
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

	const mime = validarDocumento(datos.contenido, {
		mime: datos.mime,
		nombre: datos.nombreOriginal
	});

	if (!(await deps.existeEntidad(datos.modulo, datos.entidadTipo, datos.entidadId))) {
		throw new ErrorDocumento('La entidad a la que querés asociar el documento no existe', 'ENTIDAD');
	}

	const sha256 = hashDocumento(datos.contenido);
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

	const subido = await deps.cliente.subirArchivo({
		nombre: nombreSeguroDocumento(datos.nombreOriginal, mime),
		padreId: carpeta.driveFolderId,
		contenido: datos.contenido,
		mime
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
		nombreDrive: subido.name || nombreSeguroDocumento(datos.nombreOriginal, mime),
		mime,
		bytes: datos.contenido.length,
		sha256,
		version,
		reemplazaA,
		enviarPorCorreo: datos.enviarPorCorreo ?? false,
		origen: datos.origen ?? 'MANUAL',
		creadoPor: datos.usuarioId
	};

	try {
		return await deps.documentos.insertar(nuevo);
	} catch (error) {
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
