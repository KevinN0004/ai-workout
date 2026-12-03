/**
 * Claude Code's UserPromptSubmit hook, run from .claude/settings.json, which
 * knip cannot see: hence this file's entry in knip.jsonc. Prints a note naming
 * the skill of the first rule in RULES with a keyword in the prompt, which
 * Claude Code adds to the context, and exits 0 even on input it cannot parse.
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
  // The skills CLAUDE.md's trigger table named and this list lacked, moved here on
  // 2026-12-01 with the table's own terms, less any a substring would misread
  // ("form" sits inside "information", "review pr" inside "review process") or an
  // earlier rule already claims ("code review"). After the process rules above,
  // before the general ones below.
  {
    skill: "github:code-review",
    keywords: ["check diff", "pre-merge", "before merging", "review branch"]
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
      "button",
      "modal",
      "card component",
      "navbar",
      "sidebar",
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
  { skill: "fonts", keywords: ["font", "typeface", "typography selection"] },
  {
    skill: "stitch",
    keywords: ["stitch", "mockup", "wireframe", "prototype", "generate ui design", "design with ai"]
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
    keywords: ["skillui", "install skill", "add skill", "skill manager", "npx skills add"]
  },
  {
    skill: "awesome-design",
    keywords: [
      "awesome skills",
      "find skill",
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

const rl = createInterface({ input: process.stdin, terminal: false });
let raw = "";
rl.on("line", (line) => {
  raw += line;
});
rl.on("close", () => {
  try {
    const data = JSON.parse(raw);
    const prompt = (data.prompt || "").toLowerCase();

    for (const { skill, keywords } of RULES) {
      if (keywords.some((kw) => prompt.includes(kw))) {
        process.stdout.write(
          `[SKILL-ROUTER] Your task matches the skill: ${skill}.\n` +
            `You MUST invoke Skill('${skill}') before generating any other response.\n`
        );
        break;
      }
    }
  } catch {
    // Silent failure — never block Claude
  }
  process.exit(0);
});
