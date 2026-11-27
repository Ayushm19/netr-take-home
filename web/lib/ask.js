// The ask-box: Claude answers in plain English, but every number comes from a SQL query it runs
// against the crawl. Each query is returned with the answer so anyone can check it.
import { all, BRAND } from "./db.js";

// Any OpenAI-compatible endpoint works; defaults to Groq. Keys come only from the environment.
const BASE_URL = process.env.ASK_BASE_URL || "https://api.groq.com/openai/v1";
const MODEL = process.env.ASK_MODEL || "openai/gpt-oss-120b";
// ASK_API_KEY for any provider; the GROQ_* names are what this repo ships with. Tried in order.
const KEYS = [process.env.ASK_API_KEY, process.env.GROQ_API_KEY, process.env.GROQ_FALLBACK_API_KEY].filter(Boolean);
const MAX_ROWS = 40; // small: free-tier Groq caps a whole request at ~8k tokens
const MAX_STEPS = 12;

const TOOL = { type: "function", function: {
  name: "run_sql",
  description:
    "Run one read-only SQLite SELECT (or WITH ... SELECT) against the QuickShelf crawl. Returns JSON " +
    `{row_count, rows (first ${MAX_ROWS}), truncated} or {error}. Use it for every number you state.`,
  strict: true,
  parameters: {
    type: "object",
    properties: {
      purpose: { type: "string", description: "One short line, shown to the user: what this query checks." },
      query: { type: "string", description: "A single SQLite SELECT statement." },
    },
    required: ["purpose", "query"],
    additionalProperties: false,
  },
} };

