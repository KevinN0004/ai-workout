// The sign-in and sign-up handlers of lib/events.js: what they send, what they
// keep, and what they say when a request fails.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { defaultAuthForm, defaultSignupProfileForm } from "../constants";
import { freshDeps, handlersFor } from "../../test/eventDeps";
import { jsonResponse, submitEvent } from "../../test/helpers";

/** @type {import("../../test/eventDeps").FakeDeps} */
let deps;
/** @param {import("../../test/eventDeps").DepsOverrides} [overrides] */
const build = (overrides = {}) => handlersFor(deps, overrides);

beforeEach(() => {
  deps = freshDeps();
});

// Restores the navigator locale spies a test installs.
afterEach(() => {
  vi.restoreAllMocks();
});

describe("onAuthSubmit", () => {
  describe("signing in", () => {
    test("posts the credentials to the login endpoint", async () => {
      const event = submitEvent();

      await build().onAuthSubmit(event);

      expect(event.preventDefault).toHaveBeenCalled();
      const [url, options] = deps.apiFetch.mock.calls[0];
      expect(url).toBe("/api/auth/login");
      expect(options.method).toBe("POST");
      expect(JSON.parse(options.body)).toMatchObject({
        email: "person@example.com",
        password: "StrongPass123!"
      });
    });

    test("passes the remember-me choice through", async () => {
      await build({ authAutoSignIn: true }).onAuthSubmit(submitEvent());

      expect(JSON.parse(deps.apiFetch.mock.calls[0][1].body).rememberMe).toBe(true);
    });

    test("stores the returned user and moves to the dashboard", async () => {
      await build().onAuthSubmit(submitEvent());

      expect(deps.setUser).toHaveBeenCalledWith({ id: "u-1" });
      expect(deps.go).toHaveBeenCalledWith("/dashboard");
    });

    // The password must not be left sitting in component state afterwards.
    test("empties the credentials form", async () => {
      await build().onAuthSubmit(submitEvent());

      expect(deps.setAuthForm).toHaveBeenCalledWith({ ...defaultAuthForm });
    });

    test("reports the server's message and stays put on a rejection", async () => {
      const handlers = build({
        apiFetch: vi.fn(async () => jsonResponse({ error: "Invalid credentials." }, false))
      });

      await handlers.onAuthSubmit(submitEvent());

      expect(deps.setAuthError).toHaveBeenCalledWith("Invalid credentials.");
      expect(deps.setUser).not.toHaveBeenCalled();
      expect(deps.go).not.toHaveBeenCalled();
    });

    test("falls back to a generic message when the body is unreadable", async () => {
      const handlers = build({
        apiFetch: vi.fn(async () => ({
          ok: false,
          json: async () => {
            throw new Error("not json");
          }
        }))
      });

      await handlers.onAuthSubmit(submitEvent());

      expect(deps.setAuthError).toHaveBeenCalledWith("Unable to authenticate.");
    });

    test("shows Unable to authenticate. when a success's body cannot be read", async () => {
      const handlers = build({
        apiFetch: vi.fn(async () => ({
          ok: true,
          json: async () => {
            throw new SyntaxError("Unexpected token '<'");
          }
        }))
      });

      await handlers.onAuthSubmit(submitEvent());

      expect(deps.setAuthError).toHaveBeenCalledWith("Unable to authenticate.");
    });

    test("reports a network failure rather than hanging", async () => {
      const handlers = build({
        apiFetch: vi.fn(async () => {
          throw new Error("network down");
        })
      });

      await handlers.onAuthSubmit(submitEvent());

      expect(deps.setAuthError).toHaveBeenCalledWith("network down");
    });

    // The button has to come back regardless of the outcome.
    test.each([
      ["success", async () => jsonResponse({ user: { id: "u-1" } })],
      ["rejection", async () => jsonResponse({ error: "no" }, false)],
      [
        "network failure",
        async () => {
          throw new Error("network down");
        }
      ]
    ])("clears the loading flag after a %s", async (_label, apiFetch) => {
      await build({ apiFetch: vi.fn(apiFetch) }).onAuthSubmit(submitEvent());

      expect(deps.setAuthLoading).toHaveBeenNthCalledWith(1, true);
      expect(deps.setAuthLoading).toHaveBeenLastCalledWith(false);
    });

    test("tolerates a success body with no user on it", async () => {
      const handlers = build({ apiFetch: vi.fn(async () => jsonResponse({})) });

      await handlers.onAuthSubmit(submitEvent());

      expect(deps.setUser).toHaveBeenCalledWith(null);
    });
  });

  describe("signing up", () => {
    /** @param {Record<string, unknown>} [overrides] */
    const signupDeps = (overrides = {}) => ({
      authMode: "signup",
      signupProfileForm: {
        ...defaultSignupProfileForm,
        firstName: "Jordan",
        lastName: "Kim",
        heightFeet: "5",
        heightInches: "10",
        weight: "168"
      },
      signupHeightUnit: "ft",
      signupWeightUnit: "lb",
      ...overrides
    });

    const bodyOf = () => JSON.parse(deps.apiFetch.mock.calls[0][1].body);

    test("posts to the signup endpoint", async () => {
      await build(signupDeps()).onAuthSubmit(submitEvent());

      expect(deps.apiFetch.mock.calls[0][0]).toBe("/api/auth/signup");
    });

    // The form collects feet and inches but the API stores centimetres, so the
    // conversion has to happen before the body is built.
    test("converts an imperial height to centimetres", async () => {
      await build(signupDeps()).onAuthSubmit(submitEvent());

      expect(bodyOf().profile.heightCm).toBe("178");
    });

    test("converts an imperial weight to kilograms", async () => {
      await build(signupDeps()).onAuthSubmit(submitEvent());

      expect(bodyOf().profile.weightKg).toBe("76");
    });

    test("leaves a metric height and weight alone", async () => {
      await build(
        signupDeps({
          signupHeightUnit: "cm",
          signupWeightUnit: "kg",
          signupProfileForm: {
            ...defaultSignupProfileForm,
            heightCm: "178",
            weight: "76"
          }
        })
      ).onAuthSubmit(submitEvent());

      expect(bodyOf().profile.heightCm).toBe("178");
      expect(bodyOf().profile.weightKg).toBe("76");
    });

    test("resets the unit choices to the region's on success", async () => {
      vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
      vi.spyOn(navigator, "language", "get").mockReturnValue("en-GB");
      await build(signupDeps()).onAuthSubmit(submitEvent());

      expect(deps.setSignupHeightUnit).toHaveBeenCalledWith("cm");
      expect(deps.setSignupWeightUnit).toHaveBeenCalledWith("kg");
    });

    test("sends the credentials alongside the profile", async () => {
      await build(signupDeps()).onAuthSubmit(submitEvent());

      expect(bodyOf()).toMatchObject({
        email: "person@example.com",
        password: "StrongPass123!"
      });
      expect(bodyOf().profile.firstName).toBe("Jordan");
    });

    // The imperial half of the region rule; jsdom's navigator is pinned to en-US.
    test("clears both forms and resets the unit choices to the region's on success", async () => {
      vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
      vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");
      await build(signupDeps()).onAuthSubmit(submitEvent());

      expect(deps.setAuthForm).toHaveBeenCalledWith({ ...defaultAuthForm });
      expect(deps.setSignupProfileForm).toHaveBeenCalledWith({ ...defaultSignupProfileForm });
      expect(deps.setSignupHeightUnit).toHaveBeenCalledWith("ft");
      expect(deps.setSignupWeightUnit).toHaveBeenCalledWith("lb");
      expect(deps.go).toHaveBeenCalledWith("/dashboard");
    });

    test("reports the server's message and keeps the form on a rejection", async () => {
      const handlers = build(
        signupDeps({
          apiFetch: vi.fn(async () => jsonResponse({ error: "Account already exists." }, false))
        })
      );

      await handlers.onAuthSubmit(submitEvent());

      expect(deps.setAuthError).toHaveBeenCalledWith("Account already exists.");
      expect(deps.setSignupProfileForm).not.toHaveBeenCalled();
      expect(deps.go).not.toHaveBeenCalled();
    });

    test("falls back to a signup-specific message", async () => {
      const handlers = build(
        signupDeps({
          apiFetch: vi.fn(async () => ({
            ok: false,
            json: async () => {
              throw new Error("not json");
            }
          }))
        })
      );

      await handlers.onAuthSubmit(submitEvent());

      expect(deps.setAuthError).toHaveBeenCalledWith("Unable to create account.");
    });

    test("shows Unable to create account. when a success's body cannot be read", async () => {
      const handlers = build(
        signupDeps({
          apiFetch: vi.fn(async () => ({
            ok: true,
            json: async () => {
              throw new SyntaxError("Unexpected token '<'");
            }
          }))
        })
      );

      await handlers.onAuthSubmit(submitEvent());

      expect(deps.setAuthError).toHaveBeenCalledWith("Unable to create account.");
    });
  });
});

