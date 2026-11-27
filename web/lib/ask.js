// The ask-box: Claude answers in plain English, but every number comes from a SQL query it runs
// against the crawl. Each query is returned with the answer so anyone can check it.
import Anthropic from "@anthropic-ai/sdk";
import { all, BRAND } from "./db.js";

const MODEL = process.env.ASK_MODEL || "claude-opus-5-5";
const MAX_ROWS = 200;
const MAX_STEPS = 12;

const TOOL = {
  name: "run_sql",
  description:
    "Run one read-only SQLite SELECT (or WITH ... SELECT) against the QuickShelf crawl. Returns JSON " +
    `{row_count, rows (first ${MAX_ROWS}), truncated} or {error}. Use it for every number you state.`,
  strict: true,
  input_schema: {
    type: "object",
    properties: {
      purpose: { type: "string", description: "One short line, shown to the user: what this query checks." },
      query: { type: "string", description: "A single SQLite SELECT statement." },
    },
    required: ["purpose", "query"],
    additionalProperties: false,
  },
};

const GUIDE = `You answer a brand manager's questions about how ${BRAND} shows up in search on QuickShelf, a quick-commerce app (10-minute delivery from small dark stores). Answer only from the data, using run_sql. Never estimate, recall or invent a number.

How to read this data
- One "search" = one store x keyword x day: the ranked list a shopper at that store saw. Positions 1-8 are the first screen, the only part that really sells.
- Some slots are sponsored (paid ads: "rented" visibility), the rest organic ("owned"). Report the two separately. Never merge them into one number.
- organic_share = share of the organic first-screen slots a brand holds. sponsored_share = share of the sponsored first-screen slots. Across keywords/stores/cities they are weighted by keyword monthly searches; the views already do this per day. For a multi-day window, average the daily values.
- slot_share (organic + sponsored together) exists only for ranking who took the most slots. Don't present it as a visibility number.
- Not measured is not zero. Only searches with status 'full' or 'first_screen_only' count ('first_screen_only' = positions 9+ missing). 'empty' = the platform genuinely had no results. 'not_measured' / 'excluded' = no trustworthy data: say so, never report it as 0.
- A product is out of stock at a store on a day when every sighting of it that day was out of stock. One day can be noise; several days in a row is a real problem.
- Before blaming competitors for a drop, check stock and ads.

Tables and views
- stores(store_id, name, city, lat, lng)
- keywords(keyword, monthly_searches)
- results(store_id, keyword, day, position, page, product_id, title, brand, price, mrp, in_stock 0/1, sponsored 0/1, crawled_at): raw rows. Join serp_status and keep usable statuses before using.
- serp_status(store_id, keyword, day, status, total, pages_needed, pages_ok, reason): whether each search can be trusted.
- brand_serp(store_id, store_name, city, keyword, searches, day, brand, organic_total, sponsored_total, organic_slots, sponsored_slots, best_organic_pos, oos_slots): one row per brand per usable search, first screen only. organic_slots=0 is a real measured zero. best_organic_pos NULL = not on the first screen organically. Rows with organic_total=0 have no organic slots at all.
- v_daily(brand, day, organic_share, sponsored_share, slot_share, searches_measured): all keywords, stores and cities.
- v_daily_kw_city(brand, keyword, city, day, monthly_searches, organic_share, sponsored_share, slot_share, searches_measured, best_organic_pos)
- v_stock(brand, store_id, store_name, city, day, product_id, title, sightings, oos_sightings, keywords): product x store x day over all measured positions.
- v_coverage(day, searches_expected, first_screen_measured, fully_measured, not_measured, excluded)
- check_log(check_name, severity, message): what the data checks found.
Store-level shares: avg(1.0*organic_slots/organic_total) over brand_serp rows (organic_total>0) for that store.

Answering
- Lead with the answer in 2-5 short sentences. Then stop.
- Percentages with one decimal; changes in "pts". Say which day or window you used, with dates.
- Mention data gaps only when they affect this answer.
- If the question needs data we don't have (sales, revenue, other apps, reasons nobody measured), say so plainly.
- Plain text only, no markdown tables or headings.`;

function system() {
  const [{ first, last }] = all("SELECT min(day) AS first, max(day) AS last FROM serp_status");
  const notes = all("SELECT severity, message FROM check_log").map((r) => `- [${r.severity}] ${r.message}`).join("\n");
  return `${GUIDE}

Dates
- Data covers ${first} to ${last} (year 2026). Today's report is about ${last}: "yesterday" means ${last}.
- "This week" = the 7 days ending ${last}, compared with the 7 days before. "Recently" = the last 3 days.

What the data checks found (apply these when relevant)
${notes || "- nothing"}`;
}

export function runSql(query) {
  const q = String(query ?? "").trim().replace(/;\s*$/, "");
  if (!/^(select|with)\b/i.test(q) || q.includes(";"))
    return { error: "Only a single SELECT statement is allowed." };
  try {
    const rows = all(q);
    return { row_count: rows.length, rows: rows.slice(0, MAX_ROWS), truncated: rows.length > MAX_ROWS };
  } catch (e) {
    return { error: String(e.message) };
  }
}

/** history: [{role: "user"|"assistant", content: string}], ending with the user's question. */
export async function ask(history) {
  const client = new Anthropic(); // ANTHROPIC_API_KEY from the environment
  const messages = history.map((m) => ({ role: m.role, content: String(m.content) }));
  const trace = [];
  const sys = system();
  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default", // if a safety classifier declines, the API retries on a fallback model
      output_config: { effort: "medium" },
      system: sys,
      tools: [TOOL],
      messages,
    });
    if (res.stop_reason === "refusal") return { answer: "I can't help with that one.", trace };
    const uses = res.content.filter((b) => b.type === "tool_use");
    if (!uses.length || res.stop_reason === "end_turn") {
      const answer = res.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
      return { answer: answer || "I couldn't produce an answer.", trace };
    }
    messages.push({ role: "assistant", content: res.content });
    messages.push({
      role: "user",
      content: uses.map((u) => {
        const out = runSql(u.input?.query);
        trace.push({ purpose: u.input?.purpose, sql: u.input?.query, ...out, rows: out.rows?.slice(0, 20) });
        return { type: "tool_result", tool_use_id: u.id, content: JSON.stringify(out), is_error: Boolean(out.error) };
      }),
    });
  }
  return { answer: "That took more queries than I allow for one question. Try asking something narrower.", trace };
}
