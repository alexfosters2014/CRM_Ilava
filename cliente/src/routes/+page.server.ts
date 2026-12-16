import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/**
 * La raíz delega en /login: ese load revisa la cookie de sesión y, si sigue
 * vigente, redirige a /principal. Sin esto, abrir la URL base con una sesión
 * activa volvía a mostrar el formulario y parecía que la sesión se había perdido.
 */
export const load: PageServerLoad = () => {
	redirect(307, '/login');
};
