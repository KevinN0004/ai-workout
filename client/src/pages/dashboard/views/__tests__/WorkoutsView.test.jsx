import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import WorkoutsView from "../WorkoutsView";
import { NO_PLAN_LINK } from "../../../../app/plans";
import { markUnanswered } from "../../../../app/connection";

// Four log lists over one shared paging state. Prop-driven, but not markup:
// it sorts every list by date with its own guard against unparseable ones,
// pages each section separately, and renders every numeric field through `??`
// rather than `||` -- which is the difference between showing a logged zero
// and hiding it behind a dash. This repo has shipped three bugs from that
// distinction, so it is asserted directly.

// Each row holds only the fields its list shows, and some tests give a list
// that is absent or not a list at all, so those props are cast where given. A
// section's name comes from a test table as a string. Elements a test looks up
// are cast to the element it expects, and a setter's last updater to a function.
/** @typedef {Parameters<typeof WorkoutsView>[0]} WorkoutsViewProps */
// A row that stands in for one of any of the four lists.
/** @typedef {WorkoutsViewProps["workouts"][number] & WorkoutsViewProps["calories"][number] & WorkoutsViewProps["mealLogs"][number] & WorkoutsViewProps["progressMetrics"][number]} AnyRow */

const SECTIONS = {
  workouts: "Workout log",
  calories: "Calories log",
  meals: "Meal log",
  progress: "Progress metrics log"
};

// Each list is scoped by its heading, since "--" and a date appear in all four.
/** @param {string} name */
const section = (name) =>
  /** @type {HTMLElement} */ (
    screen
      .getByRole("heading", { name: SECTIONS[/** @type {keyof typeof SECTIONS} */ (name)] })
      .closest(".log-section")
  );

/** @param {string} name */
const rowsIn = (name) =>
  /** @type {NodeListOf<HTMLElement>} */ (section(name).querySelectorAll(".log-list-row"));

/** @param {string} name */
const datesIn = (name) =>
  Array.from(rowsIn(name)).map((row) => row.querySelector("strong")?.textContent);

// The two handlers that only a click calls are given too; each test that
// presses Start or Delete passes its own. pagination starts null, as App's does.
/** @param {Partial<WorkoutsViewProps>} [props] */
const renderView = (props = {}) => {
  const handlers = {
    setWorkoutForm: vi.fn(),
    setWorkoutModalOpen: vi.fn(),
    onOpenCalories: vi.fn(),
    onOpenMeal: vi.fn(),
    onStartSession: vi.fn(),
    onDeleteImportedWorkout: vi.fn()
  };
  const utils = render(
    <WorkoutsView
      workouts={[]}
      calories={[]}
      mealLogs={[]}
      progressMetrics={[]}
      pagination={null}
      {...handlers}
      {...props}
    />
  );
  return { ...utils, ...handlers };
};

/**
 * @param {string} date
 * @param {object} [extra]
 */
const dated = (date, extra = {}) =>
  /** @type {AnyRow} */ (/** @type {unknown} */ ({ id: date, date, ...extra }));

/**
 * @param {number} count
 * @param {string} [prefix]
 */
