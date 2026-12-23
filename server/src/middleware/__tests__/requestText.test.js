import { describe, expect, test, vi } from "vitest";
import { NUL_REFUSED_MESSAGE, reviveRequestText, refuseNulInUrl } from "../requestText.js";

// The request-text checks on their own: the reviver express.json parses bodies
// with, and the URL middleware. index.requestText.test.js covers their wiring.

const NUL = String.fromCharCode(0);
// Built from their codes: a lone half typed into a source file does not survive.
const HIGH = String.fromCharCode(0xd83e);
const LOW = String.fromCharCode(0xdd57);
const EMOJI = HIGH + LOW;
const REPLACEMENT = String.fromCharCode(0xfffd);

/** @param {string} text */
const parse = (text) => JSON.parse(text, reviveRequestText);

describe("reviveRequestText", () => {
  test.each([
    ["a string value", JSON.stringify({ name: `a${NUL}b` })],
    ["a nested string", JSON.stringify({ profile: { firstName: `Jo${NUL}` } })],
    ["a string in an array", JSON.stringify({ exercises: ["Squat", `Bench${NUL}`] })],
    ["a key", JSON.stringify({ [`na${NUL}me`]: "Jo" })],
    ["a top-level string", JSON.stringify(`x${NUL}`)]
  ])("throws on NUL in %s, with the refusal as its message", (_label, text) => {
    expect(() => parse(text)).toThrow(new SyntaxError(NUL_REFUSED_MESSAGE));
  });

  test.each([
    ["a lone high surrogate", `Jo${HIGH}`, `Jo${REPLACEMENT}`],
    ["a lone low surrogate", `${LOW}Jo`, `${REPLACEMENT}Jo`],
    ["two halves in the wrong order", `a${LOW}${HIGH}b`, `a${REPLACEMENT}${REPLACEMENT}b`],
    ["a lone half beside a whole pair", `${EMOJI}${HIGH}`, `${EMOJI}${REPLACEMENT}`]
  ])("replaces %s in a string with U+FFFD", (_label, sent, kept) => {
    const text = JSON.stringify({ name: sent, profile: { muscles: [sent] }, top: [sent] });

    expect(parse(text)).toEqual({ name: kept, profile: { muscles: [kept] }, top: [kept] });
  });

  test("keeps a whole surrogate pair, an emoji, as it is", () => {
    expect(parse(JSON.stringify({ name: `Salad ${EMOJI}` }))).toEqual({ name: `Salad ${EMOJI}` });
  });

  test("still refuses NUL in a string that also holds a lone surrogate", () => {
    expect(() => parse(JSON.stringify({ name: `${HIGH}${NUL}` }))).toThrow(
      new SyntaxError(NUL_REFUSED_MESSAGE)
    );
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
