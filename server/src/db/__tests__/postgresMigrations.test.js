import { describe, expect, test, vi } from "vitest";
import { applyMigrations } from "../postgresMigrations.js";

/**
 * @param {unknown} sql
 */
const firstWord = (sql) => String(sql).trim().split(/\s+/)[0].toLowerCase();

/**
 * Records which connection every statement ran on. `pool.query` is tagged
 * "pool"; each `pool.connect()` hands back a distinctly tagged client. That
 * distinction is the point: a transaction split across "pool" calls is exactly
 * the defect under test.
 * @param {{ failOnSqlContaining?: string | null }} [options]
 */
const createFakePool = ({ failOnSqlContaining = null } = {}) => {
  /** @type {Array<{ tag: string, verb: string, text: string }>} */
  const calls = [];
  /** @type {Array<ReturnType<typeof makeClient>>} */
  const checkedOut = [];
  let seq = 0;

  /**
   * @param {string} tag
   */
  const makeClient = (tag) => ({
    tag,
    released: false,
    /**
     * @param {unknown} sql
     * @returns {Promise<{ rowCount: number, rows: object[] }>}
     */
    query: async (sql) => {
      const text = String(sql);
      calls.push({ tag, verb: firstWord(text), text });
      if (failOnSqlContaining && text.includes(failOnSqlContaining)) {
        throw new Error("migration boom");
      }
      if (text.includes("from schema_migrations")) return { rowCount: 0, rows: [] };
      return { rowCount: 0, rows: [] };
    },
    release() {
      this.released = true;
    }
  });

  const poolClient = makeClient("pool");

  return {
    calls,
    checkedOut,
    query: (/** @type {unknown} */ sql) => poolClient.query(sql),
    connect: async () => {
      seq += 1;
      const client = makeClient(`client-${seq}`);
      checkedOut.push(client);
      return client;
    }
  };
};

const readFile = async () => "create table demo (id int);";
const readdir = async () => ["001_demo.sql"];

describe("applyMigrations", () => {
  test("runs begin, migration, and commit on one checked-out connection", async () => {
    const pool = createFakePool();

    const applied = await applyMigrations({
      pool,
      migrationsDir: "/migrations",
      log: () => {},
      fs: { readdir, readFile }
    });

    expect(applied).toEqual(["001_demo.sql"]);
    // The defect: without an explicit checkout the transaction has no
    // guaranteed connection and the rollback can be a no-op.
    expect(pool.checkedOut).toHaveLength(1);

    const txTag = pool.checkedOut[0].tag;
    const txVerbs = pool.calls.filter((c) => c.tag === txTag).map((c) => c.verb);
    expect(txVerbs).toEqual(["begin", "create", "insert", "commit"]);

    expect(pool.calls.some((c) => c.tag === "pool" && c.verb === "begin")).toBe(false);
    expect(pool.checkedOut[0].released).toBe(true);
  });

  test("rolls back on the same connection and rethrows when a migration fails", async () => {
    const pool = createFakePool({ failOnSqlContaining: "create table demo" });

    await expect(
      applyMigrations({
        pool,
        migrationsDir: "/migrations",
        log: () => {},
        fs: { readdir, readFile }
      })
    ).rejects.toThrow("migration boom");

    const txTag = pool.checkedOut[0].tag;
    const txVerbs = pool.calls.filter((c) => c.tag === txTag).map((c) => c.verb);
    expect(txVerbs).toEqual(["begin", "create", "rollback"]);
    expect(txVerbs).not.toContain("commit");
    expect(pool.checkedOut[0].released).toBe(true);
  });

  test("skips migrations already recorded in schema_migrations", async () => {
    const pool = createFakePool();
    pool.query = async (sql) => {
      const text = String(sql);
      pool.calls.push({ tag: "pool", verb: firstWord(text), text });
      if (text.includes("from schema_migrations")) return { rowCount: 1, rows: [{}] };
      return { rowCount: 0, rows: [] };
    };

    const applied = await applyMigrations({
      pool,
      migrationsDir: "/migrations",
      log: () => {},
      fs: { readdir, readFile }
    });

    expect(applied).toEqual([]);
    expect(pool.checkedOut).toHaveLength(0);
  });

  // The default `log` is the only production path: apply-postgres-migrations.js
  // is its one non-test caller and passes no log. Every test above injects one,
  // so nothing here noticed when the default was briefly writing to stderr.
  test("writes progress to stdout by default", async () => {
    const pool = createFakePool();
    /** @type {string[]} */
    const out = [];
    /** @type {string[]} */
    const err = [];
    const outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      out.push(String(chunk));
      return true;
    });
    const errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      err.push(String(chunk));
      return true;
    });

    // Restore before asserting: a failing expect() while stdout is stubbed would
    // swallow Vitest's own diff output.
    try {
      await applyMigrations({
        pool,
        migrationsDir: "/migrations",
        fs: { readdir, readFile }
      });
    } finally {
      outSpy.mockRestore();
      errSpy.mockRestore();
    }

    expect(out.join("")).toContain("[postgres:migrate] applied 001_demo.sql\n");
    expect(err.join("")).not.toContain("[postgres:migrate]");
  });
});
