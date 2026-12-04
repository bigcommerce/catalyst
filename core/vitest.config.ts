import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Not `tests/`: those are Playwright specs.
    include: [
      'lib/**/*.spec.ts',
      'proxies/**/*.spec.ts',
      'client/**/*.spec.ts',
      'app/api/**/*.spec.ts',
      'components/po-automation-widget/**/*.spec.ts',
    ],
    exclude: ['**/node_modules/**', '**/.next/**'],
  },
  resolve: {
    alias: {
      '~': fileURLToPath(new URL('.', import.meta.url)),
    },
  },
});
