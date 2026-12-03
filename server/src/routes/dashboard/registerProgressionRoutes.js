/**
 * The week's progression (roadmap B4): its read, and the answers that undo a
 * change, settle an asked step up or train a deload week normally. Registered
 * by dashboardRoutes.js.
 */
import { sendErrorResponse } from "../../services/http/errorResponseService.js";
import { validateParams, validateQuery } from "../../services/http/requestValidationService.js";
import {
  allowedWeekStarts,
  buildProgression,
  clientToday,
  liftKeyOf,
  recentWindowStart,
  weekStartOf
} from "../../services/planning/progression.js";
import {
  liftDecisionBodySchema,
  progressionLiftParamsSchema,
  progressionQuerySchema,
  progressionWeekParamsSchema,
  weekDecisionBodySchema
} from "./validation.js";

/** @typedef {import("../../services/auth/authUserService.js").AuthUser} AuthUser */
/** @typedef {ReturnType<typeof import("../../repositories/progressionDecisionRepository.js").createProgressionDecisionRepository>} ProgressionDecisionRepository */

/**
 * What index.js hands the progression routes; one property per member they read.
 * @typedef {object} ProgressionDeps
 * @property {import("express").RequestHandler} requireAuth Rejects a request with no session.
 * @property {typeof import("../../services/http/apiSchemaService.js").validateBody} validateBody
 * @property {ReturnType<typeof import("../../repositories/userReadRepository.js").createUserReadRepository>["findUserRow"]} findUserRow
 * @property {ReturnType<typeof import("../../repositories/generatedPlanRepository.js").createGeneratedPlanRepository>["findNewestPlan"]} findNewestPlan
 * @property {ProgressionDecisionRepository["listWeekDecisions"]} listWeekDecisions
 * @property {ReturnType<typeof import("../../repositories/workoutSessionRepository.js").createWorkoutSessionRepository>["listProgressionHistory"]} listProgressionHistory
 * @property {ProgressionDecisionRepository["saveDecision"]} saveDecision
 * @property {ProgressionDecisionRepository["removeDecision"]} removeDecision
 */

/**
 * What GET /api/dashboard/progression answers: the week's progression, null
 * when the plan has no saved structure.
 * @typedef {{ progression: ReturnType<typeof buildProgression> }} ProgressionResponse
 */

/**
 * What a PUT or DELETE answer on the progression returns: the week as it now
 * reads, rebuilt from the inputs the answer read before it saved.
 * @typedef {{ progression: ReturnType<typeof buildProgression> }} ProgressionAnsweredResponse
 */

const NO_USER = "User not found.";
const NO_PLAN = "There is no plan with a saved structure to answer for.";
const NO_LIFT = "That lift is not one of this week's lifts.";
const CLOSED_WEEK = "Answers can only be given for this week.";

/**
 * Registers GET /api/dashboard/progression, and PUT and DELETE on
 * /api/dashboard/progression/:weekStart/lifts/:liftKey and
 * /api/dashboard/progression/:weekStart/week, all behind `requireAuth`. Each
 * answers `{ progression }`. From `deps`, `findUserRow` reads the profile note,
 * `findNewestPlan` the plan the dashboard shows first, `listProgressionHistory`
 * the sessions the week is built from, and the three answer functions come from
 * progressionDecisionRepository.js.
 *
 * @param {import("express").Express} app
 * @param {ProgressionDeps} deps
 */
