import { readFileSync } from 'node:fs';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, loadEnv } from 'vite';

// Una sola fuente de verdad para la versión de la app: cliente/VERSION.
// El deploy reescribe este archivo (+1 en el patch) antes de compilar.
// Se inyecta como __APP_VERSION__ y se muestra en la cabecera de la app.
const version = readFileSync(new URL('./VERSION', import.meta.url), 'utf-8').trim();

export default defineConfig(({ mode }) => {
	// En desarrollo, carga el .env en process.env para que el proxy /api
	// pueda leer API_URL. En producción (contenedor) esa variable la
	// inyecta el runtime de Podman.
	const entorno = loadEnv(mode, process.cwd(), '');
	for (const [clave, valor] of Object.entries(entorno)) {
		process.env[clave] ??= valor;
	}

	return {
		define: {
			__APP_VERSION__: JSON.stringify(version)
		},
		plugins: [
			sveltekit({
				compilerOptions: {
					// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
					runes: ({ filename }) =>
						filename.split(/[/\\]/).includes('node_modules') ? undefined : true
				},
				adapter: adapter(),
				// El frontend es un pasamanos del proxy /api: el chequeo CSRF real
				// lo hace el BACKEND, que recibe del proxy x-forwarded-proto y
				// x-forwarded-host correctos y compara con el Origin del navegador.
				// Aca no se puede validar: en local el navegador usa http:// y
				// adapter-node sin cabeceras deriva https://, rechazando las
				// subidas multipart con 403. '*' deshabilita el chequeo.
				csrf: { trustedOrigins: ['*'] }
			})
		],
		// En Docker sobre Windows los eventos del sistema de archivos no cruzan
		// el bind mount: sin polling el HMR no se enteraria de los cambios. El
		// overlay de desarrollo define VITE_USE_POLLING=true. Se ignora lo que
		// Vite regenera solo para no saturar el event loop.
		server: {
			watch:
				process.env.VITE_USE_POLLING === 'true'
					? {
							usePolling: true,
							interval: 1000,
							ignored: ['**/.svelte-kit/**', '**/build/**', '**/test-results/**']
						}
					: undefined
		}
	};
});
