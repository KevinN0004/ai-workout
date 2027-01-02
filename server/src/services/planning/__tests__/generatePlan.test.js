import { describe, expect, test } from "vitest";
import { candidatesFor, generatePlan, prescribe, readInput } from "../generatePlan.js";
import { buildPlanPayload } from "../planPayloadService.js";
import { isRestDay } from "../../../../../client/src/lib/plans.js";

// The rule-based plan generator. Each describe block is one step of the spec
// (docs/specs/2026-11-03-rule-based-plans-design.md, "The generator"), with its
// tables as cases. scripts/evals/__tests__/generatePlan.gate.test.mjs checks the
// invariants across every combination of planner answers.
//
// Each weekday looked up is one the plan schedules, and each finisher read is on
// a day that has one, so each is cast as found.
/** @typedef {import("../generatePlan.js").PlanInput} PlanInput */
/** @typedef {import("../generatePlan.js").PlanDay} PlanDay */
/** @typedef {import("../generatePlan.js").ChosenExercise} ChosenExercise */
/** @typedef {import("../exerciseLibrary.js").Exercise} Exercise */

/** @param {Partial<PlanInput>} [overrides] */
const input = (overrides = {}) => ({
  goal: "Build lean strength and energy",
  environment: "Home",
  equipment: ["Dumbbells", "Adjustable bench"],
  level: "Intermediate",
  days: 3,
  duration: 45,
  injuries: "None",
  focuses: [],
  health: {},
  age: null,
  ...overrides
});

/** @param {Partial<PlanInput>} overrides */
const trainingDays = (overrides) => generatePlan(input(overrides)).week.filter((d) => d.type);
/**
 * @param {string} text
 * @param {string} weekday
 */
const dayLines = (text, weekday) => {
  const days = buildPlanPayload(text).days;
  return days.find((day) => day.weekday === weekday)?.lines ?? [];
};

describe("step 1: reading the input", () => {
  test.each([
    ["Build lean strength and energy", "lean"],
    ["Fat loss + conditioning", "fat-loss"],
    ["Mobility", "mobility"],
    ["Recovery", "recovery"],
    ["Cardio", "cardio"],
    ["Lose some fat before summer", "fat-loss"],
    ["Weight loss", "fat-loss"],
    ["Train for a half marathon run", "cardio"],
    ["Build endurance", "cardio"],
    ["Get my mobility back", "mobility"],
    ["Recovery after surgery", "recovery"],
    ["Get stronger", "lean"],
    ["", "lean"]
  ])("reads the goal %j as the %s track", (goal, track) => {
    expect(readInput(input({ goal })).track).toBe(track);
  });

  test("a Strength focus on the lean track is the strength focus", () => {
    expect(readInput(input({ focuses: ["Strength"] })).strengthFocus).toBe(true);
    expect(readInput(input({ goal: "Cardio", focuses: ["Strength"] })).strengthFocus).toBe(false);
    expect(readInput(input()).strengthFocus).toBe(false);
  });

  test.each([
    ["Beginner", "beginner"],
    ["advanced", "advanced"],
    [" INTERMEDIATE ", "intermediate"],
    ["Expert", "intermediate"],
    ["", "intermediate"]
  ])("reads the level %j as %s", (level, expected) => {
    expect(readInput(input({ level })).level).toBe(expected);
  });

  test("reads the areas from the injuries answer, and pregnancy from the screen", () => {
    expect(readInput(input({ injuries: "Wrist/Elbow" })).areas).toEqual(["wrist", "elbow"]);
    expect(readInput(input({ health: { pregnant: true } })).areas).toEqual(["pregnancy"]);
    expect(readInput(input()).areas).toEqual([]);
  });

  test.each([["condition"], ["symptoms"], ["supervised"], ["pregnant"]])(
    "a yes to %s is light-to-moderate mode",
    (question) => {
      expect(readInput(input({ health: { [question]: true } })).lightMode).toBe(true);
    }
  );

  test("no yes, or no screen at all, is not light-to-moderate mode", () => {
    expect(readInput(input({ health: { condition: false } })).lightMode).toBe(false);
    expect(readInput(input({ health: undefined })).lightMode).toBe(false);
  });

  test.each([
    [65, true],
    [80, true],
    [64, false],
    [null, false],
    [undefined, false]
  ])("an age of %j is an older adult: %s", (age, older) => {
    expect(readInput(input({ age })).olderAdult).toBe(older);
  });

  test("reads the capabilities the labels supply", () => {
    expect(readInput(input()).capabilities).toEqual(["dumbbell", "bench"]);
  });
});

describe("step 2: the training weekdays", () => {
  test.each([
    [1, ["Wednesday"]],
    [2, ["Monday", "Thursday"]],
    [3, ["Monday", "Wednesday", "Friday"]],
    [4, ["Monday", "Tuesday", "Thursday", "Friday"]],
    [5, ["Monday", "Tuesday", "Wednesday", "Friday", "Saturday"]],
    [6, ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]],
    [7, ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]]
  ])("%i days train on %j", (days, weekdays) => {
    expect(trainingDays({ days }).map((day) => day.weekday)).toEqual(weekdays);
  });

  test("the week always has seven days, Monday first", () => {
    expect(generatePlan(input()).week.map((day) => day.weekday)).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday"
    ]);
  });
});

