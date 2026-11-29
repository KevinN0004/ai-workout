/**
 * The dashboard's Logs view: the Progress panel, then the workout, calorie,
 * meal and progress-metric logs, newest first. Rendered by DashboardPage, which
 * loads it lazily.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  bodyWeightUnit,
  fromBodyWeightLb,
  getLocalDateKey,
  getPreferredMeasurementSystem,
  toKmOrMi,
  toNumberOrNull
} from "../../../app/units";
import OfflineHint from "../../../components/OfflineHint";
import useConnection from "../../../hooks/useConnection";
import { formatExerciseLine } from "../../../app/exerciseSets";
import { NO_PLAN_LINK } from "../../../app/plans";
import { blankSession } from "../../../app/workoutSession";
import ProgressPanel, { PrTag } from "../components/ProgressPanel";
import useOlderLogPages from "../hooks/useOlderLogPages";
import { prSessions } from "../progress";
import "./WorkoutsView.css";

/** @typedef {import("../DashboardPage.jsx").DashboardPageProps} DashboardPageProps */
/** @typedef {import("../DashboardPage.jsx").DashboardMetrics} DashboardMetrics */
/** @typedef {import("../DashboardPage.jsx").DashboardProgression} DashboardProgression */

const INITIAL_VISIBLE_ROWS = 40;
const ROW_BATCH_SIZE = 40;

/**
 * A row's date as a sortable timestamp; a missing or unparseable date sorts as
 * 0, last. A bare YYYY-MM-DD reads as UTC midnight, unlike useDashboardMetrics'
 * parseDateValue, which reads it as local midnight, but UTC midnights fall in
 * date order too, so the sort is the same.
 * @param {string | number | null | undefined} value
 */
const toSortTime = (value) => {
  if (!value) return 0;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 0 : parsed.getTime();
};

// An imported workout's line: where it came from, then its distance and
// average heart rate, each only when Strava had one.
/**
 * @param {{ distanceMeters?: unknown, averageHeartrate?: unknown }} item
 * @param {string} measurementSystem
 */
const importLine = (item, measurementSystem) => {
  const bpm = toNumberOrNull(item.averageHeartrate);
  return [
    "From Strava",
    toKmOrMi(item.distanceMeters, measurementSystem),
    bpm === null ? "" : `${Math.round(bpm)} bpm`
  ]
    .filter(Boolean)
    .join(" | ");
};

/**
 * @template {{ date?: string | null }} T
 * @param {T[]} items
 */
const sortByDateDesc = (items) =>
  [...items].sort((a, b) => toSortTime(b?.date) - toSortTime(a?.date));

// The dashboard's rows, then each fetched row whose id it does not already
// hold: useOlderLogPages' list starts with a copy of the dashboard's page.
/**
 * @template {{ id?: string }} T
 * @param {T[]} held
 * @param {T[]} older
 */
const mergeById = (held, older) => {
  const heldIds = new Set(held.map((item) => item?.id));
  return [...held, ...older.filter((item) => !heldIds.has(item?.id))];
};

/**
 * The four lists arrive deduplicated from useDashboardMetrics. Each shows
 * INITIAL_VISIBLE_ROWS and grows by ROW_BATCH_SIZE on "Show more". Workouts and
 * calories page over rows the dashboard already holds. Meal logs and metrics
 * do too, and once those run out "Show more" also fetches the next page
 * (useOlderLogPages), for as long as `pagination`, the dashboard response's,
 * says the server holds more. Both Add workout buttons set the workout form's
 * date to today and open the Log workout modal; the other empty states link to
 * the view where that log is entered. Start a blank workout hands
 * `onStartSession` an in-gym session with no exercises (roadmap B6). A workout,
 * calorie or meal row kept on the device and not yet sent (`isQueued`,
 * useOptimisticLogs) says so. A workout imported from Strava (roadmap C2) says
 * so, with its distance and heart rate, links to the activity on Strava, and
 * offers Delete behind a confirm, which calls `onDeleteImportedWorkout` with its
 * id (deleteImportedWorkout in events.js, `{ ok }` or `{ ok: false, error }`).
 * Delete needs the server, so it is disabled offline.
 * @param {Pick<DashboardMetrics, "mealLogs" | "progressMetrics"> & Pick<DashboardPageProps, "setWorkoutForm" | "setWorkoutModalOpen" | "onStartSession" | "onDeleteImportedWorkout"> & { workouts: Array<DashboardMetrics["recentWorkouts"][number] & { isQueued?: boolean }>, calories: Array<DashboardMetrics["calories"][number] & { isQueued?: boolean }>, pagination: DashboardPageProps["dashboardPagination"], onOpenCalories: () => void, onOpenMeal: () => void }} props
 */
