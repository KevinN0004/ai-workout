import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

// What the app's real logger writes for a weather request that carries the
// visitor's coordinates: the request line from requestContext.js and the
// rate-limit line from index.js, through the app index.js builds. pino is the
// real one, wrapped only so it writes to an array instead of stdout.
//
// The coordinates are out of range, so the route answers 400 from validation
// and never reaches Open-Meteo; the log lines are written either way.

// The lines start empty, so the list is cast to the parsed lines pushed into it.
const { lines } = vi.hoisted(() => ({ lines: /** @type {Array<Record<string, unknown>>} */ ([]) }));

vi.mock("pino", async (importOriginal) => {
  // importOriginal takes the module's type only as a type argument, which
  // JavaScript cannot pass, so it is cast to pino's.
  const actual = /** @type {typeof import("pino")} */ (await importOriginal());
  const realPino = actual.default;
  const sink = { write: (/** @type {string} */ line) => lines.push(JSON.parse(line)) };
  /**
   * @param {import("pino").LoggerOptions} options
   */
  const capturing = (options) => realPino(options, sink);
  capturing.stdTimeFunctions = realPino.stdTimeFunctions;
  return { ...actual, default: capturing };
});

const WEATHER_PATH = "/api/weather/recommendation";
const WEATHER_URL = `${WEATHER_PATH}?latitude=140.712776&longitude=-74.005974`;

// Assigned, never deleted, before the import: index.js calls dotenv.config()
// at module scope, and dotenv fills in a key that is absent.
const ENV = { LOG_LEVEL: "info", API_RATE_LIMIT_MAX: "1" };

/** @type {import("node:http").Server} */
let server;
/** @type {string} */
let baseUrl;

beforeAll(async () => {
  vi.resetModules();
  const previous = Object.fromEntries(Object.keys(ENV).map((key) => [key, process.env[key]]));
  Object.assign(process.env, ENV);
  /** @type {import("express").Express} */
  let app;
  try {
    ({ app } = await import("../index.js"));
  } finally {
    // Assigning undefined stores the string "undefined", so an absent key is
    // deleted rather than assigned back.
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  // A server listening on a port reports its address as an AddressInfo.
  baseUrl = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;
});

afterAll(async () => {
  // A server's close answers with no value.
  await /** @type {Promise<void>} */ (new Promise((resolve) => server.close(() => resolve())));
});

describe("request logging in index.js", () => {
  test("no log line keeps the coordinates a weather request carries", async () => {
    const first = await fetch(`${baseUrl}${WEATHER_URL}`);
    const limited = await fetch(`${baseUrl}${WEATHER_URL}`);

    expect(first.status).toBe(400);
    expect(limited.status).toBe(429);

    const requestLines = lines.filter((line) => line.event === "http_request");
    const limitLines = lines.filter((line) => line.event === "rate_limited");
    expect(requestLines.map((line) => line.path)).toEqual([WEATHER_PATH, WEATHER_PATH]);
    expect(limitLines.map((line) => line.path)).toEqual([WEATHER_PATH]);
    for (const line of lines) {
      expect(JSON.stringify(line)).not.toMatch(/latitude|longitude|140\.71|74\.00/);
    }
  });
});

// The proxy hop line counts X-Forwarded-For entries so Render's proxy count can
// be read from its logs; it must never carry an address.
describe("the proxy hop line in index.js", () => {
  /** @param {Record<string, string>} headers */
  const health = (headers) => fetch(`${baseUrl}/api/health`, { headers });
  const hopLines = () => lines.filter((line) => line.event === "proxy_hops");

  test("logs each count of forwarded-for entries once, without the addresses", async () => {
    const chain = {
      "X-Forwarded-For": "203.0.113.7, 198.51.100.2",
      "CF-Connecting-IP": "203.0.113.7"
    };
    await health(chain);
    await health(chain);
    await health({ "X-Forwarded-For": "203.0.113.7" });

    const two = hopLines().filter((line) => line.forwardedForEntries === 2);
    const one = hopLines().filter((line) => line.forwardedForEntries === 1);
    expect(two).toEqual([
      expect.objectContaining({ forwardedForEntries: 2, cfConnectingIp: true, path: "/api/health" })
    ]);
    expect(one).toEqual([
      expect.objectContaining({ forwardedForEntries: 1, cfConnectingIp: false })
    ]);
    for (const line of hopLines()) {
      expect(JSON.stringify(line)).not.toMatch(/203\.0|198\.51/);
    }
  });

  test("stops after five counts, so forged headers cannot fill the log", async () => {
    for (let entries = 3; entries <= 12; entries += 1) {
      const header = Array.from({ length: entries }, (_, i) => `192.0.2.${i + 1}`).join(", ");
      await health({ "X-Forwarded-For": header });
    }

    const counts = hopLines().map((line) => line.forwardedForEntries);
    expect(counts).toHaveLength(5);
    expect(new Set(counts).size).toBe(5);
  });
});