describe("step 3: the day types", () => {
  /** @type {Record<string, [Partial<PlanInput>, string[]]>} */
  const SEQUENCES = {
    "lean, intermediate": [
      { goal: "Build lean strength and energy", level: "Intermediate" },
      ["FB", "FB FB", "FB FB FB", "U L U L", "U L C U L", "P PL LG P PL LG", "P PL LG P PL LG M"]
    ],
    "lean, advanced": [
      { goal: "Build lean strength and energy", level: "Advanced" },
      ["FB", "FB FB", "FB FB FB", "U L U L", "U L C U L", "P PL LG P PL LG", "P PL LG P PL LG M"]
    ],
    "lean, beginner": [
      { goal: "Build lean strength and energy", level: "Beginner" },
      ["FB", "FB FB", "FB FB FB", "U L U L", "FB C FB FB M", "FB C FB E FB M", "FB C FB E FB M E"]
    ],
    "fat loss, intermediate": [
      { goal: "Fat loss + conditioning", level: "Intermediate" },
      ["FB", "FB FB", "FB FB FB", "U L C FB", "U L C U L", "U L C U L C", "U L C U L C M"]
    ],
    "fat loss, beginner": [
      { goal: "Fat loss + conditioning", level: "Beginner" },
      ["FB", "FB FB", "FB FB FB", "FB C FB C", "FB C FB C FB", "FB C FB C FB M", "FB C FB C FB M E"]
    ],
    cardio: [
      { goal: "Cardio", level: "Beginner" },
      [
        "FB",
        "FB FB",
        "FB C FB",
        "FB C FB C",
        "FB C FB C LC",
        "FB C FB C FB LC",
        "FB C FB C FB LC M"
      ]
    ],
    mobility: [
      { goal: "Mobility", level: "Advanced" },
      ["FB", "FB FB", "FB M FB", "FB M FB M", "FB M FB M M", "FB M FB M FB M", "FB M FB M FB M M"]
    ],
    recovery: [
      { goal: "Recovery", level: "Intermediate" },
      ["FB", "FB FB", "FB E FB", "FB E FB M", "FB E FB M E", "FB E FB M FB E", "FB E FB M FB E M"]
    ]
  };

  test.each(
    Object.entries(SEQUENCES).flatMap(([label, [overrides, rows]]) =>
      rows.map(
        (row, index) =>
          // One test.each case: the label, the days, the row and the planner's fields.
          /** @type {[string, number, string, Partial<PlanInput>]} */ ([
            label,
            index + 1,
            row,
            overrides
          ])
      )
    )
  )("%s, %i days: %s", (_label, days, row, overrides) => {
    expect(trainingDays({ ...overrides, days }).map((day) => day.type)).toEqual(row.split(" "));
  });

  test("the strength focus uses lean strength's sequences", () => {
    expect(trainingDays({ days: 6, focuses: ["Strength"] }).map((d) => d.type)).toEqual(
      "P PL LG P PL LG".split(" ")
    );
  });

  /** @type {[Partial<PlanInput>, number, string][]} */
  const FOCUS = [
    [{ level: "Intermediate" }, 3, "FB FB M"],
    [{ level: "Intermediate" }, 4, "U L FB M"],
    [{ level: "Intermediate" }, 5, "U L C FB M"],
    [{ level: "Intermediate" }, 6, "U L C U L M"],
    [{ level: "Beginner" }, 3, "FB FB M"],
    [{ level: "Beginner" }, 4, "U L FB M"],
    [{ level: "Beginner" }, 5, "FB C FB FB M"],
    [{ level: "Beginner" }, 6, "FB C FB E FB M"],
    [{ goal: "Fat loss + conditioning", level: "Advanced" }, 3, "FB FB M"],
    [{ goal: "Fat loss + conditioning", level: "Advanced" }, 4, "FB C FB M"],
    [{ goal: "Fat loss + conditioning", level: "Advanced" }, 5, "U L C FB M"],
    [{ goal: "Fat loss + conditioning", level: "Advanced" }, 6, "U L C U L M"],
    [{ goal: "Fat loss + conditioning", level: "Beginner" }, 3, "FB FB M"],
    [{ goal: "Fat loss + conditioning", level: "Beginner" }, 4, "FB C FB M"],
    [{ goal: "Fat loss + conditioning", level: "Beginner" }, 5, "FB C FB M FB"],
    [{ goal: "Fat loss + conditioning", level: "Beginner" }, 6, "FB C FB C FB M"],
    [{ goal: "Cardio" }, 3, "FB C FB"],
    [{ goal: "Cardio" }, 4, "FB C FB M"],
    [{ goal: "Cardio" }, 5, "FB C FB M LC"],
    [{ goal: "Cardio" }, 6, "FB C FB M FB LC"],
    [{ level: "Intermediate" }, 7, "P PL LG P PL LG M"],
    [{ level: "Intermediate" }, 2, "FB FB"]
  ];

  test.each(FOCUS)("a Mobility focus with %j at %i days: %s", (overrides, days, row) => {
    expect(trainingDays({ ...overrides, days, focuses: ["Mobility"] }).map((d) => d.type)).toEqual(
      row.split(" ")
    );
  });

  test("a Recovery focus works as a Mobility focus does", () => {
    expect(trainingDays({ days: 4, focuses: ["Recovery"] }).map((d) => d.type)).toEqual(
      "U L FB M".split(" ")
    );
  });

  test("where the focus leaves the sequence, strength days end with stretches", () => {
    const plan = generatePlan(input({ days: 2, focuses: ["Mobility"] }));
    expect(dayLines(plan.text, "Monday").some((line) => /^- .*stretch/i.test(line))).toBe(true);
    const plain = generatePlan(input({ days: 2 }));
    expect(dayLines(plain.text, "Monday").some((line) => /^- .*stretch/i.test(line))).toBe(false);
  });

  test("the two closing stretches are different ones", () => {
    const plan = generatePlan(input({ days: 2, focuses: ["Mobility"] }));
    const stretches = dayLines(plan.text, "Monday").filter((line) => /stretch/i.test(line));

    expect(stretches).toHaveLength(2);
    expect(stretches[1]).not.toBe(stretches[0]);
  });

  test("full-body days alternate A and B", () => {
    expect(trainingDays({ days: 3 }).map((day) => day.title)).toEqual([
      "Full body A",
      "Full body B",
      "Full body A"
    ]);
  });

  test("a split day is titled for its type", () => {
    expect(trainingDays({ days: 4 }).map((day) => day.title)).toEqual([
      "Upper body",
      "Lower body",
      "Upper body",
      "Lower body"
    ]);
  });
});