export default function WorkoutsView({
  workouts,
  calories,
  mealLogs,
  progressMetrics,
  pagination,
  setWorkoutForm,
  setWorkoutModalOpen,
  onOpenCalories,
  onOpenMeal,
  onStartSession,
  onDeleteImportedWorkout
}) {
  // ---- Sorted lists and the visible slice of each ---------------------------
  // Loads show in the region's unit, and progress counts weeks to today, each
  // read once per mount.
  const measurementSystem = useMemo(() => getPreferredMeasurementSystem(), []);
  const today = useMemo(() => getLocalDateKey(), []);
  const [visibleRows, setVisibleRows] = useState({
    workouts: INITIAL_VISIBLE_ROWS,
    calories: INITIAL_VISIBLE_ROWS,
    meals: INITIAL_VISIBLE_ROWS,
    progress: INITIAL_VISIBLE_ROWS
  });

  // Meal logs and metrics past the dashboard's first page come from their
  // paged routes, a page at a time, once the rows the dashboard holds run out.
  const heldMealLogs = useMemo(() => (Array.isArray(mealLogs) ? mealLogs : []), [mealLogs]);
  const heldProgressMetrics = useMemo(
    () => (Array.isArray(progressMetrics) ? progressMetrics : []),
    [progressMetrics]
  );
  const olderMeals = useOlderLogPages({
    path: "/api/dashboard/meal-logs",
    collection: "mealLogs",
    heldItems: heldMealLogs,
    total: pagination?.mealLogs?.total
  });
  const olderMetrics = useOlderLogPages({
    path: "/api/dashboard/progress-metrics",
    collection: "progressMetrics",
    heldItems: heldProgressMetrics,
    total: pagination?.progressMetrics?.total
  });

  const workoutLogs = useMemo(
    () => sortByDateDesc(Array.isArray(workouts) ? workouts : []),
    [workouts]
  );
  // The records each session set, by id, for its PR tag.
  const prMarks = useMemo(() => prSessions(workoutLogs), [workoutLogs]);
  const calorieLogs = useMemo(
    () => sortByDateDesc(Array.isArray(calories) ? calories : []),
    [calories]
  );
  const mealLogItems = useMemo(
    () => sortByDateDesc(mergeById(heldMealLogs, olderMeals.items)),
    [heldMealLogs, olderMeals.items]
  );
  const progressLogs = useMemo(
    () => sortByDateDesc(mergeById(heldProgressMetrics, olderMetrics.items)),
    [heldProgressMetrics, olderMetrics.items]
  );

  const visibleWorkoutLogs = useMemo(
    () => workoutLogs.slice(0, visibleRows.workouts),
    [workoutLogs, visibleRows.workouts]
  );
  const visibleCalorieLogs = useMemo(
    () => calorieLogs.slice(0, visibleRows.calories),
    [calorieLogs, visibleRows.calories]
  );
  const visibleMealLogs = useMemo(
    () => mealLogItems.slice(0, visibleRows.meals),
    [mealLogItems, visibleRows.meals]
  );
  const visibleProgressLogs = useMemo(
    () => progressLogs.slice(0, visibleRows.progress),
    [progressLogs, visibleRows.progress]
  );

  // ---- Deleting an imported workout -----------------------------------------
  const offline = useConnection() === "offline";
  // The id of the import whose delete is being confirmed, or null.
  const [confirmingDelete, setConfirmingDelete] = useState(/** @type {string | null} */ (null));
  const [deleting, setDeleting] = useState(false);
  const cancelDeleteRef = useRef(/** @type {HTMLButtonElement | null} */ (null));

  // Asking unmounts the Delete button that had focus; Cancel takes it, the
  // choice that changes nothing.
  useEffect(() => {
    // Cancel is rendered while a delete is being confirmed, before this runs.
    if (confirmingDelete) /** @type {HTMLButtonElement} */ (cancelDeleteRef.current).focus();
  }, [confirmingDelete]);

  // A refused delete leaves the confirm open to try again; the handler shows
  // the error.
  /** @param {string} id */
  const deleteImport = async (id) => {
    setDeleting(true);
    const result = await onDeleteImportedWorkout(id);
    setDeleting(false);
    if (result.ok) setConfirmingDelete(null);
  };

  /** @param {keyof typeof visibleRows} key */
  const expandRows = (key) => {
    setVisibleRows((prev) => ({ ...prev, [key]: prev[key] + ROW_BATCH_SIZE }));
  };

  // The next batch of rows. Once every row held is on screen it fetches the
  // next page as well, and the batch fills in when the page arrives.
  /**
   * @param {keyof typeof visibleRows} key
   * @param {unknown[]} rows
   * @param {{ loadMore: () => unknown }} older
   */
  const showMore = (key, rows, older) => {
    if (rows.length <= visibleRows[key]) older.loadMore();
    expandRows(key);
  };

  // ---- Render ---------------------------------------------------------------
  return (
    <section className="panel workouts-view">
      <div className="panel-header">
        <div>
          <h2>Logs</h2>
          <p className="muted">
            View all logged items across workouts, calories, meals, and metrics.
          </p>
        </div>
        <div className="logs-header-actions">
          <button
            type="button"
            className="ghost"
            onClick={() => onStartSession(blankSession({ now: Date.now() }))}
          >
            Start a blank workout
          </button>
          <button
            type="button"
            className="cta"
            onClick={() => {
              setWorkoutForm((prev) => ({
                ...prev,
                date: getLocalDateKey(),
                ...NO_PLAN_LINK
              }));
              setWorkoutModalOpen(true);
            }}
          >
            Add workout
          </button>
        </div>
      </div>

      <div className="logs-grid">
        <ProgressPanel sessions={workoutLogs} today={today} measurementSystem={measurementSystem} />

        {/* ---- Workouts ---- */}
        <section className="log-section">
          <h3>Workout log</h3>
          <div className="log-list">
            {visibleWorkoutLogs.map((item, index) => {
              // A row without an id cannot be matched to its marks.
              const marks = item.id ? prMarks.get(String(item.id)) : undefined;
              const sessionMeta = [
                item.sets ? `${item.sets} sets` : "",
                item.reps ? `${item.reps} reps` : "",
                item.intensityRpe ? `RPE ${item.intensityRpe}` : ""
              ]
                .filter(Boolean)
                .join(" | ");
              return (
                <div
                  key={item.id || `workout-${item.date || "unknown"}-${index}`}
                  className="log-list-row workout-row"
                >
                  <div className="workout-row-copy">
                    <strong>{item.date || "--"}</strong>
                    {marks && <PrTag marks={marks} />}
                    <span className="muted">{item.focus ? ` - ${item.focus}` : ""}</span>
                    {item.exerciseSets?.length ? (
                      item.exerciseSets.map(
                        (
                          /** @type {{ name: string, sets: import("../../../app/exerciseSets.js").LoggedSet[] }} */ exercise,
                          /** @type {number} */ exerciseIndex
                        ) => (
                          <p
                            key={`${exercise.name}-${exerciseIndex}`}
                            className="muted workout-detail"
                          >
                            {formatExerciseLine(exercise, measurementSystem)}
                          </p>
                        )
                      )
                    ) : (
                      <>
                        {!!item.exercises?.length && (
                          <p className="muted workout-detail">{item.exercises.join(", ")}</p>
                        )}
                        {!!sessionMeta && <p className="muted workout-detail">{sessionMeta}</p>}
                      </>
                    )}
                    {!!item.notes && <p className="muted workout-detail">{item.notes}</p>}
                    {item.isQueued && <p className="muted workout-detail">Not sent yet</p>}
                    {item.source === "strava" && (
                      <>
                        <p className="muted workout-detail">
                          {importLine(item, measurementSystem)}
                        </p>
                        {confirmingDelete === item.id ? (
                          <div className="workout-import-actions">
                            <p className="workout-detail">
                              Delete this workout? Syncing with Strava won&apos;t bring it back.
                            </p>
                            <button
                              ref={cancelDeleteRef}
                              type="button"
                              className="ghost"
                              onClick={() => setConfirmingDelete(null)}
                              disabled={deleting}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="ghost"
                              onClick={() => deleteImport(item.id)}
                              disabled={deleting || offline}
                            >
                              {deleting ? "Deleting..." : "Delete workout"}
                            </button>
                            <OfflineHint />
                          </div>
                        ) : (
                          <div className="workout-import-actions">
                            <a
                              className="workout-strava-link"
                              // A Strava row always has its activity id (migration 008's check).
                              href={`https://www.strava.com/activities/${encodeURIComponent(/** @type {string} */ (item.externalId))}`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              View on Strava
                            </a>
                            <button
                              type="button"
                              className="ghost"
                              onClick={() => setConfirmingDelete(item.id)}
                              disabled={offline}
                            >
                              Delete
                            </button>
                            <OfflineHint />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                  <span>{item.duration ?? "--"} min</span>
                </div>
              );
            })}
            {!workoutLogs.length && (
              <div className="log-empty-state">
                <p className="muted">No workouts logged yet.</p>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    setWorkoutForm((prev) => ({
                      ...prev,
                      date: getLocalDateKey(),
                      ...NO_PLAN_LINK
                    }));
                    setWorkoutModalOpen(true);
                  }}
                >
                  Add workout now
                </button>
              </div>
            )}
            {workoutLogs.length > visibleRows.workouts && (
              <button type="button" className="ghost" onClick={() => expandRows("workouts")}>
                Show more workouts
              </button>
            )}
          </div>
        </section>

        {/* ---- Calories ---- */}
        <section className="log-section">
          <h3>Calories log</h3>
          <div className="log-list">
            {visibleCalorieLogs.map((item, index) => (
              <div
                key={item.id || `calories-${item.date || "unknown"}-${index}`}
                className="log-list-row"
              >
                <div className="workout-row-copy">
                  <strong>{item.date || "--"}</strong>
                  <p className="muted workout-detail">{item.calories ?? "--"} kcal</p>
                  {item.isQueued && <p className="muted workout-detail">Not sent yet</p>}
                </div>
              </div>
            ))}
            {!calorieLogs.length && (
              <div className="log-empty-state">
                <p className="muted">No calories logged yet.</p>
                <button type="button" className="ghost" onClick={onOpenCalories}>
                  Open goal page
                </button>
              </div>
            )}
            {calorieLogs.length > visibleRows.calories && (
              <button type="button" className="ghost" onClick={() => expandRows("calories")}>
                Show more calories
              </button>
            )}
          </div>
        </section>

        {/* ---- Meals ---- */}
        <section className="log-section">
          <h3>Meal log</h3>
          <div className="log-list">
            {visibleMealLogs.map(
              (
                /** @type {import("../../../app/dashboard.js").Dashboard["mealLogs"][number] & { isQueued?: boolean }} */ item,
                /** @type {number} */ index
              ) => (
                <div
                  key={item.id || `meal-${item.date || "unknown"}-${index}`}
                  className="log-list-row"
                >
                  <div className="workout-row-copy">
                    <strong>{item.date || "--"}</strong>
                    <span className="muted">
                      {" "}
                      - {(item.mealType || "other").replace(/^\w/, (value) => value.toUpperCase())}
                      {item.name ? ` - ${item.name}` : ""}
                    </span>
                    <p className="muted workout-detail">
                      {item.calories ?? "--"} kcal | P {item.proteinG ?? "--"} / C{" "}
                      {item.carbsG ?? "--"} / F {item.fatG ?? "--"}
                    </p>
                    {!!item.notes && <p className="muted workout-detail">{item.notes}</p>}
                    {item.isQueued && <p className="muted workout-detail">Not sent yet</p>}
                  </div>
                </div>
              )
            )}
            {!mealLogItems.length && (
              <div className="log-empty-state">
                <p className="muted">No meal logs yet.</p>
                <button type="button" className="ghost" onClick={onOpenMeal}>
                  Open meal prep
                </button>
              </div>
            )}
            {(mealLogItems.length > visibleRows.meals || olderMeals.hasMore) && (
              <button
                type="button"
                className="ghost"
                disabled={olderMeals.loading}
                onClick={() => showMore("meals", mealLogItems, olderMeals)}
              >
                Show more meals
              </button>
            )}
            {olderMeals.error && (
              <p className="muted" role="alert">
                {olderMeals.error}
              </p>
            )}
          </div>
        </section>

        {/* ---- Progress metrics ---- */}
        <section className="log-section">
          <h3>Progress metrics log</h3>
          <div className="log-list">
            {visibleProgressLogs.map((item, index) => (
              <div
                key={item.id || `metric-${item.date || "unknown"}-${index}`}
                className="log-list-row"
              >
                <div className="workout-row-copy">
                  <strong>{item.date || "--"}</strong>
                  <p className="muted workout-detail">
                    W {fromBodyWeightLb(item.weightLb, measurementSystem) ?? "--"}{" "}
                    {bodyWeightUnit(measurementSystem)} | BF {item.bodyFatPct ?? "--"}% | Waist{" "}
                    {item.waistCm ?? "--"} cm | RHR {item.restingHr ?? "--"}
                  </p>
                  {!!item.notes && <p className="muted workout-detail">{item.notes}</p>}
                </div>
              </div>
            ))}
            {!progressLogs.length && (
              <div className="log-empty-state">
                <p className="muted">No progress metrics logged yet.</p>
                <button type="button" className="ghost" onClick={onOpenCalories}>
                  Log progress in goal page
                </button>
              </div>
            )}
            {(progressLogs.length > visibleRows.progress || olderMetrics.hasMore) && (
              <button
                type="button"
                className="ghost"
                disabled={olderMetrics.loading}
                onClick={() => showMore("progress", progressLogs, olderMetrics)}
              >
                Show more metrics
              </button>
            )}
            {olderMetrics.error && (
              <p className="muted" role="alert">
                {olderMetrics.error}
              </p>
            )}
          </div>
        </section>
      </div>
    </section>
  );
}
