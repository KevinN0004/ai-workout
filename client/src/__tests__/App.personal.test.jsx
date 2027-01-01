// App and the visitor's own settings: the measurement system it starts in, the
// profile form, the planner opened from it, and the plan that comes back.
import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import App from "../App";
import { goalOptions } from "../lib/constants";
import { auth, dash, home, planner, resultPage } from "../test/appMocks";
import {
  renderSettled,
  resetAppBetweenTests,
  sessionResponse,
  setPath,
  stubSession,
  useLocale
} from "../test/appHarness";

vi.mock(
  "../app/components/PlannerSetupModal",
  async () => (await import("../test/appMocks")).plannerModule
);
vi.mock("../pages/home/HomePage", async () => (await import("../test/appMocks")).homeModule);
vi.mock("../pages/auth/AuthPage", async () => (await import("../test/appMocks")).authModule);
vi.mock(
  "../pages/dashboard/DashboardPage",
  async () => (await import("../test/appMocks")).dashboardModule
);
vi.mock(
  "../pages/workout-result/WorkoutResultPage",
  async () => (await import("../test/appMocks")).resultModule
);
vi.mock(
  "../pages/workout/WorkoutPage",
  async () => (await import("../test/appMocks")).workoutModule
);
vi.mock(
  "../app/hooks/useWorkerUpdate",
  async () => (await import("../test/appMocks")).workerUpdateModule
);

