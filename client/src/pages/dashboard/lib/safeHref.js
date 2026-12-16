/**
 * The check on a link before the dashboard renders it as an `<a href>`: saved
 * exercise videos, recipe links and wger reference videos.
 */

/**
 * `url`, trimmed, when it parses as an http or https URL, else "". A
 * javascript: or data: URL, a relative path and anything that is not a string
 * all give "", so a caller renders no link.
 * @param {unknown} url
 */
export const safeHref = (url) => {
  if (typeof url !== "string") return "";
  const text = url.trim();
  if (!text) return "";
  try {
    const { protocol } = new URL(text);
    return protocol === "http:" || protocol === "https:" ? text : "";
  } catch {
    return "";
  }
};
