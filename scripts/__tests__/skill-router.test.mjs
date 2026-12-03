import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

// scripts/skill-router.mjs is the UserPromptSubmit hook and, since 2026-12-01,
// the one list of skill triggers (docs/specs/2026-12-01-repo-cleanup-design.md).
// It runs here as Claude Code runs it: a JSON prompt on stdin, a note on stdout.
const ROUTER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "skill-router.mjs");

const run = (input) => spawnSync(process.execPath, [ROUTER], { input, encoding: "utf8" });

// The skill the router names for `prompt`, or null when it names none.
const skillFor = (prompt) => {
  const { stdout, status } = run(JSON.stringify({ prompt }));
  expect(status).toBe(0);
  return stdout.match(/matches the skill: (\S+)\.\n/)?.[1] ?? null;
};

describe("skill-router", () => {
  test.each([
    ["the page crashes on load", "superpowers:systematic-debugging"],
    ["i want to build a streak counter", "superpowers:brainstorming"],
    ["write a plan for the cache", "superpowers:writing-plans"],
    ["please review this change", "superpowers:requesting-code-review"],
    ["is it ready to merge", "superpowers:verification-before-completion"],
    ["check diff of the branch", "github:code-review"],
    ["polish ui on the settings page", "impeccable"],
    ["set up a design system", "ui-ux-pro-max"],
    ["this looks like boilerplate ui", "taste"],
    ["pick a typeface", "fonts"],
    ["sketch a wireframe", "stitch"],
    ["grab one from 21st.dev", "21st-dev"],
    ["write an e2e test", "playwright"],
    ["install skill packs", "skillui"],
    ["browse skills for charts", "awesome-design"],
    ["/frontend the plans page", "frontend"],
    ["how do i use zod refine", "context7-mcp"],
    ["where is the session store", "codebase-memory-mcp"],
    ["redesign the summary card", "frontend-design"],
    ["add tests for units.js", "superpowers:test-driven-development"]
  ])("%s -> %s", (prompt, skill) => {
    expect(skillFor(prompt)).toBe(skill);
  });

  test("a bug comes first, whatever else the prompt names", () => {
    expect(skillFor("fix the failing playwright test in the modal")).toBe(
      "superpowers:systematic-debugging"
    );
  });

  test("the process rules come before the named-tool rules", () => {
    expect(skillFor("i want to build a design system")).toBe("superpowers:brainstorming");
  });

  test("the named-tool rules come before the general ones", () => {
    expect(skillFor("how do i use playwright traces")).toBe("playwright");
  });

  test("names nothing for a prompt no rule matches", () => {
    expect(skillFor("thanks, that reads well")).toBeNull();
  });

  test("names nothing for a bare word that only sits inside another", () => {
    // "form" is not a trigger: as a substring it would match "information".
    expect(skillFor("update the information panel")).toBeNull();
  });

  test("names no skill that is not installed", () => {
    // agentdb-vector-search was a rule until 2026-12-01, for a skill never installed.
    expect(skillFor("remember this for later")).toBeNull();
  });

  test("prints nothing and exits 0 on input it cannot parse", () => {
    const { stdout, status } = run("not json");

    expect(status).toBe(0);
    expect(stdout).toBe("");
  });
});
