import "@testing-library/jest-dom/vitest";
import { format } from "node:util";
import { afterAll, afterEach, vi } from "vitest";
import { markAnswered } from "../lib/connection";

// A console error or warning fails the test that printed it: React's act()
// warnings and a library's complaints would otherwise pass unseen, since Vitest
// hides a passing test's output when an agent runs it (decision record 0021).
// A test that expects one replaces console.error or console.warn with its own spy.
/** @type {string[]} */
const printed = [];
for (const method of /** @type {const} */ (["error", "warn"])) {
  const original = console[method].bind(console);
  console[method] = (...args) => {
    printed.push(`console.${method}: ${format(...args)}`);
    original(...args);
  };
}
const failOnConsole = () => {
  const messages = printed.splice(0);
  if (messages.length) throw new Error(`Unexpected console output:\n${messages.join("\n")}`);
};
// Hooks here run after the test file's own, so its cleanup is checked too.
afterEach(failOnConsole);
afterAll(failOnConsole);

// The connection store lives for a whole test file. A test whose request got
// no answer leaves it offline, so each test hands the next an online page.
afterEach(() => {
  markAnswered();
});

// vite-plugin-pwa's registration module exists only inside a Vite build or dev
// server, so Vitest cannot load it. Every suite gets this stand-in, with no
// new worker waiting; useWorkerUpdate's own test mocks it with its own.
vi.mock("virtual:pwa-register/react", () => ({
  useRegisterSW: () => ({
    needRefresh: [false, () => {}],
    offlineReady: [false, () => {}],
    updateServiceWorker: async () => {}
  })
}));
