/**
 * The health card's state: asks Health Connect what it may read, and reads the
 * last 7 days. Readings are held in state only, never stored or sent.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Health } from "@capgo/capacitor-health";
import { lastDays, sleepMinutesByDay, valuesByDay } from "../lib/healthDays";

/** @typedef {"steps" | "heartRate" | "sleep"} HealthType */
/** @typedef {Partial<Record<HealthType, Record<string, number>>>} Readings */
/**
 * @typedef {{ status: "loading" | "unavailable" | "unconnected" | "error" }
 *   | { status: "connected", days: string[], granted: HealthType[], readings: Readings,
 *       failed: HealthType[] }} HealthView
 */

/** @type {HealthType[]} */
const TYPES = ["steps", "heartRate", "sleep"];
// Set once the permission screen has been offered. Android stops an app asking
// after two refusals, so it opens by itself only the first time.
const ASKED_KEY = "healthAsked";
const DAY_MS = 24 * 60 * 60 * 1000;

const storedAsked = () => {
  try {
    return window.localStorage.getItem(ASKED_KEY) === "1";
  } catch {
    return false;
  }
};

const storeAsked = () => {
  try {
    window.localStorage.setItem(ASKED_KEY, "1");
  } catch {
    // It is then remembered only as long as the page.
  }
};

/** @param {HealthType[]} granted */
const readWeek = async (granted) => {
  const now = new Date();
  const days = lastDays(now, 7);
  const first = days[0].start;
  const range = { startDate: first.toISOString(), endDate: now.toISOString() };
  /**
   * @param {"steps" | "heartRate"} dataType
   * @param {"sum" | "average"} aggregation
   */
  const daily = async (dataType, aggregation) => {
    const result = await Health.queryAggregated({
      ...range,
      dataType,
      bucket: "day",
      aggregation
    });
    return valuesByDay(result.samples);
  };
  const read = {
    steps: () => daily("steps", "sum"),
    heartRate: () => daily("heartRate", "average"),
    sleep: async () => {
      const result = await Health.readSamples({
        dataType: "sleep",
        // A night that ends on the first day may have started the evening before.
        startDate: new Date(first.getTime() - DAY_MS).toISOString(),
        endDate: range.endDate,
        limit: 500,
        ascending: true
      });
      return sleepMinutesByDay(result.samples);
    }
  };
  const results = await Promise.allSettled(granted.map((type) => read[type]()));
  /** @type {Readings} */
  const readings = {};
  /** @type {HealthType[]} */
  const failed = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled") readings[granted[index]] = result.value;
    else failed.push(granted[index]);
  });
  return { days: days.map((day) => day.key).reverse(), readings, failed };
};

/**
 * What the health card shows and what its buttons do. The first time on a phone
 * it asks for permission by itself. It reads again whenever the app returns to
 * the front, so a change made in settings shows.
 */
export default function useHealthConnect() {
  const [view, setView] = useState(/** @type {HealthView} */ ({ status: "loading" }));
  const [busy, setBusy] = useState(false);
  // Only the newest read may set the view.
  const latest = useRef(0);
  const asked = useRef(storedAsked());
  const asking = useRef(false);

  const load = useCallback(async (/** @type {boolean} */ ask) => {
    const run = (latest.current += 1);
    /** @param {HealthView} next */
    const show = (next) => {
      if (run === latest.current) setView(next);
    };
    /** @param {{ readAuthorized: string[] }} auth */
    const allowed = (auth) => TYPES.filter((type) => auth.readAuthorized.includes(type));
    try {
      const { available } = await Health.isAvailable();
      if (!available) return show({ status: "unavailable" });
      let granted = allowed(await Health.checkAuthorization({ read: TYPES }));
      // A newer read, or none, owns the card now, so this one must not ask.
      if (run !== latest.current) return;
      const first = !asked.current;
      if (first) {
        asked.current = true;
        storeAsked();
      }
      if (ask || (first && !granted.length)) {
        asking.current = true;
        try {
          granted = allowed(await Health.requestAuthorization({ read: TYPES }));
        } finally {
          asking.current = false;
        }
      }
      if (!granted.length) return show({ status: "unconnected" });
      show({ status: "connected", granted, ...(await readWeek(granted)) });
    } catch {
      show({ status: "error" });
    }
  }, []);

  // Reads on mount and on each return to the front. The permission sheet also
  // hides the page, so its own answer is not overtaken.
  useEffect(() => {
    load(false);
    const onVisible = () => {
      if (document.visibilityState === "visible" && !asking.current) load(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      latest.current += 1;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  const openSettings = () => {
    Health.openHealthConnectSettings().catch(() => {});
  };

  const connect = () => load(true);

  // The readings on screen stay up while the new ones are read.
  const refresh = async () => {
    setBusy(true);
    await load(false);
    setBusy(false);
  };

  return { view, busy, connect, refresh, openSettings };
}
