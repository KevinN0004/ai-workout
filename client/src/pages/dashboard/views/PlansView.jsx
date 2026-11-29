/**
 * The dashboard's Weekly plan view, the plan hub: the workout week, the saved
 * exercises, the meals week and the week's tips. Rendered by DashboardPage,
 * which loads it lazily.
 */
import { useEffect, useMemo, useState } from "react";
import { buildPlanDayPrefill, buildWeeklyMealPlan } from "../planUtils";
import { weekDateKeys } from "../planWeek";
import { isRestDay, savedPlanDays } from "../../../app/plans";
import { getLocalDateKey, getPreferredMeasurementSystem } from "../../../app/units";
import { sessionFromPlanDay } from "../../../app/workoutSession";
import ModalPortal from "../../../components/ModalPortal";
import OfflineHint from "../../../components/OfflineHint";
import SwapStep from "../../../components/SwapStep";
import useConnection from "../../../hooks/useConnection";
import PlanDaySwaps from "../components/PlanDaySwaps";
import WeekProgression from "../components/WeekProgression";
import { hasWord } from "../wordMatch";
import "./PlansView.css";

// The words each day tip is picked by, matched whole (hasWord), with the
// plurals a plan writes. The first list that matches wins, in this order.
const PUSH_WORDS = ["push", "chest", "shoulder", "shoulders", "triceps", "tricep"];
const PULL_WORDS = ["pull", "pulls", "back", "biceps", "bicep", "row", "rows", "rowing"];
const LEG_WORDS = [
  "leg",
  "legs",
  "quad",
  "quads",
  "hamstring",
  "hamstrings",
  "glute",
  "glutes",
  "squat",
  "squats",
  "deadlift",
  "deadlifts",
  "lunge",
  "lunges"
];
const CONDITIONING_WORDS = [
  "hiit",
  "conditioning",
  "cardio",
  "run",
  "runs",
  "running",
  "cycle",
  "cycling"
];
// A back squat is a squat, though "back" is a pull word.
const BACK_SQUAT = /\bback squat/g;

/** @typedef {import("../DashboardPage.jsx").DashboardPageProps} DashboardPageProps */
/** @typedef {import("../DashboardPage.jsx").DashboardMetrics} DashboardMetrics */
/** @typedef {import("../DashboardPage.jsx").DashboardProgression} DashboardProgression */

/**
 * The day whose details are open: its weekday, the workout or meal side, and
 * the exercise being swapped, if any.
 * @typedef {{ dayKey: string, mode: "workout" | "meal", swapping?: string | null }} SelectedDetail
 */

const SAVED_EXERCISE_PAGE_SIZE = 24;

/**
 * The week comes from `latestPlanByWeekday`, the newest saved plan's lines by
 * weekday; `openPlannerFromProfile` opens the planner to make a new one. A day's
 * card opens a details modal for its workout or its meals. The saved exercises
 * show SAVED_EXERCISE_PAGE_SIZE at a time, and `onRemoveSavedExercise` takes the
 * saved entry's `id`, not its wger `exerciseId`. The meals week follows the
 * latest plan's goal, else the planner form's (`fallbackPlan`); the
 * `goals.goalType` step between them never applies, because the server's goals
 * carry none. A training day the newest plan saved a structure for can be logged
 * against: its details fill App's workout form through `setWorkoutForm` and open
 * the modal with `setWorkoutModalOpen`, and its card says once a session links
 * to it. A rest day's card says so, and offers no log. `progression` is the
 * week's (roadmap B4): a day's details show its lifts' loads, answered through
 * `onAnswerProgression` with `progressionError` beside them, and the log opens
 * at the week's sets and loads. Start workout hands `onStartSession` the day as
 * an in-gym session (roadmap B6). A day's exercises can be swapped (roadmap C4)
 * in a step inside the same dialog, over `apiFetch`, and the plan the server
 * answers goes to `onPlanChanged`. Offline, removing a saved exercise is
 * disabled: it cannot be kept for later.
 * @param {Pick<DashboardPageProps, "weekDays" | "latestPlanByWeekday" | "openPlannerFromProfile" | "dashboard" | "onRemoveSavedExercise" | "setWorkoutForm" | "setWorkoutModalOpen" | "onStartSession" | "apiFetch" | "onPlanChanged"> & { fallbackPlan: DashboardPageProps["form"], onOpenGuides: () => void, progression?: DashboardProgression["progression"], onAnswerProgression: DashboardProgression["answer"], progressionError?: DashboardProgression["error"] }} props
 */
