import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // The tests run the built binary (dist/bin.js): `npm run build` first.
    testTimeout: 120_000,
    hookTimeout: 120_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/engine/**', 'src/bin.ts', 'src/index.ts', 'src/module-contract.ts'],
      reporter: ['text-summary', 'json-summary'],
    },
  },
});
