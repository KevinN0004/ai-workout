import { describe, expect, test, vi } from "vitest";
import { NUL_REFUSED_MESSAGE, refuseNulInJson, refuseNulInUrl } from "../refuseNulCharacters.js";

// The NUL refusals on their own: the reviver express.json parses bodies with,
// and the URL middleware. index.nulCharacters.test.js covers their wiring.

const NUL = String.fromCharCode(0);

/** @param {string} text */
const parse = (text) => JSON.parse(text, refuseNulInJson);

describe("refuseNulInJson", () => {
  test.each([
    ["a string value", JSON.stringify({ name: `a${NUL}b` })],
    ["a nested string", JSON.stringify({ profile: { firstName: `Jo${NUL}` } })],
    ["a string in an array", JSON.stringify({ exercises: ["Squat", `Bench${NUL}`] })],
    ["a key", JSON.stringify({ [`na${NUL}me`]: "Jo" })],
    ["a top-level string", JSON.stringify(`x${NUL}`)]
  ])("throws on NUL in %s, with the refusal as its message", (_label, text) => {
    expect(() => parse(text)).toThrow(new SyntaxError(NUL_REFUSED_MESSAGE));
  });

  test("leaves every other value as JSON.parse gives it", () => {
    const body = {
      name: "Jo",
      // The six characters of an escape written out as text, not a NUL.
      notes: "\\u0000 is how JSON writes it",
      count: 0,
      done: false,
      missing: null,
      sets: [{ reps: 5 }]
    };

    expect(parse(JSON.stringify(body))).toEqual(body);
  });
});

describe("refuseNulInUrl", () => {
  /** @param {string} originalUrl */
  const handle = (originalUrl) => {
    const res = { status: vi.fn(), json: vi.fn() };
    res.status.mockReturnValue(res);
    const next = vi.fn();
    refuseNulInUrl(
      /** @type {import("express").Request} */ (/** @type {unknown} */ ({ originalUrl })),
      /** @type {import("express").Response} */ (/** @type {unknown} */ (res)),
      next
    );
    return { res, next };
  };

  test.each([
    ["in the path", "/api/dashboard/workouts/%00"],
    ["in the query", "/api/mealdb/search?q=a%00"]
  ])("answers 400 to an encoded NUL %s", (_label, url) => {
    const { res, next } = handle(url);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: NUL_REFUSED_MESSAGE });
    expect(next).not.toHaveBeenCalled();
  });

  test.each([
    ["an ordinary URL", "/api/dashboard/workouts/abc?limit=5"],
    ["an encoded percent sign before 00, which decodes to text", "/api/mealdb/search?q=%2500"]
  ])("passes %s on", (_label, url) => {
    const { res, next } = handle(url);

    expect(next).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();
  });
});
