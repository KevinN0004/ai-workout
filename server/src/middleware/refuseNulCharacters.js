/**
 * Refuses a NUL character (U+0000) in a request's URL or JSON body with a 400.
 * Postgres text cannot hold one, so a NUL that reached a query answered 500 and
 * was reported as a server error; index.js mounts both ahead of every route.
 */

// Built from its code, so the source holds no NUL byte or escape for a tool to mangle.
const NUL = String.fromCharCode(0);

/** The error both refusals answer. */
export const NUL_REFUSED_MESSAGE = "Text cannot contain a NUL character.";

/**
 * A JSON.parse reviver, for express.json, that throws on a key or a string value
 * holding NUL. body-parser answers the throw as a 400 that carries its message.
 * Every other value is returned as JSON.parse gave it.
 * @param {string} key
 * @param {unknown} value
 */
export const refuseNulInJson = (key, value) => {
  if (key.includes(NUL) || (typeof value === "string" && value.includes(NUL))) {
    throw new SyntaxError(NUL_REFUSED_MESSAGE);
  }
  return value;
};

/**
 * Answers 400 to a request whose URL holds `%00`, the one way to encode NUL in a
 * path or query, before Express decodes it into a param or a query value. A URL
 * cannot carry a raw NUL: Node refuses the request first.
 * @type {import("express").RequestHandler}
 */
export const refuseNulInUrl = (req, res, next) => {
  if (req.originalUrl.includes("%00")) {
    res.status(400).json({ error: NUL_REFUSED_MESSAGE });
    return;
  }
  next();
};