const many = (count, prefix = "2026-01") =>
  Array.from({ length: count }, (_, i) => dated(`${prefix}-${String(i + 1).padStart(2, "0")}`));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("WorkoutsView", () => {
  describe("ordering", () => {
    test("shows the newest entry first", () => {
      renderView({
        workouts: [dated("2026-01-01"), dated("2026-03-05"), dated("2026-02-02")]
      });

      expect(datesIn("workouts")).toEqual(["2026-03-05", "2026-02-02", "2026-01-01"]);
    });

    test.each([
      ["absent", undefined],
      ["null", null],
      ["empty", ""],
      ["zero", 0],
      ["false", false],
      // The one input that distinguishes the `!value` early return in
      // `toSortTime` from the NaN check below it: `new Date(0n)` throws a
      // TypeError, where every other falsy value already yields 0 through the
      // NaN branch. A BigInt cannot arrive from JSON, so that guard is
      // defence against a programming error rather than against data -- but it
      // is the only thing standing between one and a blank page.
      ["a BigInt zero", 0n]
    ])("a %s date sinks to the bottom rather than throwing", (_label, date) => {
      renderView(
        /** @type {Partial<WorkoutsViewProps>} */ (
          /** @type {unknown} */ ({ workouts: [{ id: "a", date }, dated("2026-01-01")] })
        )
      );

      expect(datesIn("workouts")).toEqual(["2026-01-01", "--"]);
    });

    test("an unparseable date sinks too", () => {
      // A hand-edited row has reached this list before.
      renderView({ workouts: [dated("not a date"), dated("2026-01-01")] });

      expect(datesIn("workouts")).toEqual(["2026-01-01", "not a date"]);
    });

    test("does not reorder the array it was given", () => {
      // The same array is held by the dashboard; sorting it in place would
      // reorder every other view reading from it.
      const workouts = [dated("2026-01-01"), dated("2026-03-05")];
      renderView({ workouts });

      expect(workouts.map((item) => item.date)).toEqual(["2026-01-01", "2026-03-05"]);
    });

    test.each(/** @type {const} */ (["calories", "meals", "progress"]))(
      "%s are sorted the same way",
      (name) => {
        const prop = { calories: "calories", meals: "mealLogs", progress: "progressMetrics" }[name];
        renderView({ [prop]: [dated("2026-01-01"), dated("2026-03-05")] });

        expect(datesIn(name)).toEqual(["2026-03-05", "2026-01-01"]);
      }
    );
  });

  describe("empty states", () => {
    test.each([
      ["workouts", "No workouts logged yet."],
      ["calories", "No calories logged yet."],
      ["meals", "No meal logs yet."],
      ["progress", "No progress metrics logged yet."]
    ])("%s says so", (name, message) => {
      renderView();
      expect(within(section(name)).getByText(message)).toBeInTheDocument();
    });

    // The server has returned null for collection fields before. `null` alone
    // does not exercise the guard though -- `x || []` handles that one too.
    // It takes a truthy non-array to reach the spread, and an object throws
    // there while a string silently becomes one row per character.
    const NOT_ARRAYS = [
      ["null", null],
      ["undefined", undefined],
      ["an object", { 0: { date: "2026-01-01" } }],
      ["a string", "2026-01-01"],
      ["a number", 7]
    ];

    test.each(
      /** @type {Array<["workouts" | "calories" | "mealLogs" | "progressMetrics", string, unknown]>} */ (
        ["workouts", "calories", "mealLogs", "progressMetrics"].flatMap((prop) =>
          NOT_ARRAYS.map(([label, value]) => [prop, label, value])
        )
      )
    )("%s given %s is treated as empty rather than throwing", (prop, _label, value) => {
      const name = {
        workouts: "workouts",
        calories: "calories",
        mealLogs: "meals",
        progressMetrics: "progress"
      }[prop];

      expect(() => renderView({ [prop]: value })).not.toThrow();
      expect(within(section(name)).getByText(/No .* yet\./)).toBeInTheDocument();
    });

    test("the empty workout state offers to add one", () => {
      const { setWorkoutModalOpen } = renderView();

      fireEvent.click(screen.getByText("Add workout now"));

      expect(setWorkoutModalOpen).toHaveBeenCalledWith(true);
    });

    test("the empty calorie state opens the goal page", () => {
      const { onOpenCalories } = renderView();
      fireEvent.click(screen.getByText("Open goal page"));
      expect(onOpenCalories).toHaveBeenCalled();
    });

    test("the empty meal state opens meal prep", () => {
      const { onOpenMeal } = renderView();
      fireEvent.click(screen.getByText("Open meal prep"));
      expect(onOpenMeal).toHaveBeenCalled();
    });

    test("the empty progress state also routes to the goal page", () => {
      const { onOpenCalories } = renderView();
      fireEvent.click(screen.getByText("Log progress in goal page"));
      expect(onOpenCalories).toHaveBeenCalled();
    });
  });

  describe("adding a workout", () => {
    test("seeds today's date and opens the modal", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 8, 11, 9, 0, 0));

      const { setWorkoutForm, setWorkoutModalOpen } = renderView();
      fireEvent.click(screen.getByText("Add workout"));

      expect(
        /** @type {(previous: object) => Record<string, unknown>} */ (
          /** @type {unknown[]} */ (setWorkoutForm.mock.calls.at(-1))[0]
        )({ focus: "Legs" })
      ).toEqual({
        focus: "Legs",
        date: "2026-09-11",
        ...NO_PLAN_LINK
      });
      expect(setWorkoutModalOpen).toHaveBeenCalledWith(true);
    });

    test("the empty state's button seeds the date too", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 8, 11, 9, 0, 0));

      const { setWorkoutForm } = renderView();
      fireEvent.click(screen.getByText("Add workout now"));

      expect(
        /** @type {(previous: object) => Record<string, unknown>} */ (
          /** @type {unknown[]} */ (setWorkoutForm.mock.calls.at(-1))[0]
        )({})
      ).toEqual({
        date: "2026-09-11",
        ...NO_PLAN_LINK
      });
    });

    // A plan-day log closed without saving leaves its link in the form. An
    // ordinary workout must not inherit it.
    test.each(["Add workout", "Add workout now"])("%s clears a leftover plan-day link", (label) => {
      const { setWorkoutForm } = renderView();
      fireEvent.click(screen.getByText(label));

      const next = /** @type {(previous: object) => Record<string, unknown>} */ (
        /** @type {unknown[]} */ (setWorkoutForm.mock.calls.at(-1))[0]
      )({
        focus: "Monday",
        planId: "plan-1",
        planDayIndex: 0,
        planDayLabel: "Monday"
      });
      expect(next).toMatchObject({ focus: "Monday", ...NO_PLAN_LINK });
    });

    test("the date is local, not UTC", () => {
      // Late evening local time is already tomorrow in UTC, and a log dated a
      // day ahead is a bug a visitor notices immediately.
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 8, 11, 23, 30, 0));

      const { setWorkoutForm } = renderView();
      fireEvent.click(screen.getByText("Add workout"));

      expect(
        /** @type {(previous: object) => Record<string, unknown>} */ (
          /** @type {unknown[]} */ (setWorkoutForm.mock.calls.at(-1))[0]
        )({}).date
      ).toBe("2026-09-11");
    });
  });

  describe("a logged zero is a measurement, not a missing value", () => {
    // `?? "--"` rather than `|| "--"`. Three shipped bugs in this repo came
    // from coercing absent and zero to the same thing, and a rest day really
    // can be 0 minutes.
    test("a zero-minute workout reads as 0, not a dash", () => {
      renderView({ workouts: [dated("2026-01-01", { duration: 0 })] });
      expect(within(section("workouts")).getByText(/^0 min$/)).toBeInTheDocument();
    });

    test("a missing duration reads as a dash", () => {
      renderView({ workouts: [dated("2026-01-01")] });
      expect(within(section("workouts")).getByText(/^-- min$/)).toBeInTheDocument();
    });

    test("a zero-calorie entry reads as 0", () => {
      renderView({ calories: [dated("2026-01-01", { calories: 0 })] });
      expect(within(section("calories")).getByText("0 kcal")).toBeInTheDocument();
    });

    test("a missing calorie count reads as a dash", () => {
      renderView({ calories: [dated("2026-01-01")] });
      expect(within(section("calories")).getByText("-- kcal")).toBeInTheDocument();
    });

    test("zero macros on a meal read as zeroes", () => {
      renderView({
        mealLogs: [dated("2026-01-01", { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 })]
      });

      expect(rowsIn("meals")[0].textContent).toContain("0 kcal");
      expect(rowsIn("meals")[0].textContent).toMatch(/P 0 \/ C 0 \/\s*F 0/);
    });

    test("zero metrics read as zeroes", () => {
      renderView({
        progressMetrics: [
          dated("2026-01-01", { weightLb: 0, bodyFatPct: 0, waistCm: 0, restingHr: 0 })
        ]
      });

      expect(rowsIn("progress")[0].textContent).toMatch(/W 0 lb .* BF 0%/);
    });

    test("missing metrics read as dashes", () => {
      renderView({ progressMetrics: [dated("2026-01-01")] });
      expect(rowsIn("progress")[0].textContent).toMatch(/W -- lb .* BF --%/);
    });

    // Stored in pounds and shown in the region's unit (owner decision, 2026-11-29).
    test("a weight reads in kg in a metric region", () => {
      vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
      vi.spyOn(navigator, "language", "get").mockReturnValue("en-GB");
      renderView({
        progressMetrics: [dated("2026-01-02", { weightLb: 180 }), dated("2026-01-01")]
      });

      expect(rowsIn("progress")[0].textContent).toMatch(/W 81\.6 kg .* BF --%/);
      expect(rowsIn("progress")[1].textContent).toMatch(/W -- kg .* BF --%/);
    });
  });

  describe("a workout row", () => {
    test("joins the session details it has", () => {
      renderView({ workouts: [dated("2026-01-01", { sets: 5, reps: 5, intensityRpe: 8 })] });

      expect(within(section("workouts")).getByText("5 sets | 5 reps | RPE 8")).toBeInTheDocument();
    });

    test("omits the parts it does not have rather than leaving separators", () => {
      renderView({ workouts: [dated("2026-01-01", { sets: 5 })] });

      expect(within(section("workouts")).getByText("5 sets")).toBeInTheDocument();
    });

    test("renders no session line at all when none are set", () => {
      renderView({ workouts: [dated("2026-01-01", { focus: "Legs" })] });

      expect(within(section("workouts")).queryByText(/sets|reps|RPE/)).toBeNull();
    });

    test("lists the exercises", () => {
      renderView({ workouts: [dated("2026-01-01", { exercises: ["Squat", "Row"] })] });

      expect(within(section("workouts")).getByText("Squat, Row")).toBeInTheDocument();
    });

    test("shows no exercise line for an empty list", () => {
      renderView({ workouts: [dated("2026-01-01", { exercises: [] })] });

      expect(rowsIn("workouts")[0].querySelectorAll(".workout-detail")).toHaveLength(0);
    });

    test("shows the focus when there is one", () => {
      renderView({ workouts: [dated("2026-01-01", { focus: "Legs" })] });
      expect(rowsIn("workouts")[0].textContent).toContain("- Legs");
    });

    test("shows notes when there are any", () => {
      renderView({ workouts: [dated("2026-01-01", { notes: "Felt strong" })] });
      expect(within(section("workouts")).getByText("Felt strong")).toBeInTheDocument();
    });
  });

  describe("a meal row", () => {
    test("capitalises the meal type", () => {
      renderView({ mealLogs: [dated("2026-01-01", { mealType: "lunch", name: "Rice bowl" })] });
      expect(rowsIn("meals")[0].textContent).toContain("Lunch - Rice bowl");
    });

    test("falls back to Other when the type is missing", () => {
      // Rows predating the meal-type field would otherwise render a bare dash.
      renderView({ mealLogs: [dated("2026-01-01")] });
      expect(rowsIn("meals")[0].textContent).toContain("Other");
    });

    test("omits the name when there is none", () => {
      renderView({ mealLogs: [dated("2026-01-01", { mealType: "lunch" })] });
      expect(rowsIn("meals")[0].textContent).not.toContain("Lunch - ");
    });

    test("shows notes when there are any", () => {
      renderView({ mealLogs: [dated("2026-01-01", { notes: "Post-workout" })] });
      expect(within(section("meals")).getByText("Post-workout")).toBeInTheDocument();
    });
  });

  describe("paging", () => {
    test("shows the first forty rows and holds the rest back", () => {
      renderView({ workouts: many(45) });

      expect(rowsIn("workouts")).toHaveLength(40);
      expect(within(section("workouts")).getByText("Show more workouts")).toBeInTheDocument();
    });

    test("offers nothing more when everything fits", () => {
      renderView({ workouts: many(40) });

      expect(rowsIn("workouts")).toHaveLength(40);
      expect(within(section("workouts")).queryByText("Show more workouts")).toBeNull();
    });

    test("showing more reveals the next batch", () => {
      renderView({ workouts: many(45) });

      fireEvent.click(screen.getByText("Show more workouts"));

      expect(rowsIn("workouts")).toHaveLength(45);
      expect(within(section("workouts")).queryByText("Show more workouts")).toBeNull();
    });

    test("a long list takes more than one expansion", () => {
      renderView({ workouts: many(100) });

      fireEvent.click(screen.getByText("Show more workouts"));
      expect(rowsIn("workouts")).toHaveLength(80);

      fireEvent.click(screen.getByText("Show more workouts"));
      expect(rowsIn("workouts")).toHaveLength(100);
    });

    test.each([
      ["calories", "calories", "Show more calories"],
      ["mealLogs", "meals", "Show more meals"],
      ["progressMetrics", "progress", "Show more metrics"]
    ])("%s pages the same way", (prop, name, label) => {
      renderView({ [prop]: many(45) });

      expect(rowsIn(name)).toHaveLength(40);
      fireEvent.click(screen.getByText(label));
      expect(rowsIn(name)).toHaveLength(45);
    });

    test("expanding one section leaves the others where they were", () => {
      // One piece of state holds all four counts, so writing the wrong key
      // would page a list the visitor is not looking at.
      renderView({ workouts: many(45), calories: many(45) });

      fireEvent.click(screen.getByText("Show more workouts"));

      expect(rowsIn("workouts")).toHaveLength(45);
      expect(rowsIn("calories")).toHaveLength(40);
    });
  });

  describe("rows without an id", () => {
    test("are still rendered, keyed on their position", () => {
      // Older rows predate the id column, and a duplicate React key would drop
      // all but one of them.
      renderView(
        /** @type {Partial<WorkoutsViewProps>} */ (
          /** @type {unknown} */ ({
            workouts: [
              { date: "2026-01-01", duration: 30 },
              { date: "2026-01-01", duration: 45 }
            ]
          })
        )
      );

      expect(rowsIn("workouts")).toHaveLength(2);
    });

    test("rows with neither an id nor a date are still all rendered", () => {
      renderView(
        /** @type {Partial<WorkoutsViewProps>} */ (
          /** @type {unknown} */ ({ workouts: [{ duration: 30 }, { duration: 45 }] })
        )
      );

      expect(rowsIn("workouts")).toHaveLength(2);
    });

    test.each([
      ["calories", "calories"],
      ["mealLogs", "meals"],
      ["progressMetrics", "progress"]
    ])("%s rows without ids are all rendered too", (prop, name) => {
      // Each list builds its own key, so the fallback has to hold in all four.
      renderView({ [prop]: [{ date: "2026-01-01" }, { date: "2026-01-01" }, {}] });

      expect(rowsIn(name)).toHaveLength(3);
      expect(datesIn(name)).toEqual(["2026-01-01", "2026-01-01", "--"]);
    });
  });

  // The dashboard holds only the first page of meal logs and metrics. Past it,
  // "Show more" asks the collection's paged route for the next page. fetch is
  // stubbed at the network boundary.
  describe("pages past the dashboard's first", () => {
    const COLLECTIONS = [
      ["mealLogs", "meals", "Show more meals", "/api/dashboard/meal-logs"],
      ["progressMetrics", "progress", "Show more metrics", "/api/dashboard/progress-metrics"]
    ];

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    test.each(COLLECTIONS)(
      "%s: Show more fetches the next page once the held rows run out",
      async (prop, name, label, path) => {
        const fetchMock = vi.fn(async () => ({
          ok: true,
          json: async () => ({
            [prop]: [dated("2025-12-30"), dated("2025-12-31")],
            pagination: { total: 5 }
          })
        }));
        vi.stubGlobal("fetch", fetchMock);
        renderView(
          /** @type {Partial<WorkoutsViewProps>} */ (
            /** @type {unknown} */ ({ [prop]: many(3), pagination: { [prop]: { total: 5 } } })
          )
        );

        fireEvent.click(within(section(name)).getByText(label));

        await waitFor(() => expect(rowsIn(name)).toHaveLength(5));
        expect(String(/** @type {unknown[]} */ (fetchMock.mock.calls[0])[0])).toBe(
          `${path}?limit=50&offset=3`
        );
        expect(within(section(name)).queryByText(label)).toBeNull();
      }
    );

    test.each(COLLECTIONS)(
      "%s: a page that fails to load says so and keeps the button",
      async (prop, name, label) => {
        vi.stubGlobal(
          "fetch",
          vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }))
        );
        renderView(
          /** @type {Partial<WorkoutsViewProps>} */ (
            /** @type {unknown} */ ({ [prop]: many(3), pagination: { [prop]: { total: 5 } } })
          )
        );

        fireEvent.click(within(section(name)).getByText(label));

        expect(await within(section(name)).findByRole("alert")).toHaveTextContent(
          "Unable to load older entries. Try again."
        );
        expect(within(section(name)).getByText(label)).toBeInTheDocument();
      }
    );

    test("rows the dashboard still holds are not fetched", () => {
      // 45 held rows: the first Show more reveals the last five without asking
      // the server, even though the server has more.
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      renderView(
        /** @type {Partial<WorkoutsViewProps>} */ (
          /** @type {unknown} */ ({ mealLogs: many(45), pagination: { mealLogs: { total: 120 } } })
        )
      );

      fireEvent.click(screen.getByText("Show more meals"));

      expect(rowsIn("meals")).toHaveLength(45);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});

