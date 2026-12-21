/**
 * The app shell: owns the route, the signed-in user and the form state the
 * pages share, and renders the page for the current path. Rendered by main.jsx.
 */
import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import AuthPage from "./pages/auth/AuthPage";
import DashboardPage from "./pages/dashboard/DashboardPage";
import HomePage from "./pages/home/HomePage";
import WorkoutResultPage from "./pages/workout-result/WorkoutResultPage";
import SessionSignIn from "./pages/workout/components/SessionSignIn";
import {
  AIR_QUALITY_CACHE_PREFIX,
  DASHBOARD_CACHE_PREFIX,
  SESSION_CACHE_KEY,
  WEATHER_CACHE_PREFIX,
  defaultAuthForm,
  defaultPersonalForm,
  defaultSignupProfileForm,
  equipmentOptionsByEnv,
  samplePlan,
  weekDays
} from "./lib/constants";
import { buildScopedCacheKey, readJsonCache, removeJsonCache, writeJsonCache } from "./lib/cache";
import AppNotice from "./app/components/AppNotice";
import SignOutConfirm from "./app/components/SignOutConfirm";
import StartSessionConfirm from "./app/components/StartSessionConfirm";
import { readActiveSession } from "./lib/activeSession";
import { mergeOptimisticDashboard } from "./lib/dashboard";
import { describeAge } from "./lib/describeAge";
import useApiClient from "./app/hooks/useApiClient";
import useConnection from "./hooks/useConnection";
import useDashboardData from "./hooks/useDashboardData";
import useOptimisticLogs from "./hooks/useOptimisticLogs";
import useOutboxReplay from "./app/hooks/useOutboxReplay";
import useStravaSync from "./app/hooks/useStravaSync";
import useWorkerUpdate from "./app/hooks/useWorkerUpdate";
import { fetchWithTimeout } from "./lib/network";
import { readPlan, extractLatestPlanByWeekday } from "./lib/plans";
import { blankGoalsForm, blankProgressForm, createDefaultPlannerForm } from "./lib/requestBodies";
import { newWorkoutForm } from "./lib/exerciseSets";
import { resolveDashViewFromPath } from "./app/routing";
import { createAppEventHandlers } from "./lib/events";
import { startedAtText } from "./lib/workoutSession";
import {
  getLocalDateKey,
  getPreferredMeasurementSystem,
  preferredUnits,
  toCmFromFeetInches,
  toFeetInchesFromCm,
  toKg,
  toLb
} from "./lib/units";
import "./styles/app.css";

/** @typedef {import("./lib/workoutSession.js").WorkoutSession} WorkoutSession */
/**
 * @template T
 * @typedef {import("./lib/network.js").Wire<T>} Wire
 */
/** @typedef {import("../../server/src/routes/authRoutes.js").AuthMeResponse} AuthMeResponse */

// The planner modal is its own chunk, fetched when App first renders it rather
// than shipped in the main one: it and its inlined thumbnails are about 29 kB.
const PlannerSetupModal = lazy(() => import("./app/components/PlannerSetupModal"));
// The in-gym session screen is its own chunk too, fetched on the first visit to
// /workout: most visits never open it.
const WorkoutPage = lazy(() => import("./pages/workout/WorkoutPage"));

// How long the session check waits before asking again while the server cannot
// answer it, in milliseconds: one delay per failed attempt, the last repeated.
const SESSION_RETRY_DELAYS_MS = [2000, 5000, 15000, 30000];

// The offline notice's second sentence: what happens to a workout, meal or
// calorie entry logged while the server cannot be reached (lib/outbox.js).
const KEPT_ENTRIES = "Entries you log are saved on this device and sent when you reconnect.";

/**
 * Routes on window.location.pathname without a router: /auth, /plan, /workout
 * and /dashboard with its subpaths each have a page, and any other path renders
 * HomePage. The planner modal is built here and passed to HomePage and
 * DashboardPage, which both render it.
 */