describe("onAuthModeChange", () => {
  test("switches the mode and drops any standing error", () => {
    build({ authMode: "login" }).onAuthModeChange("signup");

    expect(deps.setAuthMode).toHaveBeenCalledWith("signup");
    expect(deps.setAuthError).toHaveBeenCalledWith("");
  });

  // Switching away from a half-filled form should not leave the password or
  // the profile behind for the other mode.
  test("empties both forms when the mode actually changes", () => {
    build({ authMode: "login" }).onAuthModeChange("signup");

    expect(deps.setAuthForm).toHaveBeenCalledWith({ ...defaultAuthForm });
    expect(deps.setSignupProfileForm).toHaveBeenCalledWith({ ...defaultSignupProfileForm });
    expect(deps.setAuthAutoSignIn).toHaveBeenCalledWith(false);
    expect(deps.setShowPassword).toHaveBeenCalledWith(false);
  });

  test.each([
    ["en-GB", "cm", "kg"],
    ["en-US", "ft", "lb"]
  ])("resets sign-up's units to the region's in %s", (locale, heightUnit, weightUnit) => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue([locale]);
    vi.spyOn(navigator, "language", "get").mockReturnValue(locale);
    build({ authMode: "login" }).onAuthModeChange("signup");

    expect(deps.setSignupHeightUnit).toHaveBeenCalledWith(heightUnit);
    expect(deps.setSignupWeightUnit).toHaveBeenCalledWith(weightUnit);
  });

  // Re-selecting the mode already showing must not wipe what is being typed.
  test("leaves the forms alone when the mode is unchanged", () => {
    build({ authMode: "login" }).onAuthModeChange("login");

    expect(deps.setAuthMode).toHaveBeenCalledWith("login");
    expect(deps.setAuthError).toHaveBeenCalledWith("");
    expect(deps.setAuthForm).not.toHaveBeenCalled();
    expect(deps.setSignupProfileForm).not.toHaveBeenCalled();
    expect(deps.setShowPassword).not.toHaveBeenCalled();
  });
});

