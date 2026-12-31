/**
 * The dashboard's Goal view: calories and progress metrics, each with its form
 * and log, and the goals form. Rendered by DashboardPage, which loads it lazily.
 */
import { useMemo } from "react";
import { fromBodyWeightLb, getPreferredMeasurementSystem, weightUnit } from "../../../lib/units";
import OfflineHint from "../../../components/OfflineHint";
import { FIRST_LOG_DATE, LAST_LOG_DATE } from "../lib/dateBounds";
import useConnection from "../../../hooks/useConnection";
import "./CaloriesView.css";

// The weight inputs' bounds and the target's suggestion, in each unit. The pound
// bounds are the server's (goalsBodySchema, progressMetricBodySchema); the kg
// ones are those rounded inward to a whole kg, so a typed kg weight converts
// inside them, and one kg past either end does not.
const WEIGHT_INPUTS = {
  lb: { target: ["80", "400"], logged: ["50", "700"], suggestion: "160" },
  kg: { target: ["37", "181"], logged: ["23", "317"], suggestion: "73" }
};

/** @typedef {import("../DashboardPage.jsx").DashboardPageProps} DashboardPageProps */
/** @typedef {import("../DashboardPage.jsx").DashboardMetrics} DashboardMetrics */
/** @typedef {import("../DashboardPage.jsx").DashboardProgression} DashboardProgression */

/**
 * The calorie, goals and progress-metric forms are controlled by App's state
 * and saved by the matching handlers in events.js; the header's Save goals
 * button submits the goals form by its id. The averages, chart series, day keys
 * and pace text come from useDashboardMetrics. Offline, Save goals and Save
 * metric are disabled: neither can be kept for later, as a calorie entry is.
 * Body weight shows and is typed in the region's unit; it is stored in pounds,
 * and the goals and progress forms hold the region's unit until events.js sends them.
 * @param {Pick<DashboardPageProps, "goalForm" | "setGoalForm" | "submitCalories" | "calorieForm" | "setCalorieForm" | "submitGoals" | "progressForm" | "setProgressForm" | "submitProgressMetric"> & Pick<DashboardMetrics, "avgCalories" | "calorieGoal" | "calorieDelta" | "buildLinePath" | "calorieSeries" | "workoutSeries" | "last7Keys" | "calories" | "goalPaceText" | "progressMetrics">} props
 */