describe("step 4: the slots and the session's length", () => {
  /**
   * @param {Partial<PlanInput>} overrides
   * @param {string} [weekday]
   */
  const exercisesOn = (overrides, weekday = "Monday") =>
    /** @type {PlanDay} */ (
      generatePlan(input(overrides)).week.find((day) => day.weekday === weekday)
    ).exercises;

  test("a full-body day puts a leg, a push, a hinge and a pull first", () => {
    expect(exercisesOn({}).map((e) => e.pattern)).toEqual([
      "squat",
      "horizontal-push",
      "hinge",
      "horizontal-pull"
    ]);
  });

  test.each([
    [15, 4, true],
    [30, 4, true],
    [44, 4, false],
    [45, 4, false],
    [60, 6, false],
    [90, 8, false],
    [180, 8, false]
  ])("a %i-minute lean session holds %i exercises, supersets %s", (duration, count, paired) => {
    const day = generatePlan(input({ duration })).week[0];
    expect(day.exercises).toHaveLength(count);
    expect(day.supersets).toBe(paired);
  });

  test("the strength focus fills fewer, longer slots", () => {
    expect(exercisesOn({ duration: 60, focuses: ["Strength"] })).toHaveLength(4);
    expect(exercisesOn({ duration: 90, focuses: ["Strength"] })).toHaveLength(7);
  });

  test("fat loss fills more, shorter slots", () => {
    expect(exercisesOn({ duration: 60, goal: "Fat loss + conditioning" })).toHaveLength(8);
  });

  test("other strength days hold at least three", () => {
    const day = generatePlan(input({ days: 4, duration: 15 })).week[0];
    expect(day.type).toBe("U");
    expect(day.exercises).toHaveLength(3);
  });

  // The cardio block's minutes come out of the lifting time: without it, a
  // 60-minute lean session holds six.
  test("a cardio-track strength day holds fewer lifts to fit its cardio block", () => {
    expect(exercisesOn({ goal: "Cardio", duration: 60 })).toHaveLength(5);
  });

  test("a mobility day writes its first two exercises as main lifts", () => {
    const plan = generatePlan(input({ goal: "Mobility", days: 3 }));
    const [first, second] = plan.week[2].exercises;
    const lines = dayLines(plan.text, "Wednesday");

    expect(lines.slice(lines.indexOf("Main lifts:") + 1, lines.indexOf("Accessories:"))).toEqual([
      expect.stringContaining(`${first.name}: `),
      expect.stringContaining(`${second.name}: `)
    ]);
  });

  test("supersets are written in pairs", () => {
    const lines = dayLines(generatePlan(input({ duration: 30 })).text, "Monday");
    expect(lines.filter((line) => /^- A[12]\. /.test(line))).toHaveLength(2);
    expect(lines.filter((line) => /^- B[12]\. /.test(line))).toHaveLength(2);
  });

  test("past the slot list, it repeats from the top", () => {
    const day = generatePlan(input({ days: 4, duration: 180 })).week[1];
    expect(day.type).toBe("L");
    expect(day.exercises.map((e) => e.pattern)).toEqual([
      "squat",
      "hinge",
      "single-leg",
      "glutes-calves",
      "core",
      "squat",
      "hinge",
      "single-leg"
    ]);
  });

  test("an older adult gets balance work on full-body days, whatever the length", () => {
    const patterns = exercisesOn({ age: 70, duration: 30 }).map((e) => e.pattern);
    expect(patterns).toContain("balance");
    expect(exercisesOn({ duration: 30 }).map((e) => e.pattern)).not.toContain("balance");
  });

  test("a mobility day holds mobility, balance and core work", () => {
    const day = generatePlan(input({ goal: "Mobility", days: 3 })).week[2];
    expect(day.type).toBe("M");
    expect(day.exercises.map((e) => e.pattern)).toEqual(
      expect.arrayContaining(["mobility", "balance", "core"])
    );
  });
});

describe("step 5: choosing an exercise", () => {
  /**
   * @param {string} id
   * @param {string} pattern
   * @param {string[]} [needs]
   * @param {string} [level]
   * @param {Partial<Exercise>} [extra]
   */
  const ex = (id, pattern, needs = [], level = "beginner", extra = {}) => ({
    id,
    name: id.replace(/-/g, " "),
    pattern,
    needs,
    level,
    flags: {},
    regressions: {},
    supine: false,
    ...extra
  });
  /**
   * @param {string} pattern
   * @param {string} prefix
   */
  const fill = (pattern, prefix) => [ex(`${prefix}-a`, pattern), ex(`${prefix}-b`, pattern)];
  /** @type {Exercise[]} */
  const base = [
    ...fill("horizontal-push", "push"),
    ...fill("hinge", "hinge"),
    ...fill("horizontal-pull", "pull"),
    ...fill("single-leg", "leg"),
    ...fill("core", "core"),
    ...fill("arms", "arm"),
    // The map would widen the literal to a string; impact is one of two.
    ...fill("conditioning", "cond").map((e) => ({ ...e, impact: /** @type {const} */ ("low") })),
    ...fill("balance", "bal"),
    ...fill("mobility", "mob")
  ];
  /**
   * @param {ReturnType<typeof ex>[]} squats
   * @param {Partial<PlanInput>} [overrides]
   */
  const firstSquat = (squats, overrides = {}) =>
    generatePlan(input({ days: 1, ...overrides }), [...squats, ...base]).week[2].exercises[0];

  test("skips an entry that needs equipment the input lacks", () => {
    const squats = [ex("barbell-squat", "squat", ["barbell"]), ex("goblet", "squat", ["dumbbell"])];
    expect(firstSquat(squats).id).toBe("goblet");
  });

  test("skips an entry above the input's level", () => {
    const squats = [ex("hard", "squat", [], "advanced"), ex("easy", "squat")];
    expect(firstSquat(squats).id).toBe("easy");
    expect(firstSquat(squats, { level: "Advanced" }).id).toBe("hard");
  });

  test("skips an entry that is avoid for an area", () => {
    const squats = [
      ex("jumpy", "squat", [], "beginner", { flags: { knee: "avoid" } }),
      ex("calm", "squat")
    ];
    expect(firstSquat(squats, { injuries: "Knee" }).id).toBe("calm");
    expect(firstSquat(squats).id).toBe("jumpy");
  });

  test("replaces a modify entry with its regression, with the cue", () => {
    const squats = [
      ex("deep", "squat", [], "beginner", {
        flags: { knee: "modify" },
        regressions: { knee: { id: "box", cue: "use a box" } }
      }),
      ex("box", "squat"),
      ex("other", "squat")
    ];
    const chosen = firstSquat(squats, { injuries: "Knee" });
    expect(chosen).toMatchObject({ id: "box", cue: "use a box", area: "knee", regressed: true });
  });

  test("skips a modify entry whose regression another area rules out", () => {
    const squats = [
      ex("deep", "squat", [], "beginner", {
        flags: { knee: "modify" },
        regressions: { knee: { id: "box", cue: "use a box" } }
      }),
      ex("box", "squat", [], "beginner", { flags: { hip: "avoid" } }),
      ex("wall", "squat")
    ];
    expect(firstSquat(squats, { injuries: "knee and hip" }).id).toBe("wall");
  });

  test("prefers an entry not used yet this week", () => {
    const squats = [ex("first", "squat"), ex("second", "squat")];
    const plan = generatePlan(input({ days: 2 }), [...squats, ...base]);
    expect(plan.week[0].exercises[0].id).toBe("first");
    expect(plan.week[3].exercises[0].id).toBe("second");
  });

  test("reuses an entry when nothing else fits", () => {
    const plan = generatePlan(input({ days: 2 }), [ex("only", "squat"), ...base]);
    expect(plan.week[3].exercises[0].id).toBe("only");
  });

  test("leaves a slot out when nothing fits, and the next slot takes its place", () => {
    const plan = generatePlan(input({ days: 1 }), base);
    const day = plan.week[2];
    expect(day.skipped).toContain("squat");
    expect(day.exercises.map((e) => e.pattern)).not.toContain("squat");
    expect(day.exercises).toHaveLength(4);
  });

  test("takes only low-impact conditioning for the knee, the hip and pregnancy", () => {
    const library = [
      ...base.filter((e) => e.pattern !== "conditioning"),
      ex("squat-a", "squat"),
      ex("hops", "conditioning", [], "beginner", { impact: "high" }),
      ex("steps", "conditioning", [], "beginner", { impact: "low" })
    ];
    /** @param {Partial<PlanInput>} overrides */
    const finisher = (overrides) =>
      /** @type {ChosenExercise} */ (
        generatePlan(input({ days: 1, ...overrides }), library).week[2].finisher
      ).id;
    expect(finisher({})).toBe("hops");
    expect(finisher({ injuries: "Knee" })).toBe("steps");
    expect(finisher({ health: { pregnant: true } })).toBe("steps");
  });
});