describe("form field handlers", () => {
  /**
   * @param {string} name
   * @param {unknown} value
   */
  const changeEvent = (name, value) =>
    /** @type {import("react").ChangeEvent<HTMLInputElement>} */ (
      /** @type {unknown} */ ({ target: { name, value } })
    );

  test("onAuthChange updates only the named field", () => {
    build().onAuthChange(changeEvent("email", "new@example.com"));

    // The handler hands its setter an updater.
    const updater = /** @type {(previous: object) => object} */ (deps.setAuthForm.mock.calls[0][0]);
    expect(updater({ email: "old@example.com", password: "keep" })).toEqual({
      email: "new@example.com",
      password: "keep"
    });
  });

  test("onSignupProfileChange updates only the named field", () => {
    build().onSignupProfileChange(changeEvent("firstName", "Jordan"));

    // The handler hands its setter an updater.
    const updater = /** @type {(previous: object) => object} */ (
      deps.setSignupProfileForm.mock.calls[0][0]
    );
    expect(updater({ firstName: "", lastName: "Kim" })).toEqual({
      firstName: "Jordan",
      lastName: "Kim"
    });
  });
});

// The bridge from the signed-out planner into signup: whatever the visitor
// already typed should not have to be typed again.
describe("openSignupWithPrefilledProfile", () => {
  /** @param {Record<string, unknown>} [overrides] */
  const personal = (overrides = {}) => ({
    name: "Jordan Kim",
    age: "29",
    heightFeet: "5",
    heightInches: "10",
    heightCm: "",
    weight: "168",
    sex: "Male",
    bodyFat: "18",
    activity: "High",
    notes: "knee trouble",
    ...overrides
  });

  // The prefill hands its setter the whole profile.
  const profile = () =>
    /** @type {typeof defaultSignupProfileForm} */ (deps.setSignupProfileForm.mock.calls[0][0]);

  test("switches to signup and goes to the auth page", () => {
    build({ personal: personal() }).openSignupWithPrefilledProfile();

    expect(deps.setAuthMode).toHaveBeenCalledWith("signup");
    expect(deps.go).toHaveBeenCalledWith("/auth");
  });

  test("splits the name the visitor gave into first and last", () => {
    build({ personal: personal() }).openSignupWithPrefilledProfile();

    expect(profile()).toMatchObject({ firstName: "Jordan", lastName: "Kim" });
  });

  test("carries the rest of the profile across", () => {
    build({ personal: personal() }).openSignupWithPrefilledProfile();

    expect(profile()).toMatchObject({
      age: "29",
      sex: "Male",
      bodyFat: "18",
      activity: "High",
      notes: "knee trouble"
    });
  });

  test("converts an imperial height and weight for the signup form", () => {
    build({
      personal: personal(),
      heightUnit: "ft",
      weightUnit: "lb"
    }).openSignupWithPrefilledProfile();

    expect(profile()).toMatchObject({ heightCm: "178", weightKg: "76" });
    expect(deps.setSignupHeightUnit).toHaveBeenCalledWith("ft");
    expect(deps.setSignupWeightUnit).toHaveBeenCalledWith("lb");
  });

  // Read as pounds, a 70 kg visitor would be signed up at 32 kg.
  test("keeps a metric visitor's weight in kilograms", () => {
    build({
      personal: personal({ weight: "70" }),
      weightUnit: "kg"
    }).openSignupWithPrefilledProfile();

    expect(profile()).toMatchObject({ weight: "70", weightKg: "70" });
    expect(deps.setSignupWeightUnit).toHaveBeenCalledWith("kg");
  });

  // Coming from a metric planner, the feet and inches still have to be filled
  // in so the signup form can offer either unit.
  test("derives feet and inches from a metric height", () => {
    build({
      personal: personal({ heightFeet: "", heightInches: "", heightCm: "178" }),
      heightUnit: "cm",
      weightUnit: "kg"
    }).openSignupWithPrefilledProfile();

    expect(profile()).toMatchObject({ heightCm: "178", heightFeet: "5", heightInches: "10" });
    expect(deps.setSignupHeightUnit).toHaveBeenCalledWith("cm");
  });

  test("falls back to the centimetre value when the imperial fields are empty", () => {
    build({
      personal: personal({ heightFeet: "", heightInches: "", heightCm: "180" }),
      heightUnit: "ft"
    }).openSignupWithPrefilledProfile();

    expect(profile().heightCm).toBe("180");
  });

  test("keeps the default activity when the visitor chose none", () => {
    build({ personal: personal({ activity: "" }) }).openSignupWithPrefilledProfile();

    expect(profile().activity).toBe(defaultSignupProfileForm.activity);
  });

  // A visitor who typed nothing must still get a usable, empty signup form.
  test("survives an empty planner", () => {
    build({ personal: {} }).openSignupWithPrefilledProfile();

    expect(profile()).toMatchObject({ firstName: "", lastName: "", age: "" });
    expect(deps.go).toHaveBeenCalledWith("/auth");
  });

  test("starts the credentials form empty", () => {
    build({ personal: personal() }).openSignupWithPrefilledProfile();

    expect(deps.setAuthForm).toHaveBeenCalledWith({ ...defaultAuthForm });
    expect(deps.setShowPassword).toHaveBeenCalledWith(false);
    expect(deps.setAuthError).toHaveBeenCalledWith("");
  });
});

