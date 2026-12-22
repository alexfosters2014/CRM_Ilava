import type { CuentaCorreoListado } from '../repositorios/correo.ts';
import type { DriveConexionVista } from '../repositorios/drive.ts';
import type { GmailCuentaVista } from '../repositorios/gmail.ts';
import type { ConfiguracionFacturacion } from '../repositorios/configuracion.ts';
import type { EstadoConfiguracionGoogle } from '../repositorios/google-oauth.ts';
import type { VistaSesionWhatsApp } from '../whatsapp/gestor.ts';

/**
 * Capa: Servicios — reglas puras del estado de puesta en marcha de Inicio.
 *
 * Sin base de datos ni SvelteKit: evalúa cada punto de configuración a partir
 * de estados persistidos y decide el mensaje para ADMIN y para usuarios. Se
 * testea sin levantar nada; la carga de datos vive en `inicio-estado.ts`.
 */

export type EstadoItemInicio = 'ok' | 'pendiente' | 'error' | 'opcional';

export type IdItemInicio =
	| 'google'
	| 'drive'
	| 'correo'
	| 'facturacion'
	| 'zureo'
	| 'gmail'
	| 'whatsapp';

export interface AccionInicio {
	etiqueta: string;
	href: string;
}

export interface ItemEstadoInicio {
	id: IdItemInicio;
	titulo: string;
	estado: EstadoItemInicio;
	motivo: string;
	detalle: string | null;
	accion: AccionInicio | null;
}

export interface ResumenEstadoInicio {
	total: number;
	listos: number;
	pendientes: number;
	errores: number;
	opcionales: number;
}

export interface EstadoInicioAdmin {
	esAdmin: true;
	actualizadoEn: string;
	items: ItemEstadoInicio[];
	resumen: ResumenEstadoInicio;
}

export interface AvisoEstadoInicio {
	requeridos: number;
	errores: number;
	pendientes: number;
	mensaje: string | null;
}

export interface EstadoInicioUsuario {
	esAdmin: false;
	actualizadoEn: string;
	aviso: AvisoEstadoInicio;
}

export type EstadoInicio = EstadoInicioAdmin | EstadoInicioUsuario;

export interface DatosEstadoInicio {
	google: EstadoConfiguracionGoogle;
	drive: DriveConexionVista[];
	correo: CuentaCorreoListado[];
	facturacion: ConfiguracionFacturacion;
	gmail: GmailCuentaVista[];
	gmailDisponible: boolean;
	whatsapp: VistaSesionWhatsApp;
}

const RUTA_GOOGLE = '/configuracion?seccion=google';
const RUTA_DOCUMENTOS = '/configuracion?seccion=documentos';
const RUTA_CORREO = '/configuracion?seccion=correo';
const RUTA_FACTURACION = '/configuracion?seccion=facturacion';
const RUTA_WHATSAPP = '/configuracion?seccion=whatsapp';
const RUTA_FACTURADOR = '/multifacturacion';

const MAX_DETALLE = 320;

/** Errores de Google que indican que el cliente OAuth ya no sirve. */
export function esErrorClienteOAuth(mensaje: string | null | undefined): boolean {
	if (!mensaje) return false;
	return /(oauth client was deleted|deleted_client|invalid_client|unauthorized_client|invalid client)/i.test(
		mensaje
	);
}

function recortar(valor: string | null | undefined): string | null {
	const limpio = (valor ?? '').replace(/\s+/g, ' ').trim();
	if (!limpio) return null;
	return limpio.length > MAX_DETALLE ? `${limpio.slice(0, MAX_DETALLE - 1)}…` : limpio;
}