describe("step 6: the prescription", () => {
  /** @param {Partial<PlanInput> & { weekday?: string }} overrides */
  const main = (overrides) =>
    dayLines(generatePlan(input(overrides)).text, overrides.weekday ?? "Monday");
  /**
   * @param {string[]} lines
   * @param {string} heading
   */
  const lineAfter = (lines, heading) => lines[lines.indexOf(heading) + 1];
  // The dose a line prescribes: everything after its exercise name.
  /** @param {string} line */
  const doseOf = (line) => line.slice(line.indexOf(": ") + 2);

  test.each([
    [{}, "3 x 8-10 (Rest 90s, stop 2 reps short of failure)"],
    [{ level: "Beginner" }, "2 x 8-10 (Rest 90s, stop 3 reps short of failure)"],
    [{ level: "Advanced" }, "4 x 8-10 (Rest 90s, stop 2 reps short of failure)"],
    [{ focuses: ["Strength"] }, "3 x 5 (Rest 150-180s, stop 2 reps short of failure)"],
    [
      { focuses: ["Strength"], level: "Advanced" },
      "4 x 5 (Rest 150-180s, stop 2 reps short of failure)"
    ],
    [
      { focuses: ["Strength"], level: "Beginner" },
      "2 x 8-10 (Rest 90s, stop 3 reps short of failure)"
    ],
    [{ goal: "Fat loss + conditioning" }, "3 x 8-12 (Rest 90s, stop 2 reps short of failure)"],
    [{ goal: "Cardio" }, "2 x 6-10 (Rest 90s, stop 3 reps short of failure)"],
    [{ goal: "Cardio", level: "Beginner" }, "2 x 8-10 (Rest 90s, stop 3 reps short of failure)"],
    [{ goal: "Cardio", level: "Advanced" }, "3 x 6-10 (Rest 90s, stop 3 reps short of failure)"],
    [
      { goal: "Mobility" },
      "2 x 10-12 (Rest 60s, full range with a 3-second lowering, stop 3 reps short of failure)"
    ],
    [{ health: { condition: true } }, "3 x 8-10 (Rest 90s, stop 3 reps short of failure)"],
    [
      { health: { symptoms: true }, focuses: ["Strength"] },
      "3 x 8-10 (Rest 90s, stop 3 reps short of failure)"
    ],
    [{ days: 1, weekday: "Wednesday" }, "4 x 8-10 (Rest 90s, stop 2 reps short of failure)"],
    [
      { days: 1, weekday: "Wednesday", level: "Beginner" },
      "3 x 8-10 (Rest 90s, stop 3 reps short of failure)"
    ]
  ])("%j writes the first main lift as %s", (overrides, prescription) => {
    expect(doseOf(lineAfter(main(overrides), "Main lifts:"))).toBe(prescription);
  });

  test.each([
    [{}, "3 x 10-12 (Rest 60-90s, stop 1-2 reps short of failure)"],
    [{ level: "Beginner" }, "2 x 10-12 (Rest 60-90s, stop 3 reps short of failure)"],
    [{ focuses: ["Strength"] }, "3 x 8-10 (Rest 90s, stop 1-2 reps short of failure)"],
    [
      { goal: "Fat loss + conditioning" },
      "3 x 12-15 (Rest 45-60s, stop 1-2 reps short of failure)"
    ],
    [{ goal: "Cardio" }, "2 x 10-12 (Rest 60s, stop 2 reps short of failure)"]
  ])("%j writes the first accessory as %s", (overrides, prescription) => {
    expect(doseOf(lineAfter(main(overrides), "Accessories:"))).toBe(prescription);
  });

  test("a regressed main lift takes the accessory prescription, with its cue", () => {
    const lines = main({ injuries: "Knee" });
    expect(lineAfter(lines, "Main lifts:")).toBe(
      "- Dumbbell box squat: 3 x 10-12 (Rest 60-90s, stop 1-2 reps short of failure; knee: sit back to a box at a height that stays comfortable)"
    );
  });

  test("a wall sit is held, not repeated", () => {
    const plan = generatePlan(
      input({ equipment: ["Bodyweight only"], injuries: "Knee", level: "Beginner", duration: 30 })
    );
    const line = plan.text.split("\n").find((text) => text.includes("Wall sit"));
    expect(line).toMatch(/: 2 x 30-45 seconds \(Rest 60s\)$/);
  });

  test("core holds and stretches have their own doses", () => {
    const lines = dayLines(generatePlan(input({ goal: "Mobility", days: 3 })).text, "Wednesday");
    expect(lines.some((line) => /: 2 x 30 seconds( a side)?$/.test(line))).toBe(true);
    const older = dayLines(
      generatePlan(input({ goal: "Mobility", days: 3, age: 70 })).text,
      "Wednesday"
    );
    expect(older.some((line) => /: 2 x 45 seconds( a side)?$/.test(line))).toBe(true);
    expect(older.some((line) => /: 3 x 20-30 seconds a side$/.test(line))).toBe(true);
  });
});

