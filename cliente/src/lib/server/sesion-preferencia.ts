/**
 * Detecta si el navegador pidió NO guardar la sesión.
 *
 * Better Auth firma la cookie `dont_remember` cuando el login se hace sin
 * "Guardar sesión": esa cookie (una de sesión, sin Max-Age) hace que la cookie
 * de sesión también sea de sesión y es la marca que usa /login para no
 * auto-autenticar mientras exista. El prefijo `__Secure-` depende de si la app
 * se sirve por https.
 */
export function pideNoGuardarSesion(cabeceraCookie: string | null | undefined): boolean {
	if (!cabeceraCookie) return false;
	return cabeceraCookie.split(';').some((parte) => {
		const separador = parte.indexOf('=');
		if (separador <= 0) return false;
		const nombre = parte.slice(0, separador).trim();
		const valor = parte.slice(separador + 1).trim();
		if (!valor) return false;
		return (
			nombre === 'better-auth.dont_remember' || nombre === '__Secure-better-auth.dont_remember'
		);
	});
}
