/**
 * The plan quality gate's own Vitest run (`npm run test:plans`): the sweeps of
 * every plan the generator writes, which are too slow for `npm test`.
 */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["scripts/**/*.gate.test.mjs"],
    environment: "node"
  }
});
