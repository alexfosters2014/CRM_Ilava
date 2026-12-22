import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../repositorios/correo.ts', () => ({
	listarCuentasCorreo: vi.fn(),
	verificarCuentaCorreo: vi.fn()
}));
vi.mock('../repositorios/drive.ts', () => ({
	listarConexionesDrive: vi.fn()
}));
vi.mock('../repositorios/gmail.ts', () => ({
	gmailDisponible: vi.fn(),
	listarCuentasGmail: vi.fn(),
	verificarCuentaGmail: vi.fn()
}));
vi.mock('./drive.ts', () => ({
	verificarConexionDrive: vi.fn()
}));
vi.mock('./inicio-estado.ts', () => ({
	obtenerEstadoInicio: vi.fn()
}));

import { listarCuentasCorreo, verificarCuentaCorreo } from '../repositorios/correo.ts';
import { listarConexionesDrive } from '../repositorios/drive.ts';
import {
	gmailDisponible,
	listarCuentasGmail,
	verificarCuentaGmail
} from '../repositorios/gmail.ts';
import { verificarConexionDrive } from './drive.ts';
import {
	obtenerEstadoInicio,
	type EstadoInicio,
	type EstadoInicioAdmin,
	type EstadoInicioUsuario
} from './inicio-estado.ts';
import { conLimite, verificarIntegracionesYEstado } from './inicio-verificacion.ts';

const ESTADO_ADMIN: EstadoInicioAdmin = {
	esAdmin: true,
	actualizadoEn: '2026-12-22T00:00:00.000Z',
	items: [],
	resumen: { total: 0, listos: 0, pendientes: 0, errores: 0, opcionales: 0 }
};

const ESTADO_USUARIO: EstadoInicioUsuario = {
	esAdmin: false,
	actualizadoEn: '2026-12-22T00:00:00.000Z',
	aviso: {
		requeridos: 2,
		errores: 2,
		pendientes: 0,
		mensaje: 'Hay 2 puntos de configuración que requieren atención de un administrador.'
	}
};

function configurarEscenario() {
	vi.mocked(listarConexionesDrive).mockResolvedValue([
		{ id: 1, activo: true } as never,
		{ id: 2, activo: false } as never
	]);
	vi.mocked(verificarConexionDrive).mockResolvedValue({ unidad: 'Mi unidad', carpetaRaiz: 'CRM' });
	vi.mocked(gmailDisponible).mockReturnValue(true);
	vi.mocked(listarCuentasGmail).mockResolvedValue([
		{ id: 10, email: 'a@vector.com.uy', activo: true } as never,
		{ id: 11, email: 'b@vector.com.uy', activo: false } as never
	]);
	vi.mocked(verificarCuentaGmail).mockResolvedValue({ ok: true, email: 'a@vector.com.uy' });
	vi.mocked(listarCuentasCorreo).mockResolvedValue([
		{ id: 20, email: 'smtp@vector.com.uy', activo: true } as never,
		{ id: 21, email: 'viejo@vector.com.uy', activo: false } as never
	]);
	vi.mocked(verificarCuentaCorreo).mockResolvedValue({ ok: true });
	vi.mocked(obtenerEstadoInicio).mockImplementation(async (esAdmin) => {
		return esAdmin ? ESTADO_ADMIN : ESTADO_USUARIO;
	});
}

