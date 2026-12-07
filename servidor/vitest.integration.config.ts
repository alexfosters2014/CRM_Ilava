import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

/**
 * Configuración para pruebas de integración contra un PostgreSQL real.
 *
 * No corre en la suite normal: se invoca con
 * `npx vitest run --config vitest.integration.config.ts` y DATABASE_URL
 * apuntando a una base de prueba.
 */
export default defineConfig({
	plugins: [sveltekit()],
	test: {
		environment: 'node',
		include: ['src/**/*.integra.test.ts'],
		testTimeout: 30_000,
		hookTimeout: 30_000,
		fileParallelism: false
	}
});
