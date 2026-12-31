/**
 * Vitest config for the server suite, read by `npm test` and
 * `npm run test:coverage` in the server workspace.
 */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Every suite shares one Postgres database and several call
    // `prisma.appUser.deleteMany({})` in beforeAll/beforeEach. Running test
    // files in parallel lets one suite truncate rows another is mid-request
    // on, which surfaced as intermittent 500s on dashboard write routes.
    // Serialize files so DB state stays owned by one suite at a time.
    fileParallelism: false,
    // The suite runs in its own database, `_test` after the configured name,
    // on a local server only: suites truncate app_users with no `where`, and
    // every relation cascades. globalSetup creates and migrates it once, and the
    // setup file points each worker at it (decision record 0019).
    globalSetup: ["./vitest.database.js"],
    setupFiles: ["./vitest.setup.js"],
    // A new order every run, so a test that leans on another fails. The run
    // prints its seed; --sequence.seed=N replays it (decision record 0020).
    sequence: { shuffle: true },
    coverage: {
      provider: "v8",
      // Everything under src is measured. Only the tests themselves, the
      // Prisma client output and declaration files, which hold no code to run,
      // are excluded -- narrowing this further would report a better number
      // rather than a truer one.
      include: ["src/**"],
      exclude: ["**/*.test.js", "src/generated/**", "**/*.d.ts"],
      reporter: ["text", "html"],
      // A ratchet, not a target -- see the note in client/vite.config.js.
      // Measured 2026-11-13 (97.39 / 93.41 / 98.03 / 97.93), after Strava
      // import (roadmap C2), with client/dist present, floored one decimal
      // below. Branches read higher in CI than locally (93.66 against 93.41 on
      // 2026-11-13), so the floor follows the local figure, the lower
      // of the two. Locally they also depend on whether client/dist exists: a
      // built client is served, so staticClient.js's no-bundle arm goes
      // unreached and branches read one branch lower. The floor follows that
      // lower reading too, because the gates build before they measure. One
      // decimal rather than whole percent, which would leave up to a point of
      // measured coverage free to slip without tripping anything.
      thresholds: {
        statements: 97.3,
        branches: 93.4,
        functions: 98.0,
        lines: 97.9
      }
    }
  }
});
