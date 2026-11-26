import { generateKeyPairSync, verify } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
	crearClienteDrive,
	ErrorDrive,
	firmarJwt,
	type CredencialDrive
} from './cliente.ts';

const { publicKey, privateKey } = generateKeyPairSync('rsa', {
	modulusLength: 2048,
	publicKeyEncoding: { type: 'spki', format: 'pem' },
	privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});

function credencial(extra: Partial<CredencialDrive> = {}): CredencialDrive {
	return {
		clientEmail: 'crm@proyecto.iam.gserviceaccount.com',
		privateKey,
		privateKeyId: 'clave-1',
		scope: 'https://www.googleapis.com/auth/drive',
		sharedDriveId: 'drive-1',
		rootFolderId: 'root-1',
		...extra
	};
}

function respuestaJson(datos: unknown, status = 200): Response {
	return new Response(JSON.stringify(datos), {
		status,
		headers: { 'Content-Type': 'application/json' }
	});
}

describe('firmarJwt', () => {
	it('arma un JWT RS256 verificable con el payload esperado', () => {
		const jwt = firmarJwt(credencial(), 1_700_000_000);
		const [header, payload, firma] = jwt.split('.');
		expect(header).toBeTruthy();
		expect(payload).toBeTruthy();
		expect(firma).toBeTruthy();

		const cabecera = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
		const datos = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
		expect(cabecera).toMatchObject({ alg: 'RS256', typ: 'JWT', kid: 'clave-1' });
		expect(datos).toMatchObject({
			iss: 'crm@proyecto.iam.gserviceaccount.com',
			scope: 'https://www.googleapis.com/auth/drive',
			aud: 'https://oauth2.googleapis.com/token',
			iat: 1_700_000_000,
			exp: 1_700_003_600
		});

		const valido = verify(
			'RSA-SHA256',
			Buffer.from(`${header}.${payload}`),
			publicKey,
			Buffer.from(firma, 'base64url')
		);
		expect(valido).toBe(true);
	});
});

describe('crearClienteDrive', () => {
	it('autentica, busca/crea carpetas y sube un PDF', async () => {
		const llamadas: Array<{ url: string; init?: RequestInit }> = [];
		const fetchFalso = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
			const texto = String(url);
			llamadas.push({ url: texto, init });

			if (texto === 'https://oauth2.googleapis.com/token') {
				return respuestaJson({ access_token: 'token-123', expires_in: 3600 });
			}
			if (texto.includes('/upload/drive/v3/files')) {
				return respuestaJson({ id: 'archivo-1', name: 'factura.pdf', size: '5' });
			}
			if (texto.includes('/files?') && texto.includes('mimeType')) {
				return respuestaJson({ files: [] });
			}
			if (texto.includes('/files?') && init?.method === 'POST') {
				return respuestaJson({ id: 'carpeta-2026', name: '2026' });
			}
			return respuestaJson({ error: { message: 'no esperado' } }, 500);
		}) as unknown as typeof fetch;

		const cliente = crearClienteDrive(credencial(), { fetch: fetchFalso });

		const encontrada = await cliente.buscarCarpeta('2026', 'root-1');
		expect(encontrada).toBeNull();
		const q = new URL(llamadas[1].url).searchParams.get('q');
		expect(q).toContain("name = '2026'");
		expect(q).toContain("'root-1' in parents");
		expect(llamadas[1].init?.headers).toBeInstanceOf(Headers);
		expect((llamadas[1].init?.headers as Headers).get('Authorization')).toBe('Bearer token-123');

		const creada = await cliente.crearCarpeta('2026', 'root-1');
		expect(creada.id).toBe('carpeta-2026');

		const subida = await cliente.subirPdf({
			nombre: 'factura.pdf',
			padreId: creada.id,
			contenido: Buffer.from('%PDF-1.4')
		});
		expect(subida.id).toBe('archivo-1');

		const subidaLlamada = llamadas.find((llamada) => llamada.url.includes('/upload/'));
		expect(subidaLlamada).toBeTruthy();
		const cuerpo = Buffer.isBuffer(subidaLlamada?.init?.body)
			? (subidaLlamada?.init?.body as Buffer)
			: Buffer.from('');
		expect(cuerpo.includes(Buffer.from('factura.pdf'))).toBe(true);
		expect(cuerpo.includes(Buffer.from('%PDF-1.4'))).toBe(true);
		expect((subidaLlamada?.init?.headers as Headers).get('Content-Type')).toContain(
			'multipart/related'
		);
	});

	it('descarga el contenido binario de un archivo', async () => {
		const fetchFalso = vi.fn(async (url: string | URL | Request) => {
			const texto = String(url);
			if (texto === 'https://oauth2.googleapis.com/token') {
				return respuestaJson({ access_token: 'token-123', expires_in: 3600 });
			}
			return new Response(new Uint8Array([37, 80, 68, 70]), {
				status: 200,
				headers: { 'Content-Type': 'application/pdf' }
			});
		}) as unknown as typeof fetch;

		const cliente = crearClienteDrive(credencial(), { fetch: fetchFalso });
		const archivo = await cliente.descargarArchivo('archivo-1');
		expect(archivo.contentType).toBe('application/pdf');
		expect(archivo.contenido.toString()).toBe('%PDF');
	});

	it('convierte un error de Google en ErrorDrive sin filtrar la clave', async () => {
		const fetchFalso = vi.fn(async (url: string | URL | Request) => {
			const texto = String(url);
			if (texto === 'https://oauth2.googleapis.com/token') {
				return new Response(
					JSON.stringify({
						error: { message: 'invalid_grant', errors: [{ reason: 'unauthorized_client' }] }
					}),
					{ status: 401, headers: { 'Content-Type': 'application/json' } }
				);
			}
			return respuestaJson({});
		}) as unknown as typeof fetch;

		const cliente = crearClienteDrive(credencial(), { fetch: fetchFalso });
		await expect(cliente.verificar()).rejects.toMatchObject({
			name: 'ErrorDrive',
			estadoHttp: 401,
			codigo: 'unauthorized_client'
		});

		const error = await cliente.verificar().catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ErrorDrive);
		expect((error as Error).message).not.toContain('BEGIN PRIVATE KEY');
	});

	it('renueva el token una vez si Drive responde 401', async () => {
		let intentosDrive = 0;
		const fetchFalso = vi.fn(async (url: string | URL | Request) => {
			const texto = String(url);
			if (texto === 'https://oauth2.googleapis.com/token') {
				return respuestaJson({ access_token: `token-${Date.now()}`, expires_in: 3600 });
			}
			intentosDrive += 1;
			if (intentosDrive === 1) return respuestaJson({ error: { message: 'expirado' } }, 401);
			return respuestaJson({ id: 'archivo-1', name: 'factura.pdf' });
		}) as unknown as typeof fetch;

		const cliente = crearClienteDrive(credencial(), { fetch: fetchFalso });
		const archivo = await cliente.obtenerArchivo('archivo-1');
		expect(archivo.id).toBe('archivo-1');
		expect(intentosDrive).toBe(2);
	});
});
