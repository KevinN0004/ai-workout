import { describe, expect, test } from "vitest";
import { COMMON_PASSWORDS } from "../commonPasswords.js";
import { PASSWORD_MIN_LENGTH, newPasswordProblem } from "../passwordPolicy.js";

// The rules a new password meets: sign-up and a password change. A password
// being checked at sign-in is never held to them, so an account made under an
// older rule still signs in.

const EMAIL = "sam.lifter@example.test";
const TOO_SHORT = "Use at least 12 characters.";
const TOO_COMMON = "That password is too common. Choose one that's harder to guess.";
const HAS_EMAIL_NAME = "Don't include your email name in your password.";

describe("newPasswordProblem", () => {
  test("accepts a long, uncommon password", () => {
    expect(newPasswordProblem("violet-kettle-harbour", EMAIL)).toBe("");
  });

  test("the minimum is 12 characters", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(12);
    expect(newPasswordProblem("violet-kett", EMAIL)).toBe(TOO_SHORT);
    expect(newPasswordProblem("violet-kettl", EMAIL)).toBe("");
  });

  test("refuses a password over 256 characters", () => {
    expect(newPasswordProblem("violet-kettle-".repeat(19), EMAIL)).toBe(
      "Use at most 256 characters."
    );
    expect(newPasswordProblem("v".repeat(4) + "iolet-kettle".repeat(21), EMAIL)).toBe("");
  });

  test("refuses an entry of the common list, whatever its case", () => {
    expect(newPasswordProblem("q1w2e3r4t5y6", EMAIL)).toBe(TOO_COMMON);
    expect(newPasswordProblem("Q1W2E3R4T5Y6", EMAIL)).toBe(TOO_COMMON);
  });

  test("refuses a password with fewer than 4 different characters", () => {
    expect(newPasswordProblem("111111111111", EMAIL)).toBe(TOO_COMMON);
    expect(newPasswordProblem("abcabcabcabc", EMAIL)).toBe(TOO_COMMON);
    expect(newPasswordProblem("abcdabcdabcd", EMAIL)).toBe("");
  });

  test("refuses a password holding the email name, whatever its case", () => {
    expect(newPasswordProblem("my-Sam.Lifter-2026", EMAIL)).toBe(HAS_EMAIL_NAME);
  });

  // A short email name turns up inside ordinary words, so it is not checked.
  test("ignores an email name under 4 characters", () => {
    expect(newPasswordProblem("jo-violet-kettle", "jo@example.test")).toBe("");
    expect(newPasswordProblem("joe-violet-kettle", "joe@example.test")).toBe("");
    expect(newPasswordProblem("joey-violet-kettle", "joey@example.test")).toBe(HAS_EMAIL_NAME);
  });

  test("checks length before anything else", () => {
    expect(newPasswordProblem("sam.lifter", EMAIL)).toBe(TOO_SHORT);
  });
});

describe("the common list", () => {
  test("holds only lower-cased entries the length rule lets through", () => {
    expect(COMMON_PASSWORDS.length).toBeGreaterThan(1000);
    for (const entry of COMMON_PASSWORDS) {
      expect(entry.length).toBeGreaterThanOrEqual(PASSWORD_MIN_LENGTH);
      expect(entry).toBe(entry.toLowerCase());
    }
  });
});
