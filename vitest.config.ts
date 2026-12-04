import { defineConfig } from 'vitest/config';

export default defineConfig({
	// Exposes WATCHFOR_* environment variables on import.meta.env (used by the contract test).
	envPrefix: ['VITE_', 'WATCHFOR_'],
	test: {
		include: ['test/**/*.test.ts'],
		environment: 'node',
	},
});
