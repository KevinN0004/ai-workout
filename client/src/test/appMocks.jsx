// Stand-ins for the pages App renders, for the App tests. Each holder keeps the
// props its page was last rendered with, and is read only after that page has
// rendered; a test that empties one sets it back to null.

/** @typedef {import("../pages/home/HomePage.jsx").HomePageProps} HomePageProps */
/** @typedef {import("../pages/dashboard/DashboardPage.jsx").DashboardPageProps} DashboardPageProps */
/** @typedef {import("../app/components/PlannerSetupModal.jsx").PlannerSetupModalProps} PlannerSetupModalProps */
/** @typedef {import("../pages/auth/AuthPage.jsx").AuthPageProps} AuthPageProps */
/** @typedef {import("../pages/workout-result/WorkoutResultPage.jsx").WorkoutResultPageProps} WorkoutResultPageProps */
/** @typedef {import("../pages/workout/WorkoutPage.jsx").WorkoutPageProps} WorkoutPageProps */

export const home = /** @type {{ props: HomePageProps }} */ (
  /** @type {unknown} */ ({ props: null })
);
export const dash = /** @type {{ props: DashboardPageProps }} */ (
  /** @type {unknown} */ ({ props: null })
);
export const planner = /** @type {{ props: PlannerSetupModalProps }} */ (
  /** @type {unknown} */ ({ props: null })
);
export const auth = /** @type {{ props: AuthPageProps }} */ (
  /** @type {unknown} */ ({ props: null })
);
export const resultPage = /** @type {{ props: WorkoutResultPageProps }} */ (
  /** @type {unknown} */ ({ props: null })
);
export const workoutPage = /** @type {{ props: WorkoutPageProps }} */ (
  /** @type {unknown} */ ({ props: null })
);
export const workerUpdate = /** @type {{ ready: boolean, reload: (() => void) | null }} */ ({
  ready: false,
  reload: null
});

/** The planner setup modal's module, stood in. */
export const plannerModule = {
  default: (/** @type {PlannerSetupModalProps} */ props) => {
    planner.props = props;
    return <div data-testid="planner" />;
  }
};

/** The home page's module, which renders the planner it is handed. */
export const homeModule = {
  default: (/** @type {HomePageProps} */ props) => {
    home.props = props;
    return <div data-testid="home-page">{props.plannerModal}</div>;
  }
};

/** The sign-in page's module, stood in. */
export const authModule = {
  default: (/** @type {AuthPageProps} */ props) => {
    auth.props = props;
    return <div data-testid="auth-page">Auth page</div>;
  }
};

/** The dashboard page's module, stood in. */
export const dashboardModule = {
  default: (/** @type {DashboardPageProps} */ props) => {
    dash.props = props;
    return <div data-testid="dashboard-page">Dashboard page</div>;
  }
};

/** The generated plan page's module, stood in. */
export const resultModule = {
  default: (/** @type {WorkoutResultPageProps} */ props) => {
    resultPage.props = props;
    return <div data-testid="workout-result-page">Workout result page</div>;
  }
};

/** The in-gym session page's module, stood in. */
export const workoutModule = {
  default: (/** @type {WorkoutPageProps} */ props) => {
    workoutPage.props = props;
    return <div data-testid="workout-page">Workout page</div>;
  }
};

/** The update hook's module, which reports what a test sets on workerUpdate. */
export const workerUpdateModule = {
  default: () => ({ ready: workerUpdate.ready, reload: workerUpdate.reload })
};
