import { describe, expect, test } from "vitest";
import { safeHref } from "../safeHref";

describe("safeHref", () => {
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
    ["   ", ""],
    [undefined, ""],
    [null, ""]
  ])("%j becomes %j", (value, expected) => {
    expect(safeHref(value)).toBe(expected);
  });
});