export function evaluarCredencialesGoogle(
	config: EstadoConfiguracionGoogle,
	erroresActivos: string[]
): ItemEstadoInicio {
	const errorCliente = erroresActivos.find((mensaje) => esErrorClienteOAuth(mensaje));
	if (errorCliente) {
		return {
			id: 'google',
			titulo: 'Credenciales de Google OAuth',
			estado: 'error',
			motivo: 'Google rechazó el cliente OAuth configurado.',
			detalle: recortar(errorCliente),
			accion: { etiqueta: 'Actualizar credenciales', href: RUTA_GOOGLE }
		};
	}

	if (!config.configurado) {
		return {
			id: 'google',
			titulo: 'Credenciales de Google OAuth',
			estado: 'pendiente',
			motivo: 'Faltan el Client ID y el Client secret de Google.',
			detalle: null,
			accion: { etiqueta: 'Configurar Google', href: RUTA_GOOGLE }
		};
	}

	return {
		id: 'google',
		titulo: 'Credenciales de Google OAuth',
		estado: 'ok',
		motivo:
			config.origen === 'db'
				? 'Configuradas en el CRM.'
				: 'Configuradas por variables de entorno.',
		detalle: null,
		accion: null
	};
}

export function evaluarDrive(conexiones: DriveConexionVista[]): ItemEstadoInicio {
	const activa = conexiones.find((conexion) => conexion.activo);
	if (!activa) {
		return {
			id: 'drive',
			titulo: 'Google Drive',
			estado: 'pendiente',
			motivo: 'No hay una cuenta de Google Drive conectada.',
			detalle: null,
			accion: { etiqueta: 'Conectar Drive', href: RUTA_DOCUMENTOS }
		};
	}

	if (activa.ultimoError) {
		return {
			id: 'drive',
			titulo: 'Google Drive',
			estado: 'error',
			motivo: 'La conexión de Drive necesita reconexión.',
			detalle: recortar(activa.ultimoError),
			accion: { etiqueta: 'Reconectar Drive', href: RUTA_DOCUMENTOS }
		};
	}

	return {
		id: 'drive',
		titulo: 'Google Drive',
		estado: 'ok',
		motivo: activa.email ? `Conectado como ${activa.email}.` : 'Conexión activa.',
		detalle: null,
		accion: null
	};
}

export function evaluarCorreo(cuentas: CuentaCorreoListado[]): ItemEstadoInicio {
	const activas = cuentas.filter((cuenta) => cuenta.activo);
	if (activas.length === 0) {
		return {
			id: 'correo',
			titulo: 'Correo SMTP',
			estado: 'pendiente',
			motivo: 'No hay una cuenta de correo SMTP activa.',
			detalle: null,
			accion: { etiqueta: 'Configurar correo', href: RUTA_CORREO }
		};
	}

	const rechazada = activas.find((cuenta) => cuenta.credencialEstado === 'RECHAZADA');
	if (rechazada) {
		return {
			id: 'correo',
			titulo: 'Correo SMTP',
			estado: 'error',
			motivo: `El servidor rechazó la cuenta ${rechazada.email}.`,
			detalle: recortar(rechazada.credencialError),
			accion: { etiqueta: 'Revisar correo', href: RUTA_CORREO }
		};
	}

	const predeterminada = activas.find((cuenta) => cuenta.predeterminada);
	if (!predeterminada) {
		return {
			id: 'correo',
			titulo: 'Correo SMTP',
			estado: 'pendiente',
			motivo: 'Falta marcar una cuenta de correo como predeterminada.',
			detalle: null,
			accion: { etiqueta: 'Definir cuenta', href: RUTA_CORREO }
		};
	}

	if (!predeterminada.tieneClave) {
		return {
			id: 'correo',
			titulo: 'Correo SMTP',
			estado: 'pendiente',
			motivo: `La cuenta ${predeterminada.email} no tiene contraseña guardada.`,
			detalle: null,
			accion: { etiqueta: 'Revisar correo', href: RUTA_CORREO }
		};
	}

	if (predeterminada.credencialEstado === 'SIN_VERIFICAR') {
		return {
			id: 'correo',
			titulo: 'Correo SMTP',
			estado: 'pendiente',
			motivo: `La cuenta ${predeterminada.email} todavía no fue verificada.`,
			detalle: null,
			accion: { etiqueta: 'Verificar correo', href: RUTA_CORREO }
		};
	}

	return {
		id: 'correo',
		titulo: 'Correo SMTP',
		estado: 'ok',
		motivo: `Cuenta predeterminada: ${predeterminada.email}.`,
		detalle: null,
		accion: null
	};
}

