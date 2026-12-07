import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		environment: 'node',
		include: ['src/**/*.test.ts'],
		// Las pruebas de integración necesitan PostgreSQL real y su propia
		// configuración (vitest.integration.config.ts).
		exclude: ['**/node_modules/**', 'src/**/*.integra.test.ts']
	}
});
