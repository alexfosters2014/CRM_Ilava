import { describe, expect, it, vi } from 'vitest';
import { crearClienteDrive, ErrorDrive, type CredencialDriveOAuth } from './cliente.ts';
import type { TokensDrive } from './oauth.ts';

function respuestaJson(datos: unknown, status = 200): Response {
	return new Response(JSON.stringify(datos), {
		status,
		headers: { 'Content-Type': 'application/json' }
	});
}

function credencial(extra: Partial<CredencialDriveOAuth> = {}): CredencialDriveOAuth {
	return {
		refreshToken: 'refresh-1',
		accessToken: 'token-1',
		accessTokenExpiraEn: new Date(Date.now() + 3_600_000),
		rootFolderId: 'root-1',
		...extra
	};
}

function tokensNuevos(): TokensDrive {
	return {
		accessToken: 'token-2',
		refreshToken: 'refresh-1',
		expiraEn: new Date(Date.now() + 3_600_000),
		scope: 'https://www.googleapis.com/auth/drive'
	};
}

describe('crearClienteDrive (OAuth)', () => {
	it('usa el access token vigente y verifica la carpeta raíz', async () => {
		const llamadas: Array<{ url: string; init?: RequestInit }> = [];
		const fetchFalso = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
			llamadas.push({ url: String(url), init });
			return respuestaJson({ id: 'root-1', name: 'CRM', mimeType: 'application/vnd.google-apps.folder' });
		});

		const cliente = crearClienteDrive(credencial(), { fetch: fetchFalso });
		const resultado = await cliente.verificar();

		expect(resultado).toEqual({ unidad: 'Mi unidad', carpetaRaiz: 'CRM' });
		expect(llamadas).toHaveLength(1);
		expect(llamadas[0].url).toContain('/files/root-1');
		expect((llamadas[0].init?.headers as Headers).get('Authorization')).toBe('Bearer token-1');
	});

	it('refresca el token vencido y persiste el nuevo', async () => {
		let ultimaPeticion: RequestInit | undefined;
		const fetchFalso = vi.fn(
			async (_url: string | URL | Request, init?: RequestInit) => {
				ultimaPeticion = init;
				return respuestaJson({
					id: 'root-1',
					name: 'CRM',
					mimeType: 'application/vnd.google-apps.folder'
				});
			}
		);
		const tokens = tokensNuevos();
		const refrescar = vi.fn(async () => tokens);
		const alRefrescarToken = vi.fn(async () => undefined);

		const cliente = crearClienteDrive(
			credencial({ accessToken: 'viejo', accessTokenExpiraEn: new Date(Date.now() - 1000) }),
			{ fetch: fetchFalso, refrescarToken: refrescar, alRefrescarToken }
		);
		await cliente.verificar();

		expect(refrescar).toHaveBeenCalledWith('refresh-1');
		expect(alRefrescarToken).toHaveBeenCalledWith(tokens);
		expect((ultimaPeticion?.headers as Headers).get('Authorization')).toBe('Bearer token-2');
	});

	it('busca una carpeta en la raíz de Mi unidad', async () => {
		let ultimaUrl = '';
		const fetchFalso = vi.fn(async (url: string | URL | Request) => {
			ultimaUrl = String(url);
			return respuestaJson({ files: [{ id: 'carpeta-1', name: 'CRM' }] });
		});
		const cliente = crearClienteDrive(credencial(), { fetch: fetchFalso });

		const carpeta = await cliente.buscarCarpeta('CRM', 'root');
		expect(carpeta).toEqual({ id: 'carpeta-1', name: 'CRM' });

		const url = new URL(ultimaUrl);
		expect(url.searchParams.get('q')).toContain("name = 'CRM'");
		expect(url.searchParams.get('q')).toContain("'root' in parents");
		expect(url.searchParams.get('spaces')).toBe('drive');
	});

	it('crea la carpeta con appProperties', async () => {
		const fetchFalso = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
			const cuerpo = JSON.parse(String(init?.body));
			expect(cuerpo).toMatchObject({
				name: 'CRM',
				mimeType: 'application/vnd.google-apps.folder',
				parents: ['root'],
				appProperties: { crm_root: 'true' }
			});
			return respuestaJson({ id: 'carpeta-1', name: 'CRM' });
		});

		const cliente = crearClienteDrive(credencial(), { fetch: fetchFalso });
		const carpeta = await cliente.crearCarpeta('CRM', 'root', { crm_root: 'true' });
		expect(carpeta.id).toBe('carpeta-1');
	});

	it('sube un PDF como multipart', async () => {
		let ultimaUrl = '';
		let ultimaPeticion: RequestInit | undefined;
		const fetchFalso = vi.fn(
			async (url: string | URL | Request, init?: RequestInit) => {
				ultimaUrl = String(url);
				ultimaPeticion = init;
				return respuestaJson({ id: 'archivo-1', name: 'factura.pdf', size: '5' });
			}
		);
		const cliente = crearClienteDrive(credencial(), { fetch: fetchFalso });

		const subida = await cliente.subirArchivo({
			nombre: 'factura.pdf',
			padreId: 'carpeta-1',
			contenido: Buffer.from('%PDF-1.4'),
			mime: 'application/pdf'
		});
		expect(subida.id).toBe('archivo-1');

		expect(ultimaUrl).toContain('/upload/drive/v3/files');
		const cuerpo = ultimaPeticion?.body as Buffer;
		expect(cuerpo.includes(Buffer.from('factura.pdf'))).toBe(true);
		expect(cuerpo.includes(Buffer.from('%PDF-1.4'))).toBe(true);
		expect((ultimaPeticion?.headers as Headers).get('Content-Type')).toContain(
			'multipart/related'
		);
	});

	it('renueva el token una vez si Drive responde 401', async () => {
		let intentos = 0;
		const fetchFalso = vi.fn(async () => {
			intentos += 1;
			if (intentos === 1) return respuestaJson({ error: { message: 'expirado' } }, 401);
			return respuestaJson({ id: 'archivo-1', name: 'factura.pdf' });
		});
		const refrescar = vi.fn(async () => tokensNuevos());

		const cliente = crearClienteDrive(credencial(), { fetch: fetchFalso, refrescarToken: refrescar });
		const archivo = await cliente.obtenerArchivo('archivo-1');

		expect(archivo.id).toBe('archivo-1');
		expect(refrescar).toHaveBeenCalledTimes(1);
		expect(intentos).toBe(2);
	});

	it('marca la conexión como reautenticable si el refresh falla', async () => {
		const fetchFalso = vi.fn(async () => respuestaJson({ id: 'root-1' }));
		const refrescar = vi.fn(async () => {
			throw new Error('invalid_grant');
		});

		const cliente = crearClienteDrive(
			credencial({ accessToken: null, accessTokenExpiraEn: null }),
			{ fetch: fetchFalso, refrescarToken: refrescar }
		);
		await expect(cliente.verificar()).rejects.toMatchObject({
			name: 'ErrorDrive',
			codigo: 'REAUTENTICAR'
		});
		expect(refrescar).toHaveBeenCalled();
	});

	it('avisa cuando falla el refresh para persistir ultimoError', async () => {
		const fetchFalso = vi.fn(async () => respuestaJson({ id: 'root-1' }));
		const refrescar = vi.fn(async () => {
			throw new Error('The OAuth client was deleted.');
		});
		const alFallarToken = vi.fn(async (_error: unknown) => undefined);

		const cliente = crearClienteDrive(
			credencial({ accessToken: null, accessTokenExpiraEn: null }),
			{ fetch: fetchFalso, refrescarToken: refrescar, alFallarToken }
		);
		await expect(cliente.verificar()).rejects.toMatchObject({ codigo: 'REAUTENTICAR' });

		expect(alFallarToken).toHaveBeenCalledTimes(1);
		expect((alFallarToken.mock.calls[0][0] as Error).message).toContain(
			'The OAuth client was deleted.'
		);
	});

	it('avisa cuando una operación de Drive falla y cuando vuelve a funcionar', async () => {
		const fetchFalso = vi.fn(
			async (_url: string | URL | Request): Promise<Response> =>
				respuestaJson({ error: { message: 'Backend Error' } }, 500)
		);
		const alFallarOperacion = vi.fn(async (_error: Error) => undefined);
		const alOperacionExitosa = vi.fn(async () => undefined);

		const cliente = crearClienteDrive(credencial(), {
			fetch: fetchFalso,
			alFallarOperacion,
			alOperacionExitosa
		});
		await expect(cliente.obtenerArchivo('archivo-1')).rejects.toMatchObject({ codigo: 'API' });

		expect(alFallarOperacion).toHaveBeenCalledTimes(1);
		expect((alFallarOperacion.mock.calls[0][0] as Error).message).toContain('Backend Error');
		expect(alOperacionExitosa).not.toHaveBeenCalled();

		fetchFalso.mockResolvedValueOnce(respuestaJson({ id: 'archivo-1', name: 'factura.pdf' }));
		await cliente.obtenerArchivo('archivo-1');
		expect(alOperacionExitosa).toHaveBeenCalledTimes(1);
	});
});
