/**
 * The meal details modal: one meal's photo, summary, ingredients and recipe
 * links. Rendered by MealView, and open while a meal card is selected.
 */
import ModalPortal from "../../../components/ModalPortal";
import { safeHref } from "../lib/safeHref";

/**
 * Renders nothing without `activeMeal`. MealView passes the meal's ingredients
 * and recipe links already narrowed to arrays, and `handleImageError` swaps a
 * photo that fails to load for the fallback image.
 * @param {{ activeMeal: import("./utils.js").MealCard | null, activeMealIngredients: string[], activeMealRecipes: Array<{ label: string, url: string }>, onClose: () => void, handleImageError: typeof import("./utils.js").handleImageError }} props
 */
export default function MealDetailsModal({
  activeMeal,
  activeMealIngredients,
  activeMealRecipes,
  onClose,
  handleImageError
}) {
  if (!activeMeal) return null;
  // Only http and https links are rendered; a recipe saved or cached with any
  // other scheme is left out.
  const recipes = activeMealRecipes.filter((recipe) => safeHref(recipe.url));

  return (
    <ModalPortal open={Boolean(activeMeal)} onClose={onClose}>
      <div
        className="modal-backdrop dashboard-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label={`Meal details for ${activeMeal.title}`}
        onClick={onClose}
      >
        <div
          className="modal dashboard-modal meal-modal"
          onClick={(event) => event.stopPropagation()}
        >
          {/* ---- Close ---- */}
          <div className="modal-header meal-modal-header">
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

          <div className="modal-body">
            <div className="meal-modal-grid">
              {/* ---- Photo ---- */}
              <section className="meal-modal-left">
                <img src={activeMeal.image} alt={activeMeal.title} onError={handleImageError} />
              </section>

              {/* ---- Summary, ingredients and recipe links ---- */}
              <section className="meal-modal-right">
                <h3 className="meal-modal-title">{activeMeal.title}</h3>
                <p className="meal-modal-summary">{activeMeal.blurb}</p>
                {activeMeal.portionNote ? (
                  <p className="meal-modal-summary">{activeMeal.portionNote}</p>
                ) : null}

                <h3>Ingredients</h3>
                <ul className="meal-list">
                  {activeMealIngredients.map((ingredient) => (
                    <li key={ingredient}>{ingredient}</li>
                  ))}
                  {!activeMealIngredients.length && <li>No ingredient details available.</li>}
                </ul>

                <h3>Recipe links</h3>
                <ul className="meal-list meal-links">
                  {recipes.map((recipe) => (
                    <li key={recipe.url}>
                      <a href={recipe.url} target="_blank" rel="noreferrer">
                        {recipe.label}
                      </a>
                    </li>
                  ))}
                  {!recipes.length && <li>No recipe links available.</li>}
                </ul>
              </section>
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
