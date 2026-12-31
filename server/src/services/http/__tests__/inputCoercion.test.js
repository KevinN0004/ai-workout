// The cleaners every route and service reads untrusted text and numbers with.
import { describe, expect, test } from "vitest";
import { cleanHttpUrl } from "../inputCoercion.js";

// The links the app renders as <a href>: only http and https survive, so a
// stored javascript: or data: URL never reaches a page.
describe("cleanHttpUrl", () => {
  test.each([
    ["https://wger.de/media/video.mp4", "https://wger.de/media/video.mp4"],
    ["http://example.com/a", "http://example.com/a"],
    ["  https://example.com/a  ", "https://example.com/a"],
    ["HTTPS://EXAMPLE.COM/A", "HTTPS://EXAMPLE.COM/A"],
    ["javascript:alert(1)", ""],
    ["JavaScript:alert(1)", ""],
    ["java\tscript:alert(1)", ""],
    ["data:text/html,<script>alert(1)</script>", ""],
    ["/media/video.mp4", ""],
    ["not a url", ""],
    ["", ""],
    [null, ""],
    [42, ""]
  ])("%j becomes %j", (value, expected) => {
    expect(cleanHttpUrl(value, 320)).toBe(expected);
  });

  test("cuts to the length before it checks", () => {
    const long = `https://example.com/${"a".repeat(400)}`;

    expect(cleanHttpUrl(long, 320)).toBe(long.slice(0, 320));
  });
});
