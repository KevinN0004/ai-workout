// What the useDashboardData tests share: the storage keys and test user, a
// stubbed geolocation, and the hook rendered with only the props a test gives it.
import { renderHook } from "@testing-library/react";
import { vi } from "vitest";
import useDashboardData from "../hooks/useDashboardData";

/** The key the test user's dashboard is cached under. */
export const CACHE_KEY = "dashboard:test-user";
/** The key the test user's weather reading is cached under. */
export const WEATHER_KEY = "weather:test-user";
/** The key the test user's air-quality reading is cached under. */
export const AIR_KEY = "air:test-user";
/** The least of an Open-Meteo answer that counts as a reading. */
export const READING = { temperature_2m: 18, weather_code: 0 };
/** The signed-in test user. */
export const user = { id: "u-1", email: "a@b.com" };
/** A goal form setter that stays the same across renders, as the load effect needs. */
export const setGoalForm = vi.fn();

/**
 * Stubs geolocation. The ambient loads go through it before they request
 * anything, so most of their failures are reached from here rather than from
 * fetch. Resolving and rejecting are both callback-style.
 * @param {{ position?: unknown, error?: unknown }} [options]
 */
export const stubGeolocation = ({
  position = { coords: { latitude: 40.1, longitude: -75.2 } },
  error
} = {}) => {
  vi.stubGlobal("navigator", {
    geolocation: {
      getCurrentPosition: (
        /** @type {(position: unknown) => void} */ onSuccess,
        /** @type {(error: unknown) => void} */ onError
      ) => {
        if (error) onError(error);
        else onSuccess(position);
      }
    }
  });
};

/**
 * Renders the hook. Props are built once per call, not once per React render:
 * setGoalForm is in the load effect's dependencies, so a fresh mock on every
 * render would restart the effect for ever.
 * @param {Record<string, unknown>} [overrides]
 */
export const renderDashboardData = (overrides = {}) => {
  const props = {
    user,
    isDashboardRoute: true,
    shouldLoadAmbientData: false,
    dashboardCacheKey: CACHE_KEY,
    weatherCacheKey: "",
    airCacheKey: "",
    setGoalForm: vi.fn(),
    ...overrides
  };
  return renderHook(() =>
    useDashboardData(/** @type {Parameters<typeof useDashboardData>[0]} */ (props))
  );
};
