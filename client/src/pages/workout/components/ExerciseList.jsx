/**
 * The session page's list of exercises: jump to one, skip, restore or swap one,
 * and add one by name (roadmap B6, C4). Folded away until opened, except while
 * the session has no exercises.
 */
import { useState } from "react";
import { MAX_CARDS } from "../../../app/exerciseSets";
import OfflineHint from "../../../components/OfflineHint";
import useConnection from "../../../hooks/useConnection";

/**
 * @typedef {object} ExerciseListProps
 * @property {import("../../../app/workoutSession.js").WorkoutSession} session
 * @property {(index: number) => void} onGoTo
 * @property {(index: number) => void} onSkip
 * @property {(exercise: { name: string, kind: "reps" | "seconds" }) => void} onAdd
 * @property {(index: number) => void} onSwap
 */

/**
 * Lists `session`'s exercises, the current one marked. `onGoTo(index)` jumps
 * to one, `onSkip(index)` skips or restores one, and `onAdd({ name, kind })`
 * adds one, up to MAX_CARDS, past which Add exercise is off and says why. `onSwap(index)` swaps an exercise from the plan with no sets logged
 * (roadmap C4); only a plan session has one, and it needs the server, so Swap is
 * disabled offline.
 * @param {ExerciseListProps} props
 */
export default function ExerciseList({ session, onGoTo, onSkip, onAdd, onSwap }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState(/** @type {"reps" | "seconds"} */ ("reps"));
  const offline = useConnection() === "offline";
  // The most exercises the server takes in one workout.
  const full = session.exercises.length >= MAX_CARDS;

  /** @param {import("react").FormEvent} event */
  const add = (event) => {
    event.preventDefault();
    if (!name.trim()) return;
    onAdd({ name, kind });
    setName("");
    setKind("reps");
  };

  return (
    <details className="session-exercises" open={!session.exercises.length}>
      <summary>Exercises ({session.exercises.length})</summary>
      <ol className="session-exercise-list" aria-label="Exercises">
        {session.exercises.map((exercise, index) => {
          const planned = Math.max(exercise.plannedSets, exercise.sets.length);
          return (
            <li key={exercise.key} className={exercise.skipped ? "is-skipped" : undefined}>
              <button
                type="button"
                className="session-exercise-jump"
                aria-current={index === session.current ? "step" : undefined}
                onClick={() => onGoTo(index)}
              >
                {`${exercise.name}, ${exercise.sets.length} of ${planned} sets`}
              </button>
              <button
                type="button"
                className="ghost session-exercise-skip"
                aria-label={`${exercise.skipped ? "Restore" : "Skip"} ${exercise.name}`}
                onClick={() => onSkip(index)}
              >
                {exercise.skipped ? "Restore" : "Skip"}
              </button>
              {exercise.plannedSets && !exercise.sets.length ? (
                <button
                  type="button"
                  className="ghost session-exercise-skip"
                  aria-label={`Swap ${exercise.name}`}
                  disabled={offline}
                  onClick={() => onSwap(index)}
                >
                  Swap
                </button>
              ) : null}
            </li>
          );
        })}
      </ol>
      {session.planId ? <OfflineHint /> : null}

      <form className="session-add" onSubmit={add}>
        <label>
          Exercise name
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={140} />
        </label>
        <div className="segmented" role="group" aria-label="Counted in">
          <button
            type="button"
            className={kind === "reps" ? "active" : undefined}
            aria-pressed={kind === "reps"}
            onClick={() => setKind("reps")}
          >
            Reps
          </button>
          <button
            type="button"
            className={kind === "seconds" ? "active" : undefined}
            aria-pressed={kind === "seconds"}
            onClick={() => setKind("seconds")}
          >
            Seconds
          </button>
        </div>
        <button type="submit" className="ghost" disabled={full}>
          Add exercise
        </button>
        {full ? (
          <span className="muted">{MAX_CARDS} exercises is the most a workout can hold.</span>
        ) : null}
      </form>
    </details>
  );
}
