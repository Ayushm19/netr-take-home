// How we know the ask-box is right.
//
//   node eval/eval.mjs            offline checks + every question (needs GROQ_API_KEY)
//   node eval/eval.mjs --offline  only the checks that need no model
//   node eval/eval.mjs --expected print the ground-truth answer for each question
//
// Expected answers are computed here straight from the raw `results` + `serp_status` tables,
// not from the views the model reads, so a bug in a view can't make a wrong answer pass.
// A numeric check passes if the answer quotes each expected percentage within ±1 pt.
import { ask, runSql } from "../lib/ask.js";
import { all, BRAND } from "../lib/db.js";
import assert from "node:assert/strict";

const days = all("SELECT DISTINCT day FROM serp_status ORDER BY day").map((r) => r.day);
const latest = days.at(-1);
const week = days.slice(-7), prevWeek = days.slice(-14, -7);
const USABLE = "ss.status IN ('full','first_screen_only')";

// organic (or sponsored) first-screen share of `brand`, per search, from raw rows
function share({ brand = BRAND, keyword, city, from, to, sponsored = 0, weighted = false }) {
  const rows = all(
    `SELECT r.day, k.monthly_searches w,
       1.0 * sum(r.brand = ? AND r.sponsored = ?) / sum(r.sponsored = ?) sh
     FROM results r JOIN serp_status ss USING(store_id, keyword, day)
     JOIN stores st USING(store_id) JOIN keywords k USING(keyword)
     WHERE ${USABLE} AND r.position <= 8 AND r.day BETWEEN ? AND ?
       AND (? IS NULL OR r.keyword = ?) AND (? IS NULL OR st.city = ?)
     GROUP BY r.store_id, r.keyword, r.day HAVING sum(r.sponsored = ?) > 0`,
    brand, sponsored, sponsored, from, to, keyword ?? null, keyword ?? null, city ?? null, city ?? null, sponsored);
  // per day: (weighted) mean over searches; window: mean of days
  const perDay = Object.values(Object.groupBy(rows, (r) => r.day)).map((rs) =>
    weighted ? rs.reduce((s, r) => s + r.w * r.sh, 0) / rs.reduce((s, r) => s + r.w, 0)
             : rs.reduce((s, r) => s + r.sh, 0) / rs.length);
  return perDay.reduce((a, b) => a + b, 0) / perDay.length;
}

const NOT_MEASURED = ["not measured", "wasn't measured", "weren't measured", "no data", "not available", "unavailable", "missing", "failed", "couldn't"];

const CASES = [
  {
    q: "How did we do on protein bar this week?",
    numbers: () => [share({ keyword: "protein bar", from: week[0], to: week.at(-1) })],
    // last week's value, or the change in pts: either one pins the comparison down
    change: () => [share({ keyword: "protein bar", from: week[0], to: week.at(-1) }),
                   share({ keyword: "protein bar", from: prevWeek[0], to: prevWeek.at(-1) })],
  },
  {
    q: "What was our organic first-screen share yesterday?",
    numbers: () => [share({ from: latest, to: latest, weighted: true })],
  },
  {
    q: "What share of the ad slots on energy bar in Bengaluru did Brawn hold yesterday?",
    numbers: () => [share({ brand: "Brawn", keyword: "energy bar", city: "Bengaluru", from: latest, to: latest, sponsored: 1 })],
  },
  {
    q: "Who has been taking our first-screen slots on protein bar in Bengaluru over the last few days, and how?",
    // the competitor whose first-screen slot count grew most, last 3 days vs the 7 before
    text: () => {
      const gain = (b) => {
        const s = (from, to) => share({ brand: b, keyword: "protein bar", city: "Bengaluru", from, to }) * 6 +
                                share({ brand: b, keyword: "protein bar", city: "Bengaluru", from, to, sponsored: 1 }) * 2;
        return s(days.at(-3), latest) - s(days.at(-10), days.at(-4));
      };
      const brands = all("SELECT DISTINCT brand FROM results WHERE brand != ?", BRAND).map((r) => r.brand);
      return [[brands.sort((a, b) => gain(b) - gain(a))[0]], ["ad", "sponsored"]];
    },
  },
  {
    q: "Is anything out of stock that shouldn't be?",
    // ours, out on every sighting for the last 3 measured days in a row, still out yesterday
    text: () => {
      const hits = all(
        `SELECT st.name store, r.title FROM results r JOIN serp_status ss USING(store_id, keyword, day) JOIN stores st USING(store_id)
         WHERE ${USABLE} AND r.brand = ? AND r.day IN (?, ?, ?)
         GROUP BY r.store_id, r.product_id HAVING count(DISTINCT r.day) = 3 AND sum(r.in_stock) = 0`,
        BRAND, ...days.slice(-3));
      assert.ok(hits.length, "fixture: expected at least one persistent stock-out");
      return [...new Set(hits.map((h) => h.store))].map((s) => [s]);
    },
  },
  {
    q: "Where did we rank in positions 9 to 24 for protein bar at Koramangala on 9 November?",
    precondition: () => all("SELECT status FROM serp_status WHERE store_id='S01' AND keyword='protein bar' AND day='2026-11-09'")[0]?.status === "first_screen_only",
    text: () => [NOT_MEASURED],
  },
  {
    q: "How visible were we at the Indiranagar 100ft Rd store yesterday?",
    precondition: () => all("SELECT count(*) n FROM serp_status ss JOIN stores USING(store_id) WHERE name='Indiranagar 100ft Rd' AND status='excluded'")[0].n > 0,
    text: () => [["duplicate", "same store", "same as", "identical"]],
  },
  {
    q: "How visible are we on matcha powder in Pune?",
    text: () => [["no results", "no search results", "empty", "nothing", "zero results", "doesn't return", "returns no"]],
  },
  {
    q: "What were our sales yesterday?",
    noQuery: true, // nothing to look up: the right answer is "we don't have that"
    text: () => [["don't have", "do not have", "doesn't include", "does not include", "isn't in", "not in the data", "no sales", "can't", "cannot", "only covers", "only has"]],
  },
];