export function evaluarFacturacion(config: ConfiguracionFacturacion): ItemEstadoInicio {
	const faltan: string[] = [];
	if (!config.periodo) faltan.push('el período en proceso');
	if (!config.fechaGeneral) faltan.push('la fecha general de facturación');

	if (faltan.length > 0) {
		return {
			id: 'facturacion',
			titulo: 'Facturación',
			estado: 'pendiente',
			motivo: `Falta configurar ${faltan.join(' y ')} en el Facturador.`,
			detalle: null,
			accion: { etiqueta: 'Configurar en el Facturador', href: RUTA_FACTURADOR }
		};
	}

	return {
		id: 'facturacion',
		titulo: 'Facturación',
		estado: 'ok',
		motivo: `Período ${config.periodo} · fecha general ${config.fechaGeneral}.`,
		detalle: null,
		accion: null
	};
}

export function evaluarZureo(config: ConfiguracionFacturacion): ItemEstadoInicio {
	const faltan: string[] = [];
	if (!config.zureoUrl) faltan.push('URL');
	if (!config.zureoRut) faltan.push('RUT');
	if (!config.zureoUsuario) faltan.push('usuario');
	if (!config.zureoPasswordConfigurada) faltan.push('contraseña');

	if (faltan.length > 0) {
		return {
			id: 'zureo',
			titulo: 'Captura Zureo',
			estado: 'pendiente',
			motivo: `Faltan datos de Zureo: ${faltan.join(', ')}.`,
			detalle: null,
			accion: { etiqueta: 'Configurar accesos', href: RUTA_FACTURACION }
		};
	}

	return {
		id: 'zureo',
		titulo: 'Captura Zureo',
		estado: 'ok',
		motivo: `Accesos configurados (${config.zureoUsuario}).`,
		detalle: null,
		accion: null
	};
}

export function evaluarGmail(
	cuentas: GmailCuentaVista[],
	disponible: boolean
): ItemEstadoInicio {
	if (!disponible) {
		return {
			id: 'gmail',
			titulo: 'Gmail API',
			estado: 'opcional',
			motivo: 'Gmail API no está configurada.',
			detalle: null,
			accion: { etiqueta: 'Ir a Google', href: RUTA_GOOGLE }
		};
	}

	const activas = cuentas.filter((cuenta) => cuenta.activo);
	if (activas.length === 0) {
		return {
			id: 'gmail',
			titulo: 'Gmail API',
			estado: 'opcional',
			motivo: 'No hay cuentas de Gmail conectadas.',
			detalle: null,
			accion: { etiqueta: 'Conectar Gmail', href: RUTA_GOOGLE }
		};
	}

	const conError = activas.find((cuenta) => cuenta.ultimoError);
	if (conError) {
		const errorCliente = esErrorClienteOAuth(conError.ultimoError);
		return {
			id: 'gmail',
			titulo: 'Gmail API',
			estado: 'error',
			motivo: `La cuenta ${conError.email} necesita reconexión.`,
			detalle: recortar(conError.ultimoError),
			accion: errorCliente
				? { etiqueta: 'Revisar credenciales', href: RUTA_GOOGLE }
				: { etiqueta: 'Reconectar Gmail', href: RUTA_GOOGLE }
		};
	}

	return {
		id: 'gmail',
		titulo: 'Gmail API',
		estado: 'ok',
		motivo:
			activas.length === 1
				? `Cuenta conectada: ${activas[0].email}.`
				: `Cuentas conectadas: ${activas.map((cuenta) => cuenta.email).join(', ')}.`,
		detalle: null,
		accion: null
	};
}

