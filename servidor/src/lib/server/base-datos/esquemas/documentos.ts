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
 * El CRM es la única puerta: el service account es el único miembro operativo
 * de la unidad compartida y todas las subidas, vistas y descargas pasan por la
 * API del CRM. Los archivos nunca se exponen con links de Drive.
 *
 * La clave privada del service account se guarda cifrada con la misma capa que
 * los tokens de Gmail y las claves SMTP (`autenticacion/cifrado.ts`).
 */

export const TIPOS_CONEXION_DRIVE = ['SERVICE_ACCOUNT'] as const;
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
 * Conexión con una unidad compartida de Google Workspace.
 *
 * Se guardan solo los campos necesarios para firmar el JWT: el email del
 * service account, su key id y la clave privada cifrada. El JSON completo
 * nunca se persiste ni se devuelve por la API.
 */
export const driveConexiones = pgTable(
	'drive_conexiones',
	{
		id: serial('id').primaryKey(),
		nombre: varchar('nombre', { length: 120 }).notNull(),
		tipo: varchar('tipo', { length: 30 }).notNull().default('SERVICE_ACCOUNT'),
		clientEmail: varchar('client_email', { length: 320 }).notNull(),
		privateKeyId: varchar('private_key_id', { length: 120 }),
		privateKeyCifrada: text('private_key_cifrada').notNull(),
		projectId: varchar('project_id', { length: 120 }),
		sharedDriveId: varchar('shared_drive_id', { length: 120 }).notNull(),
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
		check('documentos_bytes_chk', sql`${t.bytes} > 0`)
	]
);

export type DriveConexion = typeof driveConexiones.$inferSelect;
export type DriveConexionNueva = typeof driveConexiones.$inferInsert;
export type DriveCarpeta = typeof driveCarpetas.$inferSelect;
export type DriveCarpetaNueva = typeof driveCarpetas.$inferInsert;
export type Documento = typeof documentos.$inferSelect;
export type DocumentoNuevo = typeof documentos.$inferInsert;
