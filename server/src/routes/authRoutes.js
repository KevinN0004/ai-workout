/**
 * The account routes: session check, profile read and update, signup, login,
 * password change, account deletion and logout. Registered by registerApiRoutes;
 * the rate limiters and CSRF check in front of them are mounted in index.js.
 */
import crypto from "crypto";
import { sendErrorResponse } from "../services/http/errorResponseService.js";
import { newPasswordProblem } from "../services/auth/passwordPolicy.js";
import { signupEmailSchema } from "../services/http/apiSchemaService.js";
import { sessionErrorStatus } from "../services/auth/sessionService.js";

/** @typedef {import("../services/auth/authUserService.js").AuthUser} AuthUser */

/**
 * What index.js hands the account routes; one property per member they read.
 * @typedef {object} AuthDeps
 * @property {ReturnType<typeof import("../services/auth/sessionService.js").createSessionService>["getSessionUser"]} getSessionUser
 * @property {typeof import("../services/dashboard/dashboardDataBuildersService.js").defaultProfile} defaultProfile
 * @property {import("express").RequestHandler} requireAuth Rejects a request with no session.
 * @property {typeof import("../services/http/apiSchemaService.js").validateBody} validateBody
 * @property {typeof import("../services/http/apiSchemaService.js").profileBodySchema} profileBodySchema
 * @property {typeof import("../services/dashboard/dashboardDataBuildersService.js").buildProfile} buildProfile
 * @property {ReturnType<typeof import("../repositories/userReadRepository.js").createUserReadRepository>["findUserWithDashboard"]} findUserWithDashboard
 * @property {ReturnType<typeof import("../repositories/userRepository.js").createUserRepository>["updateProfile"]} updateProfile
 * @property {ReturnType<typeof import("../services/auth/authUserService.js").createAuthUserService>["mapDbDocToUser"]} mapDbDocToUser
 * @property {typeof import("../services/http/apiSchemaService.js").signupBodySchema} signupBodySchema
 * @property {typeof import("../services/dashboard/dashboardDataBuildersService.js").cleanText} cleanText
 * @property {ReturnType<typeof import("../services/auth/authUserService.js").createAuthUserService>["findUserByEmail"]} findUserByEmail
 * @property {typeof import("../services/dashboard/dashboardDataBuildersService.js").isCompleteSignupProfile} isCompleteSignupProfile
 * @property {ReturnType<typeof import("../services/auth/authUserService.js").createAuthUserService>["hashPassword"]} hashPassword
 * @property {typeof import("../services/dashboard/dashboardDataBuildersService.js").defaultDashboard} defaultDashboard
 * @property {ReturnType<typeof import("../services/auth/authUserService.js").createAuthUserService>["createUser"]} createUser
 * @property {ReturnType<typeof import("../services/auth/sessionService.js").createSessionService>["createSession"]} createSession
 * @property {ReturnType<typeof import("../services/auth/sessionService.js").createSessionService>["setSessionCookie"]} setSessionCookie
 * @property {ReturnType<typeof import("../services/auth/sessionService.js").createSessionService>["setCsrfCookie"]} setCsrfCookie
 * @property {typeof import("../services/http/apiSchemaService.js").loginBodySchema} loginBodySchema
 * @property {typeof import("../services/http/apiSchemaService.js").passwordChangeBodySchema} passwordChangeBodySchema
 * @property {typeof import("../services/http/apiSchemaService.js").accountDeleteBodySchema} accountDeleteBodySchema
 * @property {ReturnType<typeof import("../repositories/userRepository.js").createUserRepository>["updatePasswordHash"]} updatePasswordHash
 * @property {ReturnType<typeof import("../services/integrations/stravaService.js").createStravaService>["revokeAccess"]} revokeStravaAccess
 * @property {ReturnType<typeof import("../repositories/userRepository.js").createUserRepository>["deleteUser"]} deleteUser
 * @property {import("../services/platform/metricsService.js").Metrics} metrics
 * @property {ReturnType<typeof import("../services/auth/authUserService.js").createAuthUserService>["getDummyPasswordRecord"]} getDummyPasswordRecord
 * @property {ReturnType<typeof import("../services/auth/authUserService.js").createAuthUserService>["verifyPassword"]} verifyPassword
 * @property {ReturnType<typeof import("../services/auth/authUserService.js").createAuthUserService>["shouldUpgradePasswordToArgon2id"]} shouldUpgradePasswordToArgon2id
 * @property {ReturnType<typeof import("../services/auth/authUserService.js").createAuthUserService>["upgradeUserPasswordToArgon2id"]} upgradeUserPasswordToArgon2id
 * @property {(value: unknown, maxLen?: number) => string} toShortText
 * @property {ReturnType<typeof import("../services/auth/sessionService.js").createSessionService>["parseCookies"]} parseCookies
 * @property {ReturnType<typeof import("../services/auth/sessionService.js").createSessionService>["deleteSession"]} deleteSession
 * @property {ReturnType<typeof import("../services/auth/sessionService.js").createSessionService>["clearSessionCookie"]} clearSessionCookie
 * @property {ReturnType<typeof import("../services/auth/sessionService.js").createSessionService>["clearCsrfCookie"]} clearCsrfCookie
 */