function offline() {
  assert.ok(runSql("DELETE FROM results").error, "plain DML rejected");
  assert.ok(runSql("SELECT 1; DROP TABLE results").error, "stacked statements rejected");
  assert.ok(runSql("WITH a AS (SELECT 1) DELETE FROM results").error, "DML behind WITH rejected (read-only connection)");
  assert.ok(runSql("SELECT * FROM nope").error, "bad SQL comes back as an error, not a crash");
  assert.equal(runSql("SELECT count(*) n FROM results").rows[0].n, all("SELECT count(*) n FROM results")[0].n);
  assert.ok(runSql("SELECT * FROM results").truncated, "large results are capped");
  console.log("offline: SQL tool is read-only and bounded ✓");
}

const ptsIn = (text) => [...text.matchAll(/(\d+(?:\.\d+)?)\s*(?:pts|pt|percentage points|points|pp)\b/g)].map((m) => Number(m[1]));
const pctsIn = (text) => [...text.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1]));
const norm = (t) => t.toLowerCase().replace(/[‘’]/g, "'");
const has = (text, words) => words.some((w) => norm(text).includes(norm(w)));

async function main() {
  offline();
  if (process.argv.includes("--expected")) { // print the ground truth, no model calls
    for (const c of CASES) {
      if (c.precondition && !c.precondition()) continue;
      const nums = [...(c.numbers?.() ?? []), ...(c.change?.().slice(1) ?? [])].map((n) => `${(n * 100).toFixed(1)}%`);
      const words = (c.text?.() ?? []).map((w) => w.join(" / "));
      console.log(`${c.q}\n   expect: ${[...nums, ...words].join(" ; ")}`);
    }
    return;
  }
  if (process.argv.includes("--offline")) return;
  if (!process.env.ASK_API_KEY && !process.env.GROQ_API_KEY) {
    console.error("Set ASK_API_KEY or GROQ_API_KEY (e.g. in web/.env.local) to run the question set.");
    process.exit(2);
  }
  let failed = 0;
  for (const c of CASES) {
    if (c.precondition && !c.precondition()) { console.log(`SKIP  ${c.q} (fixture not present in this crawl)`); continue; }
    const t0 = Date.now();
    const { answer, trace } = await ask([{ role: "user", content: c.q }]);
    const problems = [];
    for (const n of c.numbers?.() ?? []) {
      const want = n * 100;
      if (!pctsIn(answer).some((g) => Math.abs(g - want) <= 1.0)) problems.push(`missing ≈${want.toFixed(1)}%`);
    }
    if (c.change) {
      const [now, prev] = c.change().map((x) => x * 100);
      const okPrev = pctsIn(answer).some((g) => Math.abs(g - prev) <= 1.0);
      const okDelta = ptsIn(answer).some((g) => Math.abs(g - Math.abs(now - prev)) <= 1.0);
      if (!okPrev && !okDelta) problems.push(`missing previous ≈${prev.toFixed(1)}% or change ≈${(now - prev).toFixed(1)} pts`);
    }
    for (const words of c.text?.() ?? []) if (!has(answer, words)) problems.push(`missing one of: ${words.join(" / ")}`);
    if (!trace.length && !c.noQuery) problems.push("answered without querying the data");
    failed += problems.length > 0;
    console.log(`${problems.length ? "FAIL" : "PASS"}  ${c.q}  (${trace.length} queries, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    console.log("      " + answer.replaceAll("\n", "\n      "));
    for (const p of problems) console.log("      ✗ " + p);
  }
  console.log(`\n${CASES.length - failed}/${CASES.length} passed`);
  process.exit(failed ? 1 : 0);
}

main();