// Roadmap B1: a session logged with sets shows a line per exercise; one from
// before them keeps its names and summary line.
describe("a workout's sets", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const benchSets = [
    { reps: 10, seconds: null, loadKg: 22.5, rpe: 7 },
    { reps: 8, seconds: null, loadKg: 22.5, rpe: 9 }
  ];

  test("shows each exercise's sets, in the region's unit", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
    renderView({
      workouts: [
        dated("2026-11-05", {
          exercises: ["Dumbbell bench press", "Plank"],
          exerciseSets: [
            { name: "Dumbbell bench press", sets: benchSets },
            { name: "Plank", sets: [{ reps: null, seconds: 30, loadKg: null, rpe: null }] }
          ]
        })
      ]
    });

    const row = within(section("workouts"));
    expect(
      row.getByText("Dumbbell bench press: 10, 8 reps | 22.5 kg | RPE 7-9")
    ).toBeInTheDocument();
    expect(row.getByText("Plank: 30 seconds")).toBeInTheDocument();
    expect(row.queryByText("Dumbbell bench press, Plank")).toBeNull();
  });

  test("keeps the summary line for a session logged before sets, with no PR tag", () => {
    renderView({
      workouts: [
        dated("2026-10-01", {
          exercises: ["Squat"],
          sets: 3,
          reps: 8,
          intensityRpe: 8,
          exerciseSets: []
        })
      ]
    });

    const row = within(section("workouts"));
    expect(row.getByText("Squat")).toBeInTheDocument();
    expect(row.getByText("3 sets | 8 reps | RPE 8")).toBeInTheDocument();
  });
});

