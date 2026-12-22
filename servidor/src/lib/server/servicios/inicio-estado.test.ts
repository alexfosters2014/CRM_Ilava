import { describe, expect, it } from 'vitest';
import {
	esErrorClienteOAuth,
	evaluarCorreo,
	evaluarCredencialesGoogle,
	evaluarDrive,
	evaluarEstadoInicio,
	evaluarFacturacion,
	evaluarGmail,
	evaluarWhatsApp,
	evaluarZureo,
	mensajeAvisoUsuarios,
	resumirEstadoInicio,
	type DatosEstadoInicio
} from './inicio-estado-reglas.ts';
import type { CuentaCorreoListado } from '../repositorios/correo.ts';
import type { DriveConexionVista } from '../repositorios/drive.ts';
import type { GmailCuentaVista } from '../repositorios/gmail.ts';
import type { ConfiguracionFacturacion } from '../repositorios/configuracion.ts';
import type { EstadoConfiguracionGoogle } from '../repositorios/google-oauth.ts';
import type { VistaSesionWhatsApp } from '../whatsapp/gestor.ts';

function google(extra: Partial<EstadoConfiguracionGoogle> = {}): EstadoConfiguracionGoogle {
	return {
		configurado: true,
		origen: 'db',
		clientId: '573000000000-abc.apps.googleusercontent.com',
		secretoConfigurado: true,
		actualizadoEn: '2026-12-16T11:57:47.000Z',
		actualizadoPor: 'admin-1',
		...extra
	};
}

function drive(extra: Partial<DriveConexionVista> = {}): DriveConexionVista {
	return {
		id: 1,
		nombre: 'CRM Documentos',
		email: 'afranca@vector.com.uy',
		sharedDriveId: null,
		rootFolderId: 'root-1',
		activo: true,
		verificadoEn: new Date('2026-12-16T12:46:51.000Z'),
		ultimoError: null,
		creadoEn: new Date('2026-12-16T12:46:51.000Z'),
		actualizadoEn: new Date('2026-12-16T12:46:51.000Z'),
		...extra
	};
}

function correo(extra: Partial<CuentaCorreoListado> = {}): CuentaCorreoListado {
	return {
		id: 1,
		nombre: 'Ventas',
		email: 'ventas@vector.com.uy',
		host: 'smtp.vector.com.uy',
		puerto: 587,
		seguro: false,
		usuario: 'ventas@vector.com.uy',
		activo: true,
		predeterminada: true,
		tieneClave: true,
		credencialEstado: 'OK',
		credencialError: null,
		credencialVerificadaEn: '2026-12-16T12:46:51.000Z',
		alias: [],
		...extra
	};
}

function facturacion(
	extra: Partial<ConfiguracionFacturacion> = {}
): ConfiguracionFacturacion {
	return {
		serie: 'A',
		periodo: '2026-12',
		fechaGeneral: '2026-12-21',
		zureoUrl: 'https://go.zureo.com',
		zureoRut: '216201790016',
		zureoUsuario: 'usuario@empresa.com',
		zureoPasswordConfigurada: true,
		correoCuentaId: 1,
		correoAliasId: null,
		asuntoEnvio: null,
		mensajeEnvio: null,
		...extra
	};
}

function gmailCuenta(extra: Partial<GmailCuentaVista> = {}): GmailCuentaVista {
	return {
		id: 1,
		email: 'afranca@vector.com.uy',
		nombre: 'Afranca',
		activo: true,
		historyId: '123',
		ultimaSincronizacion: '2026-12-21T23:43:51.000Z',
		watchExpiraEn: null,
		ultimoError: null,
		creadoEn: '2026-12-16T12:46:51.000Z',
		...extra
	};
}

function whatsapp(extra: Partial<VistaSesionWhatsApp> = {}): VistaSesionWhatsApp {
	return {
		estado: 'CONECTADO',
		numeroTelefono: '59899123456',
		qrDataUrl: null,
		ultimoError: null,
		conectadoEn: '2026-12-16T12:46:51.000Z',
		conectado: true,
		...extra
	};
}

