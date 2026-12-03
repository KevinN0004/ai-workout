// The CSRF token for the server's integration tests: what GET /api/csrf-token
// answers for a supertest agent's session, sent back with each write.

/**
 * The token `agent`'s session holds. Written without a branch, because this
 * file counts toward the server's coverage although only tests call it.
 * @param {ReturnType<typeof import("supertest").agent>} agent
 */
export const getCsrf = async (agent) => String((await agent.get("/api/csrf-token")).body.csrfToken);