describe("App", () => {
  resetAppBetweenTests();

  describe("the measurement system it starts in", () => {
    test.each([
      ["an imperial visitor", "en-US", "ft", "lb"],
      ["a metric visitor", "en-GB", "cm", "kg"]
    ])("%s starts in their own units", async (_label, locale, heightUnit, weightUnit) => {
      useLocale(locale);
      await renderSettled("/");

      expect(home.props.heightUnit).toBe(heightUnit);
      expect(home.props.weightUnit).toBe(weightUnit);
    });

    test.each([
      ["an imperial visitor", "en-US", "ft", "lb"],
      ["a metric visitor", "en-GB", "cm", "kg"]
    ])("sign-up opens in %s's units", async (_label, locale, heightUnit, weightUnit) => {
      useLocale(locale);
      await renderSettled("/auth");

      expect(auth.props.signupHeightUnit).toBe(heightUnit);
      expect(auth.props.signupWeightUnit).toBe(weightUnit);
    });

    test("resetting the profile returns to those units rather than the last ones", async () => {
      useLocale("en-US");
      await renderSettled("/");

      act(() => home.props.setHeightUnit("cm"));
      act(() => home.props.setWeightUnit("kg"));
      expect(home.props.heightUnit).toBe("cm");

      act(() => home.props.onResetPersonalFlow());

      expect(home.props.heightUnit).toBe("ft");
      expect(home.props.weightUnit).toBe("lb");
    });

    test("resetting a metric visitor returns them to metric", async () => {
      useLocale("en-GB");
      await renderSettled("/");

      act(() => home.props.setHeightUnit("ft"));
      act(() => home.props.onResetPersonalFlow());

      expect(home.props.heightUnit).toBe("cm");
      expect(home.props.weightUnit).toBe("kg");
    });

    test("resetting clears what was typed and returns to the basic form", async () => {
      await renderSettled("/");
      act(() =>
        home.props.onPersonalChange(
          /** @type {import("react").ChangeEvent<HTMLInputElement>} */ (
            /** @type {unknown} */ ({ target: { name: "name", value: "Ada" } })
          )
        )
      );
      act(() => home.props.setPersonalMode("advanced"));
      expect(home.props.personal.name).toBe("Ada");

      act(() => home.props.onResetPersonalFlow());

      expect(home.props.personal.name).toBe("");
      expect(home.props.personalMode).toBe("basic");
    });
  });

  describe("editing the profile", () => {
    test("each field is set by its own name", async () => {
      await renderSettled("/");

      act(() =>
        home.props.onPersonalChange(
          /** @type {import("react").ChangeEvent<HTMLInputElement>} */ (
            /** @type {unknown} */ ({ target: { name: "age", value: "34" } })
          )
        )
      );
      act(() =>
        home.props.onPersonalChange(
          /** @type {import("react").ChangeEvent<HTMLInputElement>} */ (
            /** @type {unknown} */ ({ target: { name: "sex", value: "female" } })
          )
        )
      );

      expect(home.props.personal.age).toBe("34");
      expect(home.props.personal.sex).toBe("female");
    });

    test("setting one field leaves the others alone", async () => {
      await renderSettled("/");
      act(() =>
        home.props.onPersonalChange(
          /** @type {import("react").ChangeEvent<HTMLInputElement>} */ (
            /** @type {unknown} */ ({ target: { name: "age", value: "34" } })
          )
        )
      );

      act(() =>
        home.props.onPersonalChange(
          /** @type {import("react").ChangeEvent<HTMLInputElement>} */ (
            /** @type {unknown} */ ({ target: { name: "age", value: "35" } })
          )
        )
      );

      expect(home.props.personal.age).toBe("35");
      expect(home.props.personal.sex).toBe("");
    });
  });

  describe("opening the planner from the profile", () => {
    test("clears whatever the last plan left behind", async () => {
      setPath("/");
      render(<App />);
      act(() => home.props.openPlannerFromProfile());
      await screen.findByTestId("planner");
      const original = planner.props.form.goal;

      act(() =>
        planner.props.onChange(
          /** @type {import("react").ChangeEvent<HTMLSelectElement>} */ (
            /** @type {unknown} */ ({ target: { name: "goal", value: "Run a marathon" } })
          )
        )
      );
      expect(planner.props.form.goal).toBe("Run a marathon");

      act(() => home.props.openPlannerFromProfile());

      // Reopening has to start from the default, not from the half-finished
      // plan the visitor abandoned last time.
      expect(planner.props.form.goal).toBe(original);
    });

    test("shows the planner", async () => {
      setPath("/");
      render(<App />);

      act(() => home.props.openPlannerFromProfile());

      expect(await screen.findByTestId("planner")).toBeInTheDocument();
    });

    // PlannerSetupModal offers days, duration, level and injuries -- never the
    // goal -- so before the profile seeded it, every generated plan for every
    // visitor carried the same hardcoded goal into the Gemini prompt.
    //
    // Seeded from resetPlannerFlow rather than an effect, because every path
    // that opens the planner resets it first. That is why this asserts after
    // opening rather than on arrival.
    test("a signed-in visitor's planner starts on their own goal", async () => {
      stubSession(
        sessionResponse({ user: { email: "ada@example.com", profile: { goal: "Recovery" } } })
      );
      await renderSettled("/dashboard");
      // The seed reads user.profile, so the session lookup has to have landed
      // before the planner is opened -- otherwise this asserts the fallback and
      // would pass against code that never reads the profile at all.
      await waitFor(() => expect(dash.props.user).toBeTruthy());

      act(() => dash.props.openPlannerFromProfile());

      // Read from dash.props, not planner.props: the DashboardPage mock does not
      // render props.plannerModal, so the planner never renders here and
      // planner.props stays null.
      expect(dash.props.form.goal).toBe("Recovery");
    });

    test("a visitor with no stored goal gets the default", async () => {
      stubSession(sessionResponse({ user: { email: "ada@example.com", profile: {} } }));
      await renderSettled("/dashboard");
      await waitFor(() => expect(dash.props.user).toBeTruthy());

      act(() => dash.props.openPlannerFromProfile());

      expect(dash.props.form.goal).toBe(goalOptions[0]);
    });
  });

  describe("a generated plan", () => {
    // The answer's structure, not its text, becomes the result page's plan: the
    // text names a different day, so the two cannot be confused.
    test("reaches the result page from the structure the server parsed", async () => {
      const payload = {
        version: 1,
        days: [
          { index: 0, weekday: "Tuesday", title: "Tuesday - Pull", lines: ["From the payload"] }
        ],
        notes: ["Sleep well"]
      };
      stubSession(async (url) => {
        const path = String(url);
        if (path === "/api/generate") {
          return {
            ok: true,
            status: 200,
            json: async () => ({ plan: "Monday\nFrom the text", payload, savedPlan: null })
          };
        }
        if (path === "/api/csrf-token") {
          return { ok: true, status: 200, json: async () => ({ csrfToken: "t" }) };
        }
        return { ok: false, status: 401, json: async () => ({}) };
      });
      await renderSettled("/");

      act(() => home.props.openPlannerFromProfile());
      await screen.findByTestId("planner");
      await act(async () =>
        planner.props.onSubmit(
          /** @type {import("react").MouseEvent<HTMLButtonElement>} */ (
            /** @type {unknown} */ ({ preventDefault() {} })
          )
        )
      );

      await waitFor(() =>
        expect(resultPage.props?.planSections).toEqual({
          days: payload.days,
          notes: ["Sleep well"]
        })
      );
    });
  });
});
