// Read-only access to the crawl. The page and the ask-box both read through here.
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import path from "node:path";

export const BRAND = process.env.BRAND || "Peakfuel";
export const ROOT = path.resolve(process.cwd(), ".."); // the repo; the web app runs from web/
// Deployed (Vercel) the site can't reach the crawler or the mock, so it serves a read-only snapshot of
// the checked crawl that ships with it (npm run snapshot). Locally it reads the live database.
export const READ_ONLY = Boolean(process.env.VERCEL) || process.env.QS_READONLY === "1";
export const FILE = process.env.QS_DB ||
  (READ_ONLY ? path.join(process.cwd(), "data", "snapshot.db") : path.join(ROOT, "data", "quickshelf.db"));

// One read-only connection for the whole server (pages and API routes are bundled separately, so a
// module-level variable would give each its own). readOnly: the ask-box's SQL can't write, whatever it sends.
const g = globalThis;
export function all(sql, ...params) {
  g.__qsDb ??= new DatabaseSync(FILE, { readOnly: true });
  // node:sqlite rows have a null prototype, which React refuses to pass to client components
  return g.__qsDb.prepare(sql).all(...params).map((r) => ({ ...r }));
}

/** Drop the cached connection; the next query reopens it. */
export function closeDb() {
  g.__qsDb?.close();
  g.__qsDb = undefined;
}

/** True once a crawl has finished and the checks have run: the page only ever shows checked data. */
export function hasData() {
  if (!existsSync(/*turbopackIgnore: true*/ FILE)) return false;
  try {
    return all("SELECT count(*) AS n FROM serp_status")[0].n > 0;
  } catch {
    return false; // file exists but the checks haven't built their tables yet
  }
}