describe("step 7: conditioning", () => {
  /** @param {Partial<PlanInput>} overrides */
  const hardDays = (overrides) =>
    generatePlan(input(overrides))
      .week.filter((day) => day.hard)
      .map((day) => day.weekday);

  test("a beginner gets at most two hard sessions", () => {
    expect(
      hardDays({ goal: "Fat loss + conditioning", level: "Beginner", days: 6 }).length
    ).toBeLessThanOrEqual(2);
  });

  test("anyone else gets at most three, never on consecutive days", () => {
    const days = hardDays({ goal: "Fat loss + conditioning", days: 7 });
    expect(days.length).toBeLessThanOrEqual(3);
    const order = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    const indexes = days.map((day) => order.indexOf(day));
    for (const [i, index] of indexes.entries()) {
      const next = indexes[(i + 1) % indexes.length];
      if (indexes.length > 1) expect((next - index + 7) % 7).not.toBe(1);
    }
  });

  test("a conditioning day opens with the level's interval block", () => {
    /** @param {string} level */
    const lines = (level) =>
      dayLines(generatePlan(input({ goal: "Cardio", days: 3, level })).text, "Wednesday");
    expect(lines("Beginner").join("\n")).toMatch(/8 x 30 seconds hard, 60 seconds easy/);
    expect(lines("Intermediate").join("\n")).toMatch(/10 x 1 minute hard, 1 minute easy/);
    expect(lines("Advanced").join("\n")).toMatch(/4 x 4 minutes hard, 3 minutes easy/);
  });

  test("fat loss ends every other strength day with intervals", () => {
    const overrides = { goal: "Fat loss + conditioning", days: 3 };
    const { text } = generatePlan(input(overrides));

    expect(hardDays(overrides)).toEqual(["Monday", "Friday"]);
    expect(dayLines(text, "Monday").at(-1)).toMatch(/ seconds hard, .*\(effort 7-9 out of 10\)$/);
  });

  /** @type {[string, Partial<PlanInput>, string, string][]} */
  const CLOSINGS = [
    [
      "conditioning",
      { goal: "Cardio" },
      "Wednesday",
      "- Easy cooldown: 5 minutes, then 2-3 stretches"
    ],
    ["mobility", { focuses: ["Mobility"] }, "Friday", "- Easy breathing: 5 minutes"]
  ];

  test.each(CLOSINGS)(
    "a %s day's closing line sits under the finisher heading",
    (_type, overrides, weekday, closing) => {
      const { text } = generatePlan(input(overrides));

      expect(dayLines(text, weekday).slice(-2)).toEqual(["Finisher/conditioning:", closing]);
    }
  );

  test("intervals never say Tabata, and say the effort", () => {
    const text = generatePlan(input({ goal: "Cardio", days: 3 })).text;
    expect(text).not.toMatch(/tabata/i);
    expect(text).toMatch(/effort 7-9 out of 10/);
  });

  test("light-to-moderate mode has no hard sessions", () => {
    expect(
      hardDays({ goal: "Fat loss + conditioning", days: 6, health: { supervised: true } })
    ).toEqual([]);
    const text = generatePlan(input({ goal: "Cardio", days: 3, health: { condition: true } })).text;
    expect(text).not.toMatch(/ hard,/);
  });

  test("a cardio-track strength day opens with its cardio block", () => {
    const lines = dayLines(
      generatePlan(input({ goal: "Cardio", days: 3, duration: 60 })).text,
      "Monday"
    );
    expect(lines[lines.indexOf("Cardio block:") + 1]).toMatch(
      /: 20 minutes at a steady pace you can talk at$/
    );
    expect(lines.indexOf("Cardio block:")).toBeLessThan(lines.indexOf("Main lifts:"));
  });

  // The rest days' walks make up what the week's training leaves short.
  test("the cardio block counts towards the week's aerobic minutes", () => {
    const [monday] = trainingDays({ goal: "Cardio", days: 3, duration: 60 });

    expect(monday.aerobicMinutes).toBe(20);
  });

  test("the cardio block is capped at half the session after the warm-up", () => {
    const lines = dayLines(
      generatePlan(input({ goal: "Cardio", days: 3, duration: 15 })).text,
      "Monday"
    );
    expect(lines[lines.indexOf("Cardio block:") + 1]).toMatch(/: 5 minutes at a steady pace/);
  });
});