// Roadmap B2: the Progress panel sits above the workout log, and a session
// that set a record shows a "PR" tag. The arithmetic and the panel's own lines
// are pinned in progress.test.js and ProgressPanel.test.jsx; what is pinned
// here is that the view hands them the workouts, today and the region.
describe("progress", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** @param {number} loadKg */
  const squat = (loadKg) => [
    { name: "Squat", pattern: "squat", sets: [{ reps: 5, seconds: null, loadKg, rpe: null }] }
  ];
  /**
   * @param {string | undefined} id
   * @param {string} date
   * @param {number} loadKg
   * @param {string} [createdAt]
   */
  const squatSession = (id, date, loadKg, createdAt) =>
    dated(date, { id, createdAt, exerciseSets: squat(loadKg) });

  test("the Progress panel comes before the workout log", () => {
    renderView();

    const headings = screen.getAllByRole("heading").map((heading) => heading.textContent);
    expect(headings.indexOf("Progress")).toBeGreaterThan(-1);
    expect(headings.indexOf("Progress")).toBeLessThan(headings.indexOf("Workout log"));
  });

  test("counts this week's sets as of today", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 4, 12));
    renderView({
      workouts: [squatSession("w-2", "2026-11-03", 100), squatSession("w-1", "2026-10-26", 100)]
    });

    const legs = /** @type {HTMLTableRowElement} */ (
      screen.getByRole("rowheader", { name: "Legs" }).closest("tr")
    );
    expect(Array.from(legs.cells).map((cell) => cell.textContent)).toEqual(["Legs", "1", "0.3"]);
  });

  test("shows the records' loads in the region's unit", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
    renderView({ workouts: [squatSession("w-1", "2026-11-03", 100)] });

    expect(screen.getByText("Squat: e1RM 257.2 lb, heaviest 220.5 lb × 5")).toBeInTheDocument();
  });

  test("tags a session that set a record, and only that one", () => {
    renderView({
      workouts: [
        squatSession("w-1", "2026-10-20", 100, "2026-10-20T08:00:00.000Z"),
        squatSession("w-2", "2026-10-27", 110, "2026-10-27T08:00:00.000Z")
      ]
    });

    const rows = rowsIn("workouts");
    expect(rows).toHaveLength(2);
    // Newest first: the 110 kg session beat the 100 kg one.
    expect(within(rows[0]).getByText("PR")).toBeInTheDocument();
    expect(
      within(rows[0]).getByText("personal record: Squat, best e1RM and heaviest set")
    ).toBeInTheDocument();
    expect(within(rows[1]).queryByText("PR")).toBeNull();
  });

  // Without an id a row cannot be matched to its marks: every id-less session
  // would share one key, and one record would tag them all.
  test("tags no row without an id", () => {
    renderView({
      workouts: [
        squatSession(undefined, "2026-10-20", 100, "2026-10-20T08:00:00.000Z"),
        squatSession(undefined, "2026-10-27", 110, "2026-10-27T08:00:00.000Z")
      ]
    });

    expect(rowsIn("workouts")).toHaveLength(2);
    expect(screen.queryByText("PR")).toBeNull();
  });
});

