/**
 * App's event handlers: plan generation and PDF export, sign-up, sign-in and
 * logout, the dashboard's logs, goals and saved exercises, and the account
 * settings. App rebuilds them from its current state on every render.
 */
import { clearActiveSession, readActiveSession, writeActiveSession } from "./activeSession";
import { buildScopedCacheKey, removeJsonCache } from "./cache";
import {
  AIR_QUALITY_CACHE_PREFIX,
  DASHBOARD_CACHE_PREFIX,
  SESSION_CACHE_KEY,
  WEATHER_CACHE_PREFIX,
  defaultAuthForm,
  defaultSignupProfileForm
} from "./constants";
import { newWorkoutForm, toExerciseSets } from "./exerciseSets";
import { clearOutbox, readOutbox } from "./outbox";
import { personalToProfile } from "./profileMapping";
import {
  accountDeleteBody,
  blankProgressForm,
  caloriesBody,
  goalsBody,
  loginBody,
  mealLogBody,
  passwordChangeBody,
  progressMetricBody,
  signupBody,
  workoutSessionBody
} from "./requestBodies";
import { postLog } from "./sendLog";
import {
  getLocalDateKey,
  getPreferredMeasurementSystem,
  preferredUnits,
  splitFullName
} from "./units";
import { loggedSetCount, toWorkoutSave } from "./workoutSession";

// The longest logout waits for the sends it flushes, in milliseconds. A save
// still running when it passes may be lost: logout goes ahead without it.
const LOGOUT_FLUSH_CAP_MS = 5000;

// How long plan generation may take before the client gives up, in
// milliseconds: the server's deadline for the coach notes (GEMINI_TIMEOUT_MS,
// 8 s unless set), after which it writes them by rule, plus room for the save
// and the network. A deployment that raises that setting past about 15 s has to
// raise this with it.
const GENERATE_TIMEOUT_MS = 20000;

// Settles when `promise` does or after `ms`, whichever comes first, and clears
// its timer either way, so a quick promise leaves no timer behind.
/**
 * @param {Promise<unknown>} promise
 * @param {number} ms
 */
const settleWithin = (promise, ms) => {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timerId;
  const cap = new Promise((resolve) => {
    timerId = setTimeout(resolve, ms);
  });
  return Promise.race([promise, cap]).finally(() => clearTimeout(timerId));
};

// The id an entry has on screen until the server answers. It is never sent:
// each log's body carries its own replay key, from crypto.randomUUID(), as `id`
// (docs/specs/2026-11-06-offline-ready-pwa-design.md). The server keeps that
// key as the entry's id, so a resent entry updates its row instead of adding
// one, and hands it back as the entry's id, which must not start "optimistic-"
// (useProgression reads those as not yet saved).
/** @param {string} type */
const buildOptimisticId = (type) =>
  `optimistic-${type}-${Date.now()}-${Math.random().toString(16).slice(2)}`;

// jspdf is one of the largest chunks in the build, for a path most sessions
// never take. Importing it on demand keeps it out of the initial download; the
// plan page's Download PDF button is its only caller and can await it.
/** @param {string} planText */
const downloadPlanPdfFromText = async (planText) => {
  if (!planText) return;
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const margin = 48;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const lineHeight = 16;
  const lines = doc.splitTextToSize(planText, pageWidth - margin * 2);

  let y = margin;
  // jspdf types the split as any; it is the text's lines.
  lines.forEach((/** @type {string} */ line) => {
    if (y > pageHeight - margin) {
      doc.addPage();
      y = margin;
    }
    doc.text(line, margin, y);
    y += lineHeight;
  });

  doc.save("ai-workout-plan.pdf");
};

/**
 * A React state setter, which takes a value or an update from the last one.
 * @template T
 * @typedef {import("react").Dispatch<import("react").SetStateAction<T>>} SetState
 */

/** @typedef {ReturnType<typeof import("./hooks/useOptimisticLogs.js").default>} OptimisticLogs */
/** @typedef {ReturnType<typeof import("./hooks/useDashboardData.js").default>} DashboardData */
/** @typedef {import("./workoutSession.js").WorkoutSession} WorkoutSession */
/** @typedef {import("./requestBodies.js").AuthForm} AuthForm */
/** @typedef {typeof import("./constants.js").defaultSignupProfileForm} SignupProfileForm */
/** @typedef {import("./exerciseSets.js").WorkoutForm} WorkoutForm */
/** @typedef {import("./requestBodies.js").MealLogForm} MealLogForm */
/** @typedef {import("./requestBodies.js").ProgressForm} ProgressForm */
/** @typedef {import("./requestBodies.js").GoalsForm} GoalsForm */
/** @typedef {import("../../../server/src/services/http/errorResponseService.js").ErrorBody} ErrorBody */
/**
 * @template T
 * @typedef {import("./network.js").Wire<T>} Wire
 */