/**
 * The signed-in user as GET /api/auth/me, the login and the signup answer it:
 * the id, the email and the profile, a JSON object of what was saved, never the
 * password hash.
 * @typedef {{ user: { id: string, email: string, profile: Record<string, unknown> } }} SignedInResponse
 */

/** What GET /api/auth/me answers. @typedef {SignedInResponse} AuthMeResponse */
/** What POST /api/auth/login answers. @typedef {SignedInResponse} LoginResponse */
/** What POST /api/auth/signup answers. @typedef {SignedInResponse} SignupResponse */

/**
 * What POST /api/profile answers: the profile as saved.
 * @typedef {{ profile: object }} ProfileSavedResponse
 */

/**
 * Registers the account routes on `app`, taking the session helpers, user
 * repositories and password functions from the shared `deps` object. Every
 * failed password check counts toward `metrics.authFailures`, which
 * /api/metrics reports. Signup and login both start a session that defaults to
 * "remember me"; without it the server keeps the session a shorter time. A route that reads or writes a session answers 503 when the
 * session store is unavailable (see sessionErrorStatus), and 500 otherwise.
 *
 * @param {import("express").Express} app
 * @param {AuthDeps} deps
 */
// A handler behind requireAuth reads req.user, which requireAuth has set.
export const registerAuthRoutes = (app, deps) => {
  const {
    getSessionUser,
    defaultProfile,
    requireAuth,
    validateBody,
    profileBodySchema,
    buildProfile,
    findUserWithDashboard,
    updateProfile,
    mapDbDocToUser,
    signupBodySchema,
    cleanText,
    findUserByEmail,
    isCompleteSignupProfile,
    hashPassword,
    defaultDashboard,
    createUser,
    createSession,
    setSessionCookie,
    setCsrfCookie,
    loginBodySchema,
    passwordChangeBodySchema,
    accountDeleteBodySchema,
    updatePasswordHash,
    revokeStravaAccess,
    deleteUser,
    metrics,
    getDummyPasswordRecord,
    verifyPassword,
    shouldUpgradePasswordToArgon2id,
    upgradeUserPasswordToArgon2id,
    toShortText,
    parseCookies,
    deleteSession,
    clearSessionCookie,
    clearCsrfCookie
  } = deps;

  // Ends the session the request's sid cookie names, so a device that signs
  // in, signs up or changes its password keeps no older token that still
  // works. Each caller runs it once its own change is stored, so a store
  // failure here is logged and the caller goes on.
  /** @param {import("express").Request} req */
  const endPreviousSession = async (req) => {
    const previousToken = parseCookies(req.headers.cookie || "").sid;
    if (!previousToken) return;
    try {
      await deleteSession(previousToken);
    } catch (deleteErr) {
      req.log?.error(
        {
          event: "previous_session_delete_failed",
          error: toShortText(String(deleteErr), 240)
        },
        "Old session delete failed. Continuing."
      );
    }
  };

  app.get("/api/auth/me", async (req, res) => {
    try {
      const user = await getSessionUser(req);
      if (!user) return res.status(401).json({ error: "Not signed in." });
      res.json(
        /** @satisfies {AuthMeResponse} */ ({
          user: {
            id: user.id,
            email: user.email,
            profile: user.profile || defaultProfile()
          }
        })
      );
    } catch (err) {
      sendErrorResponse(req, res, err, sessionErrorStatus(err));
    }
  });

  app.get("/api/profile", requireAuth, (req, res) => {
    res.json({ profile: /** @type {AuthUser} */ (req.user).profile || defaultProfile() });
  });

  app.post("/api/profile", requireAuth, async (req, res) => {
    try {
      const profileInput = validateBody(req, res, profileBodySchema);
      if (!profileInput) return;

      const nextProfile = buildProfile({
        // The stored profile, or a blank one, with the update spread over it.
        .../** @type {object} */ (/** @type {AuthUser} */ (req.user).profile || defaultProfile()),
        ...profileInput
      });
      await updateProfile({ userId: /** @type {AuthUser} */ (req.user).id, profile: nextProfile });

      const updatedDoc = await findUserWithDashboard(/** @type {AuthUser} */ (req.user).id);
      if (!updatedDoc) return res.status(404).json({ error: "User not found." });

      const updated = mapDbDocToUser(updatedDoc);
      res.json(
        /** @satisfies {ProfileSavedResponse} */ ({ profile: updated?.profile || defaultProfile() })
      );
    } catch (err) {
      sendErrorResponse(req, res, err, 500);
    }
  });

  app.post("/api/auth/signup", async (req, res) => {
    try {
      const body = validateBody(req, res, signupBodySchema);
      if (!body) return;

      // Validate: an email with an address's shape, a password passwordPolicy.js
      // accepts, one account per email, compared lower-cased, and a complete
      // profile (name, age, height, weight and sex).
      const { email, password, profile } = body;
      const rememberMe = body.rememberMe ?? true;
      const normalizedEmail = cleanText(email, 254).toLowerCase();
      if (!signupEmailSchema.safeParse(normalizedEmail).success) {
        return res.status(400).json({ error: "Enter a valid email address." });
      }
      const passwordProblem = newPasswordProblem(password, normalizedEmail);
      if (passwordProblem) {
        return res.status(400).json({ error: passwordProblem });
      }
      const exists = await findUserByEmail(normalizedEmail);
      if (exists) {
        return res.status(409).json({ error: "Account already exists." });
      }
      const builtProfile = buildProfile(profile);
      if (!isCompleteSignupProfile(builtProfile)) {
        return res.status(400).json({
          error: "Complete profile details are required to create an account."
        });
      }

      // Write the account, then sign it in: a session cookie and a new CSRF token.
      // A session store that is down fails createSession before either cookie
      // is set, so the answer is a 503 with no cookie. The account is deleted
      // again first: the visitor is told the sign-up failed, so a retry has to
      // be a fresh sign-up, not a 409. If that delete fails too, the account
      // stays (it signs in once the store is back) and the failure is logged.
      const { salt, hash, passwordAlgo } = await hashPassword(password);
      const newUser = {
        id: crypto.randomUUID(),
        email: normalizedEmail,
        salt,
        hash,
        passwordAlgo,
        createdAt: new Date().toISOString(),
        profile: builtProfile,
        dashboard: defaultDashboard()
      };
      await createUser(newUser);
      let token;
      try {
        // null: a new account's password has never been changed.
        token = await createSession(newUser.id, rememberMe, null);
      } catch (sessionErr) {
        try {
          await deleteUser({ userId: newUser.id });
        } catch (undoErr) {
          req.log?.error(
            { event: "signup_undo_failed", error: toShortText(String(undoErr), 240) },
            "Could not delete the account of a sign-up whose session was not stored."
          );
        }
        throw sessionErr;
      }
      await endPreviousSession(req);
      setSessionCookie(res, token, rememberMe);
      // A new CSRF token replaces the one the browser held while signed out.
      // useApiClient reads this cookie before every write, so the client's
      // next request sends the new token.
      setCsrfCookie(res, crypto.randomBytes(24).toString("hex"));
      res.json(
        /** @satisfies {SignupResponse} */ ({
          user: {
            id: newUser.id,
            email: newUser.email,
            profile: newUser.profile || defaultProfile()
          }
        })
      );
    } catch (err) {
      sendErrorResponse(req, res, err, sessionErrorStatus(err));
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    try {
      const body = validateBody(req, res, loginBodySchema);
      if (!body) return;

      // Check the credentials. An unknown email still pays for one password
      // verify, against a dummy record, so the response time does not reveal
      // whether the account exists; both failures answer the same 401.
      const { email, password } = body;
      const rememberMe = body.rememberMe ?? true;
      const normalizedEmail = cleanText(email, 254).toLowerCase();
      const user = await findUserByEmail(normalizedEmail);
      if (!user) {
        metrics.authFailures += 1;
        const dummyPasswordRecord = await getDummyPasswordRecord();
        await verifyPassword(password, dummyPasswordRecord);
        return res.status(401).json({ error: "Invalid credentials." });
      }
      if (!(await verifyPassword(password, user))) {
        metrics.authFailures += 1;
        return res.status(401).json({ error: "Invalid credentials." });
      }

      // Rehash a non-argon2id hash while the plaintext is at hand. A failed
      // upgrade is logged and does not block the sign-in.
      if (shouldUpgradePasswordToArgon2id(user)) {
        try {
          await upgradeUserPasswordToArgon2id(user.id, password, user.passwordChangedAt);
        } catch (/** @type {any} */ upgradeErr) {
          // The rehash or its write threw it, possibly with a non-Error.
          req.log?.error(
            {
              event: "password_upgrade_failed",
              error: toShortText(upgradeErr?.message || String(upgradeErr), 240)
            },
            "Password hash upgrade failed."
          );
        }
      }

      // Sign in: a session cookie and a new CSRF token, both set only once
      // createSession has stored the session, which then replaces the one this
      // device held before. The session keeps the change time read with the
      // password checked above, so a change made meanwhile ends it.
      const token = await createSession(user.id, rememberMe, user.passwordChangedAt);
      await endPreviousSession(req);
      setSessionCookie(res, token, rememberMe);
      // Replaces the signed-out CSRF token, as signup does.
      setCsrfCookie(res, crypto.randomBytes(24).toString("hex"));
      res.json(
        /** @satisfies {LoginResponse} */ ({
          user: {
            id: user.id,
            email: user.email,
            profile: user.profile || defaultProfile()
          }
        })
      );
    } catch (err) {
      sendErrorResponse(req, res, err, sessionErrorStatus(err));
    }
  });

  app.post("/api/auth/password", requireAuth, async (req, res) => {
    try {
      const body = validateBody(req, res, passwordChangeBodySchema);
      if (!body) return;

      const { currentPassword, newPassword } = body;
      // requireAuth has already put the mapped user on req.user, hash and all,
      // so there is no second lookup to do here.
      const passwordProblem = newPasswordProblem(
        newPassword,
        /** @type {AuthUser} */ (req.user).email
      );
      if (passwordProblem) {
        return res.status(400).json({ error: passwordProblem });
      }
      const correct = await verifyPassword(currentPassword, /** @type {AuthUser} */ (req.user));
      if (!correct) {
        metrics.authFailures += 1;
        return res.status(401).json({ error: "Current password is incorrect." });
      }

      const { salt, hash, passwordAlgo } = await hashPassword(newPassword);
      // A stamp intent, not a timestamp: the repository owns the clock, so no
      // caller can supply an absent, invalid or backwards one.
      const stored = await updatePasswordHash({
        userId: /** @type {AuthUser} */ (req.user).id,
        lastChangedAt: /** @type {AuthUser} */ (req.user).passwordChangedAt,
        salt,
        hash,
        passwordAlgo,
        stampPasswordChange: true
      });

      // Checked, unlike deleteUser's boolean in the route below. The reasoning
      // that makes ignoring that one correct -- an idempotent delete reporting
      // success when the account is already gone -- does not transfer: a
      // password change that matched no row changed nothing, and there is no
      // sense in which that succeeded. Between requireAuth and here another tab
      // either deleted the account or changed the password first, and both have
      // ended this session.
      //
      // Returning before the session swap is the point. Destroying the old
      // session first would sign the caller out AND mint a replacement for an
      // account that no longer exists, while answering 200.
      if (!stored) {
        return res.status(401).json({ error: "Your account has changed. Sign in again." });
      }

      // Every other session was opened before this change and will be rejected
      // by getSessionUser. This device's would be too, so it gets a fresh token
      // that keeps the new change time.
      //
      // The new password is stored by now. Deleting the old token only tidies
      // up, since passwordChangedAt already rejects it, so a failure there is
      // logged and the change goes on. A failure to create the replacement
      // session still answers 503: the password has changed, but this device
      // holds no valid session and signs in again with the new password.
      await endPreviousSession(req);
      // The replacement keeps the old session's "Remember me", which requireAuth
      // read; a session stored before that choice was kept counts as remembered.
      const rememberMe = req.rememberMe ?? true;
      const token = await createSession(
        /** @type {AuthUser} */ (req.user).id,
        rememberMe,
        stored.passwordChangedAt
      );
      setSessionCookie(res, token, rememberMe);

      res.json({ ok: true });
    } catch (err) {
      sendErrorResponse(req, res, err, sessionErrorStatus(err));
    }
  });

  app.delete("/api/auth/me", requireAuth, async (req, res) => {
    try {
      const body = validateBody(req, res, accountDeleteBodySchema);
      if (!body) return;

      const correct = await verifyPassword(body.password, /** @type {AuthUser} */ (req.user));
      if (!correct) {
        metrics.authFailures += 1;
        return res.status(401).json({ error: "Password is incorrect." });
      }

      // Strava access is revoked while its tokens can still be read, as a best
      // effort that never throws: a refusal must not keep the account.
      const revokeError = await revokeStravaAccess(/** @type {AuthUser} */ (req.user).id);
      if (revokeError) {
        req.log.warn(
          { event: "strava_revoke_failed", kind: revokeError },
          "Strava did not revoke access."
        );
      }

      // Every AppUser relation cascades on delete (see schema.prisma), so this
      // removes every row the user owns along with the account.
      await deleteUser({ userId: /** @type {AuthUser} */ (req.user).id });

      // The cookies are cleared before the session delete, as in logout, so a
      // browser whose account is gone is signed out even when that delete
      // fails. The failure still answers 503: the session stays in the store
      // until it expires, though it names a user that no longer exists.
      const token = parseCookies(req.headers.cookie || "").sid;
      clearSessionCookie(res);
      clearCsrfCookie(res);
      if (token) await deleteSession(token);

      res.json({ ok: true });
    } catch (err) {
      sendErrorResponse(req, res, err, sessionErrorStatus(err));
    }
  });

  app.post("/api/auth/logout", async (req, res) => {
    try {
      const cookies = parseCookies(req.headers.cookie || "");
      const token = cookies.sid;
      // The cookies are cleared first, so this browser is signed out even when
      // the delete fails. It can then no longer end the session itself, so a
      // failed delete is tried once more; a second failure answers 503, and the
      // session stays valid in the store until it expires.
      clearSessionCookie(res);
      clearCsrfCookie(res);
      if (token) await deleteSession(token).catch(() => deleteSession(token));
      res.json({ ok: true });
    } catch (err) {
      sendErrorResponse(req, res, err, sessionErrorStatus(err));
    }
  });
};
