/**
 * Claude Code's UserPromptSubmit hook, run from .claude/settings.json, which knip cannot
 * see: hence this file's entry in knip.jsonc. Prints a note naming the skill of the first
 * rule in RULES with a keyword in the prompt, unless the prompt is a background task's or
 * subagent's hand-back, and exits 0 even on input it cannot parse.
 */
import { createInterface } from "node:readline";

const RULES = [
  {
    skill: "superpowers:systematic-debugging",
    keywords: ["bug", "error", "fail", "failing", "broken", "not working", "exception", "crash"]
  },
  {
    skill: "superpowers:brainstorming",
    keywords: [
      "build me",
      "create a",
      "add feature",
      "new feature",
      "how should we build",
      "i want to build",
      "i want to add",
      "i want to create"
    ]
  },
  {
    skill: "superpowers:writing-plans",
    keywords: [
      "write a plan",
      "create a plan",
      "implementation plan",
      "architecture plan",
      "how should we approach",
      "make a spec"
    ]
  },
  {
    skill: "superpowers:requesting-code-review",
    keywords: [
      "review this",
      "review my",
      "code review",
      "pull request",
      "pr review",
      "check my code"
    ]
  },
  {
    skill: "superpowers:verification-before-completion",
    keywords: [
      "i'm done",
      "i am done",
      "finished implementing",
      "ready to merge",
      "ready to ship",
      "can we ship",
      "mark complete"
    ]
  },
  // Named-tool rules: after the process rules above, before the general ones below.
  // A keyword matches as a substring of the lowercased prompt, so a bare word that
  // sits inside another ("form" in "information", "prototype" in "Object.prototype")
  // is left out, and a phrase an earlier rule claims is not repeated.
  {
    skill: "github:code-review",
    keywords: ["check diff", "pre-merge review", "review branch"]
  },
  {
    skill: "impeccable",
    keywords: ["impeccable", "audit design", "polish ui", "critique layout", "design anti-pattern"]
  },
  {
    skill: "ui-ux-pro-max",
    keywords: [
      "ui-ux-pro-max",
      "design system",
      "ui style",
      "professional ui",
      "reasoning rules",
      "button style",
      "style the button",
      "modal design",
      "modal layout",
      "card component",
      "navbar design",
      "sidebar layout",
      "table component"
    ]
  },
  {
    skill: "taste",
    keywords: [
      "taste skill",
      "anti-slop",
      "premium frontend",
      "boilerplate ui",
      "generic design",
      "design quality"
    ]
  },
  {
    skill: "fonts",
    keywords: [
      "pick a font",
      "font pairing",
      "google fonts",
      "variable font",
      "typeface",
      "typography selection"
    ]
  },
  {
    skill: "stitch",
    keywords: [
      "stitch",
      "mockup",
      "wireframe",
      "ui prototype",
      "clickable prototype",
      "generate ui design",
      "design with ai"
    ]
  },
  {
    skill: "21st-dev",
    keywords: [
      "21st.dev",
      "component registry",
      "pre-built component",
      "ai component",
      "copy component"
    ]
  },
  {
    skill: "playwright",
    keywords: ["playwright", "e2e test", "end-to-end test", "browser automation"]
  },
  {
    skill: "skillui",
    keywords: ["skillui", "install a skill", "add a skill from", "skill manager", "npx skills add"]
  },
  {
    skill: "awesome-design",
    keywords: [
      "awesome skills",
      "find a skill for",
      "discover skill",
      "skill collection",
      "browse skills"
    ]
  },
  {
    skill: "frontend",
    keywords: ["/frontend", "run frontend workflow", "design and implement", "polish and verify"]
  },
  {
    skill: "context7-mcp",
    keywords: [
      "how do i use",
      "what is the api for",
      "library docs",
      "framework docs",
      "api syntax",
      "check the docs for"
    ]
  },
  {
    skill: "codebase-memory-mcp",
    keywords: [
      "find where",
      "search the codebase",
      "where is",
      "which files",
      "where does",
      "what calls",
      "what imports"
    ]
  },
  {
    skill: "frontend-design",
    keywords: [
      "build a ui",
      "build a page",
      "build a component",
      "create a component",
      "make it look better",
      "redesign",
      "new page",
      "new component"
    ]
  },
  {
    skill: "superpowers:test-driven-development",
    keywords: ["write tests for", "add tests", "unit tests", "tdd this", "test driven"]
  }
];

// A hand-back reaches this hook as a prompt: a background task's carries the
// <task-notification> tag, a subagent's carries "[Subagent hand-back]". Its text
// often says "fail" or "error", but it names no task to route. A marker counts
// anywhere in the prompt, so a person who pastes one gets no note: a lost hint,
// never a wrong one.
const HAND_BACK_MARKERS = ["<task-notification>", "[subagent hand-back]"];

const rl = createInterface({ input: process.stdin, terminal: false });
let raw = "";
rl.on("line", (line) => {
  raw += line;
});
rl.on("close", () => {
  try {
    const data = JSON.parse(raw);
    const prompt = (data.prompt || "").toLowerCase();

    if (!HAND_BACK_MARKERS.some((marker) => prompt.includes(marker))) {
      for (const { skill, keywords } of RULES) {
        if (keywords.some((kw) => prompt.includes(kw))) {
          process.stdout.write(
            `[SKILL-ROUTER] Your task matches the skill: ${skill}.\n` +
              `You MUST invoke Skill('${skill}') before generating any other response.\n` +
              "If no skill by that name is available, continue without it.\n"
          );
          break;
        }
      }
    }
  } catch {
    // Silent failure — never block Claude
  }
  process.exit(0);
});
