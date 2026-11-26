import type { ModuloDocumento } from '../base-datos/esquemas/documentos.ts';
import type { ClienteDrive } from '../drive/cliente.ts';
import type { DriveConexion } from '../repositorios/drive.ts';

/**
 * Capa: Servicios — carpetas de Google Drive.
 *
 * La ruta visible es solo para humanos. La app resuelve cada tramo por su
 * `clave` lógica y guarda el `drive_folder_id`; nunca busca por nombre en cada
 * subida. La creación es idempotente y se serializa por prefijo para que dos
 * requests simultáneos no dupliquen carpetas.
 */

export const NOMBRE_CARPETA_MODULO: Record<ModuloDocumento, string> = {
	FACTURACION: 'Facturacion',
	COBRANZA: 'Cobranza',
	ORDENES_COMPRA: 'OrdenesCompra',
	REPORTES: 'Reportes'
};

export interface CarpetaCache {
	id: number;
	conexionId: number;
	modulo: string;
	clave: string;
	ruta: string;
	driveFolderId: string;
}

export interface AlmacenCarpetas {
	buscar(conexionId: number, clave: string): Promise<CarpetaCache | undefined>;
	insertar(datos: Omit<CarpetaCache, 'id'>): Promise<CarpetaCache>;
}

/** Limpia un tramo para que sea un nombre de carpeta válido y estable. */
export function normalizarSegmento(valor: string): string {
	const limpio = valor
		.replace(/[\\/]+/g, '-')
		.replace(/[\u0000-\u001f\u007f]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 100);
	return limpio || 'Sin-nombre';
}

/** `2026-11` -> `['2026', '11']`; cualquier otro formato no agrega tramos. */
export function segmentosDePeriodo(periodo: string | null | undefined): string[] {
	if (!periodo || !/^\d{4}-\d{2}$/.test(periodo)) return [];
	return [periodo.slice(0, 4), periodo.slice(5, 7)];
}

function esDuplicado(error: unknown): boolean {
	return (
		typeof error === 'object' &&
		error !== null &&
		'code' in error &&
		(error as { code?: string }).code === '23505'
	);
}

// Cola en memoria por prefijo. El proceso de la API es único; si algún día
// corre en varias réplicas, el índice único sigue evitando filas duplicadas
// (Drive podría crear dos carpetas con el mismo nombre en una carrera).
const colas = new Map<string, Promise<unknown>>();

function conBloqueo<T>(clave: string, tarea: () => Promise<T>): Promise<T> {
	const anterior = colas.get(clave) ?? Promise.resolve();
	const actual = anterior.then(tarea, tarea);
	const marcador = actual.catch(() => undefined);
	colas.set(clave, marcador);
	void marcador.finally(() => {
		if (colas.get(clave) === marcador) colas.delete(clave);
	});
	return actual;
}

async function resolverTramo(datos: {
	conexion: DriveConexion;
	cliente: ClienteDrive;
	almacen: AlmacenCarpetas;
	modulo: ModuloDocumento;
	clave: string;
	nombre: string;
	padreId: string;
}): Promise<CarpetaCache> {
	return conBloqueo(`${datos.conexion.id}:${datos.clave}`, async () => {
		const cacheada = await datos.almacen.buscar(datos.conexion.id, datos.clave);
		if (cacheada) return cacheada;

		const existente = await datos.cliente.buscarCarpeta(datos.nombre, datos.padreId);
		const carpeta = existente ?? (await datos.cliente.crearCarpeta(datos.nombre, datos.padreId));

		try {
			return await datos.almacen.insertar({
				conexionId: datos.conexion.id,
				modulo: datos.modulo,
				clave: datos.clave,
				ruta: datos.clave,
				driveFolderId: carpeta.id
			});
		} catch (error) {
			if (!esDuplicado(error)) throw error;
			const otra = await datos.almacen.buscar(datos.conexion.id, datos.clave);
			if (!otra) throw error;
			return otra;
		}
	});
}

/**
 * Resuelve (y crea si hace falta) la carpeta de un documento.
 *
 * `segmentos` va después del nombre del módulo: por ejemplo
 * `['2026', '11']` termina en `Facturacion/2026/11`.
 */
export async function resolverCarpetaDocumento(
	conexion: DriveConexion,
	cliente: ClienteDrive,
	modulo: ModuloDocumento,
	segmentos: string[],
	almacen: AlmacenCarpetas
): Promise<CarpetaCache> {
	const nombres = [NOMBRE_CARPETA_MODULO[modulo], ...segmentos.map(normalizarSegmento)];
	let padreId = conexion.rootFolderId;
	let clave = '';
	let resuelta: CarpetaCache | undefined;

	for (const nombre of nombres) {
		clave = clave ? `${clave}/${nombre}` : nombre;
		resuelta = await resolverTramo({
			conexion,
			cliente,
			almacen,
			modulo,
			clave,
			nombre,
			padreId
		});
		padreId = resuelta.driveFolderId;
	}

	if (!resuelta) throw new Error('No se pudo resolver la carpeta de destino');
	return resuelta;
}
