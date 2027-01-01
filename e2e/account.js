// The E2E specs' accounts: each spec signs up its own and deletes it, through
// the same forms a visitor uses.
import { expect } from "@playwright/test";

/** @typedef {{ email: string, password: string }} Account */
/** @typedef {{ firstName: string, lastName: string, age: string, sex: string, feet: string, inches: string, weight: string }} Profile */

/**
 * Fills the open sign-up form and submits it. The form starts in ft and lb, the
 * pinned en-US locale's units.
 * @param {import("@playwright/test").Page} page
 * @param {Account} account
 * @param {Profile} profile
 */
export const submitSignUp = async (page, account, profile) => {
  await page.getByLabel("First name").fill(profile.firstName);
  await page.getByLabel("Last name").fill(profile.lastName);
  await page.getByLabel("Age").fill(profile.age);
  await page.getByLabel("Sex").selectOption(profile.sex);
  // Placeholders, not labels: the height and weight labels hold the unit toggle,
  // and the password label the show/hide button.
  await page.getByPlaceholder("5", { exact: true }).fill(profile.feet);
  await page.getByPlaceholder("9", { exact: true }).fill(profile.inches);
  await page.getByPlaceholder("160").fill(profile.weight);
  await page.getByLabel("Email").fill(account.email);
  await page.getByPlaceholder("********").fill(account.password);
  await page.getByRole("button", { name: "Create Account" }).click();
};

/**
 * Signs a new account up from the sign-in page and waits for the dashboard.
 * @param {import("@playwright/test").Page} page
 * @param {Account} account
 * @param {Profile} profile
 */
export const signUp = async (page, account, profile) => {
  await page.goto("/auth");
  await page.getByRole("button", { name: "Sign Up" }).click();
  await submitSignUp(page, account, profile);
  await expect(page).toHaveURL(/\/dashboard/);
};

/**
 * Deletes the signed-in account from Settings and waits for the signed-out home
 * page, so a passing run leaves no row behind.
 * @param {import("@playwright/test").Page} page
 * @param {Account} account
 */
export const deleteAccount = async (page, account) => {
  await page.goto("/dashboard/settings");
  await page.getByRole("tab", { name: /^account/i }).click();
  await page.getByRole("button", { name: "Delete account" }).click();
  // Exact: "Current password" and "New password" hold "Password" too.
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(page.getByRole("button", { name: "Get Started" })).toBeVisible();
};
