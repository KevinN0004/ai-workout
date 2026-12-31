/**
 * The dashboard's "Today at a glance" panel: four status cards and three
 * shortcuts. DashboardPage renders it above the active view, on every view.
 */

/** @typedef {ReturnType<typeof import("../../../hooks/useDashboardData.js").default>} DashboardData */

/**
 * What DashboardPage passes the at-a-glance cards: the next workout, the
 * calorie figures, the weather and air-quality readings with their states and
 * refreshers, the time formatter, and three shortcuts.
 * @typedef {object} DashboardAtAGlanceProps
 * @property {(import("../../../lib/dashboard.js").Dashboard["workouts"][number] & { context: string, parsedDate?: Date }) | null} nextWorkout
 * @property {number | null} caloriesGap
 * @property {number | null} avgCalories
 * @property {number} calorieGoal
 * @property {DashboardData["weatherLoading"]} weatherLoading
 * @property {NonNullable<DashboardData["weatherData"]>["recommendation"] | null} weatherRecommendation
 * @property {DashboardData["weatherError"]} weatherError
 * @property {DashboardData["weatherErrorKind"]} weatherErrorKind
 * @property {DashboardData["weatherLastUpdatedAt"]} weatherLastUpdatedAt
 * @property {DashboardData["loadWeatherRecommendation"]} [refreshWeatherRecommendation]
 * @property {DashboardData["airQualityLoading"]} airQualityLoading
 * @property {NonNullable<DashboardData["airQualityData"]>["summary"] | null} airSummary
 * @property {DashboardData["airQualityError"]} airQualityError
 * @property {DashboardData["airQualityErrorKind"]} airQualityErrorKind
 * @property {DashboardData["airQualityLastUpdatedAt"]} airQualityLastUpdatedAt
 * @property {DashboardData["loadAirQuality"]} [refreshAirQuality]
 * @property {(timestamp: number | null) => string} formatRelativeUpdatedAt
 * @property {() => void} onAddWorkout
 * @property {() => void} onOpenMeal
 * @property {() => void} onOpenTips
 */

/**
 * Shows the next or latest workout, the calorie gap, and the weather and air
 * quality, the last two each with a line saying when they were updated.
 * DashboardPage derives every value: `nextWorkout` is a logged workout whose
 * `context` is "Today", "Upcoming" or "Latest", and only an upcoming one's
 * minutes read as planned. `caloriesGap` is the goal minus `avgCalories`
 * (positive means under target), and `formatRelativeUpdatedAt` words the update
 * times. The weather and air cards offer Retry while their last load has an
 * error; a reading already on screen stays in place of the error text. With no
 * reading, their headline says why: "Couldn't load" when the request failed,
 * "Unavailable" when the browser gave no position (`*ErrorKind` is
 * "location"), so nothing was requested, and "Not checked yet" before the
 * summary view's first load.
 * @param {DashboardAtAGlanceProps} props
 */
