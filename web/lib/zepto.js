// Part 1's Zepto CSV, summarised for the home page. Null if the crawl hasn't been run.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const FILE = process.env.ZEPTO_CSV || path.resolve(process.cwd(), "..", "zepto", "zepto_search.csv");

function parseCsv(text) { // RFC 4180: product names contain commas and quotes
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n") { row.push(f.replace(/\r$/, "")); rows.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows;
  return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const FIRST_SCREEN = 8; // same cut as QuickShelf; Zepto's web grid shows about this many before a scroll

export function zepto(brand = "Pintola", file = FILE) {
  if (!existsSync(/*turbopackIgnore: true*/ file)) return null; // read at request time, not bundled
  const rows = parseCsv(readFileSync(/*turbopackIgnore: true*/ file, "utf8"));
  for (const r of rows) r.brand = r.brand.replace(/[\u200b-\u200f]/g, "").trim(); // Zepto sends a stray direction mark on some names
  const short = (l) => l.split(",")[0].replace(/ \(.*\)/, "");
  const localities = [...new Set(rows.map((r) => short(r.locality)))];
  const keywords = [...new Set(rows.map((r) => r.keyword))];
  // a brand picked from the list matches exactly; anything typed matches brands starting with it
  const b = brand.trim().toLowerCase();
  const exact = rows.some((r) => r.brand.toLowerCase() === b);
  const isOurs = (r) => (exact ? r.brand.toLowerCase() === b : r.brand.toLowerCase().startsWith(b));
  const ours = rows.filter(isOurs);
  const byKw = {};
  for (const r of ours) {
    const cell = ((byKw[r.keyword] ??= {})[short(r.locality)] ??= { best: Infinity, firstScreen: 0, units: 0, ads: 0, oos: 0, n: 0, top: "" });
    cell.n++;
    const p = Number(r.position);
    if (p < cell.best) { cell.best = p; cell.top = r.product; }
    if (r["in stock"] === "no") cell.oos++;
    if (p <= FIRST_SCREEN) {
      cell.firstScreen++; cell.units += Number(r["units available"]) || 0;
      if (r.sponsored === "yes") cell.ads++;
    }
  }
  // owned vs rented, kept apart: our share of the organic first-screen slots, and of the ad slots
  const first = rows.filter((r) => Number(r.position) <= FIRST_SCREEN);
  const share = (sp) => {
    const all = first.filter((r) => (r.sponsored === "yes") === sp);
    return all.length ? all.filter(isOurs).length / all.length : null;
  };
  // per brand: how many product listings, and in how many of the searches it showed up at all
  const counts = {}, seenIn = {};
  for (const r of rows) if (r.brand) {
    counts[r.brand] = (counts[r.brand] ?? 0) + 1;
    (seenIn[r.brand] ??= new Set()).add(r.locality + "|" + r.keyword);
  }
  return {
    brand, rows: rows.length, localities, keywords,
    stores: new Set(rows.map((r) => r.store_id)).size,
    crawledAt: rows.map((r) => r.crawled_at).sort()[0],
    outOfStock: rows.filter((r) => r["in stock"] === "no").length,
    sponsored: rows.filter((r) => r.sponsored === "yes").length,
    found: ours.length,
    searches: localities.length * keywords.length,
    onFirstScreen: new Set(ours.filter((r) => Number(r.position) <= FIRST_SCREEN).map((r) => r.locality + "|" + r.keyword)).size,
    organicShare: share(false), adShare: share(true),
    brands: Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n, searches: seenIn[name].size })),
    table: Object.entries(byKw).sort(([, a], [, b]) => Math.min(...Object.values(a).map((c) => c.best)) - Math.min(...Object.values(b).map((c) => c.best))),
  };
}
