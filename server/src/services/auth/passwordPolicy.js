/**
 * The rules a new password must meet, at sign-up and at a password change. A
 * password being checked (sign-in, the current password, account deletion) is
 * never held to them, so an account made under an older rule still signs in.
 */
import { COMMON_PASSWORDS } from "./commonPasswords.js";

/** The fewest characters a new password may have; the client's forms say the same. */
export const PASSWORD_MIN_LENGTH = 12;
const PASSWORD_MAX_LENGTH = 256;
// Fewer different characters than this reads as a pattern, like 111111111111.
const MIN_DISTINCT_CHARACTERS = 4;
// A shorter email name turns up inside ordinary words.
const MIN_EMAIL_NAME_LENGTH = 4;

const commonPasswords = new Set(COMMON_PASSWORDS);

/**
 * What is wrong with `password` as a new password for the account at `email`,
 * as a sentence to show the user, or "" when nothing is. Length is counted as
 * the browser's minLength counts it, in UTF-16 code units, and the common list
 * and the email name are compared without regard to case.
 *
 * @param {string} password
 * @param {string} email
 */
export const newPasswordProblem = (password, email) => {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Use at most ${PASSWORD_MAX_LENGTH} characters.`;
  }
  const lower = password.toLowerCase();
  if (commonPasswords.has(lower) || new Set(password).size < MIN_DISTINCT_CHARACTERS) {
    return "That password is too common. Choose one that's harder to guess.";
  }
  const emailName = email.split("@")[0].toLowerCase();
  if (emailName.length >= MIN_EMAIL_NAME_LENGTH && lower.includes(emailName)) {
    return "Don't include your email name in your password.";
  }
  return "";
};
