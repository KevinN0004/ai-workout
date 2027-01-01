/**
 * The home page's profile form, in Basic and Advanced modes, with the account
 * controls. Rendered by HomePage while its stage is "personal".
 */

/** @typedef {ReturnType<typeof import("../hooks/useHomeStageFlow.js").default>} HomeStageFlow */
/** @typedef {import("../HomePage.jsx").HomePageProps} HomePageProps */

/**
 * What HomePage passes the personal stage: App's personal form and its setters,
 * units and converters, the stage flow's panel ref, switch and flags, and the
 * training-day toggle, submit and completeness HomePage derives.
 * @typedef {Pick<HomePageProps, "personalMode" | "setPersonalMode" | "user" | "onLogout" | "go" | "personal" | "onPersonalChange" | "heightUnit" | "setHeightUnit" | "toFeetInchesFromCm" | "toCmFromFeetInches" | "setPersonal" | "weightUnit" | "setWeightUnit" | "toLb" | "toKg"> & Pick<HomeStageFlow, "personalPanelRef" | "goToStage" | "isIntroTransitioning" | "isStageTransitioning"> & { onPersonalSubmit: (event: import("react").FormEvent) => void, trainingDayOptions: string[], toggleTrainingDay: (day: string) => void, isPersonalComplete: boolean }} HomePersonalStageProps
 */

/**
 * The fields edit App's `personal`. Continue submits to HomePage's
 * onPersonalSubmit, which moves on to the physique stage once useBodyModel
 * reports the five required fields complete; Back returns to the intro, and
 * going there resets the form. The Advanced fields stay mounted in Basic mode,
 * hidden by forms-and-motion.css, which animates their reveal, and the scored
 * ones (all but Goal timeline and Additional Info) still feed the silhouette.
 * `personalPanelRef` is the panel useHomeStageFlow's morph measures for this
 * stage.
 * @param {HomePersonalStageProps} props
 */
