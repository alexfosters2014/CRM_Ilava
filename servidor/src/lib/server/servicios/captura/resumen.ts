import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { capturaRepositorio } from '../../repositorios/index.ts';
import { obtenerConexionDriveActiva } from '../../repositorios/drive.ts';
import { obtenerAccesosZureo } from '../../repositorios/configuracion.ts';
import { directorioTrabajo } from './job.ts';
import type { FacturaEmisionResumen } from './tipos.ts';

/**
 * Servicio: resumen en vivo del lote para la tabla de la cola.
 *
 * Cruza las facturas de la emisión con las filas del diario (serie/número +
 * match) y con el progreso por comprobante que escribe el worker
 * (`progreso.json`), para mostrar el estado actual de cada factura:
 * buscando número → número OK → buscando/descargando PDF → subiendo a Drive.
 */

export interface EstadoProceso {
	estadoProceso: string;
	detalleEstado: string | null;
}

export interface FacturaLoteVista extends FacturaEmisionResumen {
	filaId: number | null;
	matchTipo: string | null;
	serie: string | null;
	numero: string | null;
	estadoProceso: string;
	detalleEstado: string | null;
	documentoId: number | null;
	/** Id del archivo en Google Drive (para abrirlo desde Drive). */
	driveFileId: string | null;
}

export interface ContextoLote {
	driveEmail: string | null;
	zureoUsuario: string | null;
}

type ProgresoWorker = Record<
	string,
	{ estado?: string; detalle?: string; archivo?: string }
>;

const ETIQUETAS_PROGRESO: Record<string, string> = {
	buscando_factura: 'Buscando factura PDF',
	encontrada: 'Factura PDF encontrada',
	descargando: 'Descargando PDF',
	descargada: 'PDF descargado',
	no_encontrada: 'Factura PDF no encontrada',
	error: 'Error'
};

async function leerProgreso(loteId: number): Promise<ProgresoWorker> {
	try {
		const ruta = path.join(directorioTrabajo(), `lote-${loteId}`, 'progreso.json');
		return JSON.parse(await readFile(ruta, 'utf-8')) as ProgresoWorker;
	} catch {
		return {};
	}
}

export async function construirResumenLote(
	loteId: number
): Promise<{ facturas: FacturaLoteVista[]; contexto: ContextoLote } | null> {
	const detalle = await capturaRepositorio.obtenerLote(loteId);
	if (!detalle) return null;

	const [resumen, filas, progreso, drive] = await Promise.all([
		capturaRepositorio.resumenFacturasDeEmision(detalle.lote.emisionId),
		capturaRepositorio.filasDelLote(loteId),
		leerProgreso(loteId),
		obtenerConexionDriveActiva().catch(() => undefined)
	]);

	const accesoZureo = await obtenerAccesosZureo().catch(() => null);

	const porFactura = new Map(
		filas.filter((fila) => fila.facturaId !== null).map((fila) => [fila.facturaId as number, fila])
	);

	const facturas: FacturaLoteVista[] = resumen.map((factura) => {
		const fila = porFactura.get(factura.facturaId) ?? null;
		const progresoFila = fila?.numero ? progreso[fila.numero] : undefined;
		const estadoWorker = progresoFila?.estado ?? null;

		let estadoProceso = 'En cola';
		let detalleEstado: string | null = null;

		if (detalle.lote.estado === 'EN_PROCESO' && !fila) {
			estadoProceso = 'Buscando número';
		}

		if (fila) {
			if (fila.matchTipo === 'REVISAR' && fila.serie) {
				estadoProceso = 'Comprobante duplicado';
				detalleEstado = fila.error ?? null;
			} else if (fila.matchTipo === 'REVISAR' && !fila.serie) {
				estadoProceso = 'Número no encontrado';
				detalleEstado = fila.error ?? null;
			} else if (fila.serie) {
				estadoProceso = 'Número OK';
			}
		}

		if (estadoWorker && ETIQUETAS_PROGRESO[estadoWorker]) {
			estadoProceso = ETIQUETAS_PROGRESO[estadoWorker];
			detalleEstado = progresoFila?.detalle?.trim() || null;
		}

		// Estados finales persistidos en la base (más confiables que el worker).
		if (fila) {
			if (fila.documentoId !== null) {
				estadoProceso = 'PDF en Drive';
				detalleEstado = null;
			} else if (fila.estadoDescarga === 'DESCARGADO') {
				estadoProceso = detalle.lote.estado === 'ARCHIVANDO' ? 'Subiendo a Drive' : 'PDF descargado';
			} else if (fila.estadoDescarga === 'NO_ENCONTRADA') {
				estadoProceso = 'Factura PDF no encontrada';
			} else if (fila.estadoDescarga === 'FALLIDO') {
				estadoProceso = 'Error';
				detalleEstado = fila.error ?? null;
			} else if (detalle.lote.estado === 'ARCHIVANDO' && estadoWorker === 'descargada') {
				estadoProceso = 'Subiendo a Drive';
			}
		}

		return {
			...factura,
			filaId: fila?.id ?? null,
			matchTipo: fila?.matchTipo ?? null,
			serie: fila?.serie ?? null,
			numero: fila?.numero ?? null,
			estadoProceso,
			detalleEstado,
			documentoId: fila?.documentoId ?? null,
			driveFileId: fila?.driveFileId ?? null
		};
	});

	return {
		facturas,
		contexto: {
			driveEmail: drive?.email ?? null,
			zureoUsuario: accesoZureo?.usuario ?? null
		}
	};
}
