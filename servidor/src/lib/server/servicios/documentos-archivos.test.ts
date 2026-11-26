import { describe, expect, it, vi } from 'vitest';
import type { ClienteDrive } from '../drive/cliente.ts';
import type { DriveConexion } from '../repositorios/drive.ts';
import type {
	DocumentoVista,
	NuevoDocumento,
	RepositorioDocumentos
} from '../repositorios/documentos.ts';
import type { AlmacenCarpetas, CarpetaCache } from './documentos.ts';
import {
	ErrorDocumento,
	hashPdf,
	nombreSeguroPdf,
	subirDocumento,
	type DependenciasSubida
} from './documentos-archivos.ts';

const conexion = { id: 7, rootFolderId: 'root-1' } as DriveConexion;
const pdf = Buffer.from('%PDF-1.4\ncontenido de prueba');
const otroPdf = Buffer.from('%PDF-1.7\notra version');

function almacenMemoria(): AlmacenCarpetas & { filas: CarpetaCache[] } {
	let siguienteId = 1;
	const filas: CarpetaCache[] = [];
	return {
		filas,
		async buscar(conexionId, clave) {
			return filas.find((fila) => fila.conexionId === conexionId && fila.clave === clave);
		},
		async insertar(datos) {
			const fila = { id: siguienteId++, ...datos };
			filas.push(fila);
			return fila;
		}
	};
}

function repoMemoria() {
	let siguienteId = 1;
	const filas: DocumentoVista[] = [];
	const repo: RepositorioDocumentos & { filas: DocumentoVista[]; fallarInsertar: boolean } = {
		filas,
		fallarInsertar: false,
		async buscarActivoPorHash(modulo: string, entidadTipo: string, entidadId: number, sha256: string) {
			return filas.find(
				(fila) =>
					fila.estado === 'ACTIVO' &&
					fila.modulo === modulo &&
					fila.entidadTipo === entidadTipo &&
					fila.entidadId === entidadId &&
					fila.sha256 === sha256
			);
		},
		async obtener(id: number) {
			return filas.find((fila) => fila.id === id);
		},
		async insertar(datos: NuevoDocumento) {
			if (repo.fallarInsertar) throw new Error('fallo de base');
			const fila: DocumentoVista = {
				id: siguienteId++,
				...datos,
				estado: 'ACTIVO',
				creadoEn: new Date(),
				eliminadoEn: null
			};
			filas.push(fila);
			return fila;
		},
		async listarPorEntidad(modulo: string, entidadTipo: string, entidadId: number) {
			return filas.filter(
				(fila) =>
					fila.estado === 'ACTIVO' &&
					fila.modulo === modulo &&
					fila.entidadTipo === entidadTipo &&
					fila.entidadId === entidadId
			);
		},
		async marcarEliminado(id: number) {
			const fila = filas.find((item) => item.id === id);
			if (fila) fila.estado = 'ELIMINADO';
			return fila;
		}
	};
	return repo;
}

function clienteFalso() {
	const subidos: Array<{ nombre: string; padreId: string; contenido: Buffer }> = [];
	const eliminados: string[] = [];
	const cliente = {
		buscarCarpeta: vi.fn(async () => null),
		crearCarpeta: vi.fn(async (nombre: string) => ({ id: `folder-${nombre}`, name: nombre })),
		subirPdf: vi.fn(async (datos: { nombre: string; padreId: string; contenido: Buffer }) => {
			subidos.push(datos);
			return { id: `file-${subidos.length}`, name: datos.nombre, size: String(datos.contenido.length) };
		}),
		eliminarArchivo: vi.fn(async (id: string) => {
			eliminados.push(id);
		}),
		verificar: vi.fn(),
		descargarArchivo: vi.fn(),
		obtenerArchivo: vi.fn()
	} as unknown as ClienteDrive;
	return { cliente, subidos, eliminados };
}

function dependencias(): {
	deps: DependenciasSubida;
	repo: ReturnType<typeof repoMemoria>;
	cliente: ReturnType<typeof clienteFalso>;
	almacen: ReturnType<typeof almacenMemoria>;
} {
	const repo = repoMemoria();
	const cliente = clienteFalso();
	const almacen = almacenMemoria();
	const deps: DependenciasSubida = {
		conexion,
		cliente: cliente.cliente,
		almacenCarpetas: almacen,
		documentos: repo,
		existeEntidad: vi.fn(async () => true)
	};
	return { deps, repo, cliente, almacen };
}