/** @typedef {import("../../../server/src/routes/generateRoutes.js").GenerateResponse} GenerateResponse */
/** @typedef {import("../../../server/src/routes/authRoutes.js").SignupResponse} SignupResponse */
/** @typedef {import("../../../server/src/routes/authRoutes.js").LoginResponse} LoginResponse */
/** @typedef {import("../../../server/src/routes/authRoutes.js").ProfileSavedResponse} ProfileSavedResponse */
/** @typedef {import("../../../server/src/routes/dashboard/write/registerWorkoutAndGoalRoutes.js").GoalsSavedResponse} GoalsSavedResponse */
/** @typedef {import("../../../server/src/routes/dashboard/write/registerWorkoutAndGoalRoutes.js").WorkoutDeletedResponse} WorkoutDeletedResponse */
/** @typedef {import("../../../server/src/routes/dashboard/write/registerMealAndMetricRoutes.js").ProgressMetricSavedResponse} ProgressMetricSavedResponse */
/** @typedef {import("../../../server/src/routes/dashboard/write/registerSavedExerciseRoutes.js").SavedExerciseSavedResponse} SavedExerciseSavedResponse */
/** @typedef {import("../../../server/src/routes/dashboard/write/registerSavedExerciseRoutes.js").SavedExerciseRemovedResponse} SavedExerciseRemovedResponse */

/**
 * What App passes createAppEventHandlers: its state, its setters, and what
 * useApiClient, useDashboardData and useOptimisticLogs return. Each answer
 * below is read through its route's response type, and each refusal as an
 * ErrorBody.
 * @typedef {object} AppEventDeps
 * @property {import("./network.js").ApiFetch} apiFetch
 * @property {import("./cache.js").CacheUser} user
 * @property {import("./requestBodies.js").GeneratePlanBody} form
 * @property {SetState<boolean>} setLoading
 * @property {SetState<string>} setError
 * @property {SetState<string>} setResult
 * @property {SetState<any>} setResultPayload
 * @property {DashboardData["setDashboard"]} setDashboard
 * @property {() => void} closePlanner
 * @property {boolean} isDashboardRoute
 * @property {SetState<string>} setDashView
 * @property {(path: string) => void} go
 * @property {typeof import("./constants.js").defaultPersonalForm} personal
 * @property {string} heightUnit
 * @property {string} weightUnit
 * @property {SetState<AuthForm>} setAuthForm
 * @property {SetState<string>} setAuthMode
 * @property {SetState<string>} setAuthError
 * @property {SetState<boolean>} setShowPassword
 * @property {SetState<boolean>} setAuthAutoSignIn
 * @property {SetState<string>} setSignupHeightUnit
 * @property {SetState<string>} setSignupWeightUnit
 * @property {SetState<SignupProfileForm>} setSignupProfileForm
 * @property {typeof import("./units.js").toCmFromFeetInches} toCmFromFeetInches
 * @property {typeof import("./units.js").toFeetInchesFromCm} toFeetInchesFromCm
 * @property {typeof import("./units.js").toKg} toKg
 * @property {string} result
 * @property {string} authMode
 * @property {SetState<boolean>} setAuthLoading
 * @property {SignupProfileForm} signupProfileForm
 * @property {string} signupHeightUnit
 * @property {string} signupWeightUnit
 * @property {AuthForm} authForm
 * @property {SetState<any>} setUser
 * @property {SetState<boolean>} setSignOutUnfinished
 * @property {SetState<number>} setSignOutConfirmCount
 * @property {WorkoutSession | null} pendingSession
 * @property {SetState<WorkoutSession | null>} setPendingSession
 * @property {boolean} authAutoSignIn
 * @property {OptimisticLogs["clearOptimisticOperations"]} clearOptimisticOperations
 * @property {OptimisticLogs["flushOptimisticOperations"]} flushOptimisticOperations
 * @property {OptimisticLogs["captureAccount"]} captureAccount
 * @property {DashboardData["clearDashboardDataState"]} clearDashboardDataState
 * @property {OptimisticLogs["clearDashboardToast"]} clearDashboardToast
 * @property {() => void} resetPersonalFlow
 * @property {OptimisticLogs["queueOptimisticLogCommit"]} queueOptimisticLogCommit
 * @property {WorkoutForm} workoutForm
 * @property {SetState<WorkoutForm>} setWorkoutForm
 * @property {SetState<boolean>} setWorkoutModalOpen
 * @property {{ calories: string }} calorieForm
 * @property {SetState<{ calories: string }>} setCalorieForm
 * @property {GoalsForm} goalForm
 * @property {DashboardData["setDashError"]} setDashError
 * @property {OptimisticLogs["showDashboardToast"]} showDashboardToast
 * @property {MealLogForm} mealLogForm
 * @property {SetState<MealLogForm>} setMealLogForm
 * @property {ProgressForm} progressForm
 * @property {SetState<ProgressForm>} setProgressForm
 */

