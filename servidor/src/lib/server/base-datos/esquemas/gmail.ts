import { sql } from 'drizzle-orm';
import {
	boolean,
	index,
	integer,
	pgTable,
	primaryKey,
	serial,
	text,
	timestamp,
	uniqueIndex
} from 'drizzle-orm/pg-core';
import { user } from './auth.ts';
import { areas } from './areas.ts';

/**
 * Cuentas de Gmail Workspace conectadas por OAuth 2.0.
 *
 * Se separan de `cuentas_correo` (SMTP) a propósito:
 * - SMTP con app password sigue siendo el canal de los envíos masivos de
 *   cobranza.
 * - Gmail API se usa para seguimientos y tickets, donde hace falta `threadId`,
 *   `historyId` y lectura de respuestas.
 *
 * Los tokens NUNCA se guardan en claro: `refreshTokenCifrado` y
 * `accessTokenCifrado` usan AES-256-GCM con `CORREO_CLAVE`.
 *
 * `areaId` acota quién puede usar la casilla: ADMIN y el área TODOS ven todas;
 * el resto solo las de su área. Los correos de esa casilla no se muestran a
 * otras áreas.
 */
export const gmailCuentas = pgTable(
	'gmail_cuentas',
	{
		id: serial('id').primaryKey(),
		email: text('email').notNull(),
		nombre: text('nombre'),
		areaId: integer('area_id').references(() => areas.id, { onDelete: 'set null' }),
		/** Usuario del CRM dueño de la casilla; null para buzones compartidos. */
		propietarioUsuarioId: text('propietario_usuario_id').references(() => user.id, {
			onDelete: 'set null'
		}),
		refreshTokenCifrado: text('refresh_token_cifrado').notNull(),
		accessTokenCifrado: text('access_token_cifrado'),
		accessTokenExpiraEn: timestamp('access_token_expira_en', { withTimezone: true }),
		scope: text('scope'),
		historyId: text('history_id'),
		watchExpiraEn: timestamp('watch_expira_en', { withTimezone: true }),
		ultimaSincronizacion: timestamp('ultima_sincronizacion', { withTimezone: true }),
		ultimoError: text('ultimo_error'),
		activo: boolean('activo').notNull().default(true),
		creadoPor: text('creado_por').references(() => user.id, { onDelete: 'set null' }),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
		actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('gmail_cuentas_email_uq').on(t.email),
		index('gmail_cuentas_activo_idx').on(t.activo),
		index('gmail_cuentas_area_idx').on(t.areaId)
	]
);

/**
 * Identidad de envío: una dirección From concreta.
 *
 * El alias pertenece a una sola casilla (la que recibe sus respuestas), pero
 * varios usuarios del CRM pueden usarlo para enviar. `cuentaEnvioId` es el
 * buzón cuyo token firma el envío; `cuentaRecepcionId` es donde caen las
 * respuestas (normalmente el mismo).
 */
export const gmailIdentidades = pgTable(
	'gmail_identidades',
	{
		id: serial('id').primaryKey(),
		cuentaEnvioId: integer('cuenta_envio_id')
			.notNull()
			.references(() => gmailCuentas.id, { onDelete: 'cascade' }),
		cuentaRecepcionId: integer('cuenta_recepcion_id')
			.notNull()
			.references(() => gmailCuentas.id, { onDelete: 'cascade' }),
		email: text('email').notNull(),
		nombre: text('nombre'),
		/** PERSONAL | ALIAS */
		tipo: text('tipo').notNull().default('ALIAS'),
		activo: boolean('activo').notNull().default(true),
		/** ACEPTADA | PENDIENTE | DESCONOCIDA (estado de send-as en Gmail). */
		verificacion: text('verificacion').notNull().default('DESCONOCIDA'),
		verificadoEn: timestamp('verificado_en', { withTimezone: true }),
		ultimoError: text('ultimo_error'),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
		actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('gmail_identidades_email_uq').on(t.email),
		index('gmail_identidades_envio_idx').on(t.cuentaEnvioId),
		index('gmail_identidades_recepcion_idx').on(t.cuentaRecepcionId),
		index('gmail_identidades_activo_idx').on(t.activo)
	]
);

/** Qué identidades puede usar cada usuario y cuál es su predeterminada. */
export const usuariosIdentidades = pgTable(
	'usuarios_identidades',
	{
		usuarioId: text('usuario_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		identidadId: integer('identidad_id')
			.notNull()
			.references(() => gmailIdentidades.id, { onDelete: 'cascade' }),
		predeterminada: boolean('predeterminada').notNull().default(false),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.usuarioId, t.identidadId] }),
		uniqueIndex('usuarios_identidades_predeterminada_uq')
			.on(t.usuarioId)
			.where(sql`${t.predeterminada} = true`),
		index('usuarios_identidades_identidad_idx').on(t.identidadId)
	]
);

export type GmailCuenta = typeof gmailCuentas.$inferSelect;
export type GmailCuentaNueva = typeof gmailCuentas.$inferInsert;
export type GmailIdentidad = typeof gmailIdentidades.$inferSelect;
export type GmailIdentidadNueva = typeof gmailIdentidades.$inferInsert;
export type UsuarioIdentidad = typeof usuariosIdentidades.$inferSelect;
export type UsuarioIdentidadNueva = typeof usuariosIdentidades.$inferInsert;