describe('nombreSeguroPdf', () => {
	it('limpia caracteres inválidos y conserva la extensión', () => {
		expect(nombreSeguroPdf('factura/2026:11?.pdf')).toBe('factura-2026-11-.pdf');
		expect(nombreSeguroPdf('sin-extension')).toBe('sin-extension.pdf');
		expect(nombreSeguroPdf('')).toBe('documento.pdf');
	});
});

describe('subirDocumento', () => {
	it('valida, resuelve la carpeta y registra la metadata', async () => {
		const { deps, repo, cliente } = dependencias();

		const documento = await subirDocumento(
			{
				contenido: pdf,
				nombreOriginal: 'Factura 001.pdf',
				mime: 'application/pdf',
				modulo: 'FACTURACION',
				entidadTipo: 'FACTURA',
				entidadId: 12,
				periodo: '2026-11',
				usuarioId: 'user-1'
			},
			deps
		);

		expect(documento.driveFileId).toBe('file-1');
		expect(documento.version).toBe(1);
		expect(documento.bytes).toBe(pdf.length);
		expect(documento.sha256).toBe(hashPdf(pdf));
		expect(repo.filas).toHaveLength(1);
		expect(cliente.subidos[0]).toMatchObject({
			nombre: 'Factura 001.pdf',
			padreId: 'folder-11'
		});
	});

	it('rechaza un archivo que no es PDF antes de llamar a Drive', async () => {
		const { deps, cliente } = dependencias();

		await expect(
			subirDocumento(
				{
					contenido: Buffer.from('<html>no soy pdf</html>'),
					nombreOriginal: 'factura.pdf',
					modulo: 'FACTURACION',
					entidadTipo: 'FACTURA',
					entidadId: 12,
					usuarioId: 'user-1'
				},
				deps
			)
		).rejects.toMatchObject({ name: 'ErrorDocumento', codigo: 'PDF_INVALIDO' });

		expect(cliente.subidos).toHaveLength(0);
		expect(deps.existeEntidad).not.toHaveBeenCalled();
	});

	it('devuelve el documento existente si el hash ya está registrado', async () => {
		const { deps, repo, cliente } = dependencias();
		const datos = {
			contenido: pdf,
			nombreOriginal: 'factura.pdf',
			modulo: 'FACTURACION' as const,
			entidadTipo: 'FACTURA' as const,
			entidadId: 12,
			periodo: '2026-11',
			usuarioId: 'user-1'
		};

		const primero = await subirDocumento(datos, deps);
		const segundo = await subirDocumento(datos, deps);

		expect(segundo.id).toBe(primero.id);
		expect(repo.filas).toHaveLength(1);
		expect(cliente.subidos).toHaveLength(1);
	});

	it('elimina el archivo subido si falla el registro en la base', async () => {
		const { deps, repo, cliente } = dependencias();
		repo.fallarInsertar = true;

		await expect(
			subirDocumento(
				{
					contenido: pdf,
					nombreOriginal: 'factura.pdf',
					modulo: 'FACTURACION',
					entidadTipo: 'FACTURA',
					entidadId: 12,
					usuarioId: 'user-1'
				},
				deps
			)
		).rejects.toThrow('fallo de base');

		expect(cliente.eliminados).toEqual(['file-1']);
	});

	it('incrementa la versión cuando reemplaza un documento de la misma entidad', async () => {
		const { deps, repo } = dependencias();
		const base = {
			modulo: 'FACTURACION' as const,
			entidadTipo: 'FACTURA' as const,
			entidadId: 12,
			usuarioId: 'user-1'
		};

		const original = await subirDocumento(
			{ ...base, contenido: pdf, nombreOriginal: 'factura.pdf' },
			deps
		);
		const reemplazo = await subirDocumento(
			{
				...base,
				contenido: otroPdf,
				nombreOriginal: 'factura-corregida.pdf',
				reemplazaA: original.id
			},
			deps
		);

		expect(reemplazo.version).toBe(2);
		expect(reemplazo.reemplazaA).toBe(original.id);
		expect(repo.filas).toHaveLength(2);
	});

	it('rechaza un módulo que no corresponde a la entidad', async () => {
		const { deps } = dependencias();
		await expect(
			subirDocumento(
				{
					contenido: pdf,
					nombreOriginal: 'factura.pdf',
					modulo: 'FACTURACION',
					entidadTipo: 'COMPROBANTE',
					entidadId: 12,
					usuarioId: 'user-1'
				},
				deps
			)
		).rejects.toBeInstanceOf(ErrorDocumento);
	});
});