// An entry kept on the device because its send failed says so, until the
// server has it (docs/specs/2026-11-06-offline-ready-pwa-design.md).
describe("entries not sent yet", () => {
  test.each([
    ["workouts", "workouts"],
    ["calories", "calories"],
    ["meals", "mealLogs"]
  ])("a kept %s row says Not sent yet, and a saved one does not", (name, prop) => {
    renderView({
      [prop]: [dated("2026-01-02", { isQueued: true }), dated("2026-01-01")]
    });

    const [kept, sent] = rowsIn(name);
    expect(within(kept).getByText("Not sent yet")).toBeInTheDocument();
    expect(within(sent).queryByText("Not sent yet")).not.toBeInTheDocument();
  });
});

// Roadmap B6: an in-gym session with no plan day behind it.
describe("starting a blank workout", () => {
  test("Start a blank workout starts an empty session", () => {
    const onStartSession = vi.fn();
    renderView({ onStartSession });

    fireEvent.click(screen.getByRole("button", { name: "Start a blank workout" }));

    expect(onStartSession.mock.calls[0][0]).toMatchObject({
      title: "Workout",
      planId: null,
      exercises: []
    });
  });
});

// Roadmap C2: a workout imported from Strava. Strava's brand guidelines ask for
// a "View on Strava" link back to the activity; the delete is remembered by the
// server, so no sync brings the workout back.
describe("a workout imported from Strava", () => {
  const RUN = dated("2026-11-12", {
    id: "import-1",
    source: "strava",
    externalId: "9001",
    sport: "Run",
    focus: "Run",
    duration: 31,
    notes: "Morning run",
    exercises: [],
    distanceMeters: 5012.4,
    averageHeartrate: 142.4
  });

  /** @param {string} locale */
  const useLocale = (locale) => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue([locale]);
    vi.spyOn(navigator, "language", "get").mockReturnValue(locale);
  };

  test("says it is from Strava, with its distance and heart rate", () => {
    useLocale("en-GB");
    renderView({ workouts: [RUN] });

    expect(within(rowsIn("workouts")[0]).getByText("From Strava | 5.0 km | 142 bpm")).toBeVisible();
    expect(within(rowsIn("workouts")[0]).getByText("Morning run")).toBeVisible();
  });

  test("shows the distance in miles for an imperial region", () => {
    useLocale("en-US");
    renderView({ workouts: [RUN] });

    expect(within(rowsIn("workouts")[0]).getByText("From Strava | 3.1 mi | 142 bpm")).toBeVisible();
  });

  // Absent is not zero: Strava's 0 m is no distance, and no heart rate is none.
  test.each([
    ["no distance", { distanceMeters: null }, "From Strava | 142 bpm"],
    ["a distance of 0", { distanceMeters: 0 }, "From Strava | 142 bpm"],
    ["no heart rate", { averageHeartrate: null }, "From Strava | 5.0 km"],
    ["neither", { distanceMeters: null, averageHeartrate: null }, "From Strava"]
  ])("with %s, leaves that part out", (_label, change, line) => {
    useLocale("en-GB");
    renderView({ workouts: [{ ...RUN, ...change }] });

    expect(within(rowsIn("workouts")[0]).getByText(line)).toBeVisible();
  });

  test("links to the activity on Strava, in a new tab", () => {
    renderView({ workouts: [RUN] });

    const link = within(rowsIn("workouts")[0]).getByRole("link", { name: "View on Strava" });
    expect(link).toHaveAttribute("href", "https://www.strava.com/activities/9001");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  test("a workout logged in the app has none of it", () => {
    renderView({ workouts: [dated("2026-11-12", { focus: "Legs" })] });

    const row = rowsIn("workouts")[0];
    expect(within(row).queryByText(/From Strava/)).toBeNull();
    expect(within(row).queryByRole("link")).toBeNull();
    expect(within(row).queryByRole("button", { name: "Delete" })).toBeNull();
  });

  describe("deleting it", () => {
    test("asks first, and puts focus on Cancel", () => {
      const onDeleteImportedWorkout = vi.fn();
      renderView({ workouts: [RUN], onDeleteImportedWorkout });

      fireEvent.click(screen.getByRole("button", { name: "Delete" }));

      expect(
        screen.getByText("Delete this workout? Syncing with Strava won't bring it back.")
      ).toBeVisible();
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
      expect(onDeleteImportedWorkout).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByText(/Delete this workout\?/)).toBeNull();
      expect(screen.getByRole("button", { name: "Delete" })).toBeVisible();
    });

    test("on confirming, deletes it by id, disabled until it answers", async () => {
      /** @type {((value: unknown) => void) | undefined} */
      let finish;
      const onDeleteImportedWorkout = vi.fn(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          })
      );
      renderView({ workouts: [RUN], onDeleteImportedWorkout });

      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
      fireEvent.click(screen.getByRole("button", { name: "Delete workout" }));

      expect(onDeleteImportedWorkout).toHaveBeenCalledWith("import-1");
      expect(screen.getByRole("button", { name: "Deleting..." })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
      /** @type {(value: unknown) => void} */ (finish)({ ok: true });

      await waitFor(() => expect(screen.queryByText(/Delete this workout\?/)).toBeNull());
    });

    test("a failed delete keeps the confirm open, to try again", async () => {
      const onDeleteImportedWorkout = vi.fn(async () => ({ ok: false, error: "Offline." }));
      renderView({ workouts: [RUN], onDeleteImportedWorkout });

      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
      fireEvent.click(screen.getByRole("button", { name: "Delete workout" }));

      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Delete workout" })).toBeEnabled()
      );
      expect(screen.getByText(/Delete this workout\?/)).toBeVisible();
    });

    test("asks about one workout at a time", () => {
      renderView({
        workouts: [RUN, { ...RUN, id: "import-2", externalId: "9002", date: "2026-11-11" }]
      });

      const [first, second] = rowsIn("workouts");
      fireEvent.click(within(first).getByRole("button", { name: "Delete" }));

      expect(within(first).getByText(/Delete this workout\?/)).toBeVisible();
      expect(within(second).queryByText(/Delete this workout\?/)).toBeNull();
      expect(within(second).getByRole("button", { name: "Delete" })).toBeVisible();
    });

    // The outbox replays saves, not deletes, so a delete needs the server.
    test("offline, Delete is disabled, and says why", () => {
      markUnanswered();
      renderView({ workouts: [RUN] });

      expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
      expect(within(rowsIn("workouts")[0]).getByText("You're offline")).toBeVisible();
    });

    test("going offline with the confirm open disables Delete workout, not Cancel", () => {
      renderView({ workouts: [RUN] });
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));

      act(() => markUnanswered());

      expect(screen.getByRole("button", { name: "Delete workout" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
    });
  });
});
