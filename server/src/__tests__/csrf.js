// The CSRF token for the server's integration tests: what GET /api/csrf-token
// reads back from a supertest agent's cookie jar, sent with each write.

/**
 * The CSRF token in `agent`'s cookie jar, as GET /api/csrf-token reads it back.
 * Written without a branch, because this file counts toward the server's
 * coverage although only tests call it.
 * @param {ReturnType<typeof import("supertest").agent>} agent
 */
export const getCsrf = async (agent) => String((await agent.get("/api/csrf-token")).body.csrfToken);
