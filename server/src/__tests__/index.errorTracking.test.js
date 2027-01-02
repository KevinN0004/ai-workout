import { beforeEach, describe, expect, test, vi } from "vitest";

// index.js wires one forwarder to the error tracker into both 5xx paths: the
// error middleware, for errors that reach it, and sendErrorResponse, for
// errors a route catches and answers itself. This pins that both get the same
// function, so a route-caught 5xx is reported exactly as an uncaught one is,
// and that a started server's forwarder reaches the tracker it initialized.
// The first two modules are the real ones, wrapped only to record what index.js
// hands them; error tracking itself is a stand-in.

const { setErrorResponseTracker, createErrorHandler, captureException } = vi.hoisted(() => ({
  setErrorResponseTracker: vi.fn(),
  createErrorHandler: vi.fn(),
  captureException: vi.fn()
}));

// importOriginal takes the module's type only as a type argument, which
// JavaScript cannot pass, so each is cast to the module it imports.
vi.mock("../services/http/errorResponseService.js", async (importOriginal) => {
  const original = /** @type {typeof import("../services/http/errorResponseService.js")} */ (
    await importOriginal()
  );
  setErrorResponseTracker.mockImplementation(original.setErrorResponseTracker);
  return { ...original, setErrorResponseTracker };
});

vi.mock("../middleware/errorHandler.js", async (importOriginal) => {
  const original = /** @type {typeof import("../middleware/errorHandler.js")} */ (
    await importOriginal()
  );
  createErrorHandler.mockImplementation(original.createErrorHandler);
  return { ...original, createErrorHandler };
});

vi.mock("../services/platform/errorTrackingService.js", async (importOriginal) => ({
  .../** @type {typeof import("../services/platform/errorTrackingService.js")} */ (
    await importOriginal()
  ),
  initErrorTracking: async () => ({ enabled: true, captureException, flush: async () => true })
}));

describe("error tracking wiring in index.js", () => {
  // Each test imports its own app, so what index.js wires up is recorded inside
  // the test that reads it.
  beforeEach(() => {
    vi.resetModules();
  });

  test("gives sendErrorResponse the forwarder the error middleware uses", async () => {
    await import("../index.js");

    expect(setErrorResponseTracker).toHaveBeenCalledTimes(1);
    const forwarder = setErrorResponseTracker.mock.calls[0][0];
    expect(createErrorHandler.mock.calls[0][0].captureException).toBe(forwarder);
    // Until startServer runs initErrorTracking the tracker is the disabled
    // one, so forwarding does nothing rather than throw.
    expect(() => forwarder(new Error("boom"), { status: 500 })).not.toThrow();
  });

  test("a started server reports a 5xx to error tracking", async () => {
    const { app, startServer } = await import("../index.js");
    // Memory sessions, no port opened and no signal handlers left behind.
    vi.stubEnv("REDIS_URL", "");
    vi.stubEnv("REDIS_HOST", "");
    const listen = vi.spyOn(app, "listen").mockReturnValue(/** @type {any} */ ({}));
    const signals = vi.spyOn(process, "on").mockReturnValue(process);

    await startServer();
    signals.mockRestore();
    listen.mockRestore();
    vi.unstubAllEnvs();
    const error = new Error("from a started server");
    setErrorResponseTracker.mock.calls[0][0](error, { status: 500 });

    expect(captureException).toHaveBeenCalledWith(error, { status: 500 });
    // The database connections the started server opened.
    await (await import("../db/postgres.js")).closePostgres();
    await (await import("../db/prisma.js")).disconnectPrisma();
  });
});
