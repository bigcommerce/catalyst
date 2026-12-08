import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Not `tests/`: those are Playwright specs.
    include: [
      'app/**/*.spec.ts',
      'lib/**/*.spec.ts',
      'proxies/**/*.spec.ts',
      'client/**/*.spec.ts',
      'vibes/**/*.spec.{ts,tsx}',
    ],
    exclude: ['**/node_modules/**', '**/.next/**'],
  },
  resolve: {
    alias: {
      '@/vibes': fileURLToPath(new URL('./vibes', import.meta.url)),
      '~': fileURLToPath(new URL('.', import.meta.url)),
    },
  },
});
