import { json } from '@sveltejs/kit';
import { capturaRepositorio, comprobantesRepositorio } from '#lib/server/repositorios/index.ts';
import {
	mensajeConflictoComprobante,
	normalizarNumeroComprobante,
	normalizarSerieComprobante
} from '#lib/server/servicios/captura/comprobantes.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/captura/comprobantes/verificar?loteId=&filaId=&serie=&numero=
 *
 * Verificación en vivo para el modal "Resolver revisión": indica si el
 * comprobante está disponible o ya está asignado en la ventana de 3 períodos
 * (período de la factura + dos meses anteriores).
 */
export const GET: RequestHandler = async ({ url }) => {
	const loteId = Number(url.searchParams.get('loteId'));
	const filaId = Number(url.searchParams.get('filaId'));
	const serie = normalizarSerieComprobante(url.searchParams.get('serie'));
	const numero = normalizarNumeroComprobante(url.searchParams.get('numero'));

	if (!Number.isInteger(loteId) || loteId <= 0 || !Number.isInteger(filaId) || filaId <= 0) {
		return json({ error: 'Lote o fila inválidos' }, { status: 400 });
	}
	if (!serie || !numero) {
		return json({ error: 'Ingresá la serie y el número del comprobante' }, { status: 400 });
	}

	const fila = await capturaRepositorio.filaDelLote(loteId, filaId);
	if (!fila) return json({ error: 'La fila no pertenece al lote' }, { status: 404 });
	if (fila.facturaId === null || fila.esNotaCredito || !fila.periodoFactura) {
		return json({ error: 'La fila no está vinculada a una factura del lote' }, { status: 409 });
	}

	const conflicto = await comprobantesRepositorio.buscarConflictoComprobante({
		serie,
		numero,
		periodo: fila.periodoFactura,
		excluirFacturaIds: [fila.facturaId],
		excluirFilaIds: [filaId]
	});

	return json({
		disponible: conflicto === null,
		conflicto,
		mensaje: conflicto ? mensajeConflictoComprobante(serie, numero, conflicto) : null
	});
};
