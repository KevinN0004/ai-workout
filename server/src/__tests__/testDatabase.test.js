// Each server test worker has its own database, named after the configured one,
// so `npm test` never empties the development accounts. vitest.database.js derives
// those URLs and refuses a database server that is not local.
import { describe, expect, test } from "vitest";
import { assertLocalDatabase, testDatabaseUrl, workerDatabaseUrl } from "../../vitest.database.js";
import { prisma } from "../db/prisma.js";

describe("testDatabaseUrl", () => {
  test.each([
    [
      "adds _test to the database name",
      "postgresql://u:p@127.0.0.1:55432/ai_workout",
      "postgresql://u:p@127.0.0.1:55432/ai_workout_test"
    ],
    [
      "keeps a name that already ends in _test",
      "postgres://u:p@localhost:5432/ai_workout_test",
      "postgres://u:p@localhost:5432/ai_workout_test"
    ],
    [
      "keeps the query string and an encoded password",
      "postgresql://u:p%40ss@localhost:5432/app?sslmode=disable",
      "postgresql://u:p%40ss@localhost:5432/app_test?sslmode=disable"
    ],
    [
      "names a URL with no database after its user, as Postgres would",
      "postgresql://me@localhost:5432",
      "postgresql://me@localhost:5432/me_test"
    ],
    [
      "keeps a worker's database name",
      "postgres://u:p@localhost:5432/app_test_3",
      "postgres://u:p@localhost:5432/app_test_3"
    ],
    ["leaves an empty value empty", "", ""],
    ["leaves a value it cannot parse alone", "not a url", "not a url"]
  ])("%s", (_label, input, expected) => {
    expect(testDatabaseUrl(input)).toBe(expected);
  });

  test("gives the same answer when applied twice", () => {
    const once = testDatabaseUrl("postgresql://u:p@localhost/app");

    expect(testDatabaseUrl(once)).toBe(once);
  });
});

describe("workerDatabaseUrl", () => {
  test.each([
    ["app", "app_test_2"],
    ["app_test", "app_test_2"],
    ["app_test_4", "app_test_2"]
  ])("gives worker 2 of %s the database %s", (name, expected) => {
    expect(workerDatabaseUrl(`postgresql://u:p@localhost:5432/${name}`, 2)).toBe(
      `postgresql://u:p@localhost:5432/${expected}`
    );
  });

  test.each(["", "not a url"])("leaves %j alone", (value) => {
    expect(workerDatabaseUrl(value, 1)).toBe(value);
  });

  // The setup file, seen from inside a worker: the client the suites use is on
  // this worker's database, in the time zone the migrations set.
  test("is where this worker's queries go", async () => {
    const [row] = /** @type {Array<{ name: string, zone: string }>} */ (
      await prisma.$queryRaw`select current_database()::text as name, current_setting('TimeZone') as zone`
    );

    expect(row.name).toMatch(new RegExp(`_test_${process.env.VITEST_POOL_ID}$`));
    expect(row.zone).toBe("UTC");
  });
});

describe("assertLocalDatabase", () => {
  test.each(["postgresql://u:p@localhost:5432/app", "postgresql://u:p@127.0.0.1:55432/app", ""])(
    "accepts %j",
    (url) => {
      expect(() => assertLocalDatabase(url)).not.toThrow();
    }
  );

  test("refuses a server that is not local, naming its host", () => {
    expect(() => assertLocalDatabase("postgresql://u:p@db.example.com:5432/app")).toThrow(
      /non-local database \(host: db\.example\.com\)/
    );
  });

  test("refuses a URL whose host it cannot read", () => {
    expect(() => assertLocalDatabase("not a url")).toThrow(/could not be parsed/);
  });
});
