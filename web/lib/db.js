// Read-only access to the crawl. The page and the ask-box both read through here.
import { DatabaseSync } from "node:sqlite";
import path from "node:path";

export const BRAND = process.env.BRAND || "Peakfuel";
const FILE = process.env.QS_DB || path.resolve(process.cwd(), "..", "data", "quickshelf.db");

let db;
export function all(sql, ...params) {
  db ??= new DatabaseSync(FILE, { readOnly: true }); // readOnly: the ask-box's SQL can't write, whatever it sends
  return db.prepare(sql).all(...params);
}
