import { json } from '@sveltejs/kit';
import { configuracionRepositorio } from '#lib/server/repositorios/index.ts';
import { aparienciaSchema } from '#lib/server/validaciones/configuracion.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/configuracion/apariencia
 * PUT /api/configuracion/apariencia
 *
 * Paleta global: un preset elegido por un administrador (Bonanza, Ámbar,
 * Turquesa, Cielo Estrellado o Marfil). Se aplica a todos los usuarios desde
 * el layout raíz. Cada usuario solo elige claro u oscuro en su navegador.
 */
export const GET: RequestHandler = async () => {
	const apariencia = await configuracionRepositorio.obtenerApariencia();
	return json(apariencia);
};

export const PUT: RequestHandler = async ({ request, locals }) => {
	// El permiso de la pestaña se puede otorgar, pero cambiar la imagen del CRM
	// es una decisión de administración: solo un ADMIN la modifica.
	if (locals.usuario?.rol !== 'ADMIN') {
		return json({ error: 'Solo un administrador puede cambiar la paleta' }, { status: 403 });
	}

	let cuerpo: unknown;

	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const validacion = aparienciaSchema.safeParse(cuerpo);
	if (!validacion.success) {
		return json(
			{
				error: 'Datos inválidos',
				detalles: validacion.error.issues.map((issue) => ({
					campo: issue.path.join('.'),
					mensaje: issue.message
				}))
			},
			{ status: 400 }
		);
	}

	await configuracionRepositorio.actualizarApariencia(validacion.data);
	return json({ ok: true, ...validacion.data });
};
