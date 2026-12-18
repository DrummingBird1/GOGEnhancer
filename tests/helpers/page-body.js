import { readFileSync } from "node:fs";

/**
 * The `<body>` markup of a shipped extension page, without its `<script>` elements, so a test
 * can mount the real page and load the scripts itself. Parsed as HTML rather than stripped with
 * a regex, which would miss forms like `</script >` or `<SCRIPT>`.
 * @param {string} path Absolute path of the HTML file.
 * @returns {string}
 */
export function pageBody(path) {
  const doc = new DOMParser().parseFromString(readFileSync(path, "utf8"), "text/html");
  for (const s of doc.querySelectorAll("script")) s.remove();
  return doc.body.innerHTML;
}
