/**
 * The round arrow button in the header of a Summary card that reads again:
 * weather, air quality and Health Connect.
 */

/**
 * `what` names the reading in the button's label. It is disabled while `busy`.
 * @param {{ what: string, busy: boolean, onClick: () => void }} props
 */
export default function RefreshButton({ what, busy, onClick }) {
  return (
    <button
      type="button"
      className="ghost icon-button"
      onClick={onClick}
      aria-label={busy ? `Retrying ${what}` : `Refresh ${what}`}
      title={busy ? "Retrying..." : `Refresh ${what}`}
      disabled={busy}
    >
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
        <path
          d="M21 12a9 9 0 1 1-2.64-6.36"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M21 3v6h-6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
