/**
 * The Account tab's forms: change the password, and delete the account behind
 * a confirmation step. Rendered by SettingsView on that tab.
 */
import { useEffect, useRef, useState } from "react";
import OfflineHint from "../../../components/OfflineHint";
import useConnection from "../../../hooks/useConnection";
import { PASSWORD_MIN_LENGTH } from "../../../lib/constants";
import "./SettingsAccountPanel.css";

/**
 * Two independent forms, each with its own state. Both handlers (changePassword
 * and deleteAccount in events.js) report the request's outcome as
 * `{ ok: true }` or `{ ok: false, error }` rather than throwing a failure, so
 * every branch here is driven by the resolved value. Offline, both submits are
 * disabled: each needs the server.
 * @param {Pick<import("../DashboardPage.jsx").DashboardPageProps, "onChangePassword" | "onDeleteAccount">} props
 */
export default function SettingsAccountPanel({ onChangePassword, onDeleteAccount }) {
  const offline = useConnection() === "offline";
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);

  const [deleteRevealed, setDeleteRevealed] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleteSaving, setDeleteSaving] = useState(false);

  // Revealing the confirmation unmounts the button that had focus, so focus
  // would fall to <body>: a keyboard user would have to Tab from the top of the
  // document to reach the field they just asked for, and a screen reader would
  // announce nothing. Focusing the field keeps their place (WCAG 2.4.3). axe
  // cannot see the difference -- it audits a static tree, and the a11y spec
  // scans the revealed state without asking where focus went -- so
  // SettingsAccountPanel.test.jsx is what guards it.
  const deletePasswordRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  useEffect(() => {
    if (deleteRevealed) deletePasswordRef.current?.focus();
  }, [deleteRevealed]);

  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  const handlePasswordSubmit = async (event) => {
    event.preventDefault();
    setPasswordSaving(true);
    setPasswordError("");
    const result = await onChangePassword({ currentPassword, newPassword });
    setPasswordSaving(false);
    if (result?.ok) {
      // Never leave a password sitting in a DOM input after it has been used.
      setCurrentPassword("");
      setNewPassword("");
      return;
    }
    setPasswordError(result?.error || "Unable to change password.");
  };

  // A destructive action this severe must never be one click. The button
  // below only reveals the confirmation step; it does not call
  // onDeleteAccount itself.
  const handleRevealDelete = () => {
    setDeleteRevealed(true);
  };

  const handleCancelDelete = () => {
    setDeleteRevealed(false);
    setDeletePassword("");
    setDeleteError("");
  };

  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  const handleDeleteSubmit = async (event) => {
    event.preventDefault();
    setDeleteSaving(true);
    setDeleteError("");
    const result = await onDeleteAccount(deletePassword);
    setDeleteSaving(false);
    if (result?.ok) {
      // deleteAccount navigates away and clears state itself on success, so
      // there is nothing left here to reset.
      return;
    }
    // Leave deleteRevealed and deletePassword as they are: the visitor must
    // be able to correct a typo without starting the reveal step over.
    setDeleteError(result?.error || "Unable to delete account.");
  };

  return (
    <div className="settings-account-panel">
      <form className="settings-account-form" onSubmit={handlePasswordSubmit}>
        <h4>Change password</h4>
        <label>
          Current password
          <input
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
          />
        </label>
        <label>
          New password
          <input
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            minLength={PASSWORD_MIN_LENGTH}
            aria-describedby="new-password-hint"
          />
        </label>
        <p id="new-password-hint" className="muted">
          At least {PASSWORD_MIN_LENGTH} characters.
        </p>
        {passwordError && (
          <p className="error" role="alert">
            {passwordError}
          </p>
        )}
        <button type="submit" className="cta" disabled={passwordSaving || offline}>
          {passwordSaving ? "Changing..." : "Change password"}
        </button>
        <OfflineHint />
      </form>

      <div className="settings-account-danger">
        <h4>Delete account</h4>
        <p className="muted">
          Deleting your account permanently removes it, along with every workout, meal, metric and
          plan you have logged. This cannot be undone.
        </p>
        {!deleteRevealed ? (
          <button type="button" className="ghost" onClick={handleRevealDelete}>
            Delete account
          </button>
        ) : (
          <form className="settings-account-form" onSubmit={handleDeleteSubmit}>
            <label>
              Password
              <input
                ref={deletePasswordRef}
                type="password"
                autoComplete="current-password"
                value={deletePassword}
                onChange={(event) => setDeletePassword(event.target.value)}
              />
            </label>
            {deleteError && (
              <p className="error" role="alert">
                {deleteError}
              </p>
            )}
            <div className="settings-account-actions">
              <button
                type="button"
                className="ghost"
                onClick={handleCancelDelete}
                disabled={deleteSaving}
              >
                Cancel
              </button>
              <button type="submit" className="ghost" disabled={deleteSaving || offline}>
                {deleteSaving ? "Deleting..." : "Confirm deletion"}
              </button>
              <OfflineHint />
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