// Every handler here runs behind requireAuth, which sets req.user.
export const registerProgressionRoutes = (app, deps) => {
  const {
    requireAuth,
    validateBody,
    findUserRow,
    findNewestPlan,
    listWeekDecisions,
    listProgressionHistory,
    saveDecision,
    removeDecision
  } = deps;

  // What the week of `today` is built from, apart from its answers: the profile
  // note, the newest plan and the sessions listProgressionHistory reads (every
  // trained week, sets for the window). Undefined when the user row is gone.
  /**
   * @param {string} userId
   * @param {string} today
   */
  const loadInputs = async (userId, today) => {
    const [user, plan, sessions] = await Promise.all([
      findUserRow(userId),
      findNewestPlan({ userId }),
      listProgressionHistory({ userId, since: recentWindowStart(today) })
    ]);
    if (!user) return undefined;
    return { plan, sessions, notes: user.profile.notes };
  };

  // The week of `today` from its inputs and its current answers, or null when
  // the plan has no saved structure.
  /**
   * @param {NonNullable<Awaited<ReturnType<typeof loadInputs>>>} inputs
   * @param {string} userId
   * @param {string} today
   */
  const weekFrom = async (inputs, userId, today) =>
    buildProgression({
      plan: inputs.plan,
      sessions: inputs.sessions,
      decisions: await listWeekDecisions({ userId, weekStart: weekStartOf(today) }),
      today,
      notes: inputs.notes
    });

  // `today` is the client's local date, kept when it is within a day of the
  // server's and replaced otherwise; one that is not a date key is a 400.
  app.get("/api/dashboard/progression", requireAuth, async (req, res) => {
    try {
      const query = validateQuery(req, res, progressionQuerySchema);
      if (!query) return;
      const userId = /** @type {AuthUser} */ (req.user).id;
      const today = clientToday(query.today, new Date());
      const inputs = await loadInputs(userId, today);
      if (!inputs) return res.status(404).json({ error: NO_USER });
      return res.json(
        /** @satisfies {ProgressionResponse} */ ({
          progression: await weekFrom(inputs, userId, today)
        })
      );
    } catch (err) {
      return sendErrorResponse(req, res, err, 500);
    }
  });

  // One handler for all four answers. A week other than the Monday of a date
  // within a day of the server's is a 400, so an old link cannot rewrite
  // history, and a lift the week does not hold is a 404, so no row is stored
  // for it. A body schema saves its decision; without one the answer is removed.
  /**
   * @param {typeof progressionLiftParamsSchema | typeof progressionWeekParamsSchema} paramsSchema
   * @param {typeof liftDecisionBodySchema | typeof weekDecisionBodySchema} [bodySchema]
   * @returns {import("express").RequestHandler}
   */
  const answer = (paramsSchema, bodySchema) => async (req, res) => {
    try {
      const params = validateParams(req, res, paramsSchema);
      if (!params) return;
      // An answer without a body removes the decision.
      const body = bodySchema
        ? validateBody(req, res, bodySchema)
        : /** @type {{ decision?: undefined }} */ ({});
      if (!body) return;
      if (!allowedWeekStarts(new Date()).includes(params.weekStart)) {
        return res.status(400).json({ error: CLOSED_WEEK });
      }

      const userId = /** @type {AuthUser} */ (req.user).id;
      const { weekStart } = params;
      const inputs = await loadInputs(userId, weekStart);
      if (!inputs) return res.status(404).json({ error: NO_USER });
      const week = await weekFrom(inputs, userId, weekStart);
      if (week === null) return res.status(404).json({ error: NO_PLAN });
      // A lift key of spaces alone trims to the week's '', so the path decides.
      const onLift = "liftKey" in params;
      const liftKey = onLift ? liftKeyOf(params.liftKey) : "";
      if (onLift && !week.lifts.some((lift) => lift.key === liftKey)) {
        return res.status(404).json({ error: NO_LIFT });
      }

      if (body.decision)
        await saveDecision({ userId, weekStart, liftKey, decision: body.decision });
      else await removeDecision({ userId, weekStart, liftKey });
      // Only the answers changed, so the week is rebuilt from the same inputs.
      return res.json(
        /** @satisfies {ProgressionAnsweredResponse} */ ({
          progression: await weekFrom(inputs, userId, weekStart)
        })
      );
    } catch (err) {
      return sendErrorResponse(req, res, err, 500);
    }
  };

  const liftPath = "/api/dashboard/progression/:weekStart/lifts/:liftKey";
  const weekPath = "/api/dashboard/progression/:weekStart/week";
  app.put(liftPath, requireAuth, answer(progressionLiftParamsSchema, liftDecisionBodySchema));
  app.delete(liftPath, requireAuth, answer(progressionLiftParamsSchema));
  app.put(weekPath, requireAuth, answer(progressionWeekParamsSchema, weekDecisionBodySchema));
  app.delete(weekPath, requireAuth, answer(progressionWeekParamsSchema));
};