export default function App() {
  // ---- State ----------------------------------------------------------------
  const [personalMode, setPersonalMode] = useState("basic");
  const [heightUnit, setHeightUnit] = useState(() => preferredUnits().heightUnit);
  const [weightUnit, setWeightUnit] = useState(() => preferredUnits().weightUnit);
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [plannerStep, setPlannerStep] = useState(1);
  const [route, setRoute] = useState(window.location.pathname);
  // The server's user, not typed yet (D1 phase 3 spec, decision 2).
  const [user, setUser] = useState(/** @type {any} */ (null));
  // True while the session check has had no answer from the server it can trust.
  const [sessionUnchecked, setSessionUnchecked] = useState(false);
  // True after a sign-out the server could not complete, until dismissed.
  const [signOutUnfinished, setSignOutUnfinished] = useState(false);
  // How many entries kept on the device a sign-out would lose; above 0 while
  // SignOutConfirm asks.
  const [signOutConfirmCount, setSignOutConfirmCount] = useState(0);
  // A new in-gym session waiting while StartSessionConfirm asks about the open one.
  const [pendingSession, setPendingSession] = useState(/** @type {WorkoutSession | null} */ (null));
  const [authMode, setAuthMode] = useState("login");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authAutoSignIn, setAuthAutoSignIn] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [authForm, setAuthForm] = useState({ ...defaultAuthForm });
  const [signupProfileForm, setSignupProfileForm] = useState({
    ...defaultSignupProfileForm
  });
  const [signupHeightUnit, setSignupHeightUnit] = useState(() => preferredUnits().heightUnit);
  const [signupWeightUnit, setSignupWeightUnit] = useState(() => preferredUnits().weightUnit);
  const [workoutForm, setWorkoutForm] = useState(newWorkoutForm);
  const [calorieForm, setCalorieForm] = useState({
    calories: ""
  });
  const [mealLogForm, setMealLogForm] = useState({
    date: getLocalDateKey(),
    mealType: "breakfast",
    name: "",
    calories: "",
    proteinG: "",
    carbsG: "",
    fatG: "",
    notes: ""
  });
  const [progressForm, setProgressForm] = useState(() => blankProgressForm(getLocalDateKey()));
  const [goalForm, setGoalForm] = useState(blankGoalsForm);
  const [dashView, setDashView] = useState(
    () => resolveDashViewFromPath(window.location.pathname) || "summary"
  );
  const [dashNavOpen, setDashNavOpen] = useState(false);
  const [workoutModalOpen, setWorkoutModalOpen] = useState(false);
  const [personal, setPersonal] = useState({ ...defaultPersonalForm });
  const [form, setForm] = useState(() => createDefaultPlannerForm());
  const [result, setResult] = useState("");
  // The server's parse of `result`, read in its place when it is valid.
  const [resultPayload, setResultPayload] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // ---- Dashboard data and the API client ------------------------------------
  const { apiFetch, ensureCsrfToken } = useApiClient();
  const { ready: updateReady, reload: reloadForUpdate } = useWorkerUpdate();
  const offline = useConnection() === "offline";
  const isDashboardRoute = route === "/dashboard" || route.startsWith("/dashboard/");
  const isWorkoutRoute = route === "/workout" || route === "/workout/";
  const dashboardCacheKey = useMemo(
    () => (user ? buildScopedCacheKey(DASHBOARD_CACHE_PREFIX, user) : ""),
    [user]
  );
  const weatherCacheKey = useMemo(
    () => (user ? buildScopedCacheKey(WEATHER_CACHE_PREFIX, user) : ""),
    [user]
  );
  const airCacheKey = useMemo(
    () => (user ? buildScopedCacheKey(AIR_QUALITY_CACHE_PREFIX, user) : ""),
    [user]
  );
  const {
    dashboard,
    setDashboard,
    dashLoading,
    dashError,
    setDashError,
    dashboardPagination,
    weatherData,
    weatherLoading,
    weatherError,
    weatherErrorKind,
    weatherLastUpdatedAt,
    airQualityData,
    airQualityLoading,
    airQualityError,
    airQualityErrorKind,
    airQualityLastUpdatedAt,
    loadWeatherRecommendation,
    loadAirQuality,
    reloadDashboard,
    clearDashboardDataState
  } = useDashboardData({
    user,
    isDashboardRoute,
    shouldLoadAmbientData: dashView === "summary",
    dashboardCacheKey,
    weatherCacheKey,
    airCacheKey,
    setGoalForm
  });
  const {
    optimisticLogEntries,
    dashboardToast,
    clearDashboardToast,
    showDashboardToast,
    queueOptimisticLogCommit,
    clearOptimisticOperations,
    flushOptimisticOperations,
    captureAccount,
    removeQueuedEntry
  } = useOptimisticLogs({
    setDashboard,
    setDashError,
    user,
    ensureCsrfToken
  });
  useOutboxReplay({
    user,
    apiFetch,
    ensureCsrfToken,
    captureAccount,
    setDashboard,
    setDashError,
    showDashboardToast,
    removeQueuedEntry
  });
  useStravaSync({
    accountKey: dashboardCacheKey,
    isDashboardRoute,
    apiFetch,
    reloadDashboard
  });

  // ---- Derived values and handlers ------------------------------------------
  const gradient = useMemo(
    () => ({
      background:
        "radial-gradient(circle at center, rgba(189, 189, 189, 0.34) 0%, rgba(151, 151, 151, 0.16) 20%, rgba(110, 110, 110, 0.06) 36%, rgba(0, 0, 0, 0.96) 58%, #000 78%)"
    }),
    []
  );
  const go = useCallback((/** @type {string} */ path) => {
    const normalizedPath = path === "/dashboard/" ? "/dashboard" : path;
    window.history.pushState({}, "", normalizedPath);
    setRoute(normalizedPath);
  }, []);

  const mergedDashboard = useMemo(
    () => mergeOptimisticDashboard(dashboard, optimisticLogEntries),
    [dashboard, optimisticLogEntries]
  );

  /** @param {import("react").ChangeEvent<HTMLInputElement | HTMLSelectElement>} e */
  const onPersonalChange = (e) => {
    setPersonal((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const resetPersonalFlow = useCallback(() => {
    const { heightUnit: height, weightUnit: weight } = preferredUnits();
    setPersonalMode("basic");
    setPersonal({ ...defaultPersonalForm });
    setHeightUnit(height);
    setWeightUnit(weight);
  }, []);

  // Seeded here rather than from an effect on `user`, because every path that
  // opens the planner calls this first -- openPlannerFromProfile resets before
  // it opens, and closePlanner resets on the way out. So the form always
  // carries the current profile's goal without an effect that could clobber a
  // half-filled planner when the user object changes.
  const resetPlannerFlow = useCallback(() => {
    setForm(createDefaultPlannerForm(user?.profile?.goal));
    setPlannerStep(1);
  }, [user]);

  const closePlanner = useCallback(() => {
    setPlannerOpen(false);
    resetPlannerFlow();
  }, [resetPlannerFlow]);

  /** @param {import("react").ChangeEvent<HTMLSelectElement>} e */
  const onChange = (e) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  /** @param {string} item */
  const toggleEquipment = (item) => {
    setForm((prev) => {
      const options = equipmentOptionsByEnv[prev.environment] || [];
      const fullAccessLabel = "Full gym access";
      const isCommercialEnv =
        prev.environment === "Commercial" && options.includes(fullAccessLabel);
      const currentSelection = prev.equipment.filter((value) => options.includes(value));

      // Home, or a Commercial list without "Full gym access": a plain toggle.
      if (!isCommercialEnv) {
        const exists = prev.equipment.includes(item);
        return {
          ...prev,
          equipment: exists
            ? prev.equipment.filter((equip) => equip !== item)
            : [...prev.equipment, item]
        };
      }

      // "Full gym access" itself selects every room, or clears them all.
      if (item === fullAccessLabel) {
        const hasFullAccess = currentSelection.includes(fullAccessLabel);
        return {
          ...prev,
          equipment: hasFullAccess ? [] : [...options]
        };
      }

      // Any other room: full access is first expanded into the rooms it stands
      // for, so that one of them can be taken away, and then the room toggles.
      const nextSelection = new Set(currentSelection);
      if (nextSelection.has(fullAccessLabel)) {
        nextSelection.delete(fullAccessLabel);
        options.forEach((option) => {
          if (option !== fullAccessLabel) nextSelection.add(option);
        });
      }

      if (nextSelection.has(item)) {
        nextSelection.delete(item);
      } else {
        nextSelection.add(item);
      }

      // Full access then follows the rooms: on exactly when every room is on.
      const specificCommercialOptions = options.filter((option) => option !== fullAccessLabel);
      const hasAllSpecificOptions = specificCommercialOptions.every((option) =>
        nextSelection.has(option)
      );
      if (hasAllSpecificOptions) {
        nextSelection.add(fullAccessLabel);
      } else {
        nextSelection.delete(fullAccessLabel);
      }

      return {
        ...prev,
        equipment: options.filter((option) => nextSelection.has(option))
      };
    });
  };

  /** @param {string} nextEnv */
  const onEnvironmentChange = (nextEnv) => {
    const nextOptions = equipmentOptionsByEnv[nextEnv] || [];
    setForm((prev) => {
      const filtered = prev.equipment.filter((item) => nextOptions.includes(item));
      return {
        ...prev,
        environment: nextEnv,
        equipment: filtered
      };
    });
  };

  /** @param {string} item */
  const toggleFocus = (item) => {
    setForm((prev) => {
      const exists = prev.focuses.includes(item);
      return {
        ...prev,
        focuses: exists ? prev.focuses.filter((focus) => focus !== item) : [...prev.focuses, item]
      };
    });
  };

  /**
   * One answer of the planner's health check, yes or no; the others stay.
   * @param {string} question
   * @param {boolean} yes
   */
  const setHealthAnswer = (question, yes) => {
    setForm((prev) => ({ ...prev, health: { ...prev.health, [question]: yes } }));
  };

  const openPlannerFromProfile = () => {
    resetPlannerFlow();
    setPlannerOpen(true);
  };

  // ---- Event handlers, built in lib/events.js -------------------------------
  const {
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
    submitCalories,
    submitGoals,
    submitProfile,
    changePassword,
    deleteAccount,
    submitMealLog,
    submitProgressMetric,
    saveExerciseToPlan,
    removeSavedExercise,
    deleteImportedWorkout,
    finishSession,
    startSession,
    resolveSessionConflict,
    discardSession,
    replacePlan
  } = createAppEventHandlers({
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
    setProgressForm,
    pendingSession,
    setPendingSession
  });

  // ---- Modals and the parsed plan -------------------------------------------
  // Its own Suspense boundary, so the page around it never waits for the chunk.
  const plannerModal = (
    <Suspense fallback={null}>
      <PlannerSetupModal
        plannerOpen={plannerOpen}
        plannerStep={plannerStep}
        setPlannerStep={setPlannerStep}
        closePlanner={closePlanner}
        form={form}
        onEnvironmentChange={onEnvironmentChange}
        toggleEquipment={toggleEquipment}
        onChange={onChange}
        toggleFocus={toggleFocus}
        setHealthAnswer={setHealthAnswer}
        loading={loading}
        onSubmit={onSubmit}
      />
    </Suspense>
  );

  const planSections = useMemo(
    () => readPlan({ payload: resultPayload, text: result }),
    [resultPayload, result]
  );

  const latestPlanByWeekday = useMemo(() => extractLatestPlanByWeekday(dashboard), [dashboard]);

  // ---- Routing and session --------------------------------------------------

  // The in-gym session kept on this device for the user: /workout opens it, and
  // the dashboard offers to resume it, unless it is finished and its workout
  // is still waiting to be secured (events.js, finishSession).
  const openSession = user ? readActiveSession(user) : null;
  const hasOpenSession = Boolean(openSession);
  const sessionSaving =
    openSession !== null &&
    optimisticLogEntries.some((entry) => entry.item.clientId === openSession.clientId);

  // `go` navigates with pushState, which fires no event, so the browser's back and
  // forward buttons are the only route changes this has to hear about.
  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // The URL picks the dashboard view on every route change, back and forward
  // included. A path that names no view leaves the last one as it was.
  useEffect(() => {
    const routeDashView = resolveDashViewFromPath(route);
    if (!routeDashView) return;
    setDashView((current) => (current === routeDashView ? current : routeDashView));
  }, [route]);

  // On load: the session cookie is HttpOnly, so asking the server is the only
  // way to learn who is signed in. Only a 401 means signed out. Any other
  // failure, such as a 503 while the session store is down, a network error or
  // a timeout, means the server could not say: the visitor is told so and the
  // check is asked again, rather than shown the signed-out page as the answer.
  // An unmount stops the asking.
  //
  // While there is no answer, the last signed-in user kept on this device is
  // signed in from it, so the app opens offline and while the server wakes
  // (docs/specs/2026-11-06-offline-ready-pwa-design.md). It never replaces
  // someone who signed in meanwhile. A 401 forgets the kept user, and signs
  // them out if they are the one shown; a sign-in made while that answer was on
  // its way stays.
  useEffect(() => {
    let cancelled = false;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let retryTimer = null;
    let attempt = 0;
    // The user signed in from the device, read once, at the first no-answer: the
    // server's user, not typed yet (D1 phase 3 spec, decision 2).
    /** @type {any} */
    let restored;
    const loadSession = async () => {
      let answered = false;
      try {
        const res = await fetchWithTimeout("/api/auth/me", { credentials: "include" });
        if (res.ok) {
          const data = /** @type {Wire<AuthMeResponse>} */ (await res.json());
          setUser(data.user || null);
          answered = true;
        } else if (res.status === 401) {
          // Let go of the unread answer: the server marks every API answer
          // no-store, and the browser holds an unread one of those open.
          await res.body?.cancel();
          answered = true;
          removeJsonCache(SESSION_CACHE_KEY);
          setUser((/** @type {any} */ current) => (current === restored ? null : current));
        }
      } catch {
        // No answer: a network error, a timeout or a body that is not JSON.
      }
      if (cancelled) return;
      setSessionUnchecked(!answered);
      if (answered) return;
      if (!restored) {
        restored = readJsonCache(SESSION_CACHE_KEY)?.user;
        if (restored) setUser((/** @type {any} */ current) => current ?? restored);
      }
      const delay = SESSION_RETRY_DELAYS_MS[Math.min(attempt, SESSION_RETRY_DELAYS_MS.length - 1)];
      attempt += 1;
      retryTimer = setTimeout(loadSession, delay);
    };
    loadSession();
    return () => {
      cancelled = true;
      // clearTimeout ignores null, which the timer is until the first retry is set.
      clearTimeout(/** @type {ReturnType<typeof setTimeout>} */ (retryTimer));
    };
  }, []);

  // Keeps the signed-in user on this device whenever it changes, for the
  // session check above to sign in from when the server cannot answer.
  useEffect(() => {
    if (user) writeJsonCache(SESSION_CACHE_KEY, { user });
  }, [user]);

  // Fetches the CSRF token up front, so the first write need not wait for it.
  // ensureCsrfToken is stable, so this runs once.
  useEffect(() => {
    ensureCsrfToken().catch(() => {
      // CSRF token is lazily retried before unsafe requests.
    });
  }, [ensureCsrfToken]);

  // Each arrival at / starts the home flow over, blank and in the locale's
  // units. resetPersonalFlow is stable, so the route is the only trigger.
  useEffect(() => {
    if (route !== "/") return;
    resetPersonalFlow();
  }, [route, resetPersonalFlow]);

  // A signed-in visitor has nothing to do on the landing or sign-in page, so
  // either one sends them to the dashboard, including once the session check
  // above resolves.
  useEffect(() => {
    if (!user) return;
    if (route === "/" || route === "/auth" || route === "/auth/") {
      go("/dashboard");
    }
  }, [go, route, user]);

  // /workout with no session open, a finished one reopened from history among
  // them, has nothing to show, so it goes to the Logs.
  useEffect(() => {
    if (isWorkoutRoute && user && !hasOpenSession) go("/dashboard/workouts");
  }, [go, isWorkoutRoute, user, hasOpenSession]);

  // ---- The page for the route -----------------------------------------------
  // Every page renders with the session notice after it: while the session
  // check is still waiting for an answer, or after a sign-out the server could
  // not complete, until it is dismissed or someone signs in. Otherwise, on the
  // dashboard, an in-gym session left open is offered to resume; and then a new
  // version of the app that is waiting is offered there, and loads only when
  // the visitor presses Reload. The session notices come first, because they
  // say what is on screen may be stale. A signed-in visitor the server cannot
  // reach, whether the user came from the device or a later request went
  // unanswered, is told the page shows what was saved here, and how old it is.
  const describeKeptData = () => {
    const age = describeAge(readJsonCache(dashboardCacheKey)?.updatedAt, Date.now());
    return age
      ? `Offline — showing your data from ${age}. ${KEPT_ENTRIES}`
      : `Offline — showing the data saved on this device. ${KEPT_ENTRIES}`;
  };
  const sessionNotice =
    user && (offline || sessionUnchecked) ? (
      <AppNotice message={describeKeptData()} />
    ) : sessionUnchecked ? (
      <AppNotice message="Can't reach the server to check your sign-in. Trying again..." />
    ) : signOutUnfinished && !user ? (
      <AppNotice
        message="Signed out on this device, but the server could not end your session. It stays valid until it expires."
        onDismiss={() => setSignOutUnfinished(false)}
      />
    ) : isDashboardRoute && openSession && !sessionSaving ? (
      <AppNotice
        message={`Workout in progress, started ${startedAtText(openSession)}.`}
        actionLabel="Resume"
        onAction={() => go("/workout")}
      />
    ) : updateReady ? (
      <AppNotice
        message="A new version is ready."
        actionLabel="Reload"
        onAction={reloadForUpdate}
      />
    ) : null;
  /** @param {import("react").ReactNode} page */
  const withNotice = (page) => (
    <>
      {page}
      {sessionNotice}
      <SignOutConfirm
        count={signOutConfirmCount}
        onCancel={() => setSignOutConfirmCount(0)}
        onConfirm={confirmSignOut}
      />
      <StartSessionConfirm
        openSession={openSession}
        waiting={Boolean(pendingSession)}
        onResume={() => resolveSessionConflict("resume")}
        onReplace={() => resolveSessionConflict("replace")}
        onCancel={() => setPendingSession(null)}
      />
    </>
  );

  if (isWorkoutRoute) {
    if (!user) return withNotice(<SessionSignIn onSignIn={() => go("/auth")} />);
    return withNotice(
      openSession ? (
        <Suspense fallback={null}>
          <WorkoutPage
            key={openSession.clientId}
            user={user}
            initialSession={openSession}
            system={getPreferredMeasurementSystem()}
            onFinish={finishSession}
            onDiscard={discardSession}
            onLeave={() => go("/dashboard/workouts")}
            apiFetch={apiFetch}
            onPlanChanged={replacePlan}
          />
        </Suspense>
      ) : null
    );
  }

  if (route === "/auth" || route === "/auth/") {
    return withNotice(
      <AuthPage
        gradient={gradient}
        authMode={authMode}
        onAuthModeChange={onAuthModeChange}
        go={go}
        onAuthSubmit={onAuthSubmit}
        authForm={authForm}
        onAuthChange={onAuthChange}
        signupProfileForm={signupProfileForm}
        onSignupProfileChange={onSignupProfileChange}
        signupHeightUnit={signupHeightUnit}
        setSignupHeightUnit={setSignupHeightUnit}
        signupWeightUnit={signupWeightUnit}
        setSignupWeightUnit={setSignupWeightUnit}
        toCmFromFeetInches={toCmFromFeetInches}
        toFeetInchesFromCm={toFeetInchesFromCm}
        toKg={toKg}
        toLb={toLb}
        showPassword={showPassword}
        setShowPassword={setShowPassword}
        authAutoSignIn={authAutoSignIn}
        setAuthAutoSignIn={setAuthAutoSignIn}
        authLoading={authLoading}
        authError={authError}
      />
    );
  }

  if (route === "/plan" || route === "/plan/") {
    return withNotice(
      <WorkoutResultPage
        gradient={gradient}
        user={user}
        go={go}
        planSections={planSections}
        hasResult={Boolean(result)}
        onDownloadPlanPdf={downloadPlanPdf}
        onSignupWithPrefilledProfile={openSignupWithPrefilledProfile}
      />
    );
  }

  if (isDashboardRoute) {
    return withNotice(
      <DashboardPage
        user={user}
        go={go}
        onLogout={onLogout}
        dashboard={mergedDashboard}
        goalForm={goalForm}
        setGoalForm={setGoalForm}
        dashView={dashView}
        setDashView={setDashView}
        dashNavOpen={dashNavOpen}
        setDashNavOpen={setDashNavOpen}
        dashLoading={dashLoading}
        dashError={dashError}
        dashboardPagination={dashboardPagination}
        workoutModalOpen={workoutModalOpen}
        setWorkoutModalOpen={setWorkoutModalOpen}
        workoutForm={workoutForm}
        setWorkoutForm={setWorkoutForm}
        submitWorkout={submitWorkout}
        form={form}
        openPlannerFromProfile={openPlannerFromProfile}
        calorieForm={calorieForm}
        setCalorieForm={setCalorieForm}
        submitCalories={submitCalories}
        mealLogForm={mealLogForm}
        setMealLogForm={setMealLogForm}
        submitMealLog={submitMealLog}
        progressForm={progressForm}
        setProgressForm={setProgressForm}
        submitProgressMetric={submitProgressMetric}
        submitGoals={submitGoals}
        onSaveProfile={submitProfile}
        onChangePassword={changePassword}
        onDeleteAccount={deleteAccount}
        weekDays={weekDays}
        latestPlanByWeekday={latestPlanByWeekday}
        weatherData={weatherData}
        weatherLoading={weatherLoading}
        weatherError={weatherError}
        weatherErrorKind={weatherErrorKind}
        weatherLastUpdatedAt={weatherLastUpdatedAt}
        refreshWeatherRecommendation={loadWeatherRecommendation}
        airQualityData={airQualityData}
        airQualityLoading={airQualityLoading}
        airQualityError={airQualityError}
        airQualityErrorKind={airQualityErrorKind}
        airQualityLastUpdatedAt={airQualityLastUpdatedAt}
        refreshAirQuality={loadAirQuality}
        onSaveExerciseToPlan={saveExerciseToPlan}
        onRemoveSavedExercise={removeSavedExercise}
        onDeleteImportedWorkout={deleteImportedWorkout}
        reloadDashboard={reloadDashboard}
        plannerModal={plannerModal}
        dashboardToast={dashboardToast}
        clearDashboardToast={clearDashboardToast}
        apiFetch={apiFetch}
        onStartSession={startSession}
        onPlanChanged={replacePlan}
      />
    );
  }

  return withNotice(
    <HomePage
      gradient={gradient}
      user={user}
      onLogout={onLogout}
      go={go}
      form={form}
      personalMode={personalMode}
      setPersonalMode={setPersonalMode}
      personal={personal}
      onPersonalChange={onPersonalChange}
      onResetPersonalFlow={resetPersonalFlow}
      heightUnit={heightUnit}
      setHeightUnit={setHeightUnit}
      toCmFromFeetInches={toCmFromFeetInches}
      toFeetInchesFromCm={toFeetInchesFromCm}
      setPersonal={setPersonal}
      weightUnit={weightUnit}
      setWeightUnit={setWeightUnit}
      toKg={toKg}
      toLb={toLb}
      openPlannerFromProfile={openPlannerFromProfile}
      error={error}
      samplePlan={samplePlan}
      plannerModal={plannerModal}
    />
  );
}
