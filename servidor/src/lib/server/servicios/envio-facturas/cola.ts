import * as enviosRepo from '../../repositorios/envios-facturacion.ts';
import { enviarGrupo } from './enviar.ts';

/**
 * Cola en segundo plano del envío de comprobantes.
 *
 * Un grupo a la vez, reclamado con `FOR UPDATE SKIP LOCKED`. Cerrar la pestaña
 * no interrumpe nada. Al reiniciar, los envíos que quedaron en vuelo pasan a
 * INCIERTO y no se reintentan solos (evita duplicados).
 */

const INTERVALO_MS = 1500;
const DEMORA_ENTRE_ENVIOS_MS = Number(process.env.ENVIOS_DELAY_MS ?? 1200);

let iniciada = false;
let enCiclo = false;

function dormir(ms: number) {
	return new Promise((resolver) => setTimeout(resolver, ms));
}

/** Un paso de la cola: toma un grupo pendiente y lo envía. */
export async function procesarUnGrupo(): Promise<boolean> {
	if (enCiclo) return false;
	enCiclo = true;

	try {
		const envioId = await enviosRepo.reclamarSiguienteGrupo();
		if (envioId === null) return false;

		let resultado: Awaited<ReturnType<typeof enviarGrupo>>;
		try {
			resultado = await enviarGrupo(envioId);
		} catch (error) {
			const mensaje = (error as Error).message.slice(0, 500);
			await enviosRepo.marcarEstado(envioId, 'FALLIDO', {
				error: mensaje,
				errorTipo: 'DESCONOCIDO'
			});
			await enviosRepo.sumarIntento(envioId);
			resultado = { estado: 'FALLIDO', loteId: 0, error: mensaje, errorTipo: 'DESCONOCIDO' };
		}

		if (resultado.loteId) {
			// Si falla la credencial o el proveedor limita, no tiene sentido
			// seguir intentando: los pendientes quedan como no intentados.
			if (
				resultado.estado === 'FALLIDO' &&
				(resultado.errorTipo === 'AUTENTICACION' || resultado.errorTipo === 'LIMITE')
			) {
				await enviosRepo.fallarPendientes(
					resultado.loteId,
					`No se intentó: ${resultado.error ?? 'credencial rechazada o límite del proveedor'}`,
					resultado.errorTipo
				);
			}
			await enviosRepo.cerrarLoteSiCorresponde(resultado.loteId);
		}

		await dormir(DEMORA_ENTRE_ENVIOS_MS);
		return true;
	} finally {
		enCiclo = false;
	}
}

/** Arranca el bucle (idempotente) y reanuda lo interrumpido. */
export function iniciarColaEnviosFacturacion() {
	if (iniciada) return;
	iniciada = true;

	void enviosRepo.reanudarEnvios().catch((error) => {
		console.error('[cola-envios-facturas] no se pudo reanudar:', (error as Error).message);
	});

	setInterval(() => {
		void procesarUnGrupo().catch((error) => {
			console.error('[cola-envios-facturas] error de ciclo:', (error as Error).message);
		});
	}, INTERVALO_MS);
}
