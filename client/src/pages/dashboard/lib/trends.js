/**
 * Logs' trend flags (roadmap D3): the lifts with no new best in two weeks, and
 * the lifts that felt harder at one load three sessions running.
 */
import { toNumberOrNull } from "../../../lib/units";
import { dayOf, inOrder, liftsIn, loadOf, noBests, raise, repsOf, weekStartOf } from "./progress";

/**
 * One thing worth a look about a lift; `loadKg` is the load that felt harder.
 * @typedef {{ name: string, flag: "stalled" } | { name: string, flag: "effort", loadKg: number }} Trend
 */

/** @typedef {{ day: number, sets: any[] }} Entry */

const ACTIVE_DAYS = 14;
const RECENT_DAYS = 14;
const EARLIER_DAYS = 42;
// The effort rule is the server's (services/planning/progression.js), and
// trends.contract.test.js holds these to it.
const WINDOW_DAYS = 28;
const EASY_RPE = 8;

/**
 * Each lift's sessions in order, with its latest spelling and the place of the
 * session it was last trained in.
 * @param {unknown} sessions
 */
const byLift = (sessions) => {
  /** @type {Map<string, { name: string, lastSession: number, history: Entry[] }>} */
  const lifts = new Map();
  inOrder(sessions).forEach(({ session, day }, index) => {
    for (const [key, { name, sets }] of liftsIn(session)) {
      const lift = lifts.get(key) ?? { name, lastSession: index, history: [] };
      lift.name = name;
      lift.lastSession = index;
      lift.history.push({ day, sets });
      lifts.set(key, lift);
    }
  });
  return lifts;
};

/**
 * Whether the two weeks up to the lift's last session, two sessions at least,
 * beat nothing from the four weeks before them.
 * @param {Entry[]} history
 */
const isStalled = (history) => {
  const loaded = history.some(({ sets }) => sets.some((set) => loadOf(set) !== null));
  const repped = history.filter(({ sets }) => sets.some((set) => repsOf(set) !== null));
  if (!repped.length) return false;
  const lastDay = repped[repped.length - 1].day;
  const cut = lastDay - RECENT_DAYS;
  const recent = repped.filter(({ day }) => day > cut);
  const earlier = repped.filter(({ day }) => day <= cut && day >= lastDay - EARLIER_DAYS);
  if (recent.length < 2 || !earlier.length) return false;
  const best = noBests();
  for (const { sets } of earlier) raise(best, sets, "");
  if (loaded && best.heaviestKg === null) return false;
  // Each set is measured against the earlier bests alone, and a loaded lift's
  // unloaded reps are no record.
  return !recent.some(({ sets }) =>
    sets.some((set) => raise({ ...best }, [set], "").some((record) => !loaded || record !== "reps"))
  );
};

/**
 * A session's working load, the heaviest it logged, and the average RPE at that
 * load, null when none has one; nothing when no set carries a load.
 * @param {Entry} entry
 */
const effortOf = ({ sets }) => {
  const loads = sets.flatMap((set) => {
    const kg = loadOf(set);
    return kg === null ? [] : [{ kg, rpe: toNumberOrNull(set.rpe) }];
  });
  if (!loads.length) return [];
  const working = Math.max(...loads.map(({ kg }) => kg));
  const rpes = loads.flatMap(({ kg, rpe }) => (kg === working && rpe !== null ? [rpe] : []));
  const rpe = rpes.length ? rpes.reduce((sum, value) => sum + value, 0) / rpes.length : null;
  return [{ working, rpe }];
};

/**
 * The load the lift's last three sessions shared while each felt harder than
 * the one before, the last above 8, or null. A session with no RPE breaks the run.
 * @param {Entry[]} history
 * @param {number} monday this week's, as a day count
 */
const harderLoad = (history, monday) => {
  const run = history
    .filter(({ day }) => day >= monday - WINDOW_DAYS && day < monday + 7)
    .flatMap(effortOf)
    .slice(-3);
  if (run.length < 3) return null;
  const [first, second, last] = run;
  if (first.working !== last.working || second.working !== last.working) return null;
  if (first.rpe === null || second.rpe === null || last.rpe === null) return null;
  const rising = first.rpe < second.rpe && second.rpe < last.rpe && last.rpe > EASY_RPE;
  return rising ? last.working : null;
};

/**
 * The flags for the lifts trained in the two weeks up to `today`, a
 * "YYYY-MM-DD", most recently trained first, a lift's stall before its effort.
 * @param {unknown} sessions
 * @param {string} today
 * @returns {Trend[]}
 */
export const trendsOf = (sessions, today) => {
  const now = dayOf(today);
  const monday = weekStartOf(now);
  return [...byLift(sessions).values()]
    .filter(({ history }) => now - history[history.length - 1].day <= ACTIVE_DAYS)
    .sort((a, b) => b.lastSession - a.lastSession)
    .flatMap(({ name, history }) => {
      /** @type {Trend[]} */
      const trends = [];
      if (isStalled(history)) trends.push({ name, flag: "stalled" });
      const loadKg = harderLoad(history, monday);
      if (loadKg !== null) trends.push({ name, flag: "effort", loadKg });
      return trends;
    });
};
