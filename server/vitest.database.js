// The server suite's databases: the configured one's name with `_test` and the
// worker's number, so a run leaves development data alone. Vitest runs the default
// export once before the tests; vitest.setup.js points each worker at its own.
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

// A test database's name ends in `_test`, or `_test_` and a worker's number.
const TEST_NAME = /_test(_\d+)?$/;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", ""]);
const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "db/postgres");
// Postgres's "invalid_catalog_name": the database asked for does not exist.
const NO_SUCH_DATABASE = "3D000";

/**
 * Refuses to run the server suite against anything but a local database server.
 *
 * The suite creates a database on the server it is given, and several suites run
 * `prisma.appUser.deleteMany({})` with no `where`, which cascades to every
 * workout, meal log, metric, calorie entry, plan and saved exercise. On a shared
 * server that would add a database to someone else's host, or empty a `_test`
 * database that other people use.
 *
 * It deliberately has no escape hatch: an env var to bypass it would be set by
 * the same person, in the same file, under the same time pressure that causes
 * the mistake.
 *
 * @param {string} rawUrl The configured URL. An empty one passes, so the suites
 *   that never touch Postgres still run.
 */
export const assertLocalDatabase = (rawUrl) => {
  if (!rawUrl) return;
  let host;
  try {
    // The postgres:// scheme parses fine with the WHATWG URL parser.
    host = new URL(rawUrl.trim()).hostname.toLowerCase();
  } catch {
    // postgres.js has its own fallback for a URL too malformed to parse. A URL
    // we cannot read is one whose host we cannot vouch for, so refuse rather
    // than guess -- failing closed is the whole point of this function.
    throw new Error(
      "Refusing to run the server test suite: DATABASE_URL could not be parsed, so its host " +
        "cannot be verified as local. Fix the URL in server/.env, or point it at localhost."
    );
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `Refusing to run the server test suite against a non-local database (host: ${host}). ` +
        "The suite creates a database on that server and empties its tables. " +
        "Point DATABASE_URL at localhost in server/.env before running tests."
    );
  }
};

/**
 * The suite's database URL: `rawUrl` with `_test` on its database name, unless
 * the name already ends as a test database's does. With no name Postgres uses the user's, so the suite
 * uses that plus `_test`. An empty or unreadable value comes back as it was, for
 * the guard and the connection to report.
 *
 * @param {string} rawUrl
 * @returns {string}
 */
export const testDatabaseUrl = (rawUrl) => {
  const value = rawUrl.trim();
  if (!value) return "";
  let url;
  try {
    url = new URL(value);
  } catch {
    return value;
  }
  const name = decodeURIComponent(url.pathname.slice(1));
  if (TEST_NAME.test(name)) return value;
  url.pathname = `/${name || decodeURIComponent(url.username) || "postgres"}_test`;
  return url.href;
};

/**
 * One worker's database URL: the suite's, with the worker's number after `_test`.
 * Empty and unreadable values come back as testDatabaseUrl leaves them.
 *
 * @param {string} rawUrl
 * @param {number | string} worker Vitest's VITEST_POOL_ID, from 1 to maxWorkers.
 * @returns {string}
 */
export const workerDatabaseUrl = (rawUrl, worker) => {
  const value = testDatabaseUrl(rawUrl);
  let url;
  try {
    url = new URL(value);
  } catch {
    return value;
  }
  const name = decodeURIComponent(url.pathname.slice(1)).replace(TEST_NAME, "");
  url.pathname = `/${name}_test_${worker}`;
  return url.href;
};

/**
 * Creates the database `url` names when the server does not have it: UTF8 from
 * the empty template, so it matches CI whatever the cluster's own encoding is.
 *
 * @param {typeof import("pg").Client} Client
 * @param {string} url
 * @returns {Promise<boolean>} False when no server let us in.
 */
const ensureDatabase = async (Client, url) => {
  const probe = new Client({ connectionString: url });
  try {
    await probe.connect();
    return true;
  } catch (error) {
    const { code, message } = /** @type {NodeJS.ErrnoException} */ (error);
    if (code !== NO_SUCH_DATABASE) {
      process.stderr.write(
        `[test database] cannot connect to Postgres (${code || message}), so the tests that need ` +
          "it will fail. Check that it is running and that DATABASE_URL matches it.\n"
      );
      return false;
    }
  } finally {
    await probe.end();
  }

  const adminUrl = new URL(url);
  const name = decodeURIComponent(adminUrl.pathname.slice(1));
  adminUrl.pathname = "/postgres";
  const admin = new Client({ connectionString: adminUrl.href });
  await admin.connect();
  try {
    await admin.query(
      `create database ${admin.escapeIdentifier(name)} encoding 'UTF8' template template0`
    );
  } finally {
    await admin.end();
  }
  return true;
};

/**
 * Vitest's globalSetup: creates and migrates one database per worker before any
 * test runs. Each is migrated rather than copied from a template, because a copy
 * drops the database's own settings, the UTC time zone among them.
 *
 * @param {{ config: { maxWorkers: number } }} project
 */
export default async function globalSetup(project) {
  dotenv.config({ quiet: true });
  // Matches prisma.js's own resolution order.
  const configured = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
  // Before anything is opened: a server that is not local gets no database.
  assertLocalDatabase(configured);
  if (!configured.trim()) return;

  // Imported here, not above: vitest.setup.js imports this file in every worker,
  // and a module loaded there is cached before a test file can mock it.
  const { Client, Pool } = await import("pg");
  const { applyMigrations } = await import("./src/db/postgresMigrations.js");
  // One at a time: two databases cannot be created from template0 at once.
  for (let worker = 1; worker <= project.config.maxWorkers; worker += 1) {
    const url = workerDatabaseUrl(configured, worker);
    if (!(await ensureDatabase(Client, url))) return;

    const pool = new Pool({ connectionString: url });
    try {
      await applyMigrations({ pool, migrationsDir: MIGRATIONS_DIR, log: () => {} });
    } finally {
      await pool.end();
    }
  }
}
