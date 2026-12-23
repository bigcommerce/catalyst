import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Not `tests/`: those are Playwright specs.
    include: [
      'app/**/*.spec.{ts,tsx}',
      'data-transformers/**/*.spec.ts',
      'lib/**/*.spec.ts',
      'proxies/**/*.spec.ts',
      'client/**/*.spec.ts',
      'vibes/**/*.spec.{ts,tsx}',
    ],
    exclude: ['**/node_modules/**', '**/.next/**'],
  },
  resolve: {
    alias: {
      // The client's source, so tests don't need the package built first.
      '@bigcommerce/catalyst-client': fileURLToPath(
        new URL('../packages/client/src/index.ts', import.meta.url),
      ),
      '@/vibes': fileURLToPath(new URL('./vibes', import.meta.url)),
      '~': fileURLToPath(new URL('.', import.meta.url)),
    },
  },
});
