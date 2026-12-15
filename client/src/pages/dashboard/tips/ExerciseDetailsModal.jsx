/**
 * The exercise details modal: one wger exercise's image, muscles, equipment,
 * description, why it was recommended and its videos, with a Save button.
 * Rendered by TipsView.
 */
import ModalPortal from "../../../components/ModalPortal";
import OfflineHint from "../../../components/OfflineHint";
import useConnection from "../../../hooks/useConnection";
import { getExerciseImage, resolveMediaUrl } from "./recommendationUtils";
import { safeHref } from "../lib/safeHref";

/**
 * Renders nothing without `selectedExercise`. A smart pick arrives with its
 * `recommendation` attached by ExerciseTile, and its reasons are listed;
 * `onSave` receives the exercise and that recommendation. Offline, Save is
 * disabled: a saved exercise cannot be kept for later.
 * @param {{ selectedExercise: (import("../views/TipsView.jsx").LibraryItem & { recommendation?: { reasons?: string[] } }) | null, onClose: () => void, onSave: (exercise: import("../views/TipsView.jsx").LibraryItem, recommendation?: { reasons?: string[] }) => unknown, isSaved: boolean, isSaving: boolean }} props
 */
export default function ExerciseDetailsModal({
  selectedExercise,
  onClose,
  onSave,
  isSaved,
  isSaving
}) {
  const offline = useConnection() === "offline";
  // The only guard on this, so ModalPortal gets `open` outright. Repeating the
  // condition there would add a check that is always true by the time it runs,
  // so no test could tell it working from broken. The children read
  // `selectedExercise.name` before ModalPortal runs, so this guard is also what
  // keeps a null exercise from throwing.
  if (!selectedExercise) return null;
  // Each video made absolute, then kept only when it is http or https.
  const videoLinks = (selectedExercise.videos || [])
    .map((item) => ({ ...item, href: safeHref(resolveMediaUrl(item.url)) }))
    .filter((item) => item.href);

  return (
    <ModalPortal open onClose={onClose}>
      <div
        className="modal-backdrop dashboard-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="exercise-modal-title"
        onClick={onClose}
      >
        <div
          className="modal dashboard-modal exercise-modal"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="modal-header">
            <h3 id="exercise-modal-title">{selectedExercise.name}</h3>
            <button
              type="button"
              className="ghost icon-button"
              aria-label="Close"
              onClick={onClose}
            >
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
                <path
                  d="M6 6l12 12M18 6L6 18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
          <div className="exercise-modal-content">
            <img
              className="exercise-modal-image"
              src={getExerciseImage(selectedExercise)}
              alt={selectedExercise.name}
            />
            <div className="exercise-modal-body">
              <p className="exercise-target">
                <strong>Category:</strong> {selectedExercise.category?.name || "Unknown"}
              </p>
              <p className="exercise-focus">
                <strong>Primary muscles:</strong>{" "}
                {(selectedExercise.muscles || [])
                  .map((item) => item.name)
                  .filter(Boolean)
                  .slice(0, 4)
                  .join(", ") || "Not specified"}
              </p>
              <p className="exercise-focus">
                <strong>Equipment:</strong>{" "}
                {(selectedExercise.equipment || [])
                  .map((item) => item.name)
                  .filter(Boolean)
                  .join(", ") || "Not specified"}
              </p>
              <div className="tips-save-actions">
                <button
                  type="button"
                  className="cta save-modal-button"
                  disabled={isSaved || isSaving || offline}
                  onClick={() => onSave(selectedExercise, selectedExercise?.recommendation)}
                >
                  {isSaved ? "Saved to plan" : isSaving ? "Saving..." : "Save to my plan"}
                </button>
                <OfflineHint />
              </div>
              {selectedExercise.description ? (
                <p className="exercise-what">{selectedExercise.description}</p>
              ) : (
                <p className="muted">No description provided for this exercise.</p>
              )}

              {selectedExercise?.recommendation?.reasons?.length ? (
                <section className="exercise-details-open">
                  <h4>Why this was recommended</h4>
                  <ul>
                    {selectedExercise.recommendation.reasons.map((reason) => (
                      <li key={`${selectedExercise.id}-${reason}`}>{reason}</li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {videoLinks.length ? (
                <div className="video-links">
                  {videoLinks.slice(0, 2).map((item) => (
                    <a
                      key={`${selectedExercise.id}-video-${item.id || item.url}`}
                      href={item.href}
                      target="_blank"
                      rel="noreferrer"
                      className="video-link"
                    >
                      Watch reference video
                    </a>
                  ))}
                </div>
              ) : (
                <p className="muted">No video links available for this exercise.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