export default function DashboardAtAGlance({
  nextWorkout,
  caloriesGap,
  avgCalories,
  calorieGoal,
  weatherLoading,
  weatherRecommendation,
  weatherError,
  weatherErrorKind,
  weatherLastUpdatedAt,
  refreshWeatherRecommendation,
  airQualityLoading,
  airSummary,
  airQualityError,
  airQualityErrorKind,
  airQualityLastUpdatedAt,
  refreshAirQuality,
  formatRelativeUpdatedAt,
  onAddWorkout,
  onOpenMeal,
  onOpenTips
}) {
  return (
    <section className="panel dashboard-at-a-glance">
      <div className="dashboard-at-a-glance-head">
        <h2>Today at a glance</h2>
        <p className="muted">Quick status and shortcuts for your day.</p>
      </div>
      <div className="dashboard-at-a-glance-grid">
        {/* ---- Next workout ---- */}
        <article className="dashboard-glance-card card-shell">
          <div className="card-section-head">
            <h3>
              {nextWorkout
                ? `${nextWorkout.context === "Today" ? "Today's" : nextWorkout.context} workout`
                : "Workout status"}
            </h3>
          </div>
          <div className="card-section-body">
            {nextWorkout ? (
              <>
                <p className="dashboard-glance-value">
                  {nextWorkout.date || "Date pending"} - {nextWorkout.focus || "General"}
                </p>
                <p className="muted">
                  {nextWorkout.duration || "--"} min{" "}
                  {nextWorkout.context === "Upcoming" ? "planned" : "logged"}
                </p>
              </>
            ) : (
              <p className="muted">No workout logged yet. Add one to get started.</p>
            )}
          </div>
        </article>
        {/* ---- Calorie gap ---- */}
        <article className="dashboard-glance-card card-shell">
          <div className="card-section-head">
            <h3>Calories gap</h3>
          </div>
          <div className="card-section-body">
            <p className="dashboard-glance-value">
              {caloriesGap === null
                ? "No calories logged"
                : caloriesGap === 0
                  ? "On target"
                  : caloriesGap > 0
                    ? `${caloriesGap} under target`
                    : `${Math.abs(caloriesGap)} over target`}
            </p>
            <p className="muted">
              {avgCalories === null
                ? `Goal ${calorieGoal} kcal`
                : `Avg ${Math.round(avgCalories)} / goal ${calorieGoal} kcal`}
            </p>
          </div>
        </article>
        {/* ---- Weather ---- */}
        <article className="dashboard-glance-card card-shell">
          <div className="card-section-head">
            <h3>Weather</h3>
          </div>
          <div className="card-section-body">
            <p className="dashboard-glance-value">
              {weatherLoading
                ? weatherRecommendation
                  ? "Refreshing..."
                  : "Checking..."
                : weatherRecommendation?.workoutType === "outdoor"
                  ? "Outdoor friendly"
                  : weatherRecommendation?.workoutType === "indoor"
                    ? "Indoor suggested"
                    : weatherError
                      ? weatherErrorKind === "location"
                        ? "Unavailable"
                        : "Couldn't load"
                      : "Not checked yet"}
            </p>
            <p className="muted">
              {weatherRecommendation?.summary || weatherError || "No weather update yet."}
            </p>
            {weatherError && typeof refreshWeatherRecommendation === "function" ? (
              <button
                type="button"
                className="ghost dashboard-glance-retry"
                onClick={refreshWeatherRecommendation}
                disabled={weatherLoading}
                aria-label={weatherLoading ? "Retrying weather" : "Retry weather"}
              >
                {weatherLoading ? "Retrying..." : "Retry"}
              </button>
            ) : null}
            <p className="muted dashboard-glance-updated">
              {formatRelativeUpdatedAt(weatherLastUpdatedAt)}
            </p>
          </div>
        </article>
        {/* ---- Air quality ---- */}
        <article className="dashboard-glance-card card-shell">
          <div className="card-section-head">
            <h3>Air quality</h3>
          </div>
          <div className="card-section-body">
            <p className="dashboard-glance-value">
              {airQualityLoading
                ? airSummary
                  ? "Refreshing..."
                  : "Checking..."
                : airSummary?.level ||
                  (airQualityError
                    ? airQualityErrorKind === "location"
                      ? "Unavailable"
                      : "Couldn't load"
                    : "Not checked yet")}
            </p>
            <p className="muted">
              {airSummary?.guidance || airQualityError || "No air quality guidance available."}
            </p>
            {airQualityError && typeof refreshAirQuality === "function" ? (
              <button
                type="button"
                className="ghost dashboard-glance-retry"
                onClick={refreshAirQuality}
                disabled={airQualityLoading}
                aria-label={airQualityLoading ? "Retrying air quality" : "Retry air quality"}
              >
                {airQualityLoading ? "Retrying..." : "Retry"}
              </button>
            ) : null}
            <p className="muted dashboard-glance-updated">
              {formatRelativeUpdatedAt(airQualityLastUpdatedAt)}
            </p>
          </div>
        </article>
      </div>
      {/* ---- Shortcuts ---- */}
      <div className="dashboard-glance-actions">
        <button type="button" className="ghost" onClick={onAddWorkout}>
          Add workout
        </button>
        <button type="button" className="ghost" onClick={onOpenMeal}>
          Log meal
        </button>
        <button type="button" className="ghost" onClick={onOpenTips}>
          Open guides
        </button>
      </div>
    </section>
  );
}