describe("step 8: writing the day", () => {
  test("writes the spec's format for a full-body day", () => {
    const lines = dayLines(generatePlan(input()).text, "Monday");
    expect(lines).toEqual([
      "Warmup: 8 minutes - easy cardio to raise your temperature, then arm circles, hip circles and leg swings.",
      "- Ramp-up: Dumbbell goblet squat x 8 at about half your working weight, x 4 at about 70%.",
      "Main lifts:",
      "- Dumbbell goblet squat: 3 x 8-10 (Rest 90s, stop 2 reps short of failure)",
      "- Dumbbell bench press: 3 x 8-10 (Rest 90s, stop 2 reps short of failure)",
      "Accessories:",
      "- Dumbbell Romanian deadlift: 3 x 10-12 (Rest 60-90s, stop 1-2 reps short of failure)",
      "- Chest-supported dumbbell row: 3 x 10-12 (Rest 60-90s, stop 1-2 reps short of failure)",
      "Finisher/conditioning:",
      "- Brisk walk: 5 minutes at a steady pace you can talk at"
    ]);
  });

  // Seven days a week reaches the conditioning, mobility and strength days.
  const WEEK_GOALS = [
    "Build lean strength and energy",
    "Fat loss + conditioning",
    "Cardio",
    "Mobility",
    "Recovery"
  ];

  test.each(WEEK_GOALS)("every training day of a %s week opens with its warm-up", (goal) => {
    const { days } = buildPlanPayload(generatePlan(input({ goal, days: 7 })).text);

    for (const day of days.filter((d) => !isRestDay(d.lines))) {
      expect(day.lines[0]).toMatch(/^Warmup: \d+ minutes - /);
    }
  });

  // The week lists a day's exercises and the text writes them: one in the list
  // alone is planned and never shown.
  test.each(WEEK_GOALS)("every exercise of a %s week is written on its day", (goal) => {
    const plan = generatePlan(input({ goal, days: 7 }));

    for (const { weekday, exercises } of plan.week) {
      const written = dayLines(plan.text, weekday).join("\n");
      for (const { name } of exercises) expect(written).toContain(`${name}: `);
    }
  });

  test("headings name the weekday and the day type", () => {
    const days = buildPlanPayload(generatePlan(input()).text).days;
    expect(days.map((day) => day.title)).toEqual([
      "Monday - Full body A",
      "Tuesday",
      "Wednesday - Full body B",
      "Thursday",
      "Friday - Full body A",
      "Saturday",
      "Sunday"
    ]);
  });

  test("ramp-up sets come before a loaded lift only", () => {
    const text = generatePlan(input({ equipment: ["Bodyweight only"] })).text;
    expect(text).not.toMatch(/Ramp-up/);
    const strong = dayLines(generatePlan(input({ focuses: ["Strength"] })).text, "Monday");
    expect(strong[1]).toBe(
      "- Ramp-up: Dumbbell goblet squat x 8 at about half your working weight, x 4 at about 70%, x 1-2 at about 85-90%."
    );
  });

  test.each([
    [1, "Wednesday"],
    [2, "Monday"],
    [3, "Monday"],
    [4, "Monday"],
    [5, "Monday"],
    [6, "Monday"],
    [7, "Monday"]
  ])("a %i-day plan has exactly that many training days by isRestDay", (days) => {
    for (const goal of [
      "Build lean strength and energy",
      "Fat loss + conditioning",
      "Cardio",
      "Mobility",
      "Recovery"
    ]) {
      const parsed = buildPlanPayload(generatePlan(input({ days, goal })).text).days;
      expect(parsed).toHaveLength(7);
      expect(parsed.filter((day) => !isRestDay(day.lines))).toHaveLength(days);
    }
  });

  test("the same input gives the same plan", () => {
    expect(generatePlan(input({ days: 5, injuries: "Knee" })).text).toBe(
      generatePlan(input({ days: 5, injuries: "Knee" })).text
    );
  });
});

describe("step 9: rest days and the weekly target", () => {
  test("walks close the gap to the track's target, with one rest day optional", () => {
    const plan = generatePlan(input());
    expect(dayLines(plan.text, "Tuesday")).toEqual([
      "Rest day. Brisk walk 45 minutes: you can talk but not sing (about 100 steps a minute)."
    ]);
    expect(dayLines(plan.text, "Sunday")).toEqual(["Rest day. Optional: a 20-minute easy walk."]);
    expect(plan.aerobicMinutes).toBeGreaterThanOrEqual(150);
  });

  test("fat loss aims higher", () => {
    expect(generatePlan(input({ goal: "Fat loss + conditioning" })).aerobicTarget).toBe(225);
    expect(generatePlan(input({ goal: "Cardio" })).aerobicTarget).toBe(200);
    expect(generatePlan(input({ goal: "Mobility" })).aerobicTarget).toBe(150);
  });

  test("a one-day plan walks on most of its rest days", () => {
    const plan = generatePlan(input({ days: 1 }));
    const walks = plan.week.filter((day) => day.walkMinutes);
    expect(walks.length).toBeGreaterThanOrEqual(3);
    expect(plan.aerobicMinutes).toBeGreaterThanOrEqual(150);
  });

  test("walks are 20 to 60 minutes, in steps of 5", () => {
    for (const days of [1, 2, 3, 4, 5, 6]) {
      for (const day of generatePlan(input({ days, goal: "Fat loss + conditioning" })).week) {
        if (!day.walkMinutes) continue;
        expect(day.walkMinutes % 5).toBe(0);
        expect(day.walkMinutes).toBeGreaterThanOrEqual(20);
        expect(day.walkMinutes).toBeLessThanOrEqual(60);
      }
    }
  });
});

describe("the edges", () => {
  /**
   * @param {string} id
   * @param {string} pattern
   * @param {Partial<Exercise>} [extra]
   */
  const ex = (id, pattern, extra = {}) => ({
    id,
    name: id.replace(/-/g, " "),
    pattern,
    needs: [],
    level: "beginner",
    flags: {},
    regressions: {},
    supine: false,
    ...extra
  });
  const strengthOnly = [
    ex("squat-a", "squat"),
    ex("push-a", "horizontal-push"),
    ex("hinge-a", "hinge"),
    ex("pull-a", "horizontal-pull"),
    ex("leg-a", "single-leg"),
    ex("core-a", "core")
  ];

  test("reads missing or unusable fields as the route's defaults", () => {
    // Answers of the wrong type, which the read must replace with defaults.
    const rules = readInput(
      /** @type {PlanInput} */ (
        /** @type {unknown} */ ({ goal: 7, focuses: "Strength", days: undefined, duration: "x" })
      )
    );
    expect(rules).toMatchObject({ track: "lean", strengthFocus: false, days: 3, minutes: 45 });
  });

  test("a day the library has no conditioning or balance for is still written", () => {
    const plan = generatePlan(input({ goal: "Cardio", days: 3, age: 70 }), strengthOnly);
    const wednesday = plan.week[2];
    expect(wednesday.type).toBe("C");
    // No conditioning entry fits, so the day's core slot is reused for its
    // second accessory: an entry is repeated only when nothing else fits.
    expect(wednesday.exercises.map((e) => e.id)).toEqual(["core-a", "core-a"]);
    expect(plan.week[0].finisher).toBeNull();
    expect(plan.week[0].exercises.map((e) => e.pattern)).not.toContain("balance");
    expect(buildPlanPayload(plan.text).days).toHaveLength(7);
  });

  test("a modify entry whose regression the library lacks is skipped", () => {
    const library = [
      ex("broken", "squat", {
        flags: { knee: "modify" },
        regressions: { knee: { id: "gone", cue: "x" } }
      }),
      ex("fine", "squat"),
      ...strengthOnly.slice(1)
    ];
    expect(
      generatePlan(input({ days: 1, injuries: "Knee" }), library).week[2].exercises[0].id
    ).toBe("fine");
  });

  test("closing stretches stop when the library runs out of them", () => {
    const plan = generatePlan(input({ goal: "Mobility", days: 2 }), strengthOnly);
    expect(plan.week[0].lines.filter((line) => /stretch/i.test(line))).toEqual([]);
  });

  test.each([
    ["forearm-plank", "Beginner", "3 x 10 seconds"],
    ["forearm-plank", "Intermediate", "3 x 20-30 seconds"],
    ["side-plank", "Intermediate", "3 x 20-30 seconds a side"],
    ["forearm-side-plank", "Beginner", "3 x 10 seconds a side"],
    ["hanging-knee-raise", "Intermediate", "3 x 8-12"],
    ["dead-bug", "Beginner", "2 x 8-12 a side"],
    ["dumbbell-suitcase-carry", "Intermediate", "3 x 30 seconds a side"]
  ])("dosing %s for a %s as %s", (id, level, dose) => {
    const core = ex(id, "core", { level: "beginner", name: id });
    const library = [...strengthOnly.filter((e) => e.pattern !== "core"), core];
    const plan = generatePlan(input({ days: 4, level, duration: 180 }), library);
    const line = plan.text.split("\n").find((text) => text.startsWith(`- ${id}:`));
    expect(line).toBe(`- ${id}: ${dose}`);
  });

  test("a conditioning day in light-to-moderate mode is a steady block", () => {
    const lines = dayLines(
      generatePlan(input({ goal: "Cardio", days: 3, health: { condition: true } })).text,
      "Wednesday"
    );
    expect(lines[lines.indexOf("Main lifts:") + 1]).toMatch(
      /: 25 minutes at a steady pace you can talk at$/
    );
  });
});

