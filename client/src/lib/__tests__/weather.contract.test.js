import { describe, expect, test } from "vitest";
import { createExternalDataService } from "../../../../server/src/services/external/externalDataService.js";
import { toWeatherRecommendation } from "../weather";

// The client's advice is a copy of the server's while both exist. This runs both on the
// same readings, and goes with the server's copy in the second release.

// The builders read none of the service's settings.
const { buildWorkoutRecommendation } = createExternalDataService(
  /** @type {Parameters<typeof createExternalDataService>[0]} */ ({})
);

const temperatures = [null, 2.9, 3, 7.9, 8, 30, 30.1, 34, 34.1];
const winds = [null, 25, 25.1, 32, 32.1];
const precipitations = [null, 0.4, 0.5, 0.9, 1];
const codes = [null, 0, 3, 48, 57, 82, 86, 99, 42];

describe("the weather advice", () => {
  test("matches the server's on every combination of readings", () => {
    let compared = 0;
    for (const temperature_2m of temperatures) {
      for (const wind_speed_10m of winds) {
        for (const precipitation of precipitations) {
          for (const weather_code of codes) {
            const current = { temperature_2m, wind_speed_10m, precipitation, weather_code };
            if (Object.values(current).every((value) => value === null)) continue;
            expect(toWeatherRecommendation({ current }).recommendation).toEqual(
              buildWorkoutRecommendation(current)
            );
            compared += 1;
          }
        }
      }
    }
    expect(compared).toBe(9 * 5 * 5 * 9 - 1);
  });
});
