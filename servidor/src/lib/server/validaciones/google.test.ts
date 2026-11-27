import { describe, expect, it } from 'vitest';
import { googleOAuthSchema } from './google.ts';

const CLIENT_ID = '123456789-abc123.apps.googleusercontent.com';

describe('validación de credenciales Google', () => {
	it('acepta un Client ID web y un secret opcional', () => {
		expect(googleOAuthSchema.safeParse({ clientId: CLIENT_ID }).success).toBe(true);
		expect(googleOAuthSchema.safeParse({ clientId: CLIENT_ID, clientSecret: '' }).success).toBe(true);
		const conSecret = googleOAuthSchema.parse({ clientId: CLIENT_ID, clientSecret: ' secreto ' });
		expect(conSecret.clientSecret).toBe('secreto');
	});

	it('rechaza un Client ID que no sea de aplicación web', () => {
		expect(googleOAuthSchema.safeParse({ clientId: '123456789-abc' }).success).toBe(false);
		expect(googleOAuthSchema.safeParse({ clientId: 'https://example.com' }).success).toBe(false);
	});
});