describe('verificarIntegracionesYEstado', () => {
	beforeEach(() => {
		vi.resetAllMocks();
		vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		vi.spyOn(console, 'log').mockImplementation(() => undefined);
		configurarEscenario();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('verifica solo conexiones y cuentas activas y devuelve el detalle del ADMIN', async () => {
		const estado = await verificarIntegracionesYEstado(true);

		expect(estado).toEqual(ESTADO_ADMIN);
		expect(verificarConexionDrive).toHaveBeenCalledTimes(1);
		expect(verificarConexionDrive).toHaveBeenCalledWith(1);
		expect(verificarCuentaGmail).toHaveBeenCalledTimes(1);
		expect(verificarCuentaGmail).toHaveBeenCalledWith(10);
		expect(verificarCuentaCorreo).toHaveBeenCalledTimes(1);
		expect(verificarCuentaCorreo).toHaveBeenCalledWith(20);
		expect(obtenerEstadoInicio).toHaveBeenCalledWith(true);
	});

	it('para un usuario común ejecuta la verificación y devuelve solo el aviso escueto', async () => {
		const estado = await verificarIntegracionesYEstado(false);

		expect(estado).toEqual(ESTADO_USUARIO);
		expect(estado.esAdmin).toBe(false);
		expect(verificarConexionDrive).toHaveBeenCalledTimes(1);
		expect(verificarCuentaGmail).toHaveBeenCalledTimes(1);
		expect(verificarCuentaCorreo).toHaveBeenCalledTimes(1);
		expect(obtenerEstadoInicio).toHaveBeenCalledWith(false);
	});

	it('omite las integraciones sin cuentas activas o sin configurar', async () => {
		vi.mocked(listarConexionesDrive).mockResolvedValue([]);
		vi.mocked(listarCuentasGmail).mockResolvedValue([]);
		vi.mocked(listarCuentasCorreo).mockResolvedValue([]);

		const estado = await verificarIntegracionesYEstado(true);

		expect(estado).toEqual(ESTADO_ADMIN);
		expect(verificarConexionDrive).not.toHaveBeenCalled();
		expect(verificarCuentaGmail).not.toHaveBeenCalled();
		expect(verificarCuentaCorreo).not.toHaveBeenCalled();
		expect(obtenerEstadoInicio).toHaveBeenCalledWith(true);
	});

	it('omite Gmail si la API no está configurada', async () => {
		vi.mocked(gmailDisponible).mockReturnValue(false);

		await verificarIntegracionesYEstado(true);

		expect(verificarCuentaGmail).not.toHaveBeenCalled();
	});

	it('sigue adelante si una verificación falla o devuelve error', async () => {
		vi.mocked(verificarConexionDrive).mockRejectedValue(
			new Error('The OAuth client was deleted.')
		);
		vi.mocked(verificarCuentaGmail).mockResolvedValue({
			ok: false,
			error: 'invalid_grant'
		});
		vi.mocked(verificarCuentaCorreo).mockRejectedValue(new Error('sin conexión SMTP'));

		const estado = await verificarIntegracionesYEstado(true);

		expect(estado).toEqual(ESTADO_ADMIN);
		expect(verificarConexionDrive).toHaveBeenCalledTimes(1);
		expect(verificarCuentaGmail).toHaveBeenCalledTimes(1);
		expect(verificarCuentaCorreo).toHaveBeenCalledTimes(1);
	});

	it('comparte una única verificación externa si se pide dos veces a la vez', async () => {
		let resolver: () => void = () => {};
		const pendiente = new Promise<{ unidad: string; carpetaRaiz: string }>((resolve) => {
			resolver = () => resolve({ unidad: 'Mi unidad', carpetaRaiz: 'CRM' });
		});
		vi.mocked(verificarConexionDrive).mockReturnValue(pendiente);

		const primera = verificarIntegracionesYEstado(true);
		const segunda = verificarIntegracionesYEstado(false);
		resolver();
		const [estadoAdmin, estadoUsuario] = await Promise.all([primera, segunda]);

		expect(estadoAdmin).toEqual(ESTADO_ADMIN);
		expect(estadoUsuario).toEqual(ESTADO_USUARIO);
		expect(verificarConexionDrive).toHaveBeenCalledTimes(1);
		expect(obtenerEstadoInicio).toHaveBeenCalledWith(true);
		expect(obtenerEstadoInicio).toHaveBeenCalledWith(false);
	});

	it('cada solicitante recibe la forma de estado que le corresponde', async () => {
		const estado = await verificarIntegracionesYEstado(false);
		expect(estado.esAdmin).toBe(false);

		const estados: EstadoInicio[] = [estado, await verificarIntegracionesYEstado(true)];
		expect(estados[0].esAdmin).toBe(false);
		expect(estados[1].esAdmin).toBe(true);
	});
});

describe('conLimite', () => {
	it('devuelve el resultado si la promesa termina a tiempo', async () => {
		await expect(conLimite(Promise.resolve('ok'), 1000, 'prueba')).resolves.toBe('ok');
	});

	it('rechaza si la promesa tarda más que el límite', async () => {
		await expect(
			conLimite(new Promise(() => {}), 10, 'Google Drive')
		).rejects.toThrow('Tiempo de espera agotado al verificar Google Drive');
	});
});
