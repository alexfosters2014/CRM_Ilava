import { sql } from 'drizzle-orm';
import {
	bigint,
	boolean,
	check,
	index,
	integer,
	pgTable,
	serial,
	text,
	timestamp,
	uniqueIndex,
	varchar,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';
import { user } from './auth.ts';

/**
 * Documentos almacenados en Google Drive.
 *
 * El CRM es la única puerta: todas las subidas, vistas y descargas pasan por
 * la API del CRM. Los archivos nunca se exponen con links de Drive.
 *
 * La conexión es OAuth: se guardan los tokens cifrados de la cuenta que
 * autorizó, con la misma capa que Gmail y las claves SMTP
 * (`autenticacion/cifrado.ts`).
 */

export const TIPOS_CONEXION_DRIVE = ['OAUTH'] as const;
export type TipoConexionDrive = (typeof TIPOS_CONEXION_DRIVE)[number];

export const MODULOS_DOCUMENTO = [
	'FACTURACION',
	'COBRANZA',
	'ORDENES_COMPRA',
	'REPORTES'
] as const;
export type ModuloDocumento = (typeof MODULOS_DOCUMENTO)[number];

export const ENTIDADES_DOCUMENTO = [
	'FACTURA',
	'COMPROBANTE',
	'ORDEN_COMPRA',
	'SERVICIO'
] as const;
export type EntidadDocumento = (typeof ENTIDADES_DOCUMENTO)[number];

export const ESTADOS_DOCUMENTO = ['ACTIVO', 'ELIMINADO'] as const;
export type EstadoDocumento = (typeof ESTADOS_DOCUMENTO)[number];

/**
 * Origen del documento:
 * - MANUAL: lo subió un usuario desde el CRM.
 * - CAPTURA: lo archivó el job de Zureo al capturar la emisión.
 *
 * La obligatoriedad de adjuntos de una factura cuenta solo los MANUAL, así el
 * PDF de la factura capturada no satisface por sí solo el requisito.
 */
export const ORIGENES_DOCUMENTO = ['MANUAL', 'CAPTURA'] as const;
export type OrigenDocumento = (typeof ORIGENES_DOCUMENTO)[number];

/**
 * Conexión con Google Drive mediante OAuth 2.0.
 *
 * Se guardan el email de la cuenta que autorizó, los tokens cifrados y la
 * carpeta raíz `CRM` creada (o encontrada) en su My Drive. La app nunca
 * persiste el client secret del proyecto: vive en el entorno.
 *
 * `shared_drive_id` queda nullable para una futura conexión a una unidad
 * compartida; el flujo actual usa el My Drive de la cuenta.
 */
export const driveConexiones = pgTable(
	'drive_conexiones',
	{
		id: serial('id').primaryKey(),
		nombre: varchar('nombre', { length: 120 }).notNull(),
		tipo: varchar('tipo', { length: 30 }).notNull().default('OAUTH'),
		email: varchar('email', { length: 320 }),
		refreshTokenCifrado: text('refresh_token_cifrado'),
		accessTokenCifrado: text('access_token_cifrado'),
		accessTokenExpiraEn: timestamp('access_token_expira_en', { withTimezone: true }),
		sharedDriveId: varchar('shared_drive_id', { length: 120 }),
		rootFolderId: varchar('root_folder_id', { length: 120 }).notNull(),
		scope: text('scope')
			.notNull()
			.default('https://www.googleapis.com/auth/drive'),
		activo: boolean('activo').notNull().default(true),
		ultimoError: text('ultimo_error'),
		verificadoEn: timestamp('verificado_en', { withTimezone: true }),
		creadoPor: text('creado_por').references(() => user.id, { onDelete: 'set null' }),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
		actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('drive_conexiones_nombre_uq').on(t.nombre),
		uniqueIndex('drive_conexiones_email_uq').on(t.email),
		index('drive_conexiones_activo_idx').on(t.activo)
	]
);

/**
 * Caché de carpetas creadas en Drive.
 *
 * `clave` es la ruta lógica estable (por ejemplo `facturacion/2026/11`) y
 * `drive_folder_id` el ID real. La app nunca resuelve carpetas por nombre:
 * busca o crea por esta clave, así un cambio de nombre en Drive no rompe nada.
 */
export const driveCarpetas = pgTable(
	'drive_carpetas',
	{
		id: serial('id').primaryKey(),
		conexionId: integer('conexion_id')
			.notNull()
			.references(() => driveConexiones.id, { onDelete: 'cascade' }),
		modulo: varchar('modulo', { length: 40 }).notNull(),
		clave: varchar('clave', { length: 300 }).notNull(),
		ruta: text('ruta').notNull(),
		driveFolderId: varchar('drive_folder_id', { length: 120 }).notNull(),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('drive_carpetas_conexion_clave_uq').on(t.conexionId, t.clave),
		uniqueIndex('drive_carpetas_conexion_folder_uq').on(t.conexionId, t.driveFolderId)
	]
);

/**
 * Un documento PDF ligado a una entidad del CRM.
 *
 * La relación es polimórfica a propósito (`modulo` + `entidadTipo` +
 * `entidadId`) porque los módulos de órdenes de compra y reportes todavía no
 * existen. La existencia de la entidad se valida en el servicio antes de
 * insertar; la tabla no puede tener una FK a varias entidades.
 *
 * `version` + `reemplazaA` permiten corregir un documento sin sobrescribir el
 * archivo anterior. El índice único por entidad + hash evita duplicados
 * activos del mismo contenido.
 */
export const documentos = pgTable(
	'documentos',
	{
		id: serial('id').primaryKey(),
		conexionId: integer('conexion_id')
			.notNull()
			.references(() => driveConexiones.id),
		carpetaId: integer('carpeta_id')
			.notNull()
			.references(() => driveCarpetas.id),
		modulo: varchar('modulo', { length: 40 }).notNull(),
		entidadTipo: varchar('entidad_tipo', { length: 40 }).notNull(),
		entidadId: integer('entidad_id').notNull(),
		periodo: varchar('periodo', { length: 7 }),
		driveFileId: varchar('drive_file_id', { length: 120 }).notNull(),
		nombreOriginal: varchar('nombre_original', { length: 255 }).notNull(),
		nombreDrive: varchar('nombre_drive', { length: 255 }).notNull(),
		mime: varchar('mime', { length: 120 }).notNull().default('application/pdf'),
		bytes: bigint('bytes', { mode: 'number' }).notNull(),
		sha256: varchar('sha256', { length: 64 }).notNull(),
		version: integer('version').notNull().default(1),
		reemplazaA: integer('reemplaza_a').references((): AnyPgColumn => documentos.id, {
			onDelete: 'set null'
		}),
		estado: varchar('estado', { length: 20 }).notNull().default('ACTIVO'),
		/** Se adjunta en el correo de la factura cuando está marcado. */
		enviarPorCorreo: boolean('enviar_por_correo').notNull().default(false),
		origen: varchar('origen', { length: 20 })
			.$type<OrigenDocumento>()
			.notNull()
			.default('MANUAL'),
		creadoPor: text('creado_por').references(() => user.id, { onDelete: 'set null' }),
		creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
		actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
		eliminadoEn: timestamp('eliminado_en', { withTimezone: true }),
		eliminadoPor: text('eliminado_por').references(() => user.id, { onDelete: 'set null' })
	},
	(t) => [
		uniqueIndex('documentos_drive_file_uq').on(t.driveFileId),
		uniqueIndex('documentos_entidad_sha_uq')
			.on(t.modulo, t.entidadTipo, t.entidadId, t.sha256)
			.where(sql`${t.estado} = 'ACTIVO'`),
		index('documentos_entidad_idx').on(t.modulo, t.entidadTipo, t.entidadId, t.estado),
		index('documentos_sha_idx').on(t.sha256),
		index('documentos_carpeta_idx').on(t.carpetaId),
		check(
			'documentos_estado_chk',
			sql`${t.estado} in ('ACTIVO', 'ELIMINADO')`
		),
		check('documentos_origen_chk', sql`${t.origen} in ('MANUAL', 'CAPTURA')`),
		check('documentos_bytes_chk', sql`${t.bytes} > 0`)
	]
);

export type DriveConexion = typeof driveConexiones.$inferSelect;
export type DriveConexionNueva = typeof driveConexiones.$inferInsert;
export type DriveCarpeta = typeof driveCarpetas.$inferSelect;
export type DriveCarpetaNueva = typeof driveCarpetas.$inferInsert;
export type Documento = typeof documentos.$inferSelect;
export type DocumentoNuevo = typeof documentos.$inferInsert;