function datos(extra: Partial<DatosEstadoInicio> = {}): DatosEstadoInicio {
	return {
		google: google(),
		drive: [drive()],
		correo: [correo()],
		facturacion: facturacion(),
		gmail: [gmailCuenta()],
		gmailDisponible: true,
		whatsapp: whatsapp(),
		...extra
	};
}

describe('esErrorClienteOAuth', () => {
	it('detecta cliente OAuth eliminado o inválido', () => {
		expect(esErrorClienteOAuth('The OAuth client was deleted.')).toBe(true);
		expect(esErrorClienteOAuth('{"error":"invalid_client"}')).toBe(true);
		expect(esErrorClienteOAuth('deleted_client')).toBe(true);
	});

	it('no confunde un permiso revocado con un cliente inválido', () => {
		expect(esErrorClienteOAuth('invalid_grant: Token has been expired or revoked.')).toBe(false);
		expect(esErrorClienteOAuth(null)).toBe(false);
	});
});

describe('evaluarCredencialesGoogle', () => {
	it('marca error si Google dice que el cliente OAuth fue eliminado', () => {
		const item = evaluarCredencialesGoogle(google(), ['The OAuth client was deleted.']);
		expect(item.estado).toBe('error');
		expect(item.motivo).toContain('cliente OAuth');
		expect(item.accion).toMatchObject({ href: '/configuracion?seccion=google' });
	});

	it('marca pendiente si no hay credenciales configuradas', () => {
		const item = evaluarCredencialesGoogle(
			google({ configurado: false, origen: 'ninguno', clientId: null }),
			[]
		);
		expect(item.estado).toBe('pendiente');
	});

	it('queda ok con credenciales configuradas sin errores de cliente', () => {
		const item = evaluarCredencialesGoogle(google(), [
			'invalid_grant: Token has been expired or revoked.'
		]);
		expect(item.estado).toBe('ok');
	});
});

describe('evaluarDrive', () => {
	it('pendiente si no hay conexión activa', () => {
		expect(evaluarDrive([]).estado).toBe('pendiente');
		expect(evaluarDrive([drive({ activo: false })]).estado).toBe('pendiente');
	});

	it('error con detalle si la conexión activa tiene ultimoError', () => {
		const item = evaluarDrive([
			drive({ ultimoError: 'La autorización de Google Drive ya no es válida.' })
		]);
		expect(item.estado).toBe('error');
		expect(item.detalle).toContain('Google Drive');
	});

	it('ok si la conexión activa no tiene error', () => {
		const item = evaluarDrive([drive()]);
		expect(item.estado).toBe('ok');
		expect(item.motivo).toContain('afranca@vector.com.uy');
	});
});

describe('evaluarCorreo', () => {
	it('pendiente sin cuentas activas', () => {
		expect(evaluarCorreo([]).estado).toBe('pendiente');
		expect(evaluarCorreo([correo({ activo: false })]).estado).toBe('pendiente');
	});

	it('error si la credencial fue rechazada', () => {
		const item = evaluarCorreo([
			correo({ credencialEstado: 'RECHAZADA', credencialError: '535 Authentication failed' })
		]);
		expect(item.estado).toBe('error');
		expect(item.detalle).toContain('Authentication failed');
	});

	it('pendiente si falta predeterminada o verificación', () => {
		expect(evaluarCorreo([correo({ predeterminada: false })]).estado).toBe('pendiente');
		expect(evaluarCorreo([correo({ credencialEstado: 'SIN_VERIFICAR' })]).estado).toBe('pendiente');
	});

	it('ok con cuenta predeterminada verificada', () => {
		expect(evaluarCorreo([correo()]).estado).toBe('ok');
	});
});

describe('evaluarFacturacion y evaluarZureo', () => {
	it('facturación pendiente si falta período o fecha general', () => {
		expect(evaluarFacturacion(facturacion({ periodo: null })).estado).toBe('pendiente');
		expect(evaluarFacturacion(facturacion({ fechaGeneral: null })).motivo).toContain(
			'fecha general'
		);
		expect(evaluarFacturacion(facturacion()).estado).toBe('ok');
	});

	it('zureo pendiente si faltan accesos y ok si están completos', () => {
		const sinPassword = evaluarZureo(facturacion({ zureoPasswordConfigurada: false }));
		expect(sinPassword.estado).toBe('pendiente');
		expect(sinPassword.motivo).toContain('contraseña');
		expect(evaluarZureo(facturacion()).estado).toBe('ok');
	});
});

