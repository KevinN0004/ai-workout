/**
 * The dashboard's derived numbers: the deduplicated logs, the seven-day
 * averages and goal progress, the week and month trend series, today's planned
 * workout and meals, and this week of the plan. Called by DashboardPage.
 */
import { useMemo } from "react";
import { buildWeeklyMealPlan } from "../lib/planUtils";
import { buildPlanWeek } from "../lib/planWeek";
import { buildLinePath } from "../../../lib/linePath";
import { toLocalDateKey, toNumberOrNull } from "../../../lib/units";

/** @typedef {import("../../../lib/dashboard.js").Dashboard} Dashboard */

/**
 * A date value as a Date, or null when it is missing or does not parse. A bare
 * YYYY-MM-DD is read as local midnight: `new Date` would read it as UTC
 * midnight, which west of UTC falls on the previous local day. DashboardPage
 * reads the next workout's date through it too.
 * @param {string | number | Date | null | undefined} value
 */
export const parseDateValue = (value) => {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** @param {unknown} value */
const toText = (value) => (value === null || value === undefined ? "" : String(value).trim());

// One coercion for every reading that gets summed, so the accumulation loops
// and the averages below cannot disagree about the same row. A single
// unparseable value would otherwise be enough -- `sum + NaN` stays NaN for the
// rest of the fold -- and avgCalories is rendered directly and drives a
// progress-bar width, so the card would read "NaN" and the bar get
// `width: NaN%`.
//
// Such a row contributes 0. A measured 0 is untouched: it is a real reading and
// still counts in the average's divisor, so it must keep pulling the average
// down.
/** @param {unknown} value */
const toMetricNumber = (value) => {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

// Keeps the first row for each id, or for each content key when a row has no
// id. A row with neither is kept.
/**
 * @template {{ id?: unknown }} T
 * @param {T[]} items
 * @param {(item: T) => string} fallbackKeyBuilder
 * @returns {T[]}
 */
const buildDedupedList = (items, fallbackKeyBuilder) => {
  const source = Array.isArray(items) ? items : [];
  const seen = new Set();
  const deduped = [];
  for (const item of source) {
    const idKey = toText(item?.id);
    const fallbackKey = typeof fallbackKeyBuilder === "function" ? fallbackKeyBuilder(item) : "";
    const key = idKey || fallbackKey;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    deduped.push(item);
  }
  return deduped;
};

/** @param {Dashboard["workouts"][number]} item */
const workoutFallbackKey = (item) => {
  const exercises = Array.isArray(item?.exercises) ? item.exercises.join("|") : "";
  return [
    toText(item?.date),
    toText(item?.focus),
    toText(item?.duration),
    exercises,
    toText(item?.sets),
    toText(item?.reps),
    toText(item?.intensityRpe),
    toText(item?.notes),
    toText(item?.createdAt)
  ]
    .filter(Boolean)
    .join("::");
};

// A pending calorie entry carries createdAt (events.js); a saved one does not.
/** @param {Dashboard["calories"][number] & { createdAt?: string }} item */
const calorieFallbackKey = (item) =>
  [toText(item?.date), toText(item?.calories), toText(item?.source), toText(item?.createdAt)]
    .filter(Boolean)
    .join("::");

/** @param {Dashboard["mealLogs"][number]} item */
const mealFallbackKey = (item) =>
  [
    toText(item?.date),
    toText(item?.mealType),
    toText(item?.name),
    toText(item?.calories),
    toText(item?.proteinG),
    toText(item?.carbsG),
    toText(item?.fatG),
    toText(item?.loggedAt)
  ]
    .filter(Boolean)
    .join("::");

/** @param {Dashboard["progressMetrics"][number]} item */
const progressFallbackKey = (item) =>
  [
    toText(item?.date),
    toText(item?.weightLb),
    toText(item?.bodyFatPct),
    toText(item?.waistCm),
    toText(item?.restingHr),
    toText(item?.loggedAt)
  ]
    .filter(Boolean)
    .join("::");

/**
 * Derives what the dashboard's views chart and summarise. `goalForm` stands in
 * for `dashboard.goals` until there is a dashboard, `formGoal` (the planner
 * form's goal) is the last fallback for the meal plan's goal, and `weekDays`
 * with `latestPlanByWeekday` give the meal plan its days and mark which are
 * training days. Returns the deduplicated lists, `goals`, lib/linePath.js's
 * `buildLinePath` for the charts, and the metrics, all recomputed only when
 * their inputs change.
 * @param {{ dashboard: Dashboard | null, goalForm: import("../../../lib/requestBodies.js").GoalsForm, formGoal: string | undefined, weekDays: typeof import("../../../lib/constants.js").weekDays, latestPlanByWeekday: ReturnType<typeof import("../../../lib/plans.js").extractLatestPlanByWeekday> }} input
 */
export default function useDashboardMetrics({
  dashboard,
  goalForm,
  formGoal,
  weekDays,
  latestPlanByWeekday
}) {
  // ---- Deduplicated lists ---------------------------------------------------

  // The dashboard carries the newest sessions twice: `workouts` is the list
  // userReadRepository loads, and `workoutSessions` is the first page that
  // buildDashboardResponse (dashboardCollectionService.js) loads separately in
  // its place. A pending workout is added to both. Both use mapWorkoutSession, so
  // merging them and deduplicating by id keeps one of each.
  const workouts = useMemo(() => {
    const workoutSessions = Array.isArray(dashboard?.workoutSessions)
      ? dashboard.workoutSessions
      : [];
    const workoutSummaries = Array.isArray(dashboard?.workouts) ? dashboard.workouts : [];
    const mergedWorkoutSource =
      workoutSessions.length || workoutSummaries.length
        ? [...workoutSessions, ...workoutSummaries]
        : [];
    return buildDedupedList(mergedWorkoutSource, workoutFallbackKey);
  }, [dashboard?.workoutSessions, dashboard?.workouts]);

  const calories = useMemo(
    () =>
      buildDedupedList(
        Array.isArray(dashboard?.calories) ? dashboard.calories : [],
        calorieFallbackKey
      ),
    [dashboard?.calories]
  );

  const mealLogs = useMemo(
    () =>
      buildDedupedList(
        Array.isArray(dashboard?.mealLogs) ? dashboard.mealLogs : [],
        mealFallbackKey
      ),
    [dashboard?.mealLogs]
  );

  const progressMetrics = useMemo(
    () =>
      buildDedupedList(
        Array.isArray(dashboard?.progressMetrics) ? dashboard.progressMetrics : [],
        progressFallbackKey
      ),
    [dashboard?.progressMetrics]
  );

  const plans = useMemo(
    () => (Array.isArray(dashboard?.plans) ? dashboard.plans : []),
    [dashboard?.plans]
  );

  const goals = useMemo(() => dashboard?.goals || goalForm, [dashboard?.goals, goalForm]);

  // ---- Metrics --------------------------------------------------------------
  const metrics = useMemo(() => {
    // This week is the seven days ending today, and last week the seven before
    // it, both counted from local midnight.
    const today = new Date();
    const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const last7Cutoff = new Date(todayDate);
    last7Cutoff.setDate(last7Cutoff.getDate() - 6);
    const previous7Start = new Date(last7Cutoff);
    previous7Start.setDate(previous7Start.getDate() - 7);
    const previous7End = new Date(last7Cutoff);
    previous7End.setDate(previous7End.getDate() - 1);
    /** @param {Date | null} value */
    const inLast7Days = (value) => Boolean(value && value >= last7Cutoff && value <= todayDate);
    /** @param {Date | null} value */
    const inPrevious7Days = (value) =>
      Boolean(value && value >= previous7Start && value <= previous7End);

    // Per-day totals for the trend series, and each log split into this week
    // and last week. A row whose date does not parse is skipped.
    const caloriesByDate = /** @type {Record<string, number>} */ ({});
    const last7Calories = [];
    const previous7Calories = [];
    for (const item of calories) {
      const parsedDate = parseDateValue(item?.date);
      if (!parsedDate) continue;
      const key = toLocalDateKey(parsedDate);
      caloriesByDate[key] = (caloriesByDate[key] || 0) + toMetricNumber(item?.calories);
      if (inLast7Days(parsedDate)) {
        last7Calories.push(item);
      } else if (inPrevious7Days(parsedDate)) {
        previous7Calories.push(item);
      }
    }

    const workoutsByDate = /** @type {Record<string, number>} */ ({});
    const workoutMinutesByDate = /** @type {Record<string, number>} */ ({});
    const last7Workouts = [];
    const previous7Workouts = [];
    for (const item of workouts) {
      const parsedDate = parseDateValue(item?.date);
      if (!parsedDate) continue;
      const key = toLocalDateKey(parsedDate);
      workoutsByDate[key] = (workoutsByDate[key] || 0) + 1;
      workoutMinutesByDate[key] = (workoutMinutesByDate[key] || 0) + toMetricNumber(item?.duration);
      if (inLast7Days(parsedDate)) {
        last7Workouts.push(item);
      } else if (inPrevious7Days(parsedDate)) {
        previous7Workouts.push(item);
      }
    }

    // The average of this week's and of last week's calorie entries, and
    // progress toward the goals.
    // A week with no entry has no average: null, not 0.
    /** @param {typeof calories} entries */
    const averageCalories = (entries) =>
      entries.length
        ? entries.reduce((sum, item) => sum + toMetricNumber(item?.calories), 0) / entries.length
        : null;
    const avgCalories = averageCalories(last7Calories);
    const previousAvgCalories = averageCalories(previous7Calories);
    const weeklyGoal = Math.max(Number(goals.weeklyWorkouts || 3), 1);
    const workoutProgress = Math.min(100, Math.round((last7Workouts.length / weeklyGoal) * 100));
    const calorieGoal = Math.max(Number(goals.targetCalories || 2200), 1);
    const calorieProgress = Math.min(100, Math.round(((avgCalories ?? 0) / calorieGoal) * 100));

    // Trend series for the week and month charts, one point per day.
    /** @param {number} days */
    const buildRangeKeys = (days) =>
      Array.from({ length: days }, (_, index) => {
        const date = new Date(todayDate);
        date.setDate(date.getDate() - (days - 1 - index));
        return toLocalDateKey(date);
      });

    /** @param {string} key */
    const formatRangeLabel = (key) => {
      const parsedDate = parseDateValue(key);
      return parsedDate
        ? parsedDate.toLocaleDateString("en-US", { month: "short", day: "numeric" })
        : key;
    };

    // A heuristic score with no outside source, not a measurement: a day's
    // distance from the calorie goal and its training minutes each cost points,
    // each up to a cap; a rest day earns a few; and the result is clamped. A day
    // with no calorie entry counts as on goal, in a range with something logged.
    /** @param {string} key */
    const buildRecoveryScore = (key) => {
      const dailyCalories = caloriesByDate[key] || calorieGoal;
      const caloriePenalty = Math.min(
        (Math.abs(dailyCalories - calorieGoal) / calorieGoal) * 55,
        40
      );
      const minutes = workoutMinutesByDate[key] || 0;
      const loadPenalty = Math.min((minutes / 90) * 30, 30);
      const restBonus = workoutsByDate[key] ? 0 : 8;
      return Math.round(clamp(78 - caloriePenalty - loadPenalty + restBonus, 30, 95));
    };

    /** @param {string[]} keys */
    const buildTrendSet = (keys) => {
      const caloriesSeries = keys.map((key) => caloriesByDate[key] || 0);
      const workoutSeries = keys.map((key) => workoutsByDate[key] || 0);
      // With nothing logged in the range there is nothing to estimate from.
      const hasCalories = keys.some((key) => key in caloriesByDate);
      const hasLogs = hasCalories || keys.some((key) => key in workoutsByDate);
      const recoverySeries = hasLogs ? keys.map((key) => buildRecoveryScore(key)) : [];
      return {
        keys,
        caloriesSeries,
        workoutSeries,
        recoverySeries,
        startLabel: formatRangeLabel(keys[0]),
        endLabel: formatRangeLabel(keys[keys.length - 1]),
        activeDays: workoutSeries.filter((value) => value > 0).length,
        avgCalories: hasCalories
          ? caloriesSeries.reduce((sum, value) => sum + value, 0) / (keys.length || 1)
          : null,
        avgRecovery: hasLogs
          ? recoverySeries.reduce((sum, value) => sum + value, 0) / (keys.length || 1)
          : null
      };
    };

    const trendRanges = {
      week: buildTrendSet(buildRangeKeys(7)),
      month: buildTrendSet(buildRangeKeys(30))
    };
    const calorieSeries = trendRanges.week.caloriesSeries;
    const workoutSeries = trendRanges.week.workoutSeries;
    const last7Keys = trendRanges.week.keys;

    // Workouts newest first, and the pace toward this week's workout goal.
    const recentWorkouts = [...workouts].sort((a, b) => {
      const dateA = parseDateValue(a?.date)?.getTime() || 0;
      const dateB = parseDateValue(b?.date)?.getTime() || 0;
      return dateB - dateA;
    });

    const avgDailyWorkouts = last7Workouts.length / 7;
    const remainingWorkouts = Math.max(weeklyGoal - last7Workouts.length, 0);
    const daysToGoal =
      avgDailyWorkouts > 0 ? Math.ceil(remainingWorkouts / avgDailyWorkouts) : null;
    const goalPaceText =
      remainingWorkouts === 0
        ? "Weekly workout goal reached."
        : avgDailyWorkouts > 0
          ? `At this pace, ${daysToGoal} day${daysToGoal === 1 ? "" : "s"} to reach ${weeklyGoal} workouts.`
          : "Log a workout to start your pace estimate.";
    const calorieDelta = avgCalories === null ? null : Math.round(avgCalories - calorieGoal);
    const workoutDeltaVsLastWeek = last7Workouts.length - previous7Workouts.length;
    const calorieDeltaVsLastWeek =
      avgCalories === null || previousAvgCalories === null
        ? null
        : Math.round(avgCalories - previousAvgCalories);

    // The latest weight by date, and its change since the one before. A metric
    // logged without a weight carries null or "", which toNumberOrNull reads as
    // no reading rather than as 0 lb.
    const weightTrendCandidates = [...progressMetrics]
      .filter((item) => toNumberOrNull(item?.weightLb) !== null)
      .sort((a, b) => {
        const dateA = parseDateValue(a?.date)?.getTime() || 0;
        const dateB = parseDateValue(b?.date)?.getTime() || 0;
        return dateB - dateA;
      });
    const latestWeight =
      weightTrendCandidates.length > 0 ? Number(weightTrendCandidates[0]?.weightLb) : null;
    const previousWeight =
      weightTrendCandidates.length > 1 ? Number(weightTrendCandidates[1]?.weightLb) : null;
    const weightDeltaVsLastLog =
      latestWeight !== null &&
      previousWeight !== null &&
      Number.isFinite(latestWeight) &&
      Number.isFinite(previousWeight)
        ? Number((latestWeight - previousWeight).toFixed(1))
        : null;

    // Progress toward the target weight, from the first weight logged to the
    // latest, for losing or gaining. The target is absent until the user saves
    // one, and toNumberOrNull keeps an absent one from reading as 0 lb.
    const targetWeight = toNumberOrNull(goals?.targetWeight);
    // at(-1) of a list that is not empty is its last row. firstWeight is null
    // only when no weight is logged, and weightProgress returns before reading it
    // then, so it is typed a number.
    const firstWeight = /** @type {number} */ (
      weightTrendCandidates.length > 0
        ? Number(
            /** @type {Dashboard["progressMetrics"][number]} */ (weightTrendCandidates.at(-1))
              .weightLb
          )
        : null
    );
    const weightProgress = (() => {
      if (targetWeight === null) return { state: "no-target", target: null };
      if (latestWeight === null) return { state: "no-weight", target: targetWeight };
      const remaining = Number(Math.abs(targetWeight - latestWeight).toFixed(1));
      const known = { target: targetWeight, latest: latestWeight, remaining };
      const reached = { state: "reached", ...known, percent: 100 };
      // Starting at the target leaves no distance to measure along.
      if (firstWeight === targetWeight) {
        return remaining === 0 ? reached : { state: "progress", ...known, percent: 0 };
      }
      const losing = targetWeight < firstWeight;
      if (losing ? latestWeight <= targetWeight : latestWeight >= targetWeight) return reached;
      const share = (firstWeight - latestWeight) / (firstWeight - targetWeight);
      return { state: "progress", ...known, percent: clamp(Math.round(share * 100), 0, 100) };
    })();

    // This week of the newest plan against the workouts logged.
    const planWeek = buildPlanWeek({ plan: plans[0], workouts, today: todayDate });

    // Today's lines from the latest plan, and today's meals from the meal plan
    // built for that plan's training days.
    const latestPlan = plans[0];
    const weeklyMealPlan = buildWeeklyMealPlan({
      weekDays,
      latestPlanByWeekday,
      goalText:
        latestPlan?.goal ||
        // The server's goals carry no goalType; neither does the goals form.
        /** @type {typeof goals & { goalType?: string }} */ (goals)?.goalType ||
        formGoal ||
        "Build lean strength and energy",
      targetCalories: goals.targetCalories
    });
    const todayWeekday = todayDate.toLocaleDateString("en-US", {
      weekday: "long"
    });
    const todayMealPlan =
      weeklyMealPlan.days.find((day) => day.key === todayWeekday) || weeklyMealPlan.days[0] || null;
    const todayRecommendation = {
      weekday: todayWeekday,
      workoutLines: latestPlanByWeekday?.[todayWeekday] || [],
      mealPlan: todayMealPlan
    };
    const weeklyTrends = {
      workouts: workoutDeltaVsLastWeek,
      calories: calorieDeltaVsLastWeek,
      latestWeight,
      weightDelta: weightDeltaVsLastLog
    };

    return {
      last7Workouts,
      avgCalories,
      weeklyGoal,
      workoutProgress,
      calorieGoal,
      calorieProgress,
      trendRanges,
      calorieSeries,
      workoutSeries,
      last7Keys,
      recentWorkouts,
      goalPaceText,
      calorieDelta,
      todayRecommendation,
      weeklyTrends,
      weightProgress,
      planWeek
    };
  }, [calories, workouts, goals, plans, progressMetrics, formGoal, weekDays, latestPlanByWeekday]);

  return {
    workouts,
    calories,
    mealLogs,
    progressMetrics,
    goals,
    buildLinePath,
    ...metrics
  };
}
