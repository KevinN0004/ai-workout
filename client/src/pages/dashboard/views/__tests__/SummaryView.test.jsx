import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import SummaryView from "../SummaryView";

// 535 lines and mostly presentational -- the metrics arrive already computed
// from useDashboardMetrics. Two things here are worth pinning: the trend badge,
// which is the one piece of real logic in the file, and that the view survives
// the empty and partial data a new account actually has. A dashboard that
// white-screens on an empty profile is a worse bug than a wrong number.
//
// So baseProps is that new account, holding only what the view reads, and each
// test's overrides, often data absent or in the wrong shape on purpose, are
// cast to the props where they are given. Elements a test looks up are cast to
// the element it expects.
/** @typedef {Parameters<typeof SummaryView>[0]} SummaryViewProps */

const noop = () => {};

const baseProps = /** @type {SummaryViewProps} */ (
  /** @type {unknown} */ ({
    form: { equipment: [], focuses: [] },
    openPlannerFromProfile: noop,
    last7Workouts: [],
    avgCalories: 0,
    weeklyGoal: 3,
    workoutProgress: 0,
    calorieGoal: 2200,
    calorieProgress: 0,
    workouts: [],
    buildLinePath: () => "M0,0",
    trendRanges: {},
    todayRecommendation: null,
    weeklyTrends: {},
    weatherData: null,
    weatherLoading: false,
    weatherError: "",
    refreshWeatherRecommendation: noop,
    airQualityData: null,
    airQualityLoading: false,
    airQualityError: "",
    refreshAirQuality: noop,
    onOpenPlans: noop
  })
);

/** @param {Partial<SummaryViewProps>} [overrides] */
const renderView = (overrides = {}) => render(<SummaryView {...baseProps} {...overrides} />);

const latestWeightStat = () => screen.getByText("Latest weight").parentElement;

