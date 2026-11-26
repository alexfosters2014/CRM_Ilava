import { and, asc, desc, eq, inArray, ne, notInArray, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../base-datos/conexion.ts';
import {
	gmailCuentas,
	gmailIdentidades,
	usuariosIdentidades,
	user
} from '../base-datos/esquemas/index.ts';
import { listarSendAs } from '../servicios/gmail.ts';
import type { UsuarioSesion } from '../permisos/reglas.ts';

export class ErrorIdentidadGmail extends Error {
	constructor(
		readonly codigo: 'NO_ENCONTRADO' | 'SIN_PERMISO' | 'SIN_CUENTA',
		message: string
	) {
		super(message);
		this.name = 'ErrorIdentidadGmail';
	}
}

/**
 * Capa: Repositorios — identidades de envío de Gmail.
 *
 * Un buzón (gmail_cuentas) tiene tokens OAuth. Una identidad es la dirección
 * que aparece en el From; puede ser el email principal del buzón o un alias
 * configurado como "Enviar como" en esa casilla.
 *
 * Los alias los sigue recibiendo una sola casilla (la dueña); varios usuarios
 * del CRM pueden usarlos para enviar. El CRM guarda esa asignación.
 */

export interface GmailIdentidadVista {
	id: number;
	email: string;
	nombre: string | null;
	tipo: string;
	activo: boolean;
	verificacion: string;
	verificadoEn: Date | null;
	ultimoError: string | null;
	cuentaEnvioId: number;
	cuentaEnvioEmail: string;
	cuentaRecepcionId: number;
	cuentaRecepcionEmail: string;
	predeterminada?: boolean;
	usuariosIds?: string[];
}

const envio = alias(gmailCuentas, 'cuenta_envio');
const recepcion = alias(gmailCuentas, 'cuenta_recepcion');

function vista(fila: {
	identidad: typeof gmailIdentidades.$inferSelect;
	envioEmail: string;
	recepcionEmail: string;
}): GmailIdentidadVista {
	return {
		id: fila.identidad.id,
		email: fila.identidad.email,
		nombre: fila.identidad.nombre,
		tipo: fila.identidad.tipo,
		activo: fila.identidad.activo,
		verificacion: fila.identidad.verificacion,
		verificadoEn: fila.identidad.verificadoEn,
		ultimoError: fila.identidad.ultimoError,
		cuentaEnvioId: fila.identidad.cuentaEnvioId,
		cuentaEnvioEmail: fila.envioEmail,
		cuentaRecepcionId: fila.identidad.cuentaRecepcionId,
		cuentaRecepcionEmail: fila.recepcionEmail
	};
}

function estadoVerificacion(valor?: string | null): string {
	if (valor === 'accepted' || valor === 'ACEPTADA') return 'ACEPTADA';
	if (valor === 'pending' || valor === 'PENDIENTE') return 'PENDIENTE';
	return 'DESCONOCIDA';
}

export async function listarMisIdentidades(usuarioId: string): Promise<GmailIdentidadVista[]> {
	const filas = await db
		.select({
			identidad: gmailIdentidades,
			envioEmail: envio.email,
			recepcionEmail: recepcion.email,
			predeterminada: usuariosIdentidades.predeterminada
		})
		.from(usuariosIdentidades)
		.innerJoin(gmailIdentidades, eq(gmailIdentidades.id, usuariosIdentidades.identidadId))
		.innerJoin(envio, eq(envio.id, gmailIdentidades.cuentaEnvioId))
		.innerJoin(recepcion, eq(recepcion.id, gmailIdentidades.cuentaRecepcionId))
		.where(
			and(
				eq(usuariosIdentidades.usuarioId, usuarioId),
				eq(gmailIdentidades.activo, true)
			)
		)
		.orderBy(desc(usuariosIdentidades.predeterminada), asc(gmailIdentidades.email));

	return filas.map((fila) => ({ ...vista(fila), predeterminada: fila.predeterminada }));
}

export async function listarUsuariosActivos(): Promise<
	{ id: string; nombre: string; email: string }[]
> {
	const filas = await db
		.select({ id: user.id, nombre: user.name, email: user.email })
		.from(user)
		.where(and(eq(user.activo, true)))
		.orderBy(asc(user.name), asc(user.email));
	return filas.map((fila) => ({
		id: fila.id,
		nombre: fila.nombre ?? fila.email,
		email: fila.email
	}));
}

export async function listarIdentidadesAdmin(
	cuentaId?: number
): Promise<GmailIdentidadVista[]> {
	const filas = await db
		.select({
			identidad: gmailIdentidades,
			envioEmail: envio.email,
			recepcionEmail: recepcion.email
		})
		.from(gmailIdentidades)
		.innerJoin(envio, eq(envio.id, gmailIdentidades.cuentaEnvioId))
		.innerJoin(recepcion, eq(recepcion.id, gmailIdentidades.cuentaRecepcionId))
		.where(
			cuentaId
				? or(
						eq(gmailIdentidades.cuentaEnvioId, cuentaId),
						eq(gmailIdentidades.cuentaRecepcionId, cuentaId)
					)
				: undefined
		)
		.orderBy(asc(gmailIdentidades.email));

	if (filas.length === 0) return [];

	const asignaciones = await db
		.select({
			identidadId: usuariosIdentidades.identidadId,
			usuarioId: usuariosIdentidades.usuarioId
		})
		.from(usuariosIdentidades)
		.where(inArray(usuariosIdentidades.identidadId, filas.map((fila) => fila.identidad.id)));

	const porIdentidad = new Map<number, string[]>();
	for (const asignacion of asignaciones) {
		const lista = porIdentidad.get(asignacion.identidadId) ?? [];
		lista.push(asignacion.usuarioId);
		porIdentidad.set(asignacion.identidadId, lista);
	}

	return filas.map((fila) => ({
		...vista(fila),
		usuariosIds: porIdentidad.get(fila.identidad.id) ?? []
	}));
}

/**
 * Resuelve la identidad que va a enviar y valida que el usuario pueda usarla.
 * Devuelve también las casillas de envío y recepción ya activas.
 */
export async function obtenerIdentidadParaEnvio(
	usuario: UsuarioSesion,
	identidadId: number
): Promise<{
	identidad: typeof gmailIdentidades.$inferSelect;
	cuentaEnvio: typeof gmailCuentas.$inferSelect;
	cuentaRecepcion: typeof gmailCuentas.$inferSelect;
}> {
	const [fila] = await db
		.select({
			identidad: gmailIdentidades,
			cuentaEnvio: envio,
			cuentaRecepcion: recepcion
		})
		.from(gmailIdentidades)
		.innerJoin(envio, eq(envio.id, gmailIdentidades.cuentaEnvioId))
		.innerJoin(recepcion, eq(recepcion.id, gmailIdentidades.cuentaRecepcionId))
		.where(eq(gmailIdentidades.id, identidadId))
		.limit(1);

	if (!fila) throw new ErrorIdentidadGmail('NO_ENCONTRADO', 'La identidad de envío no existe');
	if (!fila.identidad.activo) {
		throw new ErrorIdentidadGmail('SIN_CUENTA', 'La identidad de envío está desactivada');
	}
	if (!fila.cuentaEnvio.activo) {
		throw new ErrorIdentidadGmail('SIN_CUENTA', 'La casilla de envío está desconectada');
	}
	if (!fila.cuentaRecepcion.activo) {
		throw new ErrorIdentidadGmail('SIN_CUENTA', 'La casilla de recepción está desconectada');
	}

	if (!usuario.admin) {
		const [asignada] = await db
			.select({ identidadId: usuariosIdentidades.identidadId })
			.from(usuariosIdentidades)
			.where(
				and(
					eq(usuariosIdentidades.usuarioId, usuario.id),
					eq(usuariosIdentidades.identidadId, identidadId)
				)
			)
			.limit(1);
		if (!asignada) {
			throw new ErrorIdentidadGmail('SIN_PERMISO', 'No tenés permiso para usar esa identidad de envío');
		}
	}

	return {
		identidad: fila.identidad,
		cuentaEnvio: fila.cuentaEnvio,
		cuentaRecepcion: fila.cuentaRecepcion
	};
}

/**
 * Sincroniza los send-as de una casilla. Crea o actualiza las identidades y
 * asigna el email principal al dueño de la casilla si todavía no lo tiene.
 *
 * No crea ni modifica la configuración de Gmail: el alias debe estar dado de
 * alta como "Enviar como" en la casilla dueña.
 */
export async function sincronizarIdentidadesCuenta(
	cuentaId: number,
	token: string
): Promise<GmailIdentidadVista[]> {
	const [cuenta] = await db
		.select()
		.from(gmailCuentas)
		.where(eq(gmailCuentas.id, cuentaId))
		.limit(1);
	if (!cuenta) throw new ErrorIdentidadGmail('NO_ENCONTRADO', 'La casilla de Gmail no existe');
	if (!cuenta.activo) {
		throw new ErrorIdentidadGmail('SIN_CUENTA', 'La casilla de Gmail está desconectada');
	}

	const sendAs = await listarSendAs(token);

	for (const item of sendAs) {
		if (!item.sendAsEmail) continue;
		const email = item.sendAsEmail.trim().toLowerCase();
		const verificacion = item.isPrimary
			? 'ACEPTADA'
			: estadoVerificacion(item.verificationStatus);
		const [existente] = await db
			.select()
			.from(gmailIdentidades)
			.where(eq(gmailIdentidades.email, email))
			.limit(1);

		let identidadId: number;
		if (existente) {
			await db
				.update(gmailIdentidades)
				.set({
					nombre: item.displayName?.trim() || existente.nombre,
					verificacion,
					verificadoEn: verificacion === 'ACEPTADA' ? new Date() : existente.verificadoEn,
					ultimoError: null,
					actualizadoEn: new Date()
				})
				.where(eq(gmailIdentidades.id, existente.id));
			identidadId = existente.id;
		} else {
			const [creada] = await db
				.insert(gmailIdentidades)
				.values({
					cuentaEnvioId: cuenta.id,
					cuentaRecepcionId: cuenta.id,
					email,
					nombre: item.displayName?.trim() || null,
					tipo: item.isPrimary ? 'PERSONAL' : 'ALIAS',
					activo: true,
					verificacion,
					verificadoEn: verificacion === 'ACEPTADA' ? new Date() : null
				})
				.returning({ id: gmailIdentidades.id });
			identidadId = creada.id;
		}

		if (item.isPrimary && cuenta.propietarioUsuarioId) {
			await asignarIdentidadAUsuario(identidadId, cuenta.propietarioUsuarioId, true);
		}
	}

	return listarIdentidadesAdmin(cuenta.id);
}

/** Reemplaza la lista de usuarios autorizados de una identidad. */
export async function asignarUsuariosIdentidad(
	identidadId: number,
	usuarioIds: string[]
): Promise<void> {
	const ids = [...new Set(usuarioIds.map((id) => id.trim()).filter(Boolean))];
	const validos =
		ids.length === 0
			? []
			: (
					await db
						.select({ id: user.id })
						.from(user)
						.where(and(inArray(user.id, ids), eq(user.activo, true)))
				).map((fila) => fila.id);

	if (validos.length === 0) {
		await db
			.delete(usuariosIdentidades)
			.where(eq(usuariosIdentidades.identidadId, identidadId));
		return;
	}

	await db
		.delete(usuariosIdentidades)
		.where(
			and(
				eq(usuariosIdentidades.identidadId, identidadId),
				notInArray(usuariosIdentidades.usuarioId, validos)
			)
		);

	const existentes = await db
		.select({ usuarioId: usuariosIdentidades.usuarioId })
		.from(usuariosIdentidades)
		.where(
			and(
				eq(usuariosIdentidades.identidadId, identidadId),
				inArray(usuariosIdentidades.usuarioId, validos)
			)
		);
	const yaAsignados = new Set(existentes.map((fila) => fila.usuarioId));
	const faltantes = validos.filter((id) => !yaAsignados.has(id));
	if (faltantes.length > 0) {
		await db.insert(usuariosIdentidades).values(
			faltantes.map((usuarioId) => ({
				usuarioId,
				identidadId,
				predeterminada: false
			}))
		);
	}
}

async function asignarIdentidadAUsuario(
	identidadId: number,
	usuarioId: string,
	predeterminadaSiNoTiene: boolean
): Promise<void> {
	const [existente] = await db
		.select({ usuarioId: usuariosIdentidades.usuarioId })
		.from(usuariosIdentidades)
		.where(
			and(
				eq(usuariosIdentidades.usuarioId, usuarioId),
				eq(usuariosIdentidades.identidadId, identidadId)
			)
		)
		.limit(1);

	if (!existente) {
		const [tieneDefault] = await db
			.select({ usuarioId: usuariosIdentidades.usuarioId })
			.from(usuariosIdentidades)
			.where(
				and(
					eq(usuariosIdentidades.usuarioId, usuarioId),
					eq(usuariosIdentidades.predeterminada, true)
				)
			)
			.limit(1);
		await db
			.insert(usuariosIdentidades)
			.values({
				usuarioId,
				identidadId,
				predeterminada: predeterminadaSiNoTiene && !tieneDefault
			})
			.onConflictDoNothing();
	}
}

export async function establecerIdentidadPredeterminada(
	usuarioId: string,
	identidadId: number
): Promise<void> {
	const [asignada] = await db
		.select({ identidadId: usuariosIdentidades.identidadId })
		.from(usuariosIdentidades)
		.where(
			and(
				eq(usuariosIdentidades.usuarioId, usuarioId),
				eq(usuariosIdentidades.identidadId, identidadId)
			)
		)
		.limit(1);
	if (!asignada) {
		throw new ErrorIdentidadGmail('SIN_PERMISO', 'No tenés asignada esa identidad de envío');
	}

	await db.transaction(async (tx) => {
		await tx
			.update(usuariosIdentidades)
			.set({ predeterminada: false })
			.where(
				and(
					eq(usuariosIdentidades.usuarioId, usuarioId),
					eq(usuariosIdentidades.predeterminada, true),
					ne(usuariosIdentidades.identidadId, identidadId)
				)
			);
		await tx
			.update(usuariosIdentidades)
			.set({ predeterminada: true })
			.where(
				and(
					eq(usuariosIdentidades.usuarioId, usuarioId),
					eq(usuariosIdentidades.identidadId, identidadId)
				)
			);
	});
}

export async function actualizarIdentidad(
	id: number,
	cambios: { nombre?: string; activo?: boolean; buzonId?: number }
): Promise<GmailIdentidadVista | undefined> {
	const [actual] = await db
		.select()
		.from(gmailIdentidades)
		.where(eq(gmailIdentidades.id, id))
		.limit(1);
	if (!actual) return undefined;

	const valores: Partial<typeof gmailIdentidades.$inferInsert> = {
		actualizadoEn: new Date()
	};
	if (cambios.nombre !== undefined) valores.nombre = cambios.nombre;
	if (cambios.activo !== undefined) valores.activo = cambios.activo;
	if (cambios.buzonId !== undefined) {
		if (actual.tipo === 'PERSONAL') {
			throw new ErrorIdentidadGmail(
				'SIN_PERMISO',
				'La identidad principal no puede cambiar de buzón'
			);
		}
		const [buzon] = await db
			.select({ id: gmailCuentas.id })
			.from(gmailCuentas)
			.where(and(eq(gmailCuentas.id, cambios.buzonId), eq(gmailCuentas.activo, true)))
			.limit(1);
		if (!buzon) {
			throw new ErrorIdentidadGmail('NO_ENCONTRADO', 'El buzón elegido no existe o está inactivo');
		}
		valores.cuentaEnvioId = buzon.id;
		valores.cuentaRecepcionId = buzon.id;
		valores.verificacion = 'DESCONOCIDA';
		valores.verificadoEn = null;
		valores.ultimoError = null;
	}

	const [fila] = await db
		.update(gmailIdentidades)
		.set(valores)
		.where(eq(gmailIdentidades.id, id))
		.returning();
	if (!fila) return undefined;
	const [conEmails] = await listarIdentidadesAdmin(fila.cuentaEnvioId).then((filas) =>
		filas.filter((item) => item.id === fila.id)
	);
	return conEmails;
}
