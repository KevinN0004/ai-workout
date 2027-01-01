/**
 * Pins that a save the database refuses is answered with a masked 500. The
 * meal-log and progress-metric routes catch their own errors, so one that did
 * not answer would leave the request open.
 */
import express from "express";
import request from "supertest";
import { describe, expect, test, vi } from "vitest";
import { registerMealAndMetricRoutes } from "../registerMealAndMetricRoutes.js";
import {
  mealLogBodySchema,
  progressMetricBodySchema,
  validateBody
} from "../../../../services/http/apiSchemaService.js";
import {
  buildMealLogEntry,
  buildProgressMetricEntry
} from "../../../../services/dashboard/dashboardDataBuildersService.js";

/** @typedef {import("../../../../services/auth/authUserService.js").AuthUser} AuthUser */

const refuse = async () => {
  throw new Error('relation "progress_metrics" does not exist');
};

// The routes with both saves failing. The reads after a save are never reached,
// and requireAuth's user holds only the id the routes read.
const buildApp = () => {
  const app = express();
  app.use(express.json());
  registerMealAndMetricRoutes(app, {
    requireAuth: (req, _res, next) => {
      req.user = /** @type {AuthUser} */ (/** @type {unknown} */ ({ id: "u-1" }));
      next();
    },
    validateBody,
    mealLogBodySchema,
    progressMetricBodySchema,
    buildMealLogEntry,
    buildProgressMetricEntry,
    saveMealLogWithDailySync: refuse,
    saveProgressMetric: refuse,
    findUserWithDashboard: vi.fn(),
    mapDbDocToUser: vi.fn(),
    buildDashboardResponse: vi.fn()
  });
  return app;
};

describe("a save the database refuses", () => {
  test.each([
    ["/api/dashboard/meal-logs", { date: "2026-04-01", name: "Rice bowl", calories: 400 }],
    ["/api/dashboard/progress-metrics", { date: "2026-04-01", weightLb: 170 }]
  ])("%s answers a masked 500", async (path, body) => {
    const response = await request(buildApp()).post(path).send(body);

    expect(response.status).toBe(500);
    expect(response.body.error).toBe("Server error.");
  });
});