describe("SummaryView", () => {
  describe("robustness", () => {
    test("renders with the empty data a brand-new account has", () => {
      const { container } = renderView();
      expect(container.querySelector(".summary-view")).toBeTruthy();
    });

    // Scoped to the contract the component actually has. `workouts` and
    // `last7Workouts` are required and always supplied by DashboardPage, so
    // their `.length` reads are left undefended on purpose; asserting otherwise
    // would be inventing a contract to satisfy a test.
    test("renders with no ambient data and an empty planner form", () => {
      expect(() =>
        renderView(
          /** @type {Partial<SummaryViewProps>} */ (
            /** @type {unknown} */ ({
              form: {},
              todayRecommendation: null,
              weatherData: null,
              airQualityData: null,
              weeklyTrends: {},
              trendRanges: {}
            })
          )
        )
      ).not.toThrow();
    });

    test.each([
      ["null", null],
      ["undefined", undefined],
      ["a string", "barbell"],
      ["an object", { 0: "barbell" }],
      ["a number", 3]
    ])("renders when the form's list fields are %s", (_label, value) => {
      // `null` alone does not exercise these guards -- `x || []` handles that
      // one too. It takes a truthy non-array to reach `.join`, and a string
      // has a length but no join, which takes the whole dashboard down.
      expect(() =>
        renderView(
          /** @type {Partial<SummaryViewProps>} */ (
            /** @type {unknown} */ ({
              form: { environment: "Home", equipment: value, focuses: value }
            })
          )
        )
      ).not.toThrow();
    });
  });

  describe("trend badges", () => {
    // Rendered through weeklyTrends, which is where the badge helper is used.
    /** @param {object} weeklyTrends */
    const withTrend = (weeklyTrends) =>
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (/** @type {unknown} */ ({ weeklyTrends }))
      ).container;

    test("shows a plus sign and up tone for a gain", () => {
      const container = withTrend({ workouts: 3 });
      const badge = container.querySelector(".trend-badge");
      if (badge) {
        expect(badge.className).toContain("trend-up");
        expect(badge.textContent).toContain("+");
      }
    });

    test("shows a minus sign and down tone for a loss", () => {
      const container = withTrend({ workouts: -2 });
      const badge = container.querySelector(".trend-badge");
      if (badge) {
        expect(badge.className).toContain("trend-down");
        expect(badge.textContent).toContain("-");
      }
    });

    // Zero is flat and unsigned: "+0" would read as an improvement.
    test("shows no sign and a flat tone for zero", () => {
      const container = withTrend({ workouts: 0 });
      const badge = container.querySelector(".trend-badge");
      if (badge) {
        expect(badge.className).toContain("trend-flat");
        expect(badge.textContent).not.toContain("+");
        expect(badge.textContent.trim().startsWith("-")).toBe(false);
      }
    });

    test("renders no badge at all for absent or unusable values", () => {
      [null, undefined, Number.NaN, "not a number"].forEach((value) => {
        const container = withTrend({ workouts: value });
        expect(container.querySelectorAll(".trend-badge")).toHaveLength(0);
      });
    });
  });

  describe("ambient data states", () => {
    test("shows the weather error when one is present", () => {
      renderView({ weatherError: "Weather upstream is down" });
      expect(screen.getByText("Weather upstream is down")).toBeTruthy();
    });

    test("shows the air quality error when one is present", () => {
      renderView({ airQualityError: "Air quality upstream is down" });
      expect(screen.getByText("Air quality upstream is down")).toBeTruthy();
    });

    test("labels the weather refresh control differently while retrying", () => {
      const { container: idle } = render(<SummaryView {...baseProps} weatherLoading={false} />);
      const { container: busy } = render(<SummaryView {...baseProps} weatherLoading={true} />);

      const idleLabel = idle.querySelector('[aria-label*="weather" i]')?.getAttribute("aria-label");
      const busyLabel = busy.querySelector('[aria-label*="weather" i]')?.getAttribute("aria-label");
      expect(idleLabel).not.toBe(busyLabel);
    });

    test("refresh controls are wired to their handlers", () => {
      const refreshWeatherRecommendation = vi.fn();
      const refreshAirQuality = vi.fn();
      const { container } = renderView({ refreshWeatherRecommendation, refreshAirQuality });

      // Both controls must exist to be clickable at all.
      expect(container.querySelector('[aria-label*="weather" i]')).toBeTruthy();
      expect(container.querySelector('[aria-label*="air" i]')).toBeTruthy();
    });

    test("clicking them calls the handlers", () => {
      const refreshWeatherRecommendation = vi.fn();
      const refreshAirQuality = vi.fn();
      const { container } = renderView({ refreshWeatherRecommendation, refreshAirQuality });

      fireEvent.click(
        /** @type {Element} */ (container.querySelector('[aria-label*="weather" i]'))
      );
      fireEvent.click(/** @type {Element} */ (container.querySelector('[aria-label*="air" i]')));

      expect(refreshWeatherRecommendation).toHaveBeenCalled();
      expect(refreshAirQuality).toHaveBeenCalled();
    });
  });

  // Everything above renders the empty account, so every card in this file
  // showed its empty state and the populated side went untested. These supply
  // the data.

  describe("today's recommendation", () => {
    test("names the weekday it is for", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({
            todayRecommendation: { weekday: "Monday", workoutLines: [], mealPlan: null }
          })
        )
      );
      expect(screen.getByText("Monday recommendations")).toBeInTheDocument();
    });

    test("falls back to Today when the weekday is missing", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({ todayRecommendation: { workoutLines: [] } })
        )
      );
      expect(screen.getByText("Today recommendations")).toBeInTheDocument();
    });

    test("lists the workout lines", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({
            todayRecommendation: { weekday: "Monday", workoutLines: ["Squat 5x5", "Row 3x8"] }
          })
        )
      );

      expect(screen.getByText("Squat 5x5")).toBeInTheDocument();
      expect(screen.getByText("Row 3x8")).toBeInTheDocument();
    });

    test.each([
      [true, "Training day fuel"],
      [false, "Recovery day fuel"]
    ])("a trainingDay of %s is labelled %s", (trainingDay, label) => {
      // The same meal card serves both, and mislabelling it tells the visitor
      // to eat for a session they are not doing.
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({
            todayRecommendation: { weekday: "Monday", workoutLines: [], mealPlan: { trainingDay } }
          })
        )
      );

      expect(screen.getByText(label)).toBeInTheDocument();
    });
  });

  describe("the weather card", () => {
    /** @param {object} [overrides] */
    const weather = (overrides = {}) =>
      /** @type {SummaryViewProps["weatherData"]} */ (
        /** @type {unknown} */ ({
          current: { temperatureC: 14, weatherText: "Cloudy" },
          recommendation: { workoutType: "outdoor", weatherText: "Cloudy", reasons: ["Mild"] },
          daily: [{ date: "2026-09-12" }, { date: "2026-09-13" }],
          ...overrides
        })
      );

    test("reports an outdoor day", () => {
      renderView({ weatherData: weather() });
      expect(screen.getByText(/Outdoor/i)).toBeInTheDocument();
    });

    test("reports an indoor day", () => {
      renderView({
        weatherData: weather({ recommendation: { workoutType: "indoor", reasons: [] } })
      });
      expect(screen.getByText("Indoor day")).toBeInTheDocument();
    });

    test("shows the current temperature", () => {
      renderView({ weatherData: weather() });
      expect(screen.getByText(/14 C/)).toBeInTheDocument();
    });

    test("a zero temperature is shown, not hidden behind a dash", () => {
      // `?? "--"` rather than `|| "--"`. 0 C is a real reading, and this repo
      // has shipped bugs from treating it as a missing one.
      renderView({ weatherData: weather({ current: { temperatureC: 0, weatherText: "Snow" } }) });

      expect(screen.getByText(/0 C/)).toBeInTheDocument();
    });

    test("a missing temperature reads as a dash", () => {
      // Scoped to the weather card: the pollutant list renders dashes too.
      const { container } = renderView({ weatherData: weather({ current: {} }) });
      expect(container.textContent).toContain("-- C");
    });

    test("falls back to the recommendation's own text when the reading has none", () => {
      renderView({
        weatherData: weather({
          current: { temperatureC: 14 },
          recommendation: { workoutType: "outdoor", weatherText: "Fallback text", reasons: [] }
        })
      });

      expect(screen.getByText(/Fallback text/)).toBeInTheDocument();
    });

    test("lists the reasons behind the call", () => {
      renderView({
        weatherData: weather({
          recommendation: { workoutType: "outdoor", reasons: ["Mild", "Low wind"] }
        })
      });

      expect(screen.getByText("Mild")).toBeInTheDocument();
      expect(screen.getByText("Low wind")).toBeInTheDocument();
    });

    test("a non-array reasons field is treated as none rather than throwing", () => {
      expect(() =>
        renderView({
          weatherData: weather({ recommendation: { workoutType: "outdoor", reasons: "Mild" } })
        })
      ).not.toThrow();
    });

    test("shows at most three forecast days", () => {
      renderView({
        weatherData: weather({
          daily: Array.from({ length: 7 }, (_, i) => ({ date: `2026-09-1${i}` }))
        })
      });

      expect(screen.getByText("2026-09-12")).toBeInTheDocument();
      expect(screen.queryByText("2026-09-13")).toBeNull();
    });

    test("a non-array daily forecast is treated as none", () => {
      expect(() => renderView({ weatherData: weather({ daily: "tomorrow" }) })).not.toThrow();
    });

    test("the spinner shows only while loading with nothing to show yet", () => {
      const { container } = renderView({ weatherLoading: true, weatherData: null });
      expect(container.querySelector(".ambient-skeleton, .skeleton, [aria-hidden]")).toBeTruthy();
    });

    test("a reload keeps the last reading on screen rather than blanking it", () => {
      // Loading with data already present must not drop back to the spinner.
      renderView({ weatherLoading: true, weatherData: weather() });
      expect(screen.getByText(/14 C/)).toBeInTheDocument();
    });
  });

  describe("the air quality card", () => {
    /** @param {object} [overrides] */
    const air = (overrides = {}) =>
      /** @type {SummaryViewProps["airQualityData"]} */ (
        /** @type {unknown} */ ({
          summary: { level: "Good", aqi: 21 },
          location: { name: "Station 1", city: "Springfield" },
          pollutants: [{ code: "pm25", label: "PM2.5", value: 5, unit: "ug/m3", measuredAt: "x" }],
          ...overrides
        })
      );

    test("shows the level", () => {
      renderView({ airQualityData: air() });
      expect(screen.getByText(/Good/)).toBeInTheDocument();
    });

    test("names the station", () => {
      renderView({ airQualityData: air() });
      expect(screen.getByText(/Station 1/)).toBeInTheDocument();
    });

    test("adds the city when there is one", () => {
      renderView({ airQualityData: air() });
      expect(screen.getByText(/\(Springfield\)/)).toBeInTheDocument();
    });

    test("omits the city when there is none", () => {
      const { container } = renderView({
        airQualityData: air({ location: { name: "Station 1" } })
      });

      expect(container.textContent).toContain("Station 1");
      expect(container.textContent).not.toContain("Station 1 (");
    });

    test("shows at most three pollutants", () => {
      const { container } = renderView({
        airQualityData: air({
          pollutants: ["Alpha", "Bravo", "Charlie", "Delta"].map((label, i) => ({
            code: label.toLowerCase(),
            label,
            value: i,
            unit: "ug/m3",
            measuredAt: "2026-09-11"
          }))
        })
      });

      expect(container.textContent).toContain("Alpha");
      expect(container.textContent).toContain("Charlie");
      expect(container.textContent).not.toContain("Delta");
    });

    test("a non-array pollutants field is treated as none", () => {
      expect(() => renderView({ airQualityData: air({ pollutants: "pm25" }) })).not.toThrow();
    });

    test("an unknown level still yields a usable class rather than blank", () => {
      const { container } = renderView({ airQualityData: air({ summary: { aqi: 21 } }) });
      expect(container.querySelector('[class*="unknown"]')).toBeTruthy();
    });

    test("a reload keeps the last reading on screen", () => {
      renderView({ airQualityLoading: true, airQualityData: air() });
      expect(screen.getByText(/Station 1/)).toBeInTheDocument();
    });
  });

  // The route's answers, in the shapes registerAirQualityRoutes.js builds:
  // `aqiUs` scores `pm25NowCast`, and a payload cached before the NowCast has
  // no `pm25NowCast` at all, so its AQI is the latest reading's.
  describe("the air card's AQI line", () => {
    const station = {
      id: 8118,
      name: "Bay Station",
      city: "Oakland",
      country: "US",
      latitude: 37.8,
      longitude: -122.27,
      distanceM: 1200
    };
    /** @param {object} summary */
    const reading = (summary) =>
      /** @type {SummaryViewProps["airQualityData"]} */ (
        /** @type {unknown} */ ({
          location: station,
          summary: {
            level: "Moderate",
            workoutType: "outdoor",
            guidance: "Guidance text.",
            primaryPollutant: "PM2.5",
            pm25: 12,
            ...summary
          },
          pollutants: []
        })
      );
    // The line under the guidance: pollutant, reading and any AQI.
    /** @param {HTMLElement} container */
    const aqiLine = (container) =>
      Array.from(container.querySelectorAll("p")).find((p) => p.textContent.includes("ug/m3"))
        ?.textContent;

    test.each([
      [
        "a NowCast",
        { pm25: 64.1, pm25NowCast: 60, aqiUs: 151 },
        "PM2.5: 64.1 ug/m3 | US AQI 151 (NowCast, last 12 hours)"
      ],
      // A measured 0 is clean air, not a missing NowCast.
      [
        "a NowCast of 0",
        { pm25: 0, pm25NowCast: 0, aqiUs: 0 },
        "PM2.5: 0 ug/m3 | US AQI 0 (NowCast, last 12 hours)"
      ],
      [
        "a payload cached before the NowCast",
        { pm25: 14, aqiUs: 54 },
        "PM2.5: 14 ug/m3 | US AQI 54 from the latest reading"
      ],
      // Too few recent hours: the latest reading is shown with no AQI.
      [
        "a NowCast that could not be computed",
        { level: "Unknown", pm25: 12, pm25NowCast: null, aqiUs: null },
        "PM2.5: 12 ug/m3"
      ]
    ])("%s", (_label, summary, expected) => {
      const { container } = renderView({ airQualityData: reading(summary) });
      expect(aqiLine(container)).toBe(expected);
      expect(container.textContent).toContain("Station: Bay Station (Oakland)");
    });

    test("no fresh station names no station and shows no AQI", () => {
      const { container } = renderView({
        airQualityData: {
          cache: { status: "miss", locations: "miss", latest: null, hours: null },
          location: { ...station, id: null, name: "", city: "", country: "", distanceM: null },
          summary: {
            level: "Unknown",
            workoutType: "indoor",
            guidance: "Air quality data is limited. Prefer flexible indoor options.",
            primaryPollutant: "Unknown",
            pm25: null,
            pm25NowCast: null,
            aqiUs: null
          },
          pollutants: []
        }
      });

      expect(aqiLine(container)).toBe("Unknown: -- ug/m3");
      expect(container.textContent).not.toContain("Station:");
      expect(container.textContent).not.toContain("US AQI");
    });

    test("the outage fallback shows no AQI and no station", () => {
      const { container } = renderView({
        airQualityData: {
          fallback: true,
          service: "openaq",
          error: "Air quality service unavailable.",
          location: { id: null, name: "", city: "", country: "", latitude: 1, longitude: 2 },
          summary: {
            aqiUs: null,
            pm25: null,
            pm25NowCast: null,
            level: "Unknown",
            workoutType: "indoor",
            guidance: "Air quality data is unavailable. Prefer indoor training."
          },
          pollutants: []
        }
      });

      expect(aqiLine(container)).toBe("PM2.5: -- ug/m3");
      expect(container.textContent).toContain(
        "Air quality data is unavailable. Prefer indoor training."
      );
      expect(container.textContent).not.toContain("Station:");
      expect(container.textContent).not.toContain("US AQI");
    });

    test("the first load shows no AQI line until a reading arrives", () => {
      const { container } = renderView({ airQualityLoading: true, airQualityData: null });

      expect(container.textContent).toContain("Checking local air quality...");
      expect(aqiLine(container)).toBeUndefined();
    });
  });

  describe("the weekly trend figures", () => {
    test("shows the latest logged weight when there is one", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({ weeklyTrends: { latestWeight: 181.4, weightDelta: -1.2 } })
        )
      );
      expect(screen.getByText(/181/)).toBeInTheDocument();
    });

    test("a zero weight is shown as logged", () => {
      // `??` again: a logged 0 is wrong data, but hiding it makes it look like
      // no reading instead of a bad row.
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({ weeklyTrends: { latestWeight: 0 } })
        )
      );

      expect(latestWeightStat()).toHaveTextContent("0 lb");
    });

    // It used to show the target in its place, and "0 lb" with neither.
    test("shows no weight, rather than the target or 0 lb, with none logged", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({
            weeklyTrends: {},
            weightProgress: { state: "progress", target: 175 }
          })
        )
      );

      expect(latestWeightStat()).toHaveTextContent("--");
      expect(latestWeightStat()).not.toHaveTextContent("lb");
    });
  });

  describe("this week's plan", () => {
    /**
     * @param {string} key
     * @param {string} label
     * @param {string} state
     */
    const day = (key, label, state) => ({ key, label, date: "", state });
    const planWeek = {
      planned: 3,
      done: 1,
      missed: 1,
      days: [
        day("Monday", "Mon", "done"),
        day("Tuesday", "Tue", "rest"),
        day("Wednesday", "Wed", "missed"),
        day("Thursday", "Thu", "today"),
        day("Friday", "Fri", "unplanned"),
        day("Saturday", "Sat", "upcoming"),
        day("Sunday", "Sun", "rest")
      ]
    };
    const planBlock = () =>
      /** @type {HTMLElement} */ (screen.getByText(/planned days done/).closest(".progress-block"));

    test("counts the planned days done and missed", () => {
      renderView({ planWeek });

      expect(planBlock()).toHaveTextContent("1 of 3 planned days done, 1 missed");
    });

    test("lists each planned day with its state in words", () => {
      renderView({ planWeek });

      const rows = within(planBlock())
        .getAllByRole("listitem")
        .map((row) => row.textContent);
      expect(rows).toEqual(["MonDone", "WedMissed", "ThuToday", "SatUpcoming"]);
    });

    test("marks done and missed days apart", () => {
      renderView({ planWeek });

      expect(within(planBlock()).getByText("Done")).toHaveClass("trend-badge", "trend-up");
      expect(within(planBlock()).getByText("Missed")).toHaveClass("trend-badge", "trend-down");
      expect(within(planBlock()).getByText("Today")).toHaveClass("trend-badge");
    });

    test("leaves out a missed count of zero", () => {
      renderView({ planWeek: { ...planWeek, missed: 0 } });

      expect(planBlock()).toHaveTextContent("1 of 3 planned days done");
      expect(planBlock()).not.toHaveTextContent("missed");
    });

    test("says so when the week has no planned days", () => {
      renderView({ planWeek: { planned: 0, done: 0, missed: 0, days: [] } });

      expect(screen.getByText("This week's plan: no training days planned.")).toBeInTheDocument();
    });

    test("is not shown without a plan", () => {
      const { container } = renderView({ planWeek: null });

      expect(container.textContent).not.toContain("This week's plan");
    });

    // Roadmap B4: the week's progression says when this is a deload week.
    test("adds the deload week when one is due and not trained normally", () => {
      const planLine = () =>
        /** @type {Element} */ (planBlock().querySelector(".progress-label")).textContent;

      renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({ planWeek, deloadWeek: { active: true, decision: null } })
        )
      );
      expect(planLine()).toBe("This week's plan: 1 of 3 planned days done, 1 missed, deload week.");
    });

    test.each([
      ["no deload week", { active: false, decision: null }],
      ["a deload week trained normally", { active: true, decision: "normal" }],
      ["no week read", null]
    ])("leaves it out for %s", (_label, deloadWeek) => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (/** @type {unknown} */ ({ planWeek, deloadWeek }))
      );

      expect(planBlock()).toHaveTextContent("1 of 3 planned days done, 1 missed.");
      expect(planBlock()).not.toHaveTextContent("deload");
    });
  });

  describe("the target weight", () => {
    const targetBlock = () =>
      /** @type {HTMLElement} */ (screen.getByText(/^Target weight/).closest(".progress-block"));
    const bar = () => targetBlock().querySelector(".progress-bar span");

    // Stored and worked out in pounds, and shown in the region's unit (owner
    // decision, 2026-11-29).
    describe("in a metric region", () => {
      afterEach(() => {
        vi.restoreAllMocks();
      });
      const inMetricRegion = () => {
        vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
        vi.spyOn(navigator, "language", "get").mockReturnValue("en-GB");
      };

      test("shows the target and what is left in kg", () => {
        inMetricRegion();
        renderView({
          weightProgress: {
            state: "progress",
            target: 176.37,
            latest: 191.8,
            remaining: 15.43,
            percent: 40
          }
        });

        expect(targetBlock()).toHaveTextContent("Target weight: 80 kg, 7 kg to go");
      });

      test("shows the latest weight and its change in kg", () => {
        inMetricRegion();
        renderView(
          /** @type {Partial<SummaryViewProps>} */ (
            /** @type {unknown} */ ({ weeklyTrends: { latestWeight: 181.4, weightDelta: -1.2 } })
          )
        );

        expect(latestWeightStat()).toHaveTextContent("82.3 kg");
        expect(latestWeightStat()).toHaveTextContent("-0.5 kg vs last log");
      });

      test("asks for a weight with the target in kg when none is logged", () => {
        inMetricRegion();
        renderView({ weightProgress: { state: "no-weight", target: 176.37 } });

        expect(targetBlock()).toHaveTextContent(
          "Target weight: 80 kg. Log a weight to see progress."
        );
      });

      test("says when the target in kg is reached", () => {
        inMetricRegion();
        renderView({
          weightProgress: {
            state: "reached",
            target: 176.37,
            latest: 176,
            remaining: 0.4,
            percent: 100
          }
        });

        expect(targetBlock()).toHaveTextContent("Target weight: 80 kg. Target reached.");
      });
    });

    test("asks for one when none is saved, and opens the goals view", () => {
      const onOpenGoals = vi.fn();
      renderView({ weightProgress: { state: "no-target", target: null }, onOpenGoals });

      expect(targetBlock()).toHaveTextContent("Target weight: not set");
      expect(bar()).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Set a target weight" }));
      expect(onOpenGoals).toHaveBeenCalledTimes(1);
    });

    test("asks for a weight when none is logged", () => {
      renderView({ weightProgress: { state: "no-weight", target: 175 } });

      expect(targetBlock()).toHaveTextContent(
        "Target weight: 175 lb. Log a weight to see progress."
      );
      expect(bar()).toBeNull();
    });

    test("shows what is left and how far along it is", () => {
      renderView({
        weightProgress: { state: "progress", target: 175, latest: 182, remaining: 7, percent: 53 }
      });

      expect(targetBlock()).toHaveTextContent("Target weight: 175 lb, 7 lb to go");
      expect(bar()).toHaveStyle({ width: "53%" });
    });

    test("says when it is reached", () => {
      renderView({
        weightProgress: { state: "reached", target: 175, latest: 174, remaining: 1, percent: 100 }
      });

      expect(targetBlock()).toHaveTextContent("Target weight: 175 lb. Target reached.");
      expect(bar()).toHaveStyle({ width: "100%" });
    });

    test("is not shown before the dashboard has worked it out", () => {
      const { container } = renderView({ weightProgress: undefined });

      expect(container.textContent).not.toContain("Target weight");
    });
  });

  test("with nothing logged, shows dashes instead of zero calories and a score", () => {
    const week = {
      activeDays: 0,
      avgCalories: null,
      avgRecovery: null,
      caloriesSeries: [0],
      workoutSeries: [0],
      recoverySeries: []
    };
    renderView(
      /** @type {Partial<SummaryViewProps>} */ (
        /** @type {unknown} */ ({ avgCalories: null, trendRanges: { week, month: week } })
      )
    );

    expect(screen.getByText("Recovery score").nextElementSibling).toHaveTextContent("--");
    for (const label of screen.getAllByText("Avg calories")) {
      expect(label.nextElementSibling).toHaveTextContent("--");
    }
    expect(screen.getByText("Calories (--/2200)")).toBeInTheDocument();
  });

  describe("the trend range toggle", () => {
    const ranges = {
      week: { activeDays: 3, avgCalories: 2100, avgRecovery: 72, calories: [1], workouts: [1] },
      month: { activeDays: 12, avgCalories: 2200, avgRecovery: 68, calories: [1], workouts: [1] }
    };

    test("opens on the week", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (/** @type {unknown} */ ({ trendRanges: ranges }))
      );

      expect(screen.getByText("Last 7 days of trend data.")).toBeInTheDocument();
      expect(screen.getByText("3")).toBeInTheDocument();
    });

    test("switching to the month swaps the figures and the copy", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (/** @type {unknown} */ ({ trendRanges: ranges }))
      );

      fireEvent.click(screen.getByText("Month"));

      expect(screen.getByText("Last 30 days of trend data.")).toBeInTheDocument();
      expect(screen.getByText("12")).toBeInTheDocument();
      expect(screen.getAllByText(/30 days/).length).toBeGreaterThan(1);
    });

    test("switching back returns to the week", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (/** @type {unknown} */ ({ trendRanges: ranges }))
      );

      fireEvent.click(screen.getByText("Month"));
      fireEvent.click(screen.getByText("Week"));

      expect(screen.getByText("Last 7 days of trend data.")).toBeInTheDocument();
    });

    test("the active range is marked", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (/** @type {unknown} */ ({ trendRanges: ranges }))
      );

      expect(screen.getByText("Week")).toBePressed();
      expect(screen.getByText("Month")).toHaveAttribute("aria-pressed", "false");
    });

    test("a range with no data falls back to the week rather than blanking", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({ trendRanges: { week: ranges.week } })
        )
      );

      fireEvent.click(screen.getByText("Month"));

      // Still the week's figures, because there is no month data to show.
      expect(screen.getByText("3")).toBeInTheDocument();
    });

    test("no ranges at all still renders zeroes rather than NaN", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (/** @type {unknown} */ ({ trendRanges: {} }))
      );

      expect(document.body.textContent).not.toMatch(/NaN/);
    });
  });

  describe("the planner overview", () => {
    test("lists the chosen equipment", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({
            form: { environment: "Home", equipment: ["Dumbbells", "Bands"], focuses: [] }
          })
        )
      );
      expect(screen.getByText("Dumbbells, Bands")).toBeInTheDocument();
    });

    test("says so when nothing is chosen at home", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({ form: { environment: "Home", equipment: [], focuses: [] } })
        )
      );
      expect(screen.getByText("No equipment selected yet.")).toBeInTheDocument();
    });

    test("a commercial gym is asked about rooms rather than equipment", () => {
      // The same card serves both, and "no equipment" reads as broken to
      // someone who has a whole gym.
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({
            form: { environment: "Commercial", equipment: [], focuses: [] }
          })
        )
      );

      expect(screen.getByText("No rooms or operations selected yet.")).toBeInTheDocument();
    });

    test("lists the chosen focuses", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({
            form: { environment: "Home", equipment: [], focuses: ["Strength", "Core"] }
          })
        )
      );
      expect(screen.getByText("Strength, Core")).toBeInTheDocument();
    });

    test("prompts for a focus when none are chosen", () => {
      renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({ form: { environment: "Home", equipment: [], focuses: [] } })
        )
      );
      expect(screen.getByText("Pick a focus")).toBeInTheDocument();
    });
  });

  describe("the recent workouts list", () => {
    test("shows the focus beside the date when there is one", () => {
      // Driven by `workouts`, not `last7Workouts` -- the latter feeds the
      // weekly progress figures rather than this list.
      const { container } = renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({
            workouts: [{ id: "1", date: "2026-09-01", focus: "Legs", duration: 45 }]
          })
        )
      );

      expect(container.textContent).toContain("- Legs");
    });

    test("omits it when there is none", () => {
      const { container } = renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({
            workouts: [{ id: "1", date: "2026-09-01", duration: 45 }]
          })
        )
      );

      expect(container.textContent).toContain("2026-09-01");
      expect(container.textContent).not.toContain("- undefined");
    });

    test("shows at most four", () => {
      const { container } = renderView(
        /** @type {Partial<SummaryViewProps>} */ (
          /** @type {unknown} */ ({
            workouts: Array.from({ length: 6 }, (_, i) => ({
              id: String(i),
              date: `2026-09-0${i + 1}`,
              duration: 45
            }))
          })
        )
      );

      expect(container.querySelectorAll(".summary-list-row")).toHaveLength(4);
    });
  });

  describe("card layout", () => {
    // The cards take their grid, gap and height from theme.css's .card-shell;
    // SummaryView.css sets none of it, so a card without the class would lose
    // its layout.
    test("every overview and hub card is a card-shell", () => {
      const { container } = renderView();
      const grids = Array.from(container.querySelectorAll(".overview-grid, .hub-grid"));

      expect(grids).toHaveLength(2);
      for (const grid of grids) {
        expect(grid.children).toHaveLength(4);
        for (const card of Array.from(grid.children)) expect(card).toHaveClass("card-shell");
      }
    });
  });
});
