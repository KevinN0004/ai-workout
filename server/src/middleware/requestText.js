/**
 * Keeps text Postgres cannot store out of a request: a NUL (U+0000) in the URL or
 * a JSON body is refused with a 400, and a lone UTF-16 surrogate in a JSON string
 * becomes U+FFFD. Either one answered 500 from a query; index.js mounts both first.
 */

// Built from its code, so the source holds no NUL byte or escape for a tool to mangle.
const NUL = String.fromCharCode(0);

/** The error both refusals answer. */
export const NUL_REFUSED_MESSAGE = "Text cannot contain a NUL character.";

/**
 * A JSON.parse reviver, for express.json, that throws on a key or a string value
 * holding NUL; body-parser answers the throw as a 400 that carries its message.
 * A string holding half of a surrogate pair, which Postgres refuses in a json
 * column, comes back with U+FFFD for each half, as a text column already stores
 * it. A key is left as it is: the routes copy named fields, never a key. Every
 * other value is returned as JSON.parse gave it.
 * @param {string} key
 * @param {unknown} value
 */
export const reviveRequestText = (key, value) => {
  if (key.includes(NUL)) throw new SyntaxError(NUL_REFUSED_MESSAGE);
  if (typeof value !== "string") return value;
  if (value.includes(NUL)) throw new SyntaxError(NUL_REFUSED_MESSAGE);
  return value.toWellFormed();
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
