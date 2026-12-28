import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

/** @param {() => { default: () => import("react").ReactNode }} factory */
const load = async (factory) => {
  vi.resetModules();
  vi.doMock("../HealthCard", factory);
  return (await import("../HealthSection")).default;
};
const card = () => ({ default: () => <p>the card</p> });
const shell = /** @type {{ Capacitor?: { isNativePlatform: () => boolean } }} */ (
  /** @type {unknown} */ (window)
);
/** @param {boolean} native */
const inApp = (native) => {
  shell.Capacitor = { isNativePlatform: () => native };
};

afterEach(() => {
  delete shell.Capacitor;
});

describe("HealthSection", () => {
  test("renders nothing in a browser", async () => {
    const HealthSection = await load(card);
    expect(render(<HealthSection />).container.innerHTML).toBe("");
    inApp(false);
    expect(render(<HealthSection />).container.innerHTML).toBe("");
  });

  test("loads the card inside the app", async () => {
    inApp(true);
    const HealthSection = await load(card);
    render(<HealthSection />);
    expect(await screen.findByText("the card")).toBeTruthy();
  });

  test("says so when the card cannot be fetched", async () => {
    inApp(true);
    const HealthSection = await load(() => {
      throw new Error("offline");
    });
    render(<HealthSection />);
    expect(await screen.findByText("Could not load the health card.")).toBeTruthy();
  });
});
