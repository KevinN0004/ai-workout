/**
 * The root Vitest project runs the *.test.mjs files under scripts/ only;
 * `npm test` runs it first, as `test:scripts`, all but the plan quality gate
 * (vitest.plans.config.js). The workspaces have their own configs.
 */
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Matched by filename, so tests in scripts/__tests__/ are found without
    // naming the folder.
    include: ["scripts/**/*.test.mjs"],
    // The gate's sweeps have their own run (decision record 0022).
    exclude: [...configDefaults.exclude, "**/*.gate.test.mjs"],
    // Tooling scripts run under Node, never in a browser.
    environment: "node"
  }
});
