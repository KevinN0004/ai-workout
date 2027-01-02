/**
 * Pins the outside services' addresses index.js uses when their variables are
 * unset, and the OpenAQ key it sends. Only a lookup shows either, so a fresh app
 * is imported with the addresses empty and every request it sends is recorded.
 */
import request from "supertest";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { prisma } from "../db/prisma.js";
import { signUp } from "./signUp.js";

const EMAIL = "upstream-addresses@example.test";
const PROFILE = {
  firstName: "Robin",
  lastName: "Hale",
  age: 34,
  heightCm: 172,
  weightKg: 68,
  sex: "Non-binary",
  activity: "Light"
};

beforeAll(async () => {
  await prisma.appUser.deleteMany({ where: { email: EMAIL } });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await prisma.appUser.deleteMany({ where: { email: EMAIL } });
  await prisma.$disconnect();
});

describe("the outside services' addresses", () => {
  test("default to the real services, and OpenAQ is sent its key", async () => {
    // Empty rather than deleted, so dotenv cannot fill them from a .env.
    vi.stubEnv("OPENAQ_BASE_URL", "");
    vi.stubEnv("WGER_BASE_URL", "");
    vi.stubEnv("MEALDB_BASE_URL", "");
    vi.stubEnv("OPENAQ_API_KEY", "upstream-test-key");
    vi.resetModules();
    const { app } = await import("../index.js");
    const agent = request.agent(app);
    await signUp(agent, EMAIL, PROFILE);
    /** @type {{ url: string, key: unknown }[]} */
    const sent = [];
    // The app calls fetch; supertest does not, so this sees only its lookups.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, options) => {
        sent.push({ url: String(url), key: options?.headers?.["X-API-Key"] });
        return new Response("{}", { status: 200 });
      })
    );

    await agent.get("/api/air-quality/current?latitude=40&longitude=-75");
    await agent.get("/api/wger/exercises");
    await agent.get("/api/mealdb/search?query=rice");

    /** @param {string} address */
    const sentTo = (address) => sent.find(({ url }) => url.startsWith(address));
    expect(sentTo("https://api.openaq.org/v3/locations?")?.key).toBe("upstream-test-key");
    expect(sentTo("https://wger.de/api/v2/")).toBeDefined();
    expect(sentTo("https://www.themealdb.com/api/json/v1/1/search.php?")).toBeDefined();
  });
});