export default function HomePersonalStage({
  personalPanelRef,
  personalMode,
  setPersonalMode,
  user,
  onLogout,
  go,
  onPersonalSubmit,
  personal,
  onPersonalChange,
  heightUnit,
  setHeightUnit,
  toFeetInchesFromCm,
  toCmFromFeetInches,
  setPersonal,
  weightUnit,
  setWeightUnit,
  toLb,
  toKg,
  trainingDayOptions,
  toggleTrainingDay,
  isPersonalComplete,
  goToStage,
  isIntroTransitioning,
  isStageTransitioning
}) {
  return (
    <section
      className={`panel personal-panel stage-panel ${personalMode === "advanced" ? "personal-panel-advanced" : "personal-panel-basic"}`}
      ref={personalPanelRef}
    >
      {/* ---- Heading, mode switch and account ---- */}
      <header className="stage-header">
        <div className="stage-header-main">
          <h2>Personal Info</h2>
        </div>
        <div className={`segmented ${personalMode === "advanced" ? "pos-1" : "pos-0"}`}>
          <button
            type="button"
            className={personalMode === "basic" ? "active" : ""}
            aria-pressed={personalMode === "basic"}
            onClick={() => setPersonalMode("basic")}
          >
            Basic
          </button>
          <button
            type="button"
            className={personalMode === "advanced" ? "active" : ""}
            aria-pressed={personalMode === "advanced"}
            onClick={() => setPersonalMode("advanced")}
          >
            Advanced
          </button>
        </div>
        <div className="form-auth-actions">
          {user ? (
            <>
              <span className="muted">Signed in as {user.email}</span>
              <button type="button" className="ghost" onClick={onLogout}>
                Log out
              </button>
            </>
          ) : (
            <button type="button" className="ghost" onClick={() => go("/auth")}>
              Login / Sign up
            </button>
          )}
        </div>
      </header>

      <form
        className={`form personal-form ${personalMode === "advanced" ? "advanced-mode" : "basic-mode"}`}
        onSubmit={onPersonalSubmit}
      >
        {/* ---- Basic fields: name, age, height, weight and sex ---- */}
        <label className="field-name">
          Full name
          <input
            name="name"
            value={personal.name}
            onChange={onPersonalChange}
            placeholder="Jordan Lee"
          />
        </label>
        <label className="field-age">
          Age
          <input
            name="age"
            value={personal.age}
            onChange={onPersonalChange}
            type="number"
            min="16"
            max="120"
            placeholder="28"
          />
        </label>
        <label className="metric-field metric-height field-height">
          <span className="label-row">
            Height
            <span
              className={`unit-toggle ${heightUnit === "cm" ? "pos-1" : "pos-0"}`}
              role="group"
              aria-label="Height units"
            >
              <button
                type="button"
                className={heightUnit === "ft" ? "active" : ""}
                aria-pressed={heightUnit === "ft"}
                onClick={() => {
                  // Already in feet: the centimetre field was never typed into,
                  // and converting it would wipe the entry.
                  if (heightUnit === "ft") return;
                  const next = toFeetInchesFromCm(personal.heightCm);
                  setPersonal((prev) => ({
                    ...prev,
                    heightFeet: next.feet,
                    heightInches: next.inches
                  }));
                  setHeightUnit("ft");
                }}
              >
                ft/in
              </button>
              <button
                type="button"
                className={heightUnit === "cm" ? "active" : ""}
                aria-pressed={heightUnit === "cm"}
                onClick={() => {
                  // Already in centimetres, for the same reason.
                  if (heightUnit === "cm") return;
                  setPersonal((prev) => ({
                    ...prev,
                    heightCm: toCmFromFeetInches(prev.heightFeet, prev.heightInches)
                  }));
                  setHeightUnit("cm");
                }}
              >
                cm
              </button>
            </span>
          </span>
          {heightUnit === "cm" ? (
            <input
              name="heightCm"
              value={personal.heightCm}
              onChange={onPersonalChange}
              type="number"
              min="100"
              max="260"
              placeholder="175"
            />
          ) : (
            <div className="height-split">
              <div className="height-field">
                <input
                  name="heightFeet"
                  value={personal.heightFeet}
                  onChange={onPersonalChange}
                  type="number"
                  min="3"
                  max="8"
                  placeholder="5"
                />
                <span className="height-unit">ft</span>
              </div>
              <div className="height-field">
                <input
                  name="heightInches"
                  value={personal.heightInches}
                  onChange={onPersonalChange}
                  type="number"
                  min="0"
                  max="11"
                  placeholder="9"
                />
                <span className="height-unit">in</span>
              </div>
            </div>
          )}
        </label>
        <label className="metric-field field-weight">
          <span className="label-row">
            Weight
            <span
              className={`unit-toggle ${weightUnit === "kg" ? "pos-1" : "pos-0"}`}
              role="group"
              aria-label="Weight units"
            >
              <button
                type="button"
                className={weightUnit === "lb" ? "active" : ""}
                aria-pressed={weightUnit === "lb"}
                onClick={() => {
                  setPersonal((prev) => ({
                    ...prev,
                    weight: toLb(prev.weight, weightUnit)
                  }));
                  setWeightUnit("lb");
                }}
              >
                lb
              </button>
              <button
                type="button"
                className={weightUnit === "kg" ? "active" : ""}
                aria-pressed={weightUnit === "kg"}
                onClick={() => {
                  setPersonal((prev) => ({
                    ...prev,
                    weight: toKg(prev.weight, weightUnit)
                  }));
                  setWeightUnit("kg");
                }}
              >
                kg
              </button>
            </span>
          </span>
          <input
            name="weight"
            value={personal.weight}
            onChange={onPersonalChange}
            type="number"
            min={weightUnit === "kg" ? "25" : "55"}
            max={weightUnit === "kg" ? "400" : "882"}
            placeholder={weightUnit === "kg" ? "72" : "160"}
          />
        </label>
        <label className="field-sex">
          Sex
          <select name="sex" value={personal.sex} onChange={onPersonalChange}>
            <option value="">Select</option>
            <option>Female</option>
            <option>Male</option>
            <option>Non-binary</option>
            <option>Prefer not to say</option>
          </select>
        </label>

        {/* ---- Advanced fields ---- */}
        <div className="advanced-fields-wrap" aria-hidden={personalMode !== "advanced"}>
          <div className="advanced-fields-inner">
            <label>
              Activity level
              <select name="activity" value={personal.activity} onChange={onPersonalChange}>
                <option value="">Select</option>
                <option>Light</option>
                <option>Moderate</option>
                <option>High</option>
                <option>Very high</option>
              </select>
            </label>
            <label>
              Sleep
              <select name="sleep" value={personal.sleep} onChange={onPersonalChange}>
                <option value="">Select</option>
                <option>Less than 4</option>
                <option>4 - 6 hours</option>
                <option>7 - 8 hours</option>
                <option>More than 8</option>
              </select>
            </label>
            <label className="full">
              Goal timeline
              <input
                name="timeline"
                value={personal.timeline}
                onChange={onPersonalChange}
                placeholder="Example: 12 weeks to lose 10 lb"
              />
            </label>
            <label>
              Training experience
              <select name="experience" value={personal.experience} onChange={onPersonalChange}>
                <option value="">Select</option>
                <option>Beginner</option>
                <option>Intermediate</option>
                <option>Advanced</option>
              </select>
            </label>
            <label>
              Nutrition preference
              <select name="nutrition" value={personal.nutrition} onChange={onPersonalChange}>
                <option value="">Select</option>
                <option>No preference</option>
                <option>High-protein</option>
                <option>Balanced</option>
                <option>Low-carb</option>
                <option>Vegetarian</option>
                <option>Vegan</option>
              </select>
            </label>
            <label>
              Cardio preference
              <select name="cardio" value={personal.cardio} onChange={onPersonalChange}>
                <option value="">Select</option>
                <option>None</option>
                <option>Walking</option>
                <option>Running</option>
                <option>Cycling</option>
                <option>Rowing</option>
                <option>Swimming</option>
                <option>HIIT</option>
                <option>Mixed</option>
              </select>
            </label>
            <label className="full">
              Training days
              <div className="day-toggle-grid">
                {trainingDayOptions.map((day) => {
                  const isSelected =
                    Array.isArray(personal.trainingDays) && personal.trainingDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      className={`day-toggle-btn ${isSelected ? "active" : ""}`}
                      aria-pressed={isSelected}
                      onClick={() => toggleTrainingDay(day)}
                    >
                      {day.slice(0, 3)}
                    </button>
                  );
                })}
              </div>
            </label>
            <label className="full">
              Additional Info
              <input
                name="notes"
                value={personal.notes}
                onChange={onPersonalChange}
                placeholder="Past training, dietary restrictions, illness"
              />
            </label>
          </div>
        </div>

        {/* ---- Hint, Back and Continue ---- */}
        <div className="personal-footer full">
          {!isPersonalComplete && (
            <p className="muted personal-hint">
              Enter name, age (16 or older), height, weight, and sex to continue.
            </p>
          )}
          <div className="stage-actions">
            <button
              type="button"
              className="back-btn"
              onClick={() => goToStage("intro")}
              disabled={isIntroTransitioning || isStageTransitioning}
            >
              Back
            </button>
            <button
              className="cta"
              type="submit"
              disabled={!isPersonalComplete || isIntroTransitioning || isStageTransitioning}
            >
              Continue
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
