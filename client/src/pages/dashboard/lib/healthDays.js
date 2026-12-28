/**
 * The health card's date arithmetic: the days it lists, and Health Connect's
 * buckets and sleep sessions as one number per local day.
 */
import { toLocalDateKey, toNumberOrNull } from "../../../lib/units";

/** @typedef {{ startDate: string, endDate: string, value?: unknown }} HealthSpan */

/**
 * The last `count` local days ending on `now`'s, oldest first, each with its
 * midnight.
 * @param {Date} now
 * @param {number} count
 */
export const lastDays = (now, count) =>
  Array.from({ length: count }, (_, index) => {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (count - 1 - index));
    return { key: toLocalDateKey(start), start };
  });

/**
 * Day buckets as { day key: value }. A bucket is 24 hours from a midnight, so
 * its middle names its day across a clock change. A missing value has no entry.
 * @param {HealthSpan[]} samples
 */
export const valuesByDay = (samples) => {
  /** @type {Record<string, number>} */
  const days = {};
  for (const sample of samples) {
    const value = toNumberOrNull(sample.value);
    if (value === null) continue;
    const middle = (Date.parse(sample.startDate) + Date.parse(sample.endDate)) / 2;
    days[toLocalDateKey(new Date(middle))] = value;
  }
  return days;
};

/**
 * Minutes asleep per day, overlapping sessions counted once, a session going to
 * the day it ends.
 * @param {HealthSpan[]} samples
 */
export const sleepMinutesByDay = (samples) => {
  const spans = samples
    .map((sample) => [Date.parse(sample.startDate), Date.parse(sample.endDate)])
    // NaN fails the comparison, so an unreadable time drops out here too.
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  /** @type {number[][]} */
  const merged = [];
  for (const [start, end] of spans) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  /** @type {Record<string, number>} */
  const days = {};
  for (const [start, end] of merged) {
    const key = toLocalDateKey(new Date(end));
    days[key] = (days[key] ?? 0) + Math.round((end - start) / 60000);
  }
  return days;
};
