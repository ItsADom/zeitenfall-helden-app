import { defineConfig } from 'vitest/config';

// db.ts and assets/db.ts open their database the moment they are imported, so
// the paths have to be set before ANY import runs. `test.env` does that; a
// setup file that assigns process.env would already be too late for a test
// file whose imports are hoisted. Each test file runs in its own worker, so
// each one gets its own fresh in-memory database, never the real helden.db.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    env: {
      HELDEN_DB: ':memory:',
      HELDEN_ASSETS_DB: ':memory:',
      NODE_ENV: 'test',
      // Never post anything anywhere from a test.
      DISCORD_CHANGELOG_WEBHOOK: '',
    },
    // scrypt in hashPassword is deliberately slow; leave room on a busy machine.
    testTimeout: 20_000,
  },
});
