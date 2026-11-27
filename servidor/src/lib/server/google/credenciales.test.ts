import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({
	GMAIL_CLIENT_ID: 'gmail-id.apps.googleusercontent.com',
	GMAIL_CLIENT_SECRET: 'gmail-secret',
	GOOGLE_OAUTH_CLIENT_ID: undefined,
	GOOGLE_OAUTH_CLIENT_SECRET: undefined
}));

import {
	actualizarCacheCredencialesGoogle,
	credencialesGoogle,
	resolverCredencialesEntorno
} from './credenciales.ts';

describe('credenciales Google', () => {
	beforeEach(() => {
		actualizarCacheCredencialesGoogle(null);
	});

	it('usa Gmail del entorno y Drive cae al mismo cliente', () => {
		expect(resolverCredencialesEntorno('gmail')).toMatchObject({
			clientId: 'gmail-id.apps.googleusercontent.com',
			clientSecret: 'gmail-secret',
			origen: 'env'
		});
		expect(credencialesGoogle('drive')).toMatchObject({
			clientId: 'gmail-id.apps.googleusercontent.com',
			origen: 'env'
		});
	});

	it('la configuración guardada tiene prioridad sobre el entorno', () => {
		actualizarCacheCredencialesGoogle({
			clientId: 'empresa.apps.googleusercontent.com',
			clientSecret: 'empresa-secret'
		});
		expect(credencialesGoogle('gmail')).toEqual({
			clientId: 'empresa.apps.googleusercontent.com',
			clientSecret: 'empresa-secret',
			origen: 'db'
		});
		expect(credencialesGoogle('drive')).toEqual({
			clientId: 'empresa.apps.googleusercontent.com',
			clientSecret: 'empresa-secret',
			origen: 'db'
		});
	});
});
