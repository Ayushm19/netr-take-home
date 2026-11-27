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

export function zepto(brand = "Pintola") {
  if (!existsSync(/*turbopackIgnore: true*/ FILE)) return null; // read at request time, not bundled
  const rows = parseCsv(readFileSync(/*turbopackIgnore: true*/ FILE, "utf8"));
  const short = (l) => l.split(",")[0].replace(/ \(.*\)/, "");
  const localities = [...new Set(rows.map((r) => short(r.locality)))];
  const keywords = [...new Set(rows.map((r) => r.keyword))];
  const ours = rows.filter((r) => r.brand.toLowerCase().startsWith(brand.toLowerCase()));
  const byKw = {};
  for (const r of ours) {
    const cell = ((byKw[r.keyword] ??= {})[short(r.locality)] ??= { best: Infinity, firstScreen: 0, units: 0 });
    const p = Number(r.position);
    cell.best = Math.min(cell.best, p);
    if (p <= 8) { cell.firstScreen++; cell.units += Number(r["units available"]) || 0; }
  }
  return {
    brand, rows: rows.length, localities, keywords,
    stores: new Set(rows.map((r) => r.store_id)).size,
    crawledAt: rows.map((r) => r.crawled_at).sort()[0],
    outOfStock: rows.filter((r) => r["in stock"] === "no").length,
    sponsored: rows.filter((r) => r.sponsored === "yes").length,
    table: Object.entries(byKw).sort(([, a], [, b]) => Math.min(...Object.values(a).map((c) => c.best)) - Math.min(...Object.values(b).map((c) => c.best))),
  };
}
