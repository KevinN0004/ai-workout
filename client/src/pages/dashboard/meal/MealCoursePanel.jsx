/**
 * The meal view's course picker: one pill per course, each with its meal count.
 * Rendered by MealView.
 */

/**
 * `courseOptions` is MealView's list, "All courses" first and then one entry per
 * section. Picking a pill sets `activeCourseKey`, which decides the sections
 * MealSections shows.
 * @param {{ courseOptions: Array<{ key: string, title: string, count: number }>, activeCourseKey: string, setActiveCourseKey: (key: string) => void }} props
 */
export default function MealCoursePanel({ courseOptions, activeCourseKey, setActiveCourseKey }) {
  return (
    <section className="meal-course-panel">
      <div className="meal-log-header">
        <h3>Course options</h3>
        <p className="muted">Pick a section to focus your meal browsing.</p>
      </div>
      <div className="meal-course-controls" role="tablist" aria-label="Meal course options">
        {courseOptions.map((option) => (
          <button
            key={option.key}
            type="button"
            role="tab"
            className={`meal-course-pill ${activeCourseKey === option.key ? "active" : ""}`}
            aria-selected={activeCourseKey === option.key}
            onClick={() => setActiveCourseKey(option.key)}
          >
            {option.title}
            <span className="meal-course-count">{option.count}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
