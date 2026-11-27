import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth.ts';

/**
 * Credenciales OAuth de Google para Gmail y Drive.
 *
 * Es una única fila (id = 1). El Client ID es público, pero el Client secret
 * se guarda cifrado con AES-256-GCM usando `CORREO_CLAVE`, igual que los
 * tokens de Gmail/Drive y las claves SMTP. Nunca se devuelve al navegador.
 *
 * El CRM usa esta configuración si existe; si la fila no existe, cae a las
 * variables GMAIL_CLIENT_ID/SECRET (Drive además acepta GOOGLE_OAUTH_*).
 */
export const googleOauthConfiguracion = pgTable('google_oauth_configuracion', {
	id: integer('id').primaryKey().default(1),
	clientId: text('client_id').notNull(),
	clientSecretCifrado: text('client_secret_cifrado').notNull(),
	actualizadoPor: text('actualizado_por').references(() => user.id, { onDelete: 'set null' }),
	creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
	actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow()
});

export type GoogleOauthConfiguracion = typeof googleOauthConfiguracion.$inferSelect;
