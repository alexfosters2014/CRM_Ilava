import { json } from '@sveltejs/kit';
import { enviosFacturacionRepositorio } from '#lib/server/repositorios/index.ts';
import { verificarCuentaCorreo } from '#lib/server/repositorios/correo.ts';
import { obtenerConfiguracionFacturacion } from '#lib/server/repositorios/configuracion.ts';
import type { RequestHandler } from './$types';

/**
 * POST /api/envios-facturacion/lote/:id/enviar
 *
 * Preflight de la cuenta SMTP y arranque de la cola. El envío corre en el
 * servidor: cerrar la pestaña no lo interrumpe.
 */

export const POST: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) return json({ error: 'Lote inválido' }, { status: 400 });

	const lote = await enviosFacturacionRepositorio.obtenerLote(id);
	if (!lote) return json({ error: 'Lote no encontrado' }, { status: 404 });
	if (lote.estado !== 'BORRADOR') {
		return json({ error: 'El lote ya está en curso o terminado' }, { status: 409 });
	}
	// Si el borrador nació sin cuenta, se usa la configurada y se guarda.
	const configuracion = await obtenerConfiguracionFacturacion();
	const cuentaId = lote.cuentaId ?? configuracion.correoCuentaId;
	if (!cuentaId) {
		return json(
			{ error: 'Configurá la cuenta SMTP en Configuración → Facturación' },
			{ status: 400 }
		);
	}
	if (lote.cuentaId !== cuentaId) {
		await enviosFacturacionRepositorio.asignarCuenta(id, cuentaId);
	}

	const grupos = await enviosFacturacionRepositorio.gruposDelLote(id);
	if (!grupos.some((grupo) => grupo.estado === 'PENDIENTE')) {
		return json({ error: 'No hay envíos pendientes en este lote' }, { status: 400 });
	}

	const verificacion = await verificarCuentaCorreo(cuentaId);
	if (!verificacion.ok) {
		return json({ error: verificacion.clasificacion.explicacion }, { status: 400 });
	}

	const iniciado = await enviosFacturacionRepositorio.marcarLoteEnviando(id);
	if (!iniciado) {
		return json({ error: 'El lote cambió de estado, recargá la pantalla' }, { status: 409 });
	}

	return json({ ok: true, id });
};
