import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import HealthCard from "../HealthCard";

const health = vi.hoisted(() => ({
  isAvailable: vi.fn(),
  checkAuthorization: vi.fn(),
  requestAuthorization: vi.fn(),
  queryAggregated: vi.fn(),
  readSamples: vi.fn(),
  openHealthConnectSettings: vi.fn()
}));
vi.mock("@capgo/capacitor-health", () => ({ Health: health }));

const ALL = ["steps", "heartRate", "sleep"];
/** @param {number} day @param {number} hour */
const at = (day, hour) => new Date(2026, 11, day, hour).toISOString();
/** @param {number} value */
const bucket = (value) => ({ startDate: at(27, 0), endDate: at(28, 0), value });
/** @param {string[]} types */
const granted = (types) => ({ readAuthorized: types, readDenied: [] });
const todayCells = () =>
  [...screen.getAllByRole("row")[1].querySelectorAll("th, td")].map((cell) => cell.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 27, 12));
  window.localStorage.clear();
  health.isAvailable.mockResolvedValue({ available: true });
  health.checkAuthorization.mockResolvedValue(granted(ALL));
  health.requestAuthorization.mockResolvedValue(granted(ALL));
  health.queryAggregated.mockImplementation(async ({ dataType }) => ({
    samples: [bucket(dataType === "steps" ? 8123 : 61.6)]
  }));
  health.readSamples.mockResolvedValue({
    samples: [{ startDate: at(26, 23), endDate: at(27, 6) }]
  });
  health.openHealthConnectSettings.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("HealthCard", () => {
  test("shows seven days, newest first, with a dash where there is no reading", async () => {
    render(<HealthCard />);
    await screen.findByRole("table");
    expect(screen.getAllByRole("row")).toHaveLength(8);
    expect(todayCells()).toEqual(["2026-12-27", "8,123", "62 bpm", "7 h 0 min"]);
    const yesterday = screen.getAllByRole("row")[2];
    expect(yesterday.textContent).toBe("2026-12-26------");
  });

  test("shows a measured zero as zero", async () => {
    health.queryAggregated.mockResolvedValue({ samples: [bucket(0)] });
    render(<HealthCard />);
    await screen.findByRole("table");
    expect(todayCells().slice(1, 3)).toEqual(["0", "0 bpm"]);
  });

  test("lists only what was allowed, and reads only that", async () => {
    health.checkAuthorization.mockResolvedValue(granted(["steps"]));
    render(<HealthCard />);
    await screen.findByRole("table");
    expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
      "Day",
      "Steps"
    ]);
    expect(health.readSamples).not.toHaveBeenCalled();
    expect(health.queryAggregated).toHaveBeenCalledTimes(1);
  });

  test("says when Health Connect is missing", async () => {
    health.isAvailable.mockResolvedValue({ available: false });
    render(<HealthCard />);
    await screen.findByText("Health Connect is not available on this phone.");
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("asks by itself the first time, with no button to press", async () => {
    health.checkAuthorization.mockResolvedValue(granted([]));
    render(<HealthCard />);
    await screen.findByRole("table");
    expect(health.requestAuthorization).toHaveBeenCalledTimes(1);
    expect(health.requestAuthorization).toHaveBeenCalledWith({ read: ALL });
    expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Disconnect" })).toBeNull();
  });

  test("asks by itself only once, then leaves Connect and settings", async () => {
    health.checkAuthorization.mockResolvedValue(granted([]));
    health.requestAuthorization.mockResolvedValue(granted([]));
    const first = render(<HealthCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Open Health Connect settings" }));
    expect(health.openHealthConnectSettings).toHaveBeenCalled();
    first.unmount();

    render(<HealthCard />);
    const connect = await screen.findByRole("button", { name: "Connect" });
    expect(health.requestAuthorization).toHaveBeenCalledTimes(1);
    health.requestAuthorization.mockResolvedValue(granted(ALL));
    fireEvent.click(connect);
    await screen.findByRole("table");
  });

  test("does not ask again after permission was taken away", async () => {
    const first = render(<HealthCard />);
    await screen.findByRole("table");
    first.unmount();
    health.checkAuthorization.mockResolvedValue(granted([]));
    render(<HealthCard />);
    await screen.findByRole("button", { name: "Connect" });
    expect(health.requestAuthorization).not.toHaveBeenCalled();
  });

  test("opens one permission screen when React mounts it twice", async () => {
    health.checkAuthorization.mockResolvedValue(granted([]));
    render(
      <StrictMode>
        <HealthCard />
      </StrictMode>
    );
    await screen.findByRole("table");
    expect(health.requestAuthorization).toHaveBeenCalledTimes(1);
  });

  test("asks once when the phone's storage refuses, even back from settings", async () => {
    const writing = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    const reading = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    health.checkAuthorization.mockResolvedValue(granted([]));
    health.requestAuthorization.mockResolvedValue(granted([]));
    health.openHealthConnectSettings.mockRejectedValue(new Error("no settings screen"));
    render(<HealthCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Open Health Connect settings" }));
    await act(async () => {
      fireEvent(document, new Event("visibilitychange"));
    });
    expect(health.checkAuthorization).toHaveBeenCalledTimes(2);
    expect(health.requestAuthorization).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Connect" })).toBeTruthy();
    writing.mockRestore();
    reading.mockRestore();
  });

  test("names a reading that failed and reads again", async () => {
    health.readSamples.mockRejectedValueOnce(new Error("rate limited"));
    render(<HealthCard />);
    await screen.findByText("Could not read sleep.");
    expect(todayCells()).toEqual(["2026-12-27", "8,123", "62 bpm", "--"]);
    fireEvent.click(screen.getByRole("button", { name: "Refresh Health Connect" }));
    await screen.findByText("7 h 0 min");
  });

  test("reads again on refresh, and is busy while it does", async () => {
    render(<HealthCard />);
    const refresh = await screen.findByRole("button", { name: "Refresh Health Connect" });
    /** @type {(value: unknown) => void} */
    let answer = () => {};
    health.readSamples.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    health.queryAggregated.mockResolvedValue({ samples: [bucket(9000)] });
    fireEvent.click(refresh);
    const busy = await screen.findByRole("button", { name: "Retrying Health Connect" });
    expect(busy.hasAttribute("disabled")).toBe(true);
    // The old readings stay up until the new ones arrive.
    expect(todayCells()[1]).toBe("8,123");
    await vi.waitFor(() => expect(health.readSamples).toHaveBeenCalledTimes(2));
    answer({ samples: [] });
    await screen.findByRole("button", { name: "Refresh Health Connect" });
    expect(todayCells()[1]).toBe("9,000");
  });

  test("offers another try when Health Connect cannot be reached", async () => {
    health.checkAuthorization.mockRejectedValueOnce(new Error("binder died"));
    render(<HealthCard />);
    await screen.findByText("Could not read Health Connect.");
    fireEvent.click(screen.getByRole("button", { name: "Refresh Health Connect" }));
    await screen.findByRole("table");
  });

  test("is left out of Sentry's replay", async () => {
    const { container } = render(<HealthCard />);
    await screen.findByRole("table");
    expect(container.firstElementChild?.hasAttribute("data-sentry-block")).toBe(true);
  });

  test("keeps only that it has asked in browser storage, never a reading", async () => {
    render(<HealthCard />);
    await screen.findByRole("table");
    expect({ ...window.localStorage }).toEqual({ healthAsked: "1" });
  });
});
