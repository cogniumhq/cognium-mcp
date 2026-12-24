import { defineConfig } from 'vitest/config';

// The security conformance suite: the server against the engine CLI on known
// subjects. Kept out of `npm test` because it fetches its corpora over git.
export default defineConfig({
  test: {
    include: ['tests/conformance/**/*.conformance.ts'],
    testTimeout: 300_000,
    hookTimeout: 900_000,
  },
});
