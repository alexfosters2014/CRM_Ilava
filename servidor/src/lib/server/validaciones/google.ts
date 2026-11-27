import { z } from 'zod';

/**
 * Credenciales OAuth de Google que carga un ADMIN desde Configuración.
 *
 * El Client ID de una app web de Google termina en
 * `.apps.googleusercontent.com`. El secret es opcional al editar: vacío
 * conserva el guardado.
 */
export const googleOAuthSchema = z.object({
	clientId: z
		.string()
		.trim()
		.min(20, 'El Client ID no parece válido')
		.max(300, 'El Client ID es demasiado largo')
		.regex(/\.apps\.googleusercontent\.com$/i, 'El Client ID debe terminar en .apps.googleusercontent.com'),
	clientSecret: z
		.string()
		.trim()
		.max(500, 'El Client secret es demasiado largo')
		.optional()
		.default('')
});
