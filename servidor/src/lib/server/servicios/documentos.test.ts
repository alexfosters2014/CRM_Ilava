import { describe, expect, it, vi } from 'vitest';
import type { ClienteDrive } from '../drive/cliente.ts';
import type { DriveConexion } from '../repositorios/drive.ts';
import {
	normalizarSegmento,
	resolverCarpetaDocumento,
	segmentosDePeriodo,
	type AlmacenCarpetas,
	type CarpetaCache
} from './documentos.ts';

const conexion = {
	id: 7,
	rootFolderId: 'root-1'
} as DriveConexion;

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

function clienteFalso(existentes: Record<string, string> = {}) {
	const creadas: string[] = [];
	const buscadas: string[] = [];
	const cliente = {
		buscarCarpeta: vi.fn(async (nombre: string, padreId: string) => {
			buscadas.push(`${padreId}/${nombre}`);
			const id = existentes[`${padreId}/${nombre}`];
			return id ? { id, name: nombre } : null;
		}),
		crearCarpeta: vi.fn(async (nombre: string) => {
			creadas.push(nombre);
			return { id: `folder-${nombre}-${creadas.length}`, name: nombre };
		}),
		verificar: vi.fn(),
		subirArchivo: vi.fn(),
		descargarArchivo: vi.fn(),
		obtenerArchivo: vi.fn(),
		eliminarArchivo: vi.fn()
	} as unknown as ClienteDrive;
	return { cliente, creadas, buscadas };
}

describe('normalizarSegmento', () => {
	it('quita barras y caracteres de control y recorta el largo', () => {
		expect(normalizarSegmento('  Facturación/2026\\11  ')).toBe('Facturación-2026-11');
		expect(normalizarSegmento('')).toBe('Sin-nombre');
		expect(normalizarSegmento('x'.repeat(150))).toHaveLength(100);
	});
});

describe('segmentosDePeriodo', () => {
	it('separa año y mes solo con el formato esperado', () => {
		expect(segmentosDePeriodo('2026-11')).toEqual(['2026', '11']);
		expect(segmentosDePeriodo('2026-1')).toEqual([]);
		expect(segmentosDePeriodo(null)).toEqual([]);
	});
});

describe('resolverCarpetaDocumento', () => {
	it('crea la ruta del módulo y la reutiliza desde la caché', async () => {
		const almacen = almacenMemoria();
		const { cliente, creadas } = clienteFalso();

		const primera = await resolverCarpetaDocumento(
			conexion,
			cliente,
			'FACTURACION',
			segmentosDePeriodo('2026-11'),
			almacen
		);
		expect(primera.clave).toBe('Facturacion/2026/11');
		expect(creadas).toEqual(['Facturacion', '2026', '11']);
		expect(almacen.filas).toHaveLength(3);

		const segunda = await resolverCarpetaDocumento(
			conexion,
			cliente,
			'FACTURACION',
			segmentosDePeriodo('2026-11'),
			almacen
		);
		expect(segunda.id).toBe(primera.id);
		expect(creadas).toEqual(['Facturacion', '2026', '11']);
	});

	it('usa una carpeta existente en Drive sin crearla', async () => {
		const almacen = almacenMemoria();
		const { cliente, creadas } = clienteFalso({ 'root-1/Facturacion': 'carpeta-vieja' });

		const resuelta = await resolverCarpetaDocumento(
			conexion,
			cliente,
			'FACTURACION',
			['2026'],
			almacen
		);
		expect(resuelta.driveFolderId).toBe('folder-2026-1');
		expect(creadas).toEqual(['2026']);
		expect(almacen.filas[0]).toMatchObject({
			clave: 'Facturacion',
			driveFolderId: 'carpeta-vieja'
		});
	});

	it('serializa dos resoluciones simultáneas de la misma ruta', async () => {
		const almacen = almacenMemoria();
		const { cliente, creadas } = clienteFalso();

		const [a, b] = await Promise.all([
			resolverCarpetaDocumento(conexion, cliente, 'FACTURACION', ['2026', '11'], almacen),
			resolverCarpetaDocumento(conexion, cliente, 'FACTURACION', ['2026', '11'], almacen)
		]);

		expect(a.id).toBe(b.id);
		expect(creadas).toEqual(['Facturacion', '2026', '11']);
		expect(almacen.filas).toHaveLength(3);
	});
});
