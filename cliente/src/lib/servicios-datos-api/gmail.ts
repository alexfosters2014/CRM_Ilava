/**
 * Capa: ServiciosDatosAPI — Gmail API.
 *
 * El backend maneja OAuth y tokens. Acá solo viajan datos de cuenta y envíos;
 * el refresh token nunca sale del servidor.
 */

import type { SeguimientoDetalle } from './seguimientos.ts';

export interface GmailCuentaVista {
	id: number;
	email: string;
	nombre: string | null;
	activo: boolean;
	historyId: string | null;
	ultimaSincronizacion: string | null;
	watchExpiraEn: string | null;
	ultimoError: string | null;
	creadoEn: string;
}

export interface IdentidadGmail {
	id: number;
	email: string;
	nombre: string | null;
	tipo: string;
	activo: boolean;
	verificacion: string;
	verificadoEn: string | null;
	ultimoError: string | null;
	cuentaEnvioId: number;
	cuentaEnvioEmail: string;
	cuentaRecepcionId: number;
	cuentaRecepcionEmail: string;
	predeterminada?: boolean;
	usuariosIds?: string[];
}

export interface UsuarioIdentidadAdmin {
	id: string;
	nombre: string;
	email: string;
}

export interface ResultadoSyncGmail {
	cuenta: string;
	nuevos: number;
	vinculadosSeguimiento: number;
	vinculadosTicket: number;
	pendientes: number;
	error: string | null;
}

async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
	const respuesta = await fetch(url, { cache: 'no-store', ...init });
	const datos = (await respuesta.json().catch(() => ({}))) as Record<string, unknown>;
	if (!respuesta.ok) {
		throw new Error(
			typeof datos.error === 'string' ? datos.error : 'No se pudo completar la operación'
		);
	}
	return datos as T;
}

export async function listarCuentasGmail(): Promise<{
	configurado: boolean;
	tiempoReal: boolean;
	cuentas: GmailCuentaVista[];
}> {
	return await pedir('/api/gmail/cuentas');
}

export function urlConectarGmail(volver?: string): string {
	const parametros = new URLSearchParams();
	if (volver) parametros.set('volver', volver);
	const query = parametros.toString();
	return `/api/gmail/oauth/iniciar${query ? `?${query}` : ''}`;
}

export async function listarMisIdentidades(): Promise<IdentidadGmail[]> {
	const datos = await pedir<{ identidades: IdentidadGmail[] }>('/api/gmail/identidades');
	return datos.identidades;
}

export async function establecerIdentidadPredeterminada(identidadId: number): Promise<void> {
	await pedir('/api/gmail/identidades/predeterminada', {
		method: 'PUT',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ identidadId })
	});
}

export async function listarIdentidadesAdmin(cuentaId?: number): Promise<{
	identidades: IdentidadGmail[];
	usuarios: UsuarioIdentidadAdmin[];
}> {
	const query = cuentaId ? `?cuentaId=${cuentaId}` : '';
	return await pedir(`/api/gmail/admin/identidades${query}`);
}

export async function sincronizarIdentidades(cuentaId: number): Promise<IdentidadGmail[]> {
	const datos = await pedir<{ identidades: IdentidadGmail[] }>(
		'/api/gmail/admin/identidades/sincronizar',
		{
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ cuentaId })
		}
	);
	return datos.identidades;
}

export async function actualizarIdentidadAdmin(
	id: number,
	cambios: { nombre?: string; activo?: boolean; buzonId?: number; usuarioIds?: string[] }
): Promise<IdentidadGmail> {
	const datos = await pedir<{ identidad: IdentidadGmail }>(
		`/api/gmail/admin/identidades/${id}`,
		{
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(cambios)
		}
	);
	return datos.identidad;
}

export async function verificarCuentaGmail(
	id: number
): Promise<{ ok: boolean; email?: string; error?: string }> {
	return await pedir(`/api/gmail/cuentas/${id}/verificar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
}

export async function sincronizarCuentaGmail(id: number): Promise<ResultadoSyncGmail> {
	const datos = await pedir<{ resultado: ResultadoSyncGmail }>(
		`/api/gmail/cuentas/${id}/sincronizar`,
		{ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
	);
	return datos.resultado;
}

export async function sincronizarTodasGmail(): Promise<ResultadoSyncGmail[]> {
	const datos = await pedir<{ resultados: ResultadoSyncGmail[] }>('/api/gmail/sincronizar', {
		method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
	});
	return datos.resultados;
}

export async function desconectarCuentaGmail(id: number): Promise<boolean> {
	const datos = await pedir<{ ok: boolean }>(`/api/gmail/cuentas/${id}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' });
	return datos.ok;
}

export async function enviarCorreoSeguimiento(
	id: number,
	datos: {
		identidadId: number;
		para: string[];
		cc?: string[];
		asunto: string;
		cuerpo: string;
		facturasReferencia?: string[];
	}
): Promise<SeguimientoDetalle> {
	const respuesta = await pedir<{ seguimiento: SeguimientoDetalle }>(
		`/api/seguimientos/${id}/correo`,
		{
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(datos)
		}
	);
	return respuesta.seguimiento;
}