/**
 * Builds the handlers from App's state and setters, all passed in one object.
 * Rebuilt every render, each handler sees the values of the render that built
 * it. The members that need a word: `apiFetch` (useApiClient, which adds the
 * CSRF header to writes); `queueOptimisticLogCommit` and `showDashboardToast`
 * (useOptimisticLogs, which shows a workout, calorie or meal log as pending and
 * sends it after the undo window); `captureAccount` (useOptimisticLogs), which
 * every handler that writes account state after an await calls before it
 * sends and checks once the answer is in; `flushOptimisticOperations`, which
 * logout runs before anything else and waits on for at most
 * LOGOUT_FLUSH_CAP_MS; and the resets logout and account
 * deletion run, `clearOptimisticOperations`, `clearDashboardDataState`,
 * `clearDashboardToast` and `resetPersonalFlow`; `setSignOutUnfinished`,
 * which logout sets when the server could not end the session; and
 * `setSignOutConfirmCount`, which logout sets to the number of entries kept on
 * the device and still unsent, for SignOutConfirm to ask about, and
 * `confirmSignOut` sets back to 0.
 * @param {AppEventDeps} deps
 */
export const createAppEventHandlers = ({
  apiFetch,
  user,
  form,
  setLoading,
  setError,
  setResult,
  setResultPayload,
  setDashboard,
  closePlanner,
  isDashboardRoute,
  setDashView,
  go,
  personal,
  heightUnit,
  weightUnit,
  setAuthForm,
  setAuthMode,
  setAuthError,
  setShowPassword,
  setAuthAutoSignIn,
  setSignupHeightUnit,
  setSignupWeightUnit,
  setSignupProfileForm,
  toCmFromFeetInches,
  toFeetInchesFromCm,
  toKg,
  result,
  authMode,
  setAuthLoading,
  signupProfileForm,
  signupHeightUnit,
  signupWeightUnit,
  authForm,
  setUser,
  setSignOutUnfinished,
  setSignOutConfirmCount,
  pendingSession,
  setPendingSession,
  authAutoSignIn,
  clearOptimisticOperations,
  flushOptimisticOperations,
  captureAccount,
  clearDashboardDataState,
  clearDashboardToast,
  resetPersonalFlow,
  queueOptimisticLogCommit,
  workoutForm,
  setWorkoutForm,
  setWorkoutModalOpen,
  calorieForm,
  setCalorieForm,
  goalForm,
  setDashError,
  showDashboardToast,
  mealLogForm,
  setMealLogForm,
  progressForm,
  setProgressForm
}) => {
  /** @param {import("react").FormEvent} event */
  const onSubmit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    setResult("");
    setResultPayload(null);
    const isSameAccount = captureAccount();

    try {
      // Generate. The answer carries the plan's text and the structure the
      // server parsed from it. For a signed-in visitor the server also saves the
      // plan and returns it as savedPlan, which goes to the head of the
      // dashboard's list.
      const res = await apiFetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
        timeoutMs: GENERATE_TIMEOUT_MS
      });

      if (!res.ok) {
        const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
        throw new Error(payload?.error || "Something went wrong.");
      }

      const data = /** @type {Wire<GenerateResponse>} */ (await res.json());
      // Generation can outlast a logout. A plan asked for by an account that is
      // no longer signed in is dropped: not shown, not added to the dashboard,
      // and no trip to /plan.
      if (!isSameAccount()) return;
      setResult(data.plan);
      setResultPayload(data.payload ?? null);
      if (data.savedPlan) {
        setDashboard((/** @type {any} */ prev) =>
          prev ? { ...prev, plans: [data.savedPlan, ...(prev.plans || [])] } : prev
        );
      }

      // Close the planner, then go to the dashboard's summary when generating
      // from the dashboard, or to /plan, which shows the new plan, from
      // anywhere else.
      closePlanner();
      if (isDashboardRoute) {
        setDashView("summary");
        go("/dashboard");
      } else {
        go("/plan");
      }
    } catch (err) {
      // Everything the request above throws is an Error.
      setError(/** @type {Error} */ (err).message || "Unable to generate plan.");
    } finally {
      setLoading(false);
    }
  };

  const openSignupWithPrefilledProfile = () => {
    // The signup form carries height in centimetres and in feet and inches, and
    // weight in the visitor's unit and in kilograms, so the home flow's entries
    // are converted from whichever unit the visitor typed in.
    const { firstName, lastName } = splitFullName(personal.name);
    const fallbackHeightCm = String(personal.heightCm || "").trim();
    const computedHeightCm =
      heightUnit === "ft"
        ? toCmFromFeetInches(personal.heightFeet, personal.heightInches) || fallbackHeightCm
        : fallbackHeightCm;
    const computedHeightSplit =
      heightUnit === "ft"
        ? {
            feet: String(personal.heightFeet || "").trim(),
            inches: String(personal.heightInches || "").trim()
          }
        : toFeetInchesFromCm(computedHeightCm);
    const normalizedWeight = String(personal.weight || "").trim();
    const computedWeightKg = weightUnit === "lb" ? toKg(normalizedWeight, "lb") : normalizedWeight;

    // Then signup opens on clean credentials, in the visitor's units, with the
    // profile filled in.
    setAuthForm({ ...defaultAuthForm });
    setAuthMode("signup");
    setAuthError("");
    setShowPassword(false);
    setAuthAutoSignIn(false);
    setSignupHeightUnit(heightUnit === "ft" ? "ft" : "cm");
    setSignupWeightUnit(weightUnit === "lb" ? "lb" : "kg");
    setSignupProfileForm({
      ...defaultSignupProfileForm,
      firstName,
      lastName,
      age: String(personal.age || "").trim(),
      heightCm: String(computedHeightCm || "").trim(),
      heightFeet: String(computedHeightSplit.feet || "").trim(),
      heightInches: String(computedHeightSplit.inches || "").trim(),
      weight: normalizedWeight,
      weightKg: String(computedWeightKg || "").trim(),
      sex: String(personal.sex || "").trim(),
      bodyFat: String(personal.bodyFat || "").trim(),
      activity: String(personal.activity || "").trim() || defaultSignupProfileForm.activity,
      notes: String(personal.notes || "").trim()
    });
    go("/auth");
  };

  const downloadPlanPdf = () =>
    downloadPlanPdfFromText(result).catch((err) => {
      // Loading jspdf on demand can fail where a static import cannot: the
      // chunk fetch can fail on a flaky network or against a stale deploy.
      // Surface it instead of leaving an unhandled rejection.
      setError(err?.message || "Could not prepare the PDF. Please try again.");
    });

  /** @param {import("react").ChangeEvent<HTMLInputElement>} event */
  const onAuthChange = (event) => {
    setAuthForm((prev) => ({ ...prev, [event.target.name]: event.target.value }));
  };

  /**
   * @param {import("react").ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>} event
   */
  const onSignupProfileChange = (event) => {
    setSignupProfileForm((prev) => ({
      ...prev,
      [event.target.name]: event.target.value
    }));
  };

  /** @param {string} mode */
  const onAuthModeChange = (mode) => {
    const isSwitchingMode = mode !== authMode;
    setAuthMode(mode);
    setAuthError("");
    if (!isSwitchingMode) return;
    setAuthForm({ ...defaultAuthForm });
    setSignupProfileForm({ ...defaultSignupProfileForm });
    const units = preferredUnits();
    setSignupHeightUnit(units.heightUnit);
    setSignupWeightUnit(units.weightUnit);
    setAuthAutoSignIn(false);
    setShowPassword(false);
  };

  /** @param {import("react").FormEvent} event */
  const onAuthSubmit = async (event) => {
    event.preventDefault();
    setAuthLoading(true);
    setAuthError("");
    try {
      // Sign-up: the profile goes in centimetres and kilograms, converted from
      // the form's units, and the new account comes back signed in.
      if (authMode === "signup") {
        const res = await apiFetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            signupBody({
              authForm,
              profileForm: signupProfileForm,
              heightUnit: signupHeightUnit,
              weightUnit: signupWeightUnit
            })
          )
        });
        if (!res.ok) {
          const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
          throw new Error(payload?.error || "Unable to create account.");
        }
        const data = /** @type {Wire<SignupResponse>} */ (await res.json());
        setUser(data.user || null);
        setAuthForm({ ...defaultAuthForm });
        setSignupProfileForm({ ...defaultSignupProfileForm });
        const units = preferredUnits();
        setSignupHeightUnit(units.heightUnit);
        setSignupWeightUnit(units.weightUnit);
        go("/dashboard");
        return;
      }

      // Otherwise authMode is "login", which names the route.
      const res = await apiFetch(`/api/auth/${authMode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(loginBody(authForm, authAutoSignIn))
      });
      if (!res.ok) {
        const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
        throw new Error(payload?.error || "Unable to authenticate.");
      }
      const data = /** @type {Wire<LoginResponse>} */ (await res.json());
      setUser(data.user || null);

      setAuthForm({ ...defaultAuthForm });
      go("/dashboard");
    } catch (err) {
      // Everything the request above throws is an Error.
      setAuthError(/** @type {Error} */ (err).message || "Unable to authenticate.");
    } finally {
      setAuthLoading(false);
    }
  };

  // Ends the session on the server if it can, and clears this browser of the
  // account either way.
  const signOut = async () => {
    // Signing out locally must not depend on the request succeeding. The button
    // is wired straight to this, so an uncaught rejection would skip every clear
    // below and leave the previous account's dashboard on screen, with no sign
    // that Log out had not worked. A dead network, or apiFetch refusing to send
    // without a CSRF token, both get here.
    let sessionEnded = false;
    try {
      // Waited on no longer than the flush: the browser signs out either way.
      const res = await apiFetch("/api/auth/logout", {
        method: "POST",
        timeoutMs: LOGOUT_FLUSH_CAP_MS
      });
      sessionEnded = res.ok;
    } catch {
      // The cookie is HttpOnly and cannot be cleared from here, so the server
      // session may outlive this. Clearing what we can beats clearing nothing.
    }
    setUser(null);
    clearOptimisticOperations();
    clearDashboardDataState();
    clearDashboardToast();
    resetPersonalFlow();
    // The dashboard cache stays for this account's return, but the kept sign-in
    // goes: with it, a launch with no answer from the server would sign the
    // visitor back in. So does an open in-gym session, which is this account's.
    removeJsonCache(SESSION_CACHE_KEY);
    clearActiveSession(user);
    go("/");
    // Any answer but OK, the server's 503 included, means the session may still
    // be valid in the store until it expires, so the visitor is told.
    setSignOutUnfinished(!sessionEnded);
  };

  const onLogout = async () => {
    // The entries still inside their undo window go first, on this account's
    // session: their toast said they were saved, and the server refuses them
    // once the session ends. The flush waits for every send this account
    // started, but for no longer than LOGOUT_FLUSH_CAP_MS. A send still
    // running then may be lost, because logout goes ahead without it rather
    // than leaving the user signed in behind a request that may never answer.
    await settleWithin(flushOptimisticOperations(), LOGOUT_FLUSH_CAP_MS);
    // Entries kept on the device that still could not be sent are lost on
    // sign-out, so it asks first; SignOutConfirm's Sign out anyway runs
    // confirmSignOut (docs/specs/2026-11-06-offline-ready-pwa-design.md). An
    // open in-gym session with logged sets counts as one more.
    const openSession = readActiveSession(user);
    const unsent = readOutbox(user).length + (openSession && loggedSetCount(openSession) ? 1 : 0);
    if (unsent) {
      setSignOutConfirmCount(unsent);
      return;
    }
    await signOut();
  };

  // Signs out after the visitor chose to let the unsent entries go.
  const confirmSignOut = async () => {
    setSignOutConfirmCount(0);
    clearOutbox(user);
    await signOut();
  };

  // The Log workout save, shared by the form and the in-gym session's Finish
  // (roadmap B6): `id` is the replay key, and `exerciseSets` are in the API's
  // shape, in kg. A workout logged from a plan day carries its link; an ordinary
  // one leaves it out, since the server takes an absent planId, never a null one.
  // `onSecured` runs once the server or the outbox has it (useOptimisticLogs).
  /**
   * @param {Parameters<typeof workoutSessionBody>[0]} workout
   * @param {() => void} [onSecured]
   */
  const queueWorkout = (
    { id, date, focus, duration, notes, exerciseSets, planId, planDayIndex },
    onSecured
  ) => {
    const payload = workoutSessionBody({
      id,
      date,
      focus,
      duration,
      notes,
      exerciseSets,
      planId,
      planDayIndex
    });

    // The entry shows at once and is sent only when the undo window closes,
    // unless it is undone first (useOptimisticLogs).
    const operationId = buildOptimisticId("workout");
    // `clientId` is the replay key, which App matches to an in-gym session
    // still kept on the device while its workout saves.
    const optimisticWorkout = {
      id: operationId,
      clientId: payload.id,
      date: date || getLocalDateKey(),
      focus: focus || "General",
      duration: duration ? Number(duration) : null,
      exercises: payload.exercises,
      exerciseSets,
      sets: null,
      reps: null,
      intensityRpe: null,
      notes: notes || "",
      planId: payload.planId ?? null,
      planDayIndex: payload.planDayIndex ?? null,
      createdAt: new Date().toISOString()
    };

    queueOptimisticLogCommit({
      type: "workout",
      item: optimisticWorkout,
      request: () =>
        postLog(
          apiFetch,
          { url: "/api/dashboard/workout-sessions", body: payload },
          "Unable to save workout."
        ),
      outbox: { clientId: payload.id, url: "/api/dashboard/workout-sessions", body: payload },
      pendingMessage: "Workout added. Undo?",
      successMessage: "Workout saved.",
      undoMessage: "Workout entry removed.",
      onSecured
    });
  };

  /** @param {import("react").FormEvent} event */
  const submitWorkout = async (event) => {
    event.preventDefault();
    // The modal has already checked the cards, so this only reads them: the
    // exercises with their sets, loads in kg. The label only names the day in
    // the modal and is never sent.
    const { exerciseSets } = toExerciseSets(
      workoutForm.exerciseSets ?? [],
      getPreferredMeasurementSystem()
    );
    queueWorkout({
      id: crypto.randomUUID(),
      date: workoutForm.date,
      focus: workoutForm.focus,
      duration: workoutForm.duration,
      notes: workoutForm.notes,
      exerciseSets,
      planId: workoutForm.planId,
      planDayIndex: workoutForm.planDayIndex
    });

    // The form resets and the modal closes without waiting for the request.
    setWorkoutForm(newWorkoutForm());
    setWorkoutModalOpen(false);
  };

  // Finish in the in-gym session: the session is saved like the form's
  // workout, under its own replay key, and the Logs open (roadmap B6). It
  // leaves the device only once that workout is secured, and only if it is
  // still the session kept there: undone or refused, it stays to be resumed.
  /** @param {WorkoutSession} session */
  const finishSession = (session) => {
    queueWorkout(toWorkoutSave(session, Date.now()), () => {
      if (readActiveSession(user)?.clientId === session.clientId) clearActiveSession(user);
    });
    go("/dashboard/workouts");
  };

  // Start workout and Start a blank workout: the new session is kept on the
  // device and opened. With one already open, App asks first
  // (StartSessionConfirm), holding the new one as `pendingSession`.
  /** @param {WorkoutSession} session */
  const startSession = (session) => {
    if (readActiveSession(user)) {
      setPendingSession(session);
      return;
    }
    if (!writeActiveSession(user, session)) {
      setDashError("This device can't keep a workout in progress, so it can't start one.");
      return;
    }
    go("/workout");
  };

  // StartSessionConfirm's answer: "resume" opens the session already open, and
  // "replace" discards it for the one waiting.
  /** @param {"resume" | "replace"} choice */
  const resolveSessionConflict = (choice) => {
    // StartSessionConfirm is open, and offers this choice, only while a session
    // waits, so `pendingSession` is set.
    if (choice === "replace")
      writeActiveSession(user, /** @type {WorkoutSession} */ (pendingSession));
    setPendingSession(null);
    go("/workout");
  };

  // Cancel workout, once confirmed: the session leaves the device unsaved.
  const discardSession = () => {
    clearActiveSession(user);
    go("/dashboard/workouts");
  };

  /** @param {import("react").FormEvent} event */
  const submitCalories = async (event) => {
    event.preventDefault();
    const operationId = buildOptimisticId("calories");
    const payload = caloriesBody(calorieForm, crypto.randomUUID(), getLocalDateKey());

    queueOptimisticLogCommit({
      type: "calorie",
      item: {
        id: operationId,
        date: payload.date,
        calories: Number(calorieForm.calories || 0),
        createdAt: new Date().toISOString()
      },
      request: () =>
        postLog(
          apiFetch,
          { url: "/api/dashboard/calories", body: payload },
          "Unable to save calories."
        ),
      outbox: { clientId: payload.id, url: "/api/dashboard/calories", body: payload },
      pendingMessage: "Calories added. Undo?",
      successMessage: "Calories logged.",
      undoMessage: "Calorie entry removed."
    });

    setCalorieForm({ calories: "" });
  };

  /** @param {import("react").FormEvent} event */
  const submitGoals = async (event) => {
    event.preventDefault();
    setDashError("");
    const isSameAccount = captureAccount();
    try {
      const res = await apiFetch("/api/dashboard/goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(goalsBody(goalForm, getPreferredMeasurementSystem()))
      });
      if (!res.ok) {
        const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
        throw new Error(payload?.error || "Unable to save goals.");
      }
      const data = /** @type {Wire<GoalsSavedResponse>} */ (await res.json());
      // The account that sent this has signed out since: its dashboard must not
      // reach whoever is signed in now.
      if (!isSameAccount()) return;
      setDashboard(data.dashboard);
      showDashboardToast("Goals updated.");
    } catch (err) {
      // Everything the request above throws is an Error.
      const message = /** @type {Error} */ (err).message || "Unable to save goals.";
      setDashError(message);
      showDashboardToast(message, "error");
    }
  };

  // The units travel with the draft rather than being read from App state. The
  // app-level heightUnit/weightUnit belong to the home flow's toggles, while
  // Settings renders in whatever the visitor's locale implies -- so reading the
  // app-level ones here would convert a locale-imperial form with a metric unit
  // and store 170 lb as 170 kg. The app-level values remain the default for any
  // caller that does not pass units.
  /**
   * @param {Record<string, any>} draft
   * @param {{ heightUnit?: string, weightUnit?: string }} [units]
   */
  const submitProfile = async (draft, units = { heightUnit, weightUnit }) => {
    const isSameAccount = captureAccount();
    try {
      const res = await apiFetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(personalToProfile(draft, units))
      });
      if (!res.ok) {
        const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
        throw new Error(payload?.error || "Unable to save profile.");
      }
      const data = /** @type {Wire<ProfileSavedResponse>} */ (await res.json());
      // Saved, but for an account that has signed out since: its profile must
      // not land on whoever is signed in now.
      if (!isSameAccount()) return { ok: true };
      // Only the user is updated, deliberately. `personal` is the home flow's
      // form state, not account state: it is read by HomePage and the signup
      // prefill, both meant for a signed-out visitor, and it is blanked on
      // logout. Settings reads user.profile.
      //
      // Writing it here would look like keeping the two in sync, but nothing
      // hydrates `personal` on load -- so it would be correct right after a save
      // and blank on the next page load. Half-synced state is worse than
      // unsynced.
      setUser((/** @type {any} */ prev) => (prev ? { ...prev, profile: data.profile } : prev));
      showDashboardToast("Profile updated.");
      return { ok: true };
    } catch (err) {
      // Everything the request above throws is an Error.
      const message = /** @type {Error} */ (err).message || "Unable to save profile.";
      showDashboardToast(message, "error");
      return { ok: false, error: message };
    }
  };

  /** @param {Parameters<typeof passwordChangeBody>[0]} passwords */
  const changePassword = async ({ currentPassword, newPassword }) => {
    try {
      const res = await apiFetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(passwordChangeBody({ currentPassword, newPassword }))
      });
      if (!res.ok) {
        const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
        throw new Error(payload?.error || "Unable to change password.");
      }
      showDashboardToast("Password changed.");
      return { ok: true };
    } catch (err) {
      // No error toast, deliberately. SettingsAccountPanel renders this same
      // string in a role="alert" region attached to the form the visitor is
      // looking at. The toast is role="status" aria-live="polite", so raising
      // both would announce every failure twice, at two politeness levels. The
      // inline region is the one that survives: it is tied to the field that
      // needs correcting, and it stays put instead of timing out.
      // Everything the request above throws is an Error.
      const message = /** @type {Error} */ (err).message || "Unable to change password.";
      return { ok: false, error: message };
    }
  };

  /** @param {string} password */
  const deleteAccount = async (password) => {
    try {
      const res = await apiFetch("/api/auth/me", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(accountDeleteBody(password))
      });
      if (!res.ok) {
        const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
        throw new Error(payload?.error || "Unable to delete account.");
      }
    } catch (err) {
      // Announced inline by the panel's role="alert" region, not by a toast --
      // see the note in changePassword above.
      // Everything the request above throws is an Error.
      const message = /** @type {Error} */ (err).message || "Unable to delete account.";
      return { ok: false, error: message };
    }
    // Only past the request. Unlike onLogout, this must NOT clear local state
    // when the call fails: a rejected password means the account is still
    // there, and signing the user out anyway would look like it worked.
    //
    // The scoped cache is removed here and NOT in onLogout, which is the
    // distinction worth protecting: logging out is the same account coming
    // back, and the cache is a deliberate fast rehydrate for it. Deleting is
    // that account ceasing to exist. `buildScopedCacheKey` scopes on
    // `user?.userId || user?.email`, and the server's auth responses carry no
    // `userId`, so the key is the EMAIL -- signing up again with the same
    // address on the same browser would otherwise rehydrate the deleted
    // account's dashboard, weather and air-quality snapshots into the new one.
    //
    // The keys are built before setUser(null) for readability only. `user` is
    // a parameter of createAppEventHandlers, so it is a closure constant:
    // setUser sets React state and cannot reassign it, and nothing here does
    // either, so building the keys after the reset would read the same value.
    const scopedCacheKeysToClear = [
      DASHBOARD_CACHE_PREFIX,
      WEATHER_CACHE_PREFIX,
      AIR_QUALITY_CACHE_PREFIX
    ].map((prefix) => buildScopedCacheKey(prefix, user));

    setUser(null);
    clearOptimisticOperations();
    clearDashboardDataState();
    clearDashboardToast();
    resetPersonalFlow();
    scopedCacheKeysToClear.forEach(removeJsonCache);
    removeJsonCache(SESSION_CACHE_KEY);
    // The account is gone, so its unsent entries and any open in-gym session
    // can never be sent.
    clearOutbox(user);
    clearActiveSession(user);
    go("/");
    return { ok: true };
  };

  /** @param {import("react").FormEvent} event */
  const submitMealLog = async (event) => {
    event.preventDefault();
    const operationId = buildOptimisticId("meal");
    const payload = mealLogBody(mealLogForm, crypto.randomUUID());

    // Queued like a workout: shown at once, sent when the undo window closes.
    queueOptimisticLogCommit({
      type: "meal",
      item: {
        id: operationId,
        date: mealLogForm.date || getLocalDateKey(),
        mealType: mealLogForm.mealType || "other",
        name: mealLogForm.name || "",
        calories: mealLogForm.calories ? Number(mealLogForm.calories) : null,
        proteinG: mealLogForm.proteinG ? Number(mealLogForm.proteinG) : null,
        carbsG: mealLogForm.carbsG ? Number(mealLogForm.carbsG) : null,
        fatG: mealLogForm.fatG ? Number(mealLogForm.fatG) : null,
        notes: mealLogForm.notes || "",
        loggedAt: new Date().toISOString()
      },
      request: () =>
        postLog(
          apiFetch,
          { url: "/api/dashboard/meal-logs", body: payload },
          "Unable to save meal log."
        ),
      outbox: { clientId: payload.id, url: "/api/dashboard/meal-logs", body: payload },
      pendingMessage: "Meal added. Undo?",
      successMessage: "Meal logged.",
      undoMessage: "Meal entry removed."
    });

    // The form resets without waiting for the request.
    setMealLogForm({
      date: getLocalDateKey(),
      mealType: "breakfast",
      name: "",
      calories: "",
      proteinG: "",
      carbsG: "",
      fatG: "",
      notes: ""
    });
  };

  /** @param {import("react").FormEvent} event */
  const submitProgressMetric = async (event) => {
    event.preventDefault();
    setDashError("");
    const isSameAccount = captureAccount();
    try {
      const res = await apiFetch("/api/dashboard/progress-metrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(progressMetricBody(progressForm, getPreferredMeasurementSystem()))
      });
      if (!res.ok) {
        const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
        throw new Error(payload?.error || "Unable to save progress metric.");
      }
      const data = /** @type {Wire<ProgressMetricSavedResponse>} */ (await res.json());
      // As in submitGoals: an answer for an account that has signed out since
      // is dropped.
      if (!isSameAccount()) return;
      setDashboard(data.dashboard);
      setProgressForm(blankProgressForm(getLocalDateKey()));
      showDashboardToast("Progress metric saved.");
    } catch (err) {
      // Everything the request above throws is an Error.
      const message = /** @type {Error} */ (err).message || "Unable to save progress metric.";
      setDashError(message);
      showDashboardToast(message, "error");
    }
  };

  /** @param {import("./requestBodies.js").SavedExerciseBody} exercisePayload */
  const saveExerciseToPlan = async (exercisePayload) => {
    setDashError("");
    const isSameAccount = captureAccount();
    try {
      const res = await apiFetch("/api/dashboard/saved-exercises", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(exercisePayload || {})
      });
      if (!res.ok) {
        const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
        throw new Error(payload?.error || "Unable to save exercise.");
      }
      const data = /** @type {Wire<SavedExerciseSavedResponse>} */ (await res.json());
      // As in submitGoals. The caller still hears that the save went through.
      if (!isSameAccount()) return { ok: true, data };
      setDashboard(data.dashboard);
      showDashboardToast("Exercise saved to your plan.");
      return { ok: true, data };
    } catch (err) {
      // Everything the request above throws is an Error.
      const message = /** @type {Error} */ (err).message || "Unable to save exercise.";
      setDashError(message);
      showDashboardToast(message, "error");
      return { ok: false, error: message };
    }
  };

  /** @param {string} entryId */
  const removeSavedExercise = async (entryId) => {
    setDashError("");
    const isSameAccount = captureAccount();
    try {
      const res = await apiFetch(`/api/dashboard/saved-exercises/${entryId}`, {
        method: "DELETE"
      });
      if (!res.ok) {
        const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
        throw new Error(payload?.error || "Unable to remove saved exercise.");
      }
      const data = /** @type {Wire<SavedExerciseRemovedResponse>} */ (await res.json());
      // As in submitGoals. The caller still hears that the removal went through.
      if (!isSameAccount()) return { ok: true, data };
      setDashboard(data.dashboard);
      showDashboardToast("Saved exercise removed.");
      return { ok: true, data };
    } catch (err) {
      // Everything the request above throws is an Error.
      const message = /** @type {Error} */ (err).message || "Unable to remove saved exercise.";
      setDashError(message);
      showDashboardToast(message, "error");
      return { ok: false, error: message };
    }
  };

  // Roadmap C2: deletes a workout imported from Strava, which the server
  // remembers so no sync brings it back. The route refuses a workout logged in
  // the app, and answers the dashboard without the deleted one.
  /** @param {string} workoutId */
  const deleteImportedWorkout = async (workoutId) => {
    setDashError("");
    const isSameAccount = captureAccount();
    try {
      const res = await apiFetch(`/api/dashboard/workouts/${encodeURIComponent(workoutId)}`, {
        method: "DELETE"
      });
      if (!res.ok) {
        const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
        throw new Error(payload?.error || "Unable to delete that workout.");
      }
      const data = /** @type {Wire<WorkoutDeletedResponse>} */ (await res.json());
      // As in submitGoals. The caller still hears that the delete went through.
      if (!isSameAccount()) return { ok: true, data };
      setDashboard(data.dashboard);
      showDashboardToast("Workout deleted.");
      return { ok: true, data };
    } catch (err) {
      // Everything the request above throws is an Error.
      const message = /** @type {Error} */ (err).message || "Unable to delete that workout.";
      setDashError(message);
      showDashboardToast(message, "error");
      return { ok: false, error: message };
    }
  };

  // Roadmap C4: the plan a swap or an undo answers, in place of the plan with
  // its id. The swap's own request is made where the swap is chosen.
  /** @param {any} plan the server's, not typed yet (D1 phase 3 spec, decision 2) */
  const replacePlan = (plan) =>
    setDashboard((/** @type {any} */ prev) =>
      prev
        ? {
            ...prev,
            plans: (prev.plans || []).map((/** @type {any} */ entry) =>
              entry.id === plan.id ? plan : entry
            )
          }
        : prev
    );

  return {
    replacePlan,
    onSubmit,
    openSignupWithPrefilledProfile,
    downloadPlanPdf,
    onAuthChange,
    onSignupProfileChange,
    onAuthModeChange,
    onAuthSubmit,
    onLogout,
    confirmSignOut,
    submitWorkout,
    finishSession,
    startSession,
    resolveSessionConflict,
    discardSession,
    submitCalories,
    submitGoals,
    submitProfile,
    changePassword,
    deleteAccount,
    submitMealLog,
    submitProgressMetric,
    saveExerciseToPlan,
    removeSavedExercise,
    deleteImportedWorkout
  };
};
