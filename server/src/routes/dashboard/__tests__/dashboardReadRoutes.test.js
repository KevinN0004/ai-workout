import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { registerDashboardReadRoutes } from "../registerDashboardReadRoutes.js";
import { createDashboardCollectionService } from "../../../services/dashboard/dashboardCollectionService.js";
import { buildDashboard } from "../../../services/dashboard/dashboardDataBuildersService.js";
import { cleanText, toNullableNumber } from "../../../services/http/inputCoercion.js";

// The dashboard read routes over the real collection service, with only the
// repository reader stubbed: what this pins is which collections each route
// asks the database for. collectionReads.integration.test.js covers the same
// routes against Postgres.

/** @type {import("vitest").Mock} */
let loadCollectionPage;
/** @type {import("vitest").Mock} */
let findUserWithDashboard;

const paginatedPaths = [
  "/api/dashboard/workout-sessions",
  "/api/dashboard/meal-logs",
  "/api/dashboard/progress-metrics"
];

// requireAuth hands the routes the user row alone, as the real one does; the
// full user comes from findUserWithDashboard.
// The user stands in for requireAuth's, holding the id the routes read, and the
// mapper keeps the two fields they read, so it is cast through unknown.
/** @param {{ user?: object }} [options] */
const buildApp = ({ user = { id: "u-1" } } = {}) => {
  const service = createDashboardCollectionService({
    cleanText,
    toNullableNumber,
    defaultLimit: 50,
    maxLimit: 200,
    loadCollectionPage,
    buildDashboard
  });
  const app = express();
  registerDashboardReadRoutes(app, {
    ...service,
    findUserWithDashboard,
    mapDbDocToUser:
      /** @type {Parameters<typeof registerDashboardReadRoutes>[1]["mapDbDocToUser"]} */ (
        /** @type {unknown} */ (
          (/** @type {{ userId: string, dashboard: unknown }} */ doc) => ({
            id: doc.userId,
            dashboard: doc.dashboard
          })
        )
      ),
    requireAuth: (req, _res, next) => {
      req.user = /** @type {import("../../../services/auth/authUserService.js").AuthUser} */ (user);
      next();
    }
  });
  return app;
};

beforeEach(() => {
  loadCollectionPage = vi.fn(async ({ collection }) => ({
    items: [{ id: `${collection}-1` }],
    total: 1
  }));
  findUserWithDashboard = vi.fn(async (userId) => ({ userId, dashboard: {} }));
});

describe("the paginated routes", () => {
  // Each collection is a findMany and a count, so loading all three to answer
  // with one ran four queries for nothing.
  test.each([
    ["/api/dashboard/workout-sessions", "workoutSessions", "createdAt"],
    ["/api/dashboard/meal-logs", "mealLogs", "loggedAt"],
    ["/api/dashboard/progress-metrics", "progressMetrics", "loggedAt"]
  ])("%s reads only its own collection", async (path, collection, sortField) => {
    const response = await request(buildApp()).get(`${path}?limit=5&offset=10`);

    expect(response.status).toBe(200);
    expect(loadCollectionPage).toHaveBeenCalledTimes(1);
    expect(loadCollectionPage).toHaveBeenCalledWith({
      collection,
      userId: "u-1",
      sortField,
      limit: 5,
      offset: 10
    });
    expect(response.body).toEqual({
      [collection]: [{ id: `${collection}-1` }],
      pagination: { total: 1, limit: 5, offset: 10, source: "collection" }
    });
  });

  test("reads the default first page when the query names none", async () => {
    await request(buildApp()).get("/api/dashboard/meal-logs");

    expect(loadCollectionPage).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 50, offset: 0 })
    );
  });

  // requireAuth always supplies a user with an id; without one the loader
  // answers an empty page rather than query for nobody.
  test("answers an empty page, without a query, for a user with no id", async () => {
    const response = await request(buildApp({ user: {} })).get("/api/dashboard/workout-sessions");

    expect(response.body).toEqual({
      workoutSessions: [],
      pagination: { total: 0, limit: 0, offset: 0, source: "collection" }
    });
    expect(loadCollectionPage).not.toHaveBeenCalled();
  });

  test.each(paginatedPaths)(
    "%s refuses a limit above the maximum, without a read",
    async (path) => {
      const response = await request(buildApp()).get(`${path}?limit=5000`);

      expect(response.status).toBe(400);
      expect(loadCollectionPage).not.toHaveBeenCalled();
    }
  );
});

describe("GET /api/dashboard", () => {
  test("still reads all three collections", async () => {
    const response = await request(buildApp()).get("/api/dashboard");

    expect(response.status).toBe(200);
    const collections = loadCollectionPage.mock.calls.map(([args]) => args.collection);
    expect(collections.sort()).toEqual(["mealLogs", "progressMetrics", "workoutSessions"]);
  });

  test("answers empty collections, without a query, for a user with no id", async () => {
    findUserWithDashboard = vi.fn(async () => ({ dashboard: {} }));

    const response = await request(buildApp()).get("/api/dashboard");

    expect(response.body.dashboard.workoutSessions).toEqual([]);
    expect(response.body.pagination.mealLogs).toEqual({
      total: 0,
      limit: 0,
      offset: 0,
      source: "collection"
    });
    expect(loadCollectionPage).not.toHaveBeenCalled();
  });

  // req.user has no dashboard, and buildDashboard would turn that into an
  // empty one without complaint, so the plans must come from the full load.
  test("takes the dashboard from the full load of the signed-in user", async () => {
    const plan = { id: "p-1", plan: "Monday: squat 5x5" };
    findUserWithDashboard = vi.fn(async (userId) => ({ userId, dashboard: { plans: [plan] } }));

    const response = await request(buildApp()).get("/api/dashboard");

    expect(response.status).toBe(200);
    expect(findUserWithDashboard).toHaveBeenCalledWith("u-1");
    expect(response.body.dashboard.plans).toEqual([plan]);
  });

  test("answers 404 when the account is gone by the time it is loaded", async () => {
    findUserWithDashboard = vi.fn(async () => null);

    const response = await request(buildApp()).get("/api/dashboard");

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: "User not found." });
    expect(loadCollectionPage).not.toHaveBeenCalled();
  });
});

describe("a failed read", () => {
  test.each(["/api/dashboard", ...paginatedPaths])("%s answers a masked 500", async (path) => {
    loadCollectionPage = vi.fn(async () => {
      throw new Error('relation "meal_logs" does not exist');
    });

    const response = await request(buildApp()).get(path);

    expect(response.status).toBe(500);
    expect(JSON.stringify(response.body)).not.toMatch(/meal_logs/);
  });
});