// Roadmap B1: each strength, core, balance and mobility line carries its
// numbers as a prescription, built from the same values the line is written
// from, so logging a plan day can pre-fill its sets. The gate checks every
// prescription against its line across both sweeps.
describe("the prescriptions", () => {
  const knee = generatePlan(input({ injuries: "Knee" })).week;
  /**
   * @param {PlanDay[]} week
   * @param {string} weekday
   */
  const day = (week, weekday) => /** @type {PlanDay} */ (week.find((d) => d.weekday === weekday));
  const older = generatePlan(
    input({ equipment: ["Bodyweight only"], level: "Beginner", days: 2, duration: 30, age: 70 })
  ).week;

  test("a reps dose gives its sets, its range and the RPE its reps in reserve make", () => {
    expect(day(knee, "Monday").prescriptions).toEqual([
      {
        name: "Dumbbell box squat",
        exerciseId: "dumbbell-box-squat",
        role: "main",
        sets: 3,
        reps: { min: 10, max: 12 },
        seconds: null,
        perSide: false,
        targetRpe: { min: 8, max: 9 },
        restSeconds: 90
      },
      {
        name: "Dumbbell bench press",
        exerciseId: "dumbbell-bench-press",
        role: "main",
        sets: 3,
        reps: { min: 8, max: 10 },
        seconds: null,
        perSide: false,
        targetRpe: { min: 8, max: 8 },
        restSeconds: 90
      },
      {
        name: "Dumbbell Romanian deadlift",
        exerciseId: "dumbbell-romanian-deadlift",
        role: "accessory",
        sets: 3,
        reps: { min: 10, max: 12 },
        seconds: null,
        perSide: false,
        targetRpe: { min: 8, max: 9 },
        restSeconds: 90
      },
      {
        name: "Chest-supported dumbbell row",
        exerciseId: "chest-supported-dumbbell-row",
        role: "accessory",
        sets: 3,
        reps: { min: 10, max: 12 },
        seconds: null,
        perSide: false,
        targetRpe: { min: 8, max: 9 },
        restSeconds: 90
      }
    ]);
  });

  test("a hold gives seconds and no RPE, and the hold's own rest", () => {
    expect(day(knee, "Friday").prescriptions[0]).toEqual({
      name: "Wall sit",
      exerciseId: "wall-sit",
      role: "main",
      sets: 3,
      reps: null,
      seconds: { min: 30, max: 45 },
      perSide: false,
      targetRpe: null,
      restSeconds: 60
    });
  });

  // Roadmap B6: the rest the in-gym timer counts, the top of the line's rest
  // ("60-90s" is 90), and null for a line that names none.
  test("the rest is the top of the line's rest, for each scheme", () => {
    const strength = generatePlan(input({ focuses: ["Strength"] })).week;
    const fatLoss = generatePlan(input({ goal: "Lose fat" })).week;

    expect(day(strength, "Monday").prescriptions[0]).toMatchObject({
      reps: { min: 5, max: 5 },
      restSeconds: 180
    });
    expect(day(fatLoss, "Monday").prescriptions[2]).toMatchObject({
      name: "Dumbbell Romanian deadlift",
      restSeconds: 60
    });
  });

  test("three reps in reserve is RPE 7, and a superset's label is not part of the name", () => {
    expect(day(older, "Monday").prescriptions[0]).toMatchObject({
      name: "Bodyweight squat",
      sets: 2,
      reps: { min: 8, max: 10 },
      targetRpe: { min: 7, max: 7 }
    });
  });

  // A balance line names no rest, so it has none.
  test("a side gives perSide, for reps and for holds", () => {
    expect(day(older, "Monday").prescriptions.at(-1)).toEqual({
      name: "Paused low step-up, hold at the top",
      exerciseId: "paused-step-up",
      role: null,
      sets: 2,
      reps: { min: 6, max: 6 },
      seconds: null,
      perSide: true,
      targetRpe: null,
      restSeconds: null
    });
    expect(day(older, "Thursday").prescriptions.at(-1)).toEqual({
      name: "Single-leg stand near a wall",
      exerciseId: "single-leg-stand",
      role: null,
      sets: 3,
      reps: null,
      seconds: { min: 20, max: 30 },
      perSide: true,
      targetRpe: null,
      restSeconds: null
    });
  });

  // The ramp-up, the finisher and every cardio line are not sets to log.
  test("prescribes only the lines that are sets", () => {
    const monday = day(knee, "Monday");
    expect(monday.prescriptions.map((p) => p.name)).not.toContain("Brisk walk");
    expect(monday.prescriptions).toHaveLength(4);
  });

  test("a rest day has none", () => {
    expect(day(knee, "Tuesday").prescriptions).toEqual([]);
  });
});