export default function CaloriesView({
  goalForm,
  setGoalForm,
  avgCalories,
  calorieGoal,
  calorieDelta,
  buildLinePath,
  calorieSeries,
  workoutSeries,
  last7Keys,
  submitCalories,
  calorieForm,
  setCalorieForm,
  calories,
  goalPaceText,
  submitGoals,
  progressMetrics,
  progressForm,
  setProgressForm,
  submitProgressMetric
}) {
  // Each list is narrowed once, and both the rows and the empty state beneath
  // them read the result, so the two cannot disagree. Guarded separately they
  // could: `Array.isArray` rejects a string where `?.length` accepts one, so a
  // string would render no rows and no explanation either.
  // useDashboardMetrics already hands over arrays.
  const calorieEntries = Array.isArray(calories) ? calories : [];
  const metricEntries = Array.isArray(progressMetrics) ? progressMetrics : [];
  const offline = useConnection() === "offline";
  const system = useMemo(() => getPreferredMeasurementSystem(), []);
  const unit = weightUnit(system);
  const weightInputs = WEIGHT_INPUTS[unit];

  return (
    <section className="panel goal-view">
      <header className="panel-header">
        <div>
          <h2>Overall goal</h2>
          <p className="muted">
            Target weight: {goalForm.targetWeight ? `${goalForm.targetWeight} ${unit}` : "not set"}
          </p>
        </div>
        <button className="cta" type="submit" form="goals-form" disabled={offline}>
          Save goals
        </button>
        <OfflineHint />
      </header>
      <div className="goal-layout">
        <div className="goal-main">
          {/* ---- Calories: stats, chart, form and log ---- */}
          <section className="panel goal-card">
            <h3>Calories</h3>
            <div className="goal-stat-row">
              <div>
                <p className="muted">Avg (7 days)</p>
                <h3>{avgCalories === null ? "--" : Math.round(avgCalories)}</h3>
              </div>
              <div>
                <p className="muted">Target</p>
                <h3>{calorieGoal}</h3>
              </div>
              <div>
                <p className="muted">Delta</p>
                <h3>
                  {calorieDelta === null
                    ? "--"
                    : calorieDelta <= 0
                      ? "On track"
                      : `+${calorieDelta}`}
                </h3>
              </div>
            </div>
            <div className="chart-card">
              <div className="chart-header">
                <h4>Calories per day (7 days)</h4>
                <span className="muted">Line graph</span>
              </div>
              <svg
                className="chart"
                viewBox="0 0 260 110"
                role="img"
                aria-label="Calories line chart"
              >
                <path className="chart-line" d={buildLinePath(calorieSeries)} />
              </svg>
              <div className="chart-labels">
                <span>{last7Keys[0]}</span>
                <span>{last7Keys[last7Keys.length - 1]}</span>
              </div>
            </div>
            <form className="form goal-form" onSubmit={submitCalories}>
              <label>
                Calories
                <input
                  type="number"
                  min="800"
                  max="10000"
                  value={calorieForm.calories}
                  onChange={(e) =>
                    setCalorieForm((prev) => ({
                      ...prev,
                      calories: e.target.value
                    }))
                  }
                  required
                />
              </label>
              <button className="ghost goal-action-button" type="submit">
                Log calories
              </button>
            </form>

            <div className="goal-list">
              {calorieEntries.map((item) => (
                <div key={item.id} className="goal-list-row">
                  <div>
                    <strong>{item.date}</strong>
                    <span className="muted"> - {item.calories} kcal</span>
                  </div>
                </div>
              ))}
              {!calorieEntries.length && <p className="muted">No calories logged yet.</p>}
            </div>
          </section>
        </div>
        <aside className="goal-side">
          {/* ---- Goals: pace, workouts chart and form ---- */}
          <section className="panel goal-card">
            <h3>Goals</h3>
            <p className="muted">{goalPaceText}</p>
            <div className="chart-card">
              <div className="chart-header">
                <h4>Workouts per day (7 days)</h4>
                <span className="muted">Line graph</span>
              </div>
              <svg
                className="chart"
                viewBox="0 0 260 110"
                role="img"
                aria-label="Workouts line chart"
              >
                <path className="chart-line chart-line-alt" d={buildLinePath(workoutSeries)} />
              </svg>
              <div className="chart-labels">
                <span>{last7Keys[0]}</span>
                <span>{last7Keys[last7Keys.length - 1]}</span>
              </div>
            </div>
            <form id="goals-form" className="form goal-form" onSubmit={submitGoals}>
              <label>
                Target weight ({unit})
                <input
                  type="number"
                  min={weightInputs.target[0]}
                  max={weightInputs.target[1]}
                  placeholder={weightInputs.suggestion}
                  value={goalForm.targetWeight}
                  onChange={(e) =>
                    setGoalForm((prev) => ({
                      ...prev,
                      targetWeight: e.target.value
                    }))
                  }
                />
              </label>
              <label>
                Target calories
                <input
                  type="number"
                  min="1200"
                  max="4500"
                  value={goalForm.targetCalories}
                  onChange={(e) =>
                    setGoalForm((prev) => ({
                      ...prev,
                      targetCalories: e.target.value
                    }))
                  }
                />
              </label>
              <label>
                Weekly workouts
                <select
                  value={goalForm.weeklyWorkouts}
                  onChange={(e) =>
                    setGoalForm((prev) => ({
                      ...prev,
                      weeklyWorkouts: e.target.value
                    }))
                  }
                >
                  <option value="1">1</option>
                  <option value="2">2</option>
                  <option value="3">3</option>
                  <option value="4">4</option>
                  <option value="5">5</option>
                  <option value="6">6</option>
                  <option value="7">7</option>
                </select>
              </label>
            </form>
          </section>

          {/* ---- Progress metrics: form and latest entries ---- */}
          <section className="panel goal-card">
            <h3>Progress metrics</h3>
            <p className="muted">Log body metrics over time and keep historical records.</p>
            <form className="form goal-form progress-form" onSubmit={submitProgressMetric}>
              <label>
                Date
                <input
                  type="date"
                  min={FIRST_LOG_DATE}
                  max={LAST_LOG_DATE}
                  value={progressForm.date}
                  onChange={(e) =>
                    setProgressForm((prev) => ({
                      ...prev,
                      date: e.target.value
                    }))
                  }
                  required
                />
              </label>
              <label>
                Weight {unit}
                <input
                  type="number"
                  min={weightInputs.logged[0]}
                  max={weightInputs.logged[1]}
                  value={progressForm.weightLb}
                  onChange={(e) =>
                    setProgressForm((prev) => ({
                      ...prev,
                      weightLb: e.target.value
                    }))
                  }
                />
              </label>
              <label>
                Body fat (%)
                <input
                  type="number"
                  min="2"
                  max="70"
                  step="0.1"
                  value={progressForm.bodyFatPct}
                  onChange={(e) =>
                    setProgressForm((prev) => ({
                      ...prev,
                      bodyFatPct: e.target.value
                    }))
                  }
                />
              </label>
              <label>
                Waist (cm)
                <input
                  type="number"
                  min="30"
                  max="250"
                  step="0.1"
                  value={progressForm.waistCm}
                  onChange={(e) =>
                    setProgressForm((prev) => ({
                      ...prev,
                      waistCm: e.target.value
                    }))
                  }
                />
              </label>
              <label>
                Resting HR
                <input
                  type="number"
                  min="30"
                  max="220"
                  value={progressForm.restingHr}
                  onChange={(e) =>
                    setProgressForm((prev) => ({
                      ...prev,
                      restingHr: e.target.value
                    }))
                  }
                />
              </label>
              <label>
                Notes
                <input
                  value={progressForm.notes}
                  onChange={(e) =>
                    setProgressForm((prev) => ({
                      ...prev,
                      notes: e.target.value
                    }))
                  }
                  placeholder="Weekly check-in"
                />
              </label>
              <button className="ghost goal-action-button" type="submit" disabled={offline}>
                Save metric
              </button>
              <OfflineHint />
            </form>

            <div className="goal-list">
              {metricEntries.slice(0, 6).map((item) => (
                <div key={item.id} className="goal-list-row">
                  <div>
                    <strong>{item.date}</strong>
                    <span className="muted">
                      {" "}
                      - W {fromBodyWeightLb(item.weightLb, system) ?? "--"} {unit} | BF{" "}
                      {item.bodyFatPct ?? "--"}% | Waist {item.waistCm ?? "--"} cm | RHR{" "}
                      {item.restingHr ?? "--"}
                    </span>
                  </div>
                </div>
              ))}
              {!metricEntries.length && <p className="muted">No progress metrics logged yet.</p>}
            </div>
          </section>
        </aside>
      </div>
    </section>
  );
}
