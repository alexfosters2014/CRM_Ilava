import { listarCuentasCorreo, verificarCuentaCorreo } from '../repositorios/correo.ts';
import { listarConexionesDrive } from '../repositorios/drive.ts';
import { gmailDisponible, listarCuentasGmail, verificarCuentaGmail } from '../repositorios/gmail.ts';
import { verificarConexionDrive } from './drive.ts';
import { obtenerEstadoInicio, type EstadoInicioAdmin } from './inicio-estado.ts';

/**
 * Capa: Servicios — verificación real y liviana de credenciales/integraciones.
 *
 * Se ejecuta cuando un ADMIN entra por primera vez en el día (y con el botón
 * "Verificar ahora" de Inicio). No sube archivos ni envía correos:
 * - Drive: renovación de token + consulta de la carpeta CRM.
 * - Gmail: renovación de token + perfil de cada cuenta activa.
 * - SMTP: conexión/autenticación de cada cuenta activa.
 * - Zureo, Facturación y WhatsApp: solo se evalúan sus estados/configuración.
 *
 * Los resultados quedan persistidos por las mismas funciones de verificación
 * que usa la app (ultimo_error, verificado_en, credencial_estado), así el
 * resto de las pantallas queda consistente. Cada verificación externa tiene
 * un timeout corto y corre en paralelo.
 */

const TIEMPO_MAXIMO_MS = 6000;

export type ResultadoChequeo = 'ok' | 'error' | 'omitido';

let enCurso: Promise<EstadoInicioAdmin> | null = null;

function mensajeDeError(error: unknown): string {
	if (error instanceof Error) return error.message;
	return typeof error === 'string' ? error : 'Error desconocido';
}

/** Espera a `promesa` como máximo `ms` milisegundos. */
export async function conLimite<T>(
	promesa: Promise<T>,
	ms: number,
	etiqueta: string
): Promise<T> {
	let temporizador: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promesa,
			new Promise<never>((_, reject) => {
				temporizador = setTimeout(
					() => reject(new Error(`Tiempo de espera agotado al verificar ${etiqueta}`)),
					ms
				);
			})
		]);
	} finally {
		if (temporizador !== undefined) clearTimeout(temporizador);
	}
}

async function verificarDrive(): Promise<ResultadoChequeo> {
	const conexiones = await listarConexionesDrive();
	const activa = conexiones.find((conexion) => conexion.activo);
	if (!activa) return 'omitido';

	try {
		await conLimite(verificarConexionDrive(activa.id), TIEMPO_MAXIMO_MS, 'Google Drive');
		return 'ok';
	} catch (error) {
		console.warn('[inicio] la verificación de Google Drive falló:', mensajeDeError(error));
		return 'error';
	}
}

async function verificarGmail(): Promise<ResultadoChequeo> {
	if (!gmailDisponible()) return 'omitido';
	const cuentas = (await listarCuentasGmail()).filter((cuenta) => cuenta.activo);
	if (cuentas.length === 0) return 'omitido';

	const resultados = await Promise.allSettled(
		cuentas.map((cuenta) =>
			conLimite(verificarCuentaGmail(cuenta.id), TIEMPO_MAXIMO_MS, `Gmail (${cuenta.email})`)
		)
	);

	let huboError = false;
	for (const [indice, resultado] of resultados.entries()) {
		if (resultado.status === 'rejected') {
			huboError = true;
			console.warn(
				`[inicio] la verificación de Gmail (${cuentas[indice].email}) falló:`,
				mensajeDeError(resultado.reason)
			);
		} else if (!resultado.value.ok) {
			huboError = true;
		}
	}
	return huboError ? 'error' : 'ok';
}

async function verificarCorreo(): Promise<ResultadoChequeo> {
	const cuentas = (await listarCuentasCorreo()).filter((cuenta) => cuenta.activo);
	if (cuentas.length === 0) return 'omitido';

	const resultados = await Promise.allSettled(
		cuentas.map((cuenta) =>
			conLimite(verificarCuentaCorreo(cuenta.id), TIEMPO_MAXIMO_MS, `correo (${cuenta.email})`)
		)
	);

	let huboError = false;
	for (const [indice, resultado] of resultados.entries()) {
		if (resultado.status === 'rejected') {
			huboError = true;
			console.warn(
				`[inicio] la verificación de correo (${cuentas[indice].email}) falló:`,
				mensajeDeError(resultado.reason)
			);
		} else if (!resultado.value.ok) {
			huboError = true;
		}
	}
	return huboError ? 'error' : 'ok';
}

async function enSeguro(
	nombre: string,
	tarea: () => Promise<ResultadoChequeo>
): Promise<ResultadoChequeo> {
	try {
		return await tarea();
	} catch (error) {
		console.warn(`[inicio] no se pudo ejecutar la verificación de ${nombre}:`, mensajeDeError(error));
		return 'error';
	}
}

async function ejecutarVerificacion(): Promise<EstadoInicioAdmin> {
	const inicio = Date.now();
	const [drive, gmail, correo] = await Promise.all([
		enSeguro('Google Drive', verificarDrive),
		enSeguro('Gmail', verificarGmail),
		enSeguro('correo SMTP', verificarCorreo)
	]);

	const estado = await obtenerEstadoInicio(true);
	if (!estado.esAdmin) {
		throw new Error('El estado de verificación requiere un administrador');
	}

	console.log(
		`[inicio] verificación de integraciones en ${Date.now() - inicio} ms ` +
			`(drive=${drive}, gmail=${gmail}, correo=${correo})`
	);
	return estado;
}

/**
 * Ejecuta la verificación (o devuelve la que ya está en curso) y devuelve el
 * estado completo de Inicio para un ADMIN.
 */
export async function verificarIntegracionesYEstado(): Promise<EstadoInicioAdmin> {
	if (!enCurso) {
		enCurso = ejecutarVerificacion().finally(() => {
			enCurso = null;
		});
	}
	return enCurso;
}
