import { describe, expect, test, vi } from "vitest";
import pino from "pino";
import express from "express";
import request from "supertest";
import { registerProgressionRoutes } from "../registerProgressionRoutes.js";
import { validateBody } from "../../../services/http/apiSchemaService.js";

// The progression routes' answers to what the wire cannot stage: a user row
// gone between the session check and the read, and a failure inside the
// handler. progression.integration.test.js runs everything else against real
// Postgres, so the dependencies are stubbed here.

const NOW = new Date("2026-11-09T12:00:00Z");

// The user holds the id the routes read, no user row or plan is found unless a
// test says so, and the logger is a real one that writes nothing.
/**
 * @param {Partial<Parameters<typeof registerProgressionRoutes>[1]>} [overrides]
 */
const buildApp = (overrides = {}) => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = /** @type {import("../../../services/auth/authUserService.js").AuthUser} */ ({
      id: "u-1"
    });
    req.log = pino({ level: "silent" });
    next();
  });
  registerProgressionRoutes(app, {
    requireAuth: (_req, _res, next) => next(),
    validateBody,
    findUserRow: async () => null,
    findNewestPlan: async () => null,
    listWeekDecisions: async () => ({}),
    listProgressionHistory: async () => [],
    saveDecision: vi.fn(),
    removeDecision: vi.fn(),
    ...overrides
  });
  return app;
};

/**
 * @param {import("express").Express} app
 */
const routes = (app) => [
  request(app).get("/api/dashboard/progression"),
  request(app)
    .put("/api/dashboard/progression/2026-11-09/lifts/leg%20press")
    .send({ decision: "undo" }),
  request(app).delete("/api/dashboard/progression/2026-11-09/week")
];

describe("the progression routes without a database", () => {
  test("a user row gone since the session check is a 404 on every route", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    try {
      const responses = await Promise.all(routes(buildApp()));
      expect(responses.map((response) => [response.status, response.body])).toEqual([
        [404, { error: "User not found." }],
        [404, { error: "User not found." }],
        [404, { error: "User not found." }]
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  test("a failure while loading the week is a 500 on every route", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    try {
      const app = buildApp({
        findUserRow: async () => {
          throw new Error("database down");
        }
      });
      const responses = await Promise.all(routes(app));
      expect(responses.map((response) => response.status)).toEqual([500, 500, 500]);
    } finally {
      vi.useRealTimers();
    }
  });
});

// The route reads its sessions from listProgressionHistory, not from the
// dashboard's capped list.
test("the week is built from listProgressionHistory's sessions", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-11T12:00:00Z") });
  try {
    const listProgressionHistory = vi.fn(async () => []);
    const app = buildApp({
      findUserRow: async () => /** @type {any} */ ({ profile: { notes: "" } }),
      listProgressionHistory
    });

    await request(app).get("/api/dashboard/progression?today=2026-11-11");

    expect(listProgressionHistory).toHaveBeenCalledWith({ userId: "u-1", since: "2026-10-12" });
  } finally {
    vi.useRealTimers();
  }
});

// A saved plan whose one day prescribes one lift, so its week is not null.
/** @type {Awaited<ReturnType<Parameters<typeof registerProgressionRoutes>[1]["findNewestPlan"]>>} */
const planWithLift = {
  id: "plan-1",
  createdAt: "2026-11-01T10:00:00.000Z",
  goal: "",
  equipment: [],
  duration: null,
  level: "Intermediate",
  injuries: "None",
  days: 1,
  environment: "",
  focuses: [],
  plan: "",
  payload: {
    version: 1,
    days: [
      {
        index: 0,
        weekday: "Monday",
        title: "Monday - Full body A",
        lines: [],
        prescriptions: [
          {
            name: "Seated cable row",
            sets: 3,
            reps: { min: 8, max: 10 },
            seconds: null,
            perSide: false,
            targetRpe: { min: 7, max: 8 }
          }
        ]
      }
    ],
    notes: []
  }
};

// An answer reads the plan, the profile and the sessions once, and only the
// week's answers again after it saves.
test("an answer reads its inputs once and the week's answers twice", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-11T12:00:00Z") });
  try {
    const findNewestPlan = vi.fn(async () => planWithLift);
    const findUserRow = vi.fn(async () => /** @type {any} */ ({ profile: { notes: "" } }));
    const listProgressionHistory = vi.fn(async () => []);
    const listWeekDecisions = vi.fn(async () => ({}));
    const app = buildApp({
      findUserRow,
      findNewestPlan,
      listProgressionHistory,
      listWeekDecisions
    });

    const response = await request(app).delete("/api/dashboard/progression/2026-11-09/week");

    expect(response.status).toBe(200);
    expect(response.body.progression.weekStart).toBe("2026-11-09");
    expect(findNewestPlan).toHaveBeenCalledTimes(1);
    expect(findUserRow).toHaveBeenCalledTimes(1);
    expect(listProgressionHistory).toHaveBeenCalledTimes(1);
    expect(listWeekDecisions).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