// Roadmap C4: the one rule for choosing and for swapping. candidatesFor is
// every candidate choose() works out, in its order; choose() takes the first
// not yet used. prescribe writes a prescription and its line as the generator
// does, so a swap writes them the same way.
describe("candidatesFor and prescribe", () => {
  /**
   * @param {string} id
   * @param {string} pattern
   * @param {string[]} [needs]
   * @param {string} [level]
   * @param {Partial<Exercise>} [extra]
   */
  const ex = (id, pattern, needs = [], level = "beginner", extra = {}) => ({
    id,
    name: id.replace(/-/g, " "),
    pattern,
    needs,
    level,
    flags: {},
    regressions: {},
    supine: false,
    ...extra
  });
  // Home with dumbbells and a bench, at intermediate.
  /** @param {Partial<PlanInput>} [overrides] */
  const rules = (overrides) => readInput(input(overrides));
  /** @param {{ id: string }[]} candidates */
  const ids = (candidates) => candidates.map((candidate) => candidate.id);

  test("lists every entry of the pattern that fits, in priority order", () => {
    const library = [
      ex("barbell-squat", "squat", ["barbell"]),
      ex("goblet", "squat", ["dumbbell"]),
      ex("pistol", "squat", [], "advanced"),
      ex("air-squat", "squat"),
      ex("push-up", "horizontal-push")
    ];
    expect(ids(candidatesFor("squat", rules(), library))).toEqual(["goblet", "air-squat"]);
  });

  test("leaves out an entry to avoid, and a high-impact one for a knee", () => {
    const library = [
      ex("split", "squat", [], "beginner", { flags: { knee: "avoid" } }),
      ex("jump", "squat", [], "beginner", { impact: "high" }),
      ex("air-squat", "squat")
    ];
    expect(ids(candidatesFor("squat", rules({ injuries: "Knee" }), library))).toEqual([
      "air-squat"
    ]);
    expect(ids(candidatesFor("squat", rules(), library))).toEqual(["split", "jump", "air-squat"]);
  });

  test("puts a modify entry's regression in its place, with the area and cue", () => {
    const library = [
      ex("goblet", "squat", ["dumbbell"], "beginner", {
        flags: { knee: "modify" },
        regressions: { knee: { id: "box", cue: "sit back to a box" } }
      }),
      ex("box", "squat", ["dumbbell"])
    ];
    expect(candidatesFor("squat", rules({ injuries: "Knee" }), library)).toEqual([
      {
        id: "box",
        name: "box",
        pattern: "squat",
        needs: ["dumbbell"],
        regressed: true,
        area: "knee",
        cue: "sit back to a box"
      },
      { id: "box", name: "box", pattern: "squat", needs: ["dumbbell"], regressed: false }
    ]);
  });

  test("leaves out a modify entry whose regression does not fit", () => {
    const library = [
      ex("goblet", "squat", ["dumbbell"], "beginner", {
        flags: { knee: "modify" },
        regressions: { knee: { id: "barbell-box", cue: "sit back to a box" } }
      }),
      ex("barbell-box", "squat", ["barbell"])
    ];
    expect(candidatesFor("squat", rules({ injuries: "Knee" }), library)).toEqual([]);
  });

  test("tries the order's ids first, then the rest in library order", () => {
    const library = [ex("a", "core"), ex("b", "core"), ex("c", "core")];
    expect(ids(candidatesFor("core", rules(), library, ["c"]))).toEqual(["c", "a", "b"]);
  });

  test("prescribe writes the prescription and line the generator writes", () => {
    const plan = generatePlan(input({ injuries: "Knee" }));
    const monday = /** @type {PlanDay} */ (plan.week.find((day) => day.weekday === "Monday"));
    /** @param {string} name */
    const lineOf = (name) => monday.lines.find((line) => line.startsWith(`- ${name}: `));
    const [squat, , hinge] = monday.exercises;

    expect(prescribe(squat, "main", plan.rules)).toEqual({
      prescription: monday.prescriptions[0],
      line: lineOf(squat.name)
    });
    expect(prescribe(hinge, "accessory", plan.rules)).toEqual({
      prescription: monday.prescriptions[2],
      line: lineOf(hinge.name)
    });
  });

  test("prescribe writes a superset label before the name", () => {
    const plan = generatePlan(input());
    const [lead] = /** @type {PlanDay} */ (plan.week.find((day) => day.weekday === "Monday"))
      .exercises;
    const { line } = prescribe(lead, "main", plan.rules, "A1");
    expect(line.startsWith(`- A1. ${lead.name}: `)).toBe(true);
  });

  // The role is the slot's: the first two of a strength day are main lifts, the
  // rest accessories, and core, balance and mobility, dosed by their own rules,
  // have none. A regression in a main slot keeps the slot's role, so a swap out
  // of it takes the dose the generator gives that slot.
  test("each prescription names its library entry and its slot's role", () => {
    const knee = generatePlan(input({ injuries: "Knee" })).week;
    const older = generatePlan(
      input({ equipment: ["Bodyweight only"], level: "Beginner", days: 2, duration: 30, age: 70 })
    ).week;
    /**
     * @param {PlanDay[]} week
     * @param {string} weekday
     */
    const pairs = (week, weekday) =>
      /** @type {PlanDay} */ (week.find((day) => day.weekday === weekday)).prescriptions.map(
        (prescription) => [prescription.exerciseId, prescription.role]
      );

    expect(pairs(knee, "Monday")).toEqual([
      ["dumbbell-box-squat", "main"],
      ["dumbbell-bench-press", "main"],
      ["dumbbell-romanian-deadlift", "accessory"],
      ["chest-supported-dumbbell-row", "accessory"]
    ]);
    expect(pairs(older, "Monday")).toEqual([
      ["bodyweight-squat", "main"],
      ["push-up", "main"],
      ["glute-bridge", "accessory"],
      ["door-frame-row", "accessory"],
      ["paused-step-up", null]
    ]);
  });
});
