import { listarCuentasCorreo } from '../repositorios/correo.ts';
import { listarConexionesDrive } from '../repositorios/drive.ts';
import { gmailDisponible, listarCuentasGmail } from '../repositorios/gmail.ts';
import { obtenerConfiguracionFacturacion } from '../repositorios/configuracion.ts';
import { obtenerEstadoConfiguracionGoogle } from '../repositorios/google-oauth.ts';
import { vistaSesionWhatsApp } from '../whatsapp/gestor.ts';
import {
	evaluarEstadoInicio,
	mensajeAvisoUsuarios,
	resumirEstadoInicio,
	type EstadoInicio
} from './inicio-estado-reglas.ts';

/**
 * Capa: Servicios — estado de puesta en marcha para la pantalla de Inicio.
 *
 * Carga los estados ya persistidos (sin llamar a Google en cada visita) y
 * delega la evaluación a `inicio-estado-reglas.ts`.
 */

export * from './inicio-estado-reglas.ts';

export async function obtenerEstadoInicio(esAdmin: boolean): Promise<EstadoInicio> {
	const [google, drive, correo, facturacion, gmail] = await Promise.all([
		obtenerEstadoConfiguracionGoogle(),
		listarConexionesDrive(),
		listarCuentasCorreo(),
		obtenerConfiguracionFacturacion(),
		listarCuentasGmail()
	]);

	const items = evaluarEstadoInicio({
		google,
		drive,
		correo,
		facturacion,
		gmail,
		gmailDisponible: gmailDisponible(),
		whatsapp: vistaSesionWhatsApp()
	});
	const resumen = resumirEstadoInicio(items);
	const actualizadoEn = new Date().toISOString();

	if (esAdmin) {
		return { esAdmin: true, actualizadoEn, items, resumen };
	}

	const requeridos = resumen.errores + resumen.pendientes;
	return {
		esAdmin: false,
		actualizadoEn,
		aviso: {
			requeridos,
			errores: resumen.errores,
			pendientes: resumen.pendientes,
			mensaje: mensajeAvisoUsuarios(resumen)
		}
	};
}