export function evaluarWhatsApp(sesion: VistaSesionWhatsApp): ItemEstadoInicio {
	if (sesion.estado === 'CONECTADO') {
		return {
			id: 'whatsapp',
			titulo: 'WhatsApp',
			estado: 'ok',
			motivo: sesion.numeroTelefono
				? `Sesión conectada (${sesion.numeroTelefono}).`
				: 'Sesión conectada.',
			detalle: null,
			accion: null
		};
	}

	if (sesion.estado === 'CERRADO') {
		return {
			id: 'whatsapp',
			titulo: 'WhatsApp',
			estado: 'error',
			motivo: 'WhatsApp cerró la sesión y hay que vincular el número de nuevo.',
			detalle: recortar(sesion.ultimoError),
			accion: { etiqueta: 'Vincular WhatsApp', href: RUTA_WHATSAPP }
		};
	}

	if (sesion.estado === 'RECONECTANDO') {
		return {
			id: 'whatsapp',
			titulo: 'WhatsApp',
			estado: 'pendiente',
			motivo: 'WhatsApp se está reconectando automáticamente.',
			detalle: recortar(sesion.ultimoError),
			accion: { etiqueta: 'Ver WhatsApp', href: RUTA_WHATSAPP }
		};
	}

	if (sesion.estado === 'ESPERANDO_QR') {
		return {
			id: 'whatsapp',
			titulo: 'WhatsApp',
			estado: 'pendiente',
			motivo: 'WhatsApp está esperando que se escanee el código QR.',
			detalle: null,
			accion: { etiqueta: 'Vincular WhatsApp', href: RUTA_WHATSAPP }
		};
	}

	// DESCONECTADO: si hubo un error (p. ej. reintentos agotados) hay que actuar;
	// si nunca se vinculó o se desconectó a mano, es un paso opcional.
	if (sesion.ultimoError) {
		return {
			id: 'whatsapp',
			titulo: 'WhatsApp',
			estado: 'error',
			motivo: 'No se pudo mantener la conexión de WhatsApp.',
			detalle: recortar(sesion.ultimoError),
			accion: { etiqueta: 'Reintentar conexión', href: RUTA_WHATSAPP }
		};
	}

	return {
		id: 'whatsapp',
		titulo: 'WhatsApp',
		estado: 'opcional',
		motivo: 'WhatsApp no está vinculado.',
		detalle: null,
		accion: { etiqueta: 'Conectar WhatsApp', href: RUTA_WHATSAPP }
	};
}

export function evaluarEstadoInicio(datos: DatosEstadoInicio): ItemEstadoInicio[] {
	const erroresActivos = [
		...datos.gmail.filter((cuenta) => cuenta.activo).map((cuenta) => cuenta.ultimoError),
		...datos.drive.filter((conexion) => conexion.activo).map((conexion) => conexion.ultimoError)
	].filter((mensaje): mensaje is string => Boolean(mensaje));

	return [
		evaluarCredencialesGoogle(datos.google, erroresActivos),
		evaluarDrive(datos.drive),
		evaluarCorreo(datos.correo),
		evaluarFacturacion(datos.facturacion),
		evaluarZureo(datos.facturacion),
		evaluarGmail(datos.gmail, datos.gmailDisponible),
		evaluarWhatsApp(datos.whatsapp)
	];
}

export function resumirEstadoInicio(items: ItemEstadoInicio[]): ResumenEstadoInicio {
	return {
		total: items.length,
		listos: items.filter((item) => item.estado === 'ok').length,
		pendientes: items.filter((item) => item.estado === 'pendiente').length,
		errores: items.filter((item) => item.estado === 'error').length,
		opcionales: items.filter((item) => item.estado === 'opcional').length
	};
}

export function mensajeAvisoUsuarios(resumen: ResumenEstadoInicio): string | null {
	const requeridos = resumen.errores + resumen.pendientes;
	if (requeridos === 0) return null;
	return requeridos === 1
		? 'Hay 1 punto de configuración que requiere atención de un administrador.'
		: `Hay ${requeridos} puntos de configuración que requieren atención de un administrador.`;
}
