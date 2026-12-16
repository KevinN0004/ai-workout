import request from "supertest";
import { describe, expect, test } from "vitest";
import { app } from "../index.js";

// An /api path no route matches is a missing endpoint, and the client reads
// every /api answer as JSON. Express's default 404 is an HTML page, which the
// client cannot read, so index.js answers these itself.

// Any matching pair passes the CSRF check, which compares the cookie with the
// header and nothing else.
const CSRF = "not-found-test-token";

describe("an /api path no route matches", () => {
  test.each(["/api/does-not-exist", "/api/auth/nope", "/api"])(
    "GET %s answers 404 with a JSON error",
    async (path) => {
      const response = await request(app).get(path);

      expect(response.status).toBe(404);
      expect(response.headers["content-type"]).toContain("application/json");
      expect(response.body).toEqual({ error: "Not found." });
    }
  );

  test("a POST past the CSRF check answers the same", async () => {
    const response = await request(app)
      .post("/api/does-not-exist")
      .set("Cookie", `csrfToken=${CSRF}`)
      .set("x-csrf-token", CSRF)
      .send({});

    expect(response.status).toBe(404);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(response.body).toEqual({ error: "Not found." });
  });

  // The CSRF check runs first, so an unknown path is not told apart from a
  // real one by a caller without a token.
  test("a POST without a CSRF token is still refused first", async () => {
    const response = await request(app).post("/api/does-not-exist").send({});

    expect(response.status).toBe(403);
  });

  test("a path that only starts with the letters api is left alone", async () => {
    const response = await request(app).post("/apix");

    expect(response.status).toBe(404);
    expect(response.headers["content-type"]).not.toContain("application/json");
  });
});
