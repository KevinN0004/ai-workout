// Signs a supertest agent up for the server's integration tests, as the
// profile each test picks, and hands back the CSRF token for its writes.
import { expect } from "vitest";
import { getCsrf } from "./csrf.js";

/**
 * Signs `agent` up as `email` with `profile`, expects the 200, and returns the
 * CSRF token read after it. Written without a branch, because this file counts
 * toward the server's coverage although only tests call it.
 * @param {ReturnType<typeof import("supertest").agent>} agent
 * @param {string} email
 * @param {Record<string, unknown>} profile
 */
export const signUp = async (agent, email, profile) => {
  // The token first: supertest closes its shared server once no request is
  // pending, so a request built before another one finishes is sent to nothing.
  const csrfToken = await getCsrf(agent);
  const response = await agent
    .post("/api/auth/signup")
    .set("X-CSRF-Token", csrfToken)
    .send({ email, password: "StrongPass123!", profile });
  expect(response.status).toBe(200);
  return getCsrf(agent);
};