describe('evaluarGmail', () => {
	it('opcional si no hay cuentas o Gmail no está configurado', () => {
		expect(evaluarGmail([], true).estado).toBe('opcional');
		expect(evaluarGmail([gmailCuenta()], false).estado).toBe('opcional');
	});

	it('error con acción de credenciales si el cliente OAuth fue eliminado', () => {
		const item = evaluarGmail(
			[gmailCuenta({ ultimoError: 'The OAuth client was deleted.' })],
			true
		);
		expect(item.estado).toBe('error');
		expect(item.accion?.etiqueta).toBe('Revisar credenciales');
	});

	it('error con acción de reconectar si el permiso fue revocado', () => {
		const item = evaluarGmail(
			[gmailCuenta({ ultimoError: 'invalid_grant: Token has been expired or revoked.' })],
			true
		);
		expect(item.estado).toBe('error');
		expect(item.accion?.etiqueta).toBe('Reconectar Gmail');
	});

	it('ok con cuentas activas sin error', () => {
		expect(evaluarGmail([gmailCuenta()], true).estado).toBe('ok');
	});
});

describe('evaluarWhatsApp', () => {
	it('conectado queda ok', () => {
		expect(evaluarWhatsApp(whatsapp()).estado).toBe('ok');
	});

	it('cerrado requiere reconexión', () => {
		const item = evaluarWhatsApp(
			whatsapp({ estado: 'CERRADO', ultimoError: 'La sesión quedó inválida.', conectado: false })
		);
		expect(item.estado).toBe('error');
	});

	it('desconectado sin error es opcional y con error requiere acción', () => {
		expect(
			evaluarWhatsApp(
				whatsapp({ estado: 'DESCONECTADO', ultimoError: null, conectado: false })
			).estado
		).toBe('opcional');
		expect(
			evaluarWhatsApp(
				whatsapp({
					estado: 'DESCONECTADO',
					ultimoError: 'Se agotaron los reintentos automáticos.',
					conectado: false
				})
			).estado
		).toBe('error');
	});
});

describe('resumen y aviso para no administradores', () => {
	it('resume los estados de todos los puntos', () => {
		const items = evaluarEstadoInicio(
			datos({
				drive: [],
				whatsapp: whatsapp({ estado: 'DESCONECTADO', conectado: false, ultimoError: null })
			})
		);
		expect(items).toHaveLength(7);
		const resumen = resumirEstadoInicio(items);
		expect(resumen.total).toBe(7);
		expect(resumen.pendientes).toBe(1);
		expect(resumen.errores).toBe(0);
		expect(resumen.opcionales).toBe(1);
		expect(mensajeAvisoUsuarios(resumen)).toBe(
			'Hay 1 punto de configuración que requiere atención de un administrador.'
		);
	});

	it('no genera aviso si todo está listo', () => {
		const items = evaluarEstadoInicio(datos());
		const resumen = resumirEstadoInicio(items);
		expect(resumen.errores + resumen.pendientes).toBe(0);
		expect(mensajeAvisoUsuarios(resumen)).toBeNull();
	});

	it('cuenta errores y pendientes en el aviso', () => {
		const items = evaluarEstadoInicio(
			datos({
				google: google(),
				gmail: [gmailCuenta({ ultimoError: 'The OAuth client was deleted.' })],
				drive: [],
				correo: [],
				facturacion: facturacion({ periodo: null, fechaGeneral: null }),
				whatsapp: whatsapp({ estado: 'DESCONECTADO', conectado: false })
			})
		);
		const resumen = resumirEstadoInicio(items);
		expect(resumen.errores).toBe(2); // google (por gmail) + gmail
		expect(resumen.pendientes).toBe(3); // drive + correo + facturación (zureo ok)
		expect(mensajeAvisoUsuarios(resumen)).toBe(
			'Hay 5 puntos de configuración que requieren atención de un administrador.'
		);
	});
});