// The `|| default` side of the sign-in and sign-up fallbacks, each on a path
// a visitor reaches: a refused sign-in, and a signup weight in either unit.
describe("fallbacks when the other side is missing", () => {
  test("an auth failure with no message still says something", async () => {
    deps.apiFetch.mockImplementation(async () => {
      throw new Error("");
    });

    await build().onAuthSubmit(submitEvent());

    expect(deps.setAuthError).toHaveBeenCalledWith("Unable to authenticate.");
  });

  test("an auth response with no user signs nobody in", async () => {
    // The endpoint answers 200 with an empty body on at least one path; a
    // `undefined` user would read as signed-in to every `user ?` check.
    deps.apiFetch.mockResolvedValue(jsonResponse({}));

    await build().onAuthSubmit(submitEvent());

    // Asserted on the actual argument rather than with toHaveBeenCalledWith:
    // that matcher is satisfied by *any* call, and another path calls
    // setUser(null) too, so it passed whether or not this one coerced.
    // The auth path has just called it.
    const [lastUser] = /** @type {unknown[]} */ (deps.setUser.mock.calls.at(-1));
    expect(lastUser).toBeNull();
    expect(lastUser).not.toBeUndefined();
  });

  test("and the signup path coerces it the same way", async () => {
    // `setUser(data.user || null)` is written out twice, once per auth mode.
    // The default deps sign in, so only the login copy was reached; the signup
    // copy could have lost its coercion without a test noticing.
    deps.apiFetch.mockResolvedValue(jsonResponse({}));

    await build({ authMode: "signup" }).onAuthSubmit(submitEvent());

    // The auth path has just called it.
    const [lastUser] = /** @type {unknown[]} */ (deps.setUser.mock.calls.at(-1));
    expect(lastUser).toBeNull();
    expect(lastUser).not.toBeUndefined();
  });

  test("a signup weight given in kilograms is sent as it stands", async () => {
    deps.apiFetch.mockResolvedValue(jsonResponse({ user: { id: "u-1" } }));

    await build({
      authMode: "signup",
      signupWeightUnit: "kg",
      signupProfileForm: { ...deps.signupProfileForm, weight: "80", weightKg: "" }
    }).onAuthSubmit(submitEvent());

    // The submit has just sent its JSON body.
    const body = JSON.parse(
      /** @type {[string, { body: string }]} */ (deps.apiFetch.mock.calls.at(-1))[1].body
    );
    expect(String(body.profile.weightKg ?? body.weightKg ?? body.weight)).toContain("80");
  });

  test("a signup with no typed weight falls back to the stored one", async () => {
    deps.apiFetch.mockResolvedValue(jsonResponse({ user: { id: "u-1" } }));

    await build({
      authMode: "signup",
      signupWeightUnit: "kg",
      signupProfileForm: { ...deps.signupProfileForm, weight: "", weightKg: "72" }
    }).onAuthSubmit(submitEvent());

    // The submit has just sent its JSON body.
    const body = JSON.parse(
      /** @type {[string, { body: string }]} */ (deps.apiFetch.mock.calls.at(-1))[1].body
    );
    expect(String(body.profile?.weightKg ?? body.weightKg ?? body.weight)).toContain("72");
  });
});