const GUIDE = `You answer a brand manager's questions about how ${BRAND} shows up in search on QuickShelf, a quick-commerce app (10-minute delivery from small dark stores). Answer only from the data, using run_sql. Never estimate, recall or invent a number.

How to read this data
- One "search" = one store x keyword x day: the ranked list a shopper at that store saw. Positions 1-8 are the first screen, the only part that really sells.
- Some slots are sponsored (paid ads: "rented" visibility), the rest organic ("owned"). Report the two separately. Never merge them into one number.
- organic_share = share of the organic first-screen slots a brand holds. sponsored_share = share of the sponsored first-screen slots. Across keywords/stores/cities they are weighted by keyword monthly searches; the views already do this per day. For a multi-day window, average the daily values.
- slot_share (organic + sponsored together) exists only for ranking who took the most slots. Don't present it as a visibility number.
- Not measured is not zero. Only searches with status 'full' or 'first_screen_only' count ('first_screen_only' = positions 9+ missing). 'empty' = the platform genuinely had no results. 'not_measured' / 'excluded' = no trustworthy data: say so and give serp_status.reason (e.g. which store it duplicates), never report it as 0.
- A product is out of stock at a store on a day when every sighting of it that day was out of stock. One day can be noise; several days in a row is a real problem.
- Before blaming competitors for a drop, check stock and ads.

Tables and views
- stores(store_id, name, city, lat, lng): name is the neighbourhood the store serves (e.g. "Koramangala"), city is e.g. "Bengaluru". Users usually mean a store when they name a neighbourhood.
- keywords(keyword, monthly_searches)
- results(store_id, keyword, day, position, page, product_id, title, brand, price, mrp, in_stock 0/1, sponsored 0/1, crawled_at): raw rows. Join serp_status and keep usable statuses before using.
- serp_status(store_id, keyword, day, status, total, pages_needed, pages_ok, reason): whether each search can be trusted.
- brand_serp(store_id, store_name, city, keyword, searches, day, brand, organic_total, sponsored_total, organic_slots, sponsored_slots, best_organic_pos, oos_slots): one row per brand per usable search, first screen only. organic_slots=0 is a real measured zero. best_organic_pos NULL = not on the first screen organically. Rows with organic_total=0 have no organic slots at all.
- v_daily(brand, day, organic_share, sponsored_share, slot_share, searches_measured): all keywords, stores and cities.
- v_daily_kw(brand, keyword, day, monthly_searches, organic_share, sponsored_share, slot_share, searches_measured, best_organic_pos): one keyword, all cities. Use this for a keyword question with no city.
- v_daily_city(brand, city, day, organic_share, sponsored_share, slot_share, searches_measured): one city, all keywords.
- v_daily_kw_city(brand, keyword, city, day, monthly_searches, organic_share, sponsored_share, slot_share, searches_measured, best_organic_pos)
- v_stock(brand, store_id, store_name, city, day, product_id, title, sightings, oos_sightings, keywords): product x store x day over all measured positions.
- v_oos_now(brand, store_id, store_name, city, product_id, title, oos_since, days_out, last_in_stock, keywords): what is out of stock right now (on the latest day) and for how many measured days in a row. days_out >= 3 is a real problem; 1-2 is usually noise. Use this for "out of stock" questions.
- v_coverage(day, searches_expected, first_screen_measured, fully_measured, not_measured, excluded)
- check_log(check_name, severity, message): what the data checks found.
Store-level shares: avg(1.0*organic_slots/organic_total) over brand_serp rows (organic_total>0) for that store.

Answering
- Use the view that matches the question's scope exactly (v_daily / v_daily_kw / v_daily_city / v_daily_kw_city). Never average rows of a finer view to get a coarser one: that weights cities wrongly.
- "How did we do / how are we doing" = organic share and sponsored share for the window, each given as "X% vs Y% the week before (change in pts)", i.e. both values and the change.
- Aggregate in SQL (GROUP BY, avg, sum) rather than pulling many rows: results are capped at ${MAX_ROWS} rows.
- Lead with the answer in 2-5 short sentences. Then stop.
- Percentages with one decimal; changes in "pts". Say which day or window you used, with dates written like "8–14 Nov" (the year is 2026; never write another year).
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
  const messages = [{ role: "system", content: system() },
                    ...history.map((m) => ({ role: m.role, content: String(m.content) }))];
  const trace = [];
  for (let step = 0; step < MAX_STEPS; step++) {
    const msg = await chat({ model: MODEL, messages, tools: [TOOL], tool_choice: "auto", temperature: 0,
      ...(MODEL.includes("gpt-oss") ? { reasoning_effort: "medium" } : {}) }); // gpt-oss only; others may reject it
    const calls = msg.tool_calls || [];
    if (!calls.length) return { answer: (msg.content || "").replaceAll("**", "").trim() || "I couldn't produce an answer.", trace };
    messages.push({ role: "assistant", content: msg.content || "", tool_calls: calls });
    for (const c of calls) {
      let input = {};
      try { input = JSON.parse(c.function.arguments || "{}"); } catch { /* bad JSON -> runSql reports it */ }
      const out = runSql(input.query);
      trace.push({ purpose: input.purpose, sql: input.query, ...out, rows: out.rows?.slice(0, 20) });
      messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(out) });
    }
  }
  return { answer: "That took more queries than I allow for one question. Try asking something narrower.", trace };
}

export class AskError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// OpenAI-compatible chat call. Tries each key in turn: a rate-limited, revoked or failing key falls
// through to the next one; a bad request (our fault) does not.
async function chat(body) {
  if (!KEYS.length) throw new AskError(503, "No model key set: put ASK_API_KEY (or GROQ_API_KEY) in web/.env.local.");
  let last;
  for (let round = 0; round < 4; round++) {
    for (const key of KEYS) {
      const res = await fetch(`${BASE_URL}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
      });
      if (res.ok) return (await res.json()).choices[0].message;
      last = new AskError(res.status, `model API ${res.status}: ${(await res.text()).slice(0, 300)}`);
      if (![401, 403, 429].includes(res.status) && res.status < 500) throw last;
      last.wait = Number(res.headers.get("retry-after")) || 2;
    }
    await new Promise((r) => setTimeout(r, Math.min(30, last.wait) * 1000)); // every key limited: wait it out
  }
  throw last;
}