export default function PlansView({
  weekDays,
  latestPlanByWeekday,
  openPlannerFromProfile,
  dashboard,
  fallbackPlan,
  onRemoveSavedExercise,
  onOpenGuides,
  setWorkoutForm,
  setWorkoutModalOpen,
  progression = null,
  onAnswerProgression,
  progressionError = "",
  onStartSession,
  apiFetch,
  onPlanChanged
}) {
  // ---- State, the meals week and the day details ----------------------------
  // Swap, its step and Back show only in the open details, so each updater
  // that spreads the detail below has one.
  const [selectedDetail, setSelectedDetail] = useState(/** @type {SelectedDetail | null} */ (null));
  const [visibleSavedCount, setVisibleSavedCount] = useState(SAVED_EXERCISE_PAGE_SIZE);
  const offline = useConnection() === "offline";

  const weeklyMealPlan = useMemo(() => {
    const latestPlan = dashboard?.plans?.[0];
    const goalText =
      latestPlan?.goal ||
      // The server's goals carry no goalType, as the summary above says.
      /** @type {(NonNullable<DashboardPageProps["dashboard"]> & { goals?: { goalType?: string } }) | null} */ (
        dashboard
      )?.goals?.goalType ||
      fallbackPlan?.goal ||
      "Build lean strength and energy";
    return buildWeeklyMealPlan({
      weekDays,
      latestPlanByWeekday,
      goalText,
      targetCalories: dashboard?.goals?.targetCalories
    });
  }, [dashboard, fallbackPlan, latestPlanByWeekday, weekDays]);

  const selectedDay = useMemo(() => {
    if (!selectedDetail?.dayKey) return null;
    const mealDay = weeklyMealPlan.days.find(
      (/** @type {{ key: string }} */ day) => day.key === selectedDetail.dayKey
    );
    if (!mealDay) return null;
    return {
      ...mealDay,
      workoutLines: latestPlanByWeekday[selectedDetail.dayKey] || []
    };
  }, [selectedDetail, weeklyMealPlan.days, latestPlanByWeekday]);

  // ---- Logging a plan day ---------------------------------------------------
  // Only the newest plan, and only when it was saved with its structure: a
  // session's planDayIndex points into those days, never into a text parse.
  // Only a training day: a rest day is not a planned session.
  const latestPlan = dashboard?.plans?.[0];
  const savedDays = useMemo(() => savedPlanDays(latestPlan), [latestPlan]);
  /** @param {string} weekday */
  const savedDayFor = (weekday) =>
    savedDays?.find((day) => day.weekday === weekday && !isRestDay(day.lines)) ?? null;

  // The newest plan's days a workout session dated this week links to, pending
  // ones included, since the dashboard lists an entry still inside its undo
  // window. A plan runs for many weeks, so an earlier week's log marks nothing.
  const loggedDayIndexes = useMemo(() => {
    const sessions = Array.isArray(dashboard?.workoutSessions) ? dashboard.workoutSessions : [];
    const thisWeek = new Set(weekDateKeys(new Date()));
    // Asked below with a day that may have no index, which has() answers false.
    return new Set(
      /** @type {Array<number | null | undefined>} */ (
        sessions
          .filter(
            (session) =>
              latestPlan && session.planId === latestPlan.id && thisWeek.has(session.date)
          )
          .map((session) => session.planDayIndex)
      )
    );
  }, [dashboard, latestPlan]);

  // The loads show in the region's unit, as the Log workout modal enters them.
  const system = useMemo(() => getPreferredMeasurementSystem(), []);

  // A saved day exists only for the newest plan, so latestPlan is there
  // wherever a day is logged, started or swapped.
  /** @param {import("../../../app/plans.js").PlanDay} day */
  const logPlanDay = (day) => {
    setWorkoutForm({
      date: getLocalDateKey(),
      duration: "",
      ...buildPlanDayPrefill(day, progression, system),
      planId: /** @type {NonNullable<typeof latestPlan>} */ (latestPlan).id,
      planDayIndex: day.index,
      // A saved day is found by its weekday (savedDayFor), so it has one.
      planDayLabel: /** @type {string} */ (day.weekday)
    });
    setSelectedDetail(null);
    setWorkoutModalOpen(true);
  };
  // The in-gym session for the day (roadmap B6), from the same cards the Log
  // workout form opens with, so both start at the week's sets and loads.
  /** @param {import("../../../app/plans.js").PlanDay} day */
  const startPlanDay = (day) => {
    setSelectedDetail(null);
    onStartSession(
      sessionFromPlanDay({
        day,
        cards: buildPlanDayPrefill(day, progression, system).exerciseSets,
        planId: /** @type {NonNullable<typeof latestPlan>} */ (latestPlan).id,
        system,
        now: Date.now()
      })
    );
  };
  const selectedSavedDay = selectedDay ? savedDayFor(selectedDay.key) : null;

  // Escape closes the day details while they are open. ModalPortal's own
  // Escape handling already does the same, so this listener is a second copy.
  useEffect(() => {
    if (!selectedDay) return undefined;
    /** @param {KeyboardEvent} event */
    const onKeyDown = (event) => {
      if (event.key === "Escape") setSelectedDetail(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedDay]);

  // ---- Tips week ------------------------------------------------------------
  const { trainingDays, recoveryDays, dailyTips, weeklyTips } = useMemo(() => {
    // A training day is a weekday whose lines are not a rest day's (isRestDay):
    // the generator gives rest days lines too. The rest are recovery.
    const trainingDays = weekDays.filter(
      ({ key }) => !isRestDay(latestPlanByWeekday[key] || [])
    ).length;
    const recoveryDays = Math.max(weekDays.length - trainingDays, 0);

    // One cue per day, picked by keyword from the day's lines.
    const dailyTips = weekDays.map(({ label, key }) => {
      const lines = latestPlanByWeekday[key] || [];
      const merged = lines.join(" ").toLowerCase().replace(BACK_SQUAT, "squat");

      // A rest day gets the recovery cue. Otherwise the first focus that
      // matches wins, in the order push, pull, legs, conditioning, and a
      // general cue covers a day that matches none.
      if (isRestDay(lines)) {
        return {
          label,
          text: "Recovery day: keep intensity low, do 15-30 min easy movement, and prioritize sleep and hydration."
        };
      }

      if (hasWord(merged, PUSH_WORDS)) {
        return {
          label,
          text: "Push focus: keep shoulder blades stable on presses, stop 1-2 reps before failure, and track top-set load."
        };
      }

      if (hasWord(merged, PULL_WORDS)) {
        return {
          label,
          text: "Pull focus: start reps by driving elbows back, control the eccentric, and match pull volume to push volume."
        };
      }

      if (hasWord(merged, LEG_WORDS)) {
        return {
          label,
          text: "Leg focus: use longer rest on compounds (2-3 min), keep reps controlled, and avoid adding load if depth breaks down."
        };
      }

      if (hasWord(merged, CONDITIONING_WORDS)) {
        return {
          label,
          text: "Conditioning focus: keep effort targets clear, avoid sprinting every interval, and recover fully between hard bouts."
        };
      }

      return {
        label,
        text: "Session focus: prioritize your first compound lifts, keep form strict, and progress by small weekly increments."
      };
    });

    // The weekly principles always ask for at least one recovery day.
    const minRecoveryDays = Math.max(recoveryDays, 1);
    const weeklyTips = [
      "Progressive overload: add 1 rep or small load increases only when form stays clean.",
      "Balance push and pull work to keep shoulders healthy and posture strong.",
      `Keep at least ${minRecoveryDays} recovery day${minRecoveryDays === 1 ? "" : "s"} this week.`,
      "Use a deload every 4-8 weeks or sooner if performance and recovery are dropping."
    ];

    return { trainingDays, recoveryDays, dailyTips, weeklyTips };
  }, [weekDays, latestPlanByWeekday]);

  // ---- Saved exercises ------------------------------------------------------

  // Memoized because the `: []` fallback would otherwise be a new array every
  // render, defeating the memo below.
  const savedExercises = useMemo(
    () => (Array.isArray(dashboard?.savedExercises) ? dashboard.savedExercises : []),
    [dashboard]
  );
  const visibleSavedExercises = useMemo(
    () => savedExercises.slice(0, visibleSavedCount),
    [savedExercises, visibleSavedCount]
  );

  // The list collapses back to its first page whenever the number of saved
  // exercises changes, a save or a removal included.
  useEffect(() => {
    setVisibleSavedCount(SAVED_EXERCISE_PAGE_SIZE);
  }, [savedExercises.length]);

  const hasWeeklyWorkoutPlan = weekDays.some(
    ({ key }) => (latestPlanByWeekday[key] || []).length > 0
  );

  // ---- Render ---------------------------------------------------------------
  return (
    <section className="panel plans-view">
      <h2>Plan hub</h2>
      <div className="plan-rows">
        {/* ---- Workout week ---- */}
        <section className="plan-row">
          <div className="plan-row-header">
            <div>
              <h3>Workout week</h3>
              <p className="muted">Build your weekly training block.</p>
            </div>
            <button type="button" className="ghost" onClick={openPlannerFromProfile}>
              Update plan
            </button>
          </div>
          <div className="plan-row-grid">
            {!hasWeeklyWorkoutPlan ? (
              <article className="hub-card plan-empty-state-card card-shell">
                <div className="card-section-head">
                  <h4>No weekly workout plan yet</h4>
                </div>
                <div className="card-section-body">
                  <p className="muted">
                    Build your weekly training block to unlock daily workout guidance.
                  </p>
                </div>
                <div className="card-section-foot">
                  <button type="button" className="ghost" onClick={openPlannerFromProfile}>
                    Create weekly plan
                  </button>
                </div>
              </article>
            ) : null}
            {weekDays.map(({ label, key }) => (
              <button
                key={key}
                type="button"
                className="hub-card hub-card-button card-shell"
                onClick={() => setSelectedDetail({ dayKey: key, mode: "workout" })}
              >
                <div className="card-section-head">
                  <h4>{label}</h4>
                </div>
                <div className="card-section-body">
                  {latestPlanByWeekday[key]?.length ? (
                    <ul className="hub-list">
                      {latestPlanByWeekday[key].slice(0, 4).map((line) => (
                        <li key={`${key}-${line}`}>{line}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">Generate a weekly plan to populate this day.</p>
                  )}
                </div>
                <div className="card-section-foot">
                  {latestPlanByWeekday[key]?.length > 0 && isRestDay(latestPlanByWeekday[key]) ? (
                    <p className="hub-card-hint">Rest day</p>
                  ) : null}
                  {loggedDayIndexes.has(savedDayFor(key)?.index) ? (
                    <p className="hub-card-hint">Logged</p>
                  ) : null}
                  <p className="hub-card-hint">View day details</p>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* ---- Saved exercises ---- */}
        <section className="plan-row">
          <div className="plan-row-header">
            <div>
              <h3>Saved exercise bank</h3>
              <p className="muted">
                Exercises saved from Guides for quick use in your weekly plans.
              </p>
            </div>
            <div className="tips-status-pill">
              {savedExercises.length} saved exercise{savedExercises.length === 1 ? "" : "s"}
            </div>
          </div>
          <div className="plan-row-grid">
            {visibleSavedExercises.map((item) => (
              <article key={item.id} className="hub-card saved-exercise-card card-shell">
                <div className="card-section-head">
                  <h4>{item.name || "Exercise"}</h4>
                </div>
                <div className="card-section-body">
                  <p className="muted">{item.category || "General"}</p>
                  {Array.isArray(item.muscles) && item.muscles.length ? (
                    <p className="muted">Muscles: {item.muscles.slice(0, 4).join(", ")}</p>
                  ) : null}
                  {Array.isArray(item.equipment) && item.equipment.length ? (
                    <p className="muted">Equipment: {item.equipment.slice(0, 3).join(", ")}</p>
                  ) : null}
                  {item.reason ? <p className="muted">Why saved: {item.reason}</p> : null}
                </div>
                <div className="card-section-foot saved-exercise-actions">
                  {item.videoUrl ? (
                    <a href={item.videoUrl} target="_blank" rel="noreferrer" className="ghost">
                      Video
                    </a>
                  ) : null}
                  <button
                    type="button"
                    className="ghost"
                    disabled={offline}
                    onClick={() => onRemoveSavedExercise?.(item.id)}
                  >
                    Remove
                  </button>
                  <OfflineHint />
                </div>
              </article>
            ))}
            {savedExercises.length > visibleSavedCount ? (
              <article className="hub-card plan-empty-state-card card-shell">
                <div className="card-section-head">
                  <h4>More saved exercises</h4>
                </div>
                <div className="card-section-body">
                  <p className="muted">
                    {savedExercises.length - visibleSavedCount} more exercise
                    {savedExercises.length - visibleSavedCount === 1 ? "" : "s"} available.
                  </p>
                </div>
                <div className="card-section-foot">
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => setVisibleSavedCount((prev) => prev + SAVED_EXERCISE_PAGE_SIZE)}
                  >
                    Show more
                  </button>
                </div>
              </article>
            ) : null}
            {!savedExercises.length ? (
              <article className="hub-card plan-empty-state-card card-shell">
                <div className="card-section-head">
                  <h4>No saved exercises yet</h4>
                </div>
                <div className="card-section-body">
                  <p className="muted">
                    Open Guides, browse exercises, and tap Save to add your favorites here.
                  </p>
                </div>
                <div className="card-section-foot">
                  <button type="button" className="ghost" onClick={onOpenGuides}>
                    Open guides
                  </button>
                </div>
              </article>
            ) : null}
          </div>
        </section>

        {/* ---- Meals week ---- */}
        <section className="plan-row">
          <div className="plan-row-header">
            <div>
              <h3>Meals week</h3>
              <p className="muted">Curated weekly meals based on your goal and calorie target.</p>
            </div>
            <div className="meal-track-pill">
              {weeklyMealPlan.goalText} | {weeklyMealPlan.targetCalories} cal/day
            </div>
          </div>
          <div className="plan-row-grid">
            {weeklyMealPlan.days.map((day) => (
              <button
                key={day.key}
                type="button"
                className="hub-card hub-card-button card-shell"
                onClick={() => setSelectedDetail({ dayKey: day.key, mode: "meal" })}
              >
                <div className="card-section-head">
                  <h4>{day.label}</h4>
                  <p className="meal-day-type">
                    {day.trainingDay ? "Training day fuel" : "Recovery day fuel"}
                  </p>
                </div>
                <div className="card-section-body">
                  <ul className="hub-list meal-week-list">
                    <li>
                      <strong>Breakfast:</strong> {day.breakfast}
                    </li>
                    <li>
                      <strong>Lunch:</strong> {day.lunch}
                    </li>
                    <li>
                      <strong>Dinner:</strong> {day.dinner}
                    </li>
                    <li>
                      <strong>Snack:</strong> {day.snack}
                    </li>
                    <li>
                      <strong>Drink:</strong> {day.drink}
                    </li>
                  </ul>
                  <p className="muted">Calories: ~{day.calories}</p>
                  <p className="muted">Prep note: {day.prepNote}</p>
                </div>
                <div className="card-section-foot">
                  <p className="hub-card-hint">View day details</p>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* ---- Tips week ---- */}
        <section className="plan-row">
          <div className="plan-row-header">
            <div>
              <h3>Tips week</h3>
              <p className="muted">Guidance to keep the week on track.</p>
            </div>
            <div className="tips-status-pill">
              {trainingDays} training day{trainingDays === 1 ? "" : "s"} | {recoveryDays} recovery
              day{recoveryDays === 1 ? "" : "s"}
            </div>
          </div>
          <div className="plan-row-grid plan-row-grid-split">
            <div className="hub-card card-shell">
              <div className="card-section-head">
                <h4>Daily cues</h4>
              </div>
              <div className="card-section-body">
                <ul className="hub-list tips-day-list">
                  {dailyTips.map((tip) => (
                    <li key={`tip-${tip.label}`}>
                      <strong>{tip.label}:</strong> {tip.text}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="hub-card card-shell">
              <div className="card-section-head">
                <h4>Weekly principles</h4>
              </div>
              <div className="card-section-body">
                <ul className="hub-list tips-week-list">
                  {weeklyTips.map((tip) => (
                    <li key={`weekly-${tip}`}>{tip}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* ---- Day details ---- */}
      {selectedDay && (
        <ModalPortal open={Boolean(selectedDay)} onClose={() => setSelectedDetail(null)}>
          <div
            className="modal-backdrop dashboard-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={`${selectedDay.key} ${selectedDetail?.mode || "day"} details`}
            onClick={() => setSelectedDetail(null)}
          >
            <div
              className="modal dashboard-modal plan-day-detail-modal"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="modal-header">
                <h2>
                  {selectedDay.key} {selectedDetail?.mode === "workout" ? "Workout" : "Meal"}{" "}
                  details
                </h2>
                <button
                  type="button"
                  className="ghost icon-button"
                  aria-label="Close details"
                  title="Close"
                  onClick={() => setSelectedDetail(null)}
                >
                  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                    <path
                      d="M6 6l12 12M18 6L6 18"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>
              <div className="modal-body plan-day-detail-grid">
                {selectedDetail?.swapping && selectedSavedDay ? (
                  <SwapStep
                    apiFetch={apiFetch}
                    planId={/** @type {NonNullable<typeof latestPlan>} */ (latestPlan).id}
                    exercise={selectedDetail.swapping}
                    onSwapped={(plan) => {
                      onPlanChanged(plan);
                      setSelectedDetail((detail) => ({
                        .../** @type {SelectedDetail} */ (detail),
                        swapping: null
                      }));
                    }}
                    onBack={() =>
                      setSelectedDetail((detail) => ({
                        .../** @type {SelectedDetail} */ (detail),
                        swapping: null
                      }))
                    }
                  />
                ) : selectedDetail?.mode === "workout" ? (
                  <section className="plan-day-detail-col">
                    <h3>Workout details</h3>
                    {selectedDay.workoutLines.length ? (
                      <ul className="hub-list plan-detail-list">
                        {selectedDay.workoutLines.map((line) => (
                          <li key={`${selectedDay.key}-${line}`}>{line}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="muted">Recovery or rest day. No workout block assigned.</p>
                    )}
                    {selectedSavedDay ? (
                      <WeekProgression
                        week={progression}
                        prescriptions={selectedSavedDay.prescriptions ?? []}
                        system={system}
                        onAnswer={onAnswerProgression}
                        error={progressionError}
                      />
                    ) : null}
                    {selectedSavedDay?.prescriptions?.length ? (
                      <PlanDaySwaps
                        apiFetch={apiFetch}
                        planId={/** @type {NonNullable<typeof latestPlan>} */ (latestPlan).id}
                        prescriptions={selectedSavedDay.prescriptions}
                        onSwap={(name) =>
                          setSelectedDetail((detail) => ({
                            .../** @type {SelectedDetail} */ (detail),
                            swapping: name
                          }))
                        }
                        onPlanChanged={onPlanChanged}
                      />
                    ) : null}
                    {selectedSavedDay ? (
                      <div className="plan-day-actions">
                        <button
                          type="button"
                          className="cta"
                          onClick={() => startPlanDay(selectedSavedDay)}
                        >
                          Start workout
                        </button>
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => logPlanDay(selectedSavedDay)}
                        >
                          Log this workout
                        </button>
                      </div>
                    ) : null}
                  </section>
                ) : (
                  <section className="plan-day-detail-col">
                    <h3>Meal details</h3>
                    <ul className="hub-list plan-detail-list">
                      <li>
                        <strong>Breakfast:</strong> {selectedDay.breakfast}
                      </li>
                      <li>
                        <strong>Lunch:</strong> {selectedDay.lunch}
                      </li>
                      <li>
                        <strong>Dinner:</strong> {selectedDay.dinner}
                      </li>
                      <li>
                        <strong>Snack:</strong> {selectedDay.snack}
                      </li>
                      <li>
                        <strong>Drink:</strong> {selectedDay.drink}
                      </li>
                    </ul>
                    <p className="muted">Calories target: ~{selectedDay.calories}</p>
                    <p className="muted">Prep note: {selectedDay.prepNote}</p>
                  </section>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </section>
  );
}
