import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

// scripts/skill-router.mjs is the UserPromptSubmit hook and the one list of skill
// triggers. It runs here as Claude Code runs it: a JSON prompt on stdin, a note on stdout.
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
    ["pre-merge review of the swaps branch", "github:code-review"],
    ["polish ui on the settings page", "impeccable"],
    ["set up a design system", "ui-ux-pro-max"],
    ["this looks like boilerplate ui", "taste"],
    ["pick a typeface", "fonts"],
    ["sketch a wireframe", "stitch"],
    ["grab one from 21st.dev", "21st-dev"],
    ["write an e2e test", "playwright"],
    ["install a skill for charts", "skillui"],
    ["Pick a Typeface", "fonts"],
    ["style the button on the plans page", "ui-ux-pro-max"],
    ["pick a font for the hero", "fonts"],
    ["make a clickable prototype", "stitch"],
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

  test.each([
    ["a prompt no rule matches", "thanks, that reads well"],
    // "form" is not a trigger: as a substring it would match "information".
    ["a bare word that only sits inside another", "update the information panel"],
    ["a modal bug that no skill keyword names", "the modal does not close on Escape"],
    ["a button that is not about its design", "the save button throws on submit"],
    ["Object.prototype, not a prototype", "Object.prototype check in units.js"],
    ["fontFamily, not a font choice", "check the fontFamily in base.css"],
    ["work on the router itself", "add skill trigger for Strava to the router"],
    ["a merge gate, not a review", "run the gates before merging"],
    ["a red pre-merge check, not a review", "pre-merge checks are red"],
    [
      "a hand-back that reports a failure",
      '<task-notification>\n<task-id>b0ej05rba</task-id>\n<status>completed</status>\n<summary>Background command "Watch main\'s CI" completed (exit code 1)</summary>\n</task-notification>'
    ],
    [
      "a hand-back after a preamble",
      "Note from the harness.\n[Subagent hand-back] The build failed with an error."
    ],
    [
      "a subagent's hand-back that reports a failure",
      '[Subagent hand-back] The text below is the final report of a subagent this session delegated to.\n  Status: DONE. Step 2 (red): exit 1, "3 failed | 38 passed (41)".'
    ],
    ["a phrase only the removed agentdb rule matched", "remember this for later"]
  ])("prints nothing for %s", (_label, prompt) => {
    const { stdout, status } = run(JSON.stringify({ prompt }));

    expect(status).toBe(0);
    expect(stdout).toBe("");
  });

  test("says to carry on when the named skill is not installed", () => {
    // The skills it names live outside the repository, so a fresh clone can lack them.
    const { stdout } = run(JSON.stringify({ prompt: "the page crashes on load" }));

    expect(stdout).toContain("If no skill by that name is available, continue without it.");
  });

  test("prints nothing and exits 0 on input it cannot parse", () => {
    const { stdout, status } = run("not json");

    expect(status).toBe(0);
    expect(stdout).toBe("");
  });
});
