// Runs in every worker before its test file: refuses a database server that is
// not local, then points the worker at its own test database
// (vitest.database.js).
import dotenv from "dotenv";
import { assertLocalDatabase, workerDatabaseUrl } from "./vitest.database.js";

dotenv.config({ quiet: true });

// Matches prisma.js's own resolution order.
const configured = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";

assertLocalDatabase(configured);

// Test files import prisma.js after this file, and dotenv leaves a key that is
// already set, so the worker reads and writes only its own database.
if (configured) {
  process.env.DATABASE_URL = workerDatabaseUrl(configured, process.env.VITEST_POOL_ID || 1);
}
