import { describe, expect, it } from 'vitest';
import {
	crearTokenDocumento,
	crearUrlGoogleDocs,
	crearUrlPublicaDocumento,
	DURACION_TOKEN_DOCUMENTO_MS,
	ErrorTokenDocumento,
	esOrigenLocal,
	puedeAbrirEnGoogle,
	resolverOrigenPublico,
	validarTokenDocumento
} from './enlaces.ts';

const SECRETO = 'secreto-de-prueba-suficientemente-largo';

describe('token público de documentos', () => {
	it('firma un documento y lo valida antes del vencimiento', () => {
		const ahora = 1_700_000_000_000;
		const token = crearTokenDocumento(42, SECRETO, ahora);

		expect(validarTokenDocumento(token, SECRETO, ahora)).toBe(42);
		expect(validarTokenDocumento(token, SECRETO, ahora + DURACION_TOKEN_DOCUMENTO_MS - 1)).toBe(42);
	});

	it('rechaza un token firmado con otro secreto', () => {
		const token = crearTokenDocumento(42, 'otro-secreto');

		expect(() => validarTokenDocumento(token, SECRETO)).toThrow(ErrorTokenDocumento);
		try {
			validarTokenDocumento(token, SECRETO);
		} catch (error) {
			expect((error as ErrorTokenDocumento).codigo).toBe('INVALIDO');
		}
	});

	it('rechaza un payload alterado aunque conserve la firma', () => {
		const token = crearTokenDocumento(42, SECRETO);
		const [payload, firma] = token.split('.');
		const datos = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
			d: number;
		};
		datos.d = 99;
		const payloadAlterado = Buffer.from(JSON.stringify(datos)).toString('base64url');

		expect(() => validarTokenDocumento(`${payloadAlterado}.${firma}`, SECRETO)).toThrow(
			ErrorTokenDocumento
		);
	});

	it('distingue un token vencido de uno inválido', () => {
		const ahora = 1_700_000_000_000;
		const token = crearTokenDocumento(7, SECRETO, ahora);

		try {
			validarTokenDocumento(token, SECRETO, ahora + DURACION_TOKEN_DOCUMENTO_MS);
			throw new Error('debió fallar');
		} catch (error) {
			expect(error).toBeInstanceOf(ErrorTokenDocumento);
			expect((error as ErrorTokenDocumento).codigo).toBe('VENCIDO');
		}
	});

	it('rechaza tokens malformados sin romper', () => {
		for (const token of ['', 'abc', 'a.b.c', `${'a'.repeat(3000)}.b`]) {
			expect(() => validarTokenDocumento(token, SECRETO)).toThrow(ErrorTokenDocumento);
		}
	});

	it('exige un secreto para firmar', () => {
		expect(() => crearTokenDocumento(1, '')).toThrow('BETTER_AUTH_SECRET');
	});
});

describe('URLs del visor de Google', () => {
	it('arma la URL pública con extensión, sin doble barra y codifica el token', () => {
		const url = crearUrlPublicaDocumento(
			'https://crm.example.com/',
			15,
			'a-b_c.d',
			'factura noviembre.pdf'
		);

		expect(url).toBe(
			'https://crm.example.com/api/publico/documentos/15/archivo/factura%20noviembre.pdf?token=a-b_c.d'
		);
	});

	it('codifica la URL pública dentro del visor', () => {
		const publica = 'https://crm.example.com/api/publico/documentos/15/archivo?token=abc';
		const url = crearUrlGoogleDocs(publica);

		expect(url.startsWith('https://docs.google.com/viewer?url=')).toBe(true);
		expect(url).toContain(encodeURIComponent(publica));
	});

	it('solo habilita formatos previsualizables por Google', () => {
		expect(puedeAbrirEnGoogle('application/pdf')).toBe(true);
		expect(
			puedeAbrirEnGoogle(
				'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
			)
		).toBe(true);
		expect(
			puedeAbrirEnGoogle('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
		).toBe(true);
		expect(puedeAbrirEnGoogle('image/png')).toBe(false);
	});

	it('detecta orígenes que Google no puede alcanzar', () => {
		expect(esOrigenLocal('http://127.0.0.1:4173')).toBe(true);
		expect(esOrigenLocal('http://localhost:4173')).toBe(true);
		expect(esOrigenLocal('http://crm.localhost:4173')).toBe(true);
		expect(esOrigenLocal('http://192.168.1.10:4173')).toBe(true);
		expect(esOrigenLocal('http://172.20.0.5:4173')).toBe(true);
		expect(esOrigenLocal('http://10.0.0.8:4173')).toBe(true);
		expect(esOrigenLocal('http://[::1]:4173')).toBe(true);
		expect(esOrigenLocal('https://crm.example.com')).toBe(false);
		expect(esOrigenLocal('https://8.8.8.8')).toBe(false);
	});

	it('prefiere la URL pública configurada sobre el origen interno', () => {
		expect(
			resolverOrigenPublico('http://backend:3000', 'https://crm.example.com/')
		).toBe('https://crm.example.com');
		expect(resolverOrigenPublico('http://127.0.0.1:4173')).toBe('http://127.0.0.1:4173');
		expect(resolverOrigenPublico('http://127.0.0.1:4173', 'no-es-url')).toBe(
			'http://127.0.0.1:4173'
		);
	});
});
