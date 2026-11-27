# Netr take-home: QuickShelf pipeline + Zepto crawl

- **Part 1 (Zepto):** [`zepto/`](zepto/). The CSV, the crawler, sample raw responses, and the half-page write-up are in [`zepto/README.md`](zepto/README.md). Every result comes from direct calls to Zepto's own API. A browser is used only to obtain the session cookie that Zepto's bot check issues: either your own browser (paste it once) or `--browser`, where the crawler opens Chrome itself.
- **Part 2 (QuickShelf, brand Peakfuel):** a crawler, SQLite storage, checks, a Next.js morning page, and an ask-box.

## How to run Part 2

You need Python 3.10+ (standard library only) and Node 22.13+ (tested on 24; the page reads SQLite with Node's built-in `node:sqlite`).

```bash
python quickshelf_mock.py                  # terminal 1: the mock on :8765
python pipeline/crawl.py                   # terminal 2: crawl all 14 days into data/quickshelf.db (a few minutes)
python pipeline/checks.py                  # decide what can be trusted; build the tables the page reads
cd web && npm install
echo GROQ_API_KEY=gsk_... > .env.local     # the ask-box's model key, read from the environment
npm run dev                                # http://localhost:3000/report is the morning page
```

`/report` is "the one page" the brief asks for. `/` is a short overview of the product, built from the same live data.

- **Storage:** SQLite at `data/quickshelf.db`.
  - `crawl.py` creates it and writes every page there: the raw body, the parsed rows and a status.
  - The checks, the page and the ask-box all read from it, and only from it.
  - It isn't committed. You build it by running the crawler, and a committed copy would make the kill-and-restart test meaningless, because there'd be nothing left to fetch.

- **Kill and restart, from the terminal:** stop `crawl.py` at any point (Ctrl-C or kill -9) and run it again. It prints `N pages already stored` and fetches only what's missing. Then rerun `checks.py`.
- **Kill and restart, from the page:** the crawler panel at the top of `/report` does the same. It's also what you see on a fresh clone, before there's any data.
  - **Start crawl / Resume crawl:** runs `pipeline/run.py`, which is `crawl.py` then `checks.py`.
  - **Kill crawler:** a hard kill, like kill -9, so nothing gets a chance to save.
  - **Start over:** empties the database.
  - **The panel shows** live progress and the crawler's own log. After a kill, the next run's first line reads `pass 1: … (N pages already stored)`.
  - **Tested:** killed at 216 pages; the resumed run fetched 2,206 pages and skipped the 216 it already had.
- **Tests:** `python -m unittest discover tests -v` (12 tests, about 3.5 min). They start their own mocks on free ports.
- **Ask-box eval:** `cd web && npm run eval` runs 9 questions with known answers (`--offline` runs only the checks that need no model; `--expected` prints the answers it compares against).
- **Model (bring your own key):**
  - The ask-box talks to any OpenAI-compatible chat API. The key always comes from the environment.
  - The default is Groq with `openai/gpt-oss-120b`: `GROQ_API_KEY=...`.
  - Another provider: set `ASK_API_KEY`, `ASK_BASE_URL` and `ASK_MODEL`. For example `ASK_BASE_URL=https://api.openai.com/v1` and an OpenAI model. Only Groq has been tested here.
  - `GROQ_FALLBACK_API_KEY` is optional. A second key is tried when the first is rate-limited or rejected.
- **Other environment variables:** `BRAND` (default Peakfuel) and `QS_DB` (default `data/quickshelf.db`).

## How it fits together

```
quickshelf_mock ──► pipeline/crawl.py ──► data/quickshelf.db ──► pipeline/checks.py ──► serp_status, check_log,
                     (raw pages + results)                       (trust decisions)       brand_serp, v_* views
                                                                                              │
                                                web/ (Next.js) ◄──────────────────────────────┘
                                                 ├─ morning page  (lib/morning.js)
                                                 └─ ask-box       (lib/ask.js: model + read-only SQL tool)
```

## Main choices, and why

**Crawler** ([pipeline/crawl.py](pipeline/crawl.py))
- **Resume:** it plans its work from the database, not from a checkpoint file.
  - Each page is written in one transaction: the raw body, the parsed rows, and a status of `ok` or `failed`. A kill can never leave half a page behind.
  - On restart it fetches page 1 for any search whose total it doesn't know yet, then the pages still missing. Nothing else is needed for resume.
- **It trusts the documented contract, not the HTTP status.** Every 200 is checked:
  - `store_id` and the keyword are echoed back correctly;
  - `total` is present;
  - the result count fits the page;
  - `has_next` agrees with `total`;
  - positions are correct.

  This is how it catches the silent failures, such as an empty 200 with no `total`, or another store's data. The crawler doesn't know how the mock misbehaves. It only knows what a correct answer looks like.
- **Rate limits and retries:**
  - A client-side token bucket keeps it under the documented limit.
  - A 429 is waited out (honouring `Retry-After`) and doesn't count as a failed attempt.
  - Any other failure gets 4 quick tries with jittered back-off. Then it moves on and retries the page in a second pass.
  - A page that is down all day (2026-11-09) therefore costs seconds, not minutes. It is recorded as `failed`, never as empty.
- **6 workers, not 16.** I measured this. The mock's listen backlog is 5, and above about 6 concurrent connections, requests wait on TCP SYN retries (0.5–1s each). More threads made the crawl slower.

**Storage:** SQLite, in WAL mode, one file. Everything reads from it: the checks in Python, the page and the ask-box through Node's built-in `node:sqlite`, opened read-only. Raw page bodies are kept for audit. There's no server to run.

**Checks** ([pipeline/checks.py](pipeline/checks.py)) run before anything is shown. They give every store × keyword × day a status:

| status | meaning | shown as |
|---|---|---|
| `full` | every page fetched and valid | measured |
| `first_screen_only` | page 1 fine, later pages failed | positions 1–8 measured, 9+ "not measured" |
| `empty` | the platform really returned nothing | a measured empty shelf |
| `not_measured` | fetch failed, or a suspicious empty | a gap, never 0 |
| `excluded` | duplicate store, or data for the wrong store | left out, with the reason |

All of these are decided from the data, not from the mock's config:
- **Duplicate stores:** two store ids whose page 1 (products, stock and prices) matches on 80% or more of days are the same store. S07 duplicates S03, so S07 is excluded so it isn't counted twice. If they match on only some days, both are excluded for those days.
- **Moved store:** a response whose `store_id` doesn't match the store requested.
- **Real empties versus broken empties:** a search that is empty every day is a real empty shelf (matcha powder in Pune). One that is empty on some days but not others is treated as not measured.
- **Coverage:** every day's coverage is checked, and the gaps are written in plain words to `check_log`. The page and the ask-box both show them.

**Metrics** (following BACKGROUND.md)
- Only the first screen counts: positions 1–8.
- Organic share ("owned") and sponsored share ("rented") are always reported separately.
- Across keywords and cities, each search is weighted by its keyword's monthly searches. Stores count equally, since we have no per-store traffic.
- A window is the average of its daily values, so a day with less coverage doesn't skew it.
- "Who took my slots" ranks competitors by organic and sponsored slots together, because the Bengaluru protein-bar loss was Brawn buying every ad slot. That combined number is never shown as a visibility figure.

**The web app** ([web/app/](web/app/)) has two pages, and every number on them is read from the database (or the Zepto CSV) when the page loads.

- **`/report`, the morning page** ([report/page.js](web/app/report/page.js)): a dashboard built for a 30-second read.
  - **City tabs:** All cities, Bengaluru, Pune. Every tile recomputes for the city.
  - **Owned and rented share:** each has a daily chart against the top rival, drawn as a dashed line. Unmeasured days are gaps, and you can hover to read any day.
  - **"What to do today":** generated from the findings: restock X at Y, defend a keyword where a rival bought the ads, check stock behind a loss.
  - **Where we lost ground:** each loss with before/now bars, ranked by how much of the overall drop it explains.
  - **Further tiles:** a gauge of who owns the first screen; stock-outs; competitors; and what was and wasn't measured, by day.
  - **The ask-box** floats in the corner. It opens from the button, from any `#ask` link, or by pressing `/`.
- **`/`, the home page:** what the product is, shown with its own live data:
  - a hero whose live mini-dashboard tilts into place, with floating cards (the top restock action, and a chat card typing real questions);
  - today's five findings as a swipe deck;
  - a coverage chart where "not measured" is visibly a gap;
  - Pintola's positions from the Part 1 Zepto crawl.
- **Design:**
  - Manrope with an italic Instrument Serif accent, mono labels, and fixed-width figures for every number.
  - Colour carries meaning: green for owned, amber for rented, red only for losses, and grey shades for rivals.
  - **The navbar** is full-width and borderless at the top, and tightens into a blurred pill once you scroll.
  - **The theme** is a pendant lamp in the corner. Dark mode (the default) has the bulb off: "pull for the lights". In light mode the bulb glows and lights the page: "pull to switch off". The cord can be dragged, clicked or pressed with Enter. The theme is set before first paint, so there's no flash.
  - **The footer** is always dark, with a shelf price-tag showing today's organic share swinging over the wordmark.
  - Every interaction works by keyboard. Reduced motion is respected. Tables scroll sideways on a phone instead of crushing their columns.
  - No UI, chart or animation libraries: plain React, SVG and CSS.

**Ask-box** ([web/lib/ask.js](web/lib/ask.js))
- **Every number comes from a query.** The model can't state a number it didn't get from a SQL query.
  - It has one tool, `run_sql`. It takes a single `SELECT` against a read-only connection, and results are capped.
  - The system prompt explains how to read the data (owned vs rented, not measured ≠ 0, which view fits which question) and includes the current `check_log`.
- **The working is shown:** each answer has a "How I got this" section listing every query, its purpose, and the rows it returned. The brand manager can check any number.
- **Pre-built views** cover every scope a question can have (all, keyword, city, keyword × city, out of stock right now). The model picks a view rather than writing aggregation logic. Its early mistakes were exactly that kind: averaging per-city rows, and counting days out of stock rather than a run of days.

**How I know its answers are right** ([web/eval/eval.mjs](web/eval/eval.mjs))
- The expected answers are computed from the raw `results` table plus `serp_status`, **not** from the views the model reads, so a bug in a view can't make a wrong answer pass.
- There are 9 questions. Numeric ones must quote the right percentage to within ±1 pt. The rest must name the right thing:
  - the rival (Brawn), and that it gained through ads;
  - the stores that are out of stock;
  - "not measured" for 11-09 positions 9+;
  - the duplicate store;
  - "empty" for matcha powder in Pune;
  - "we don't have sales data".
- Any answer with a number but no query fails.
- Offline checks cover the guardrails: DML rejected, stacked statements rejected, DML hidden behind a `WITH` blocked by the read-only connection, bad SQL returned as an error, caps applied.
- The last run was **9/9**. Output is in [web/eval/last_run.txt](web/eval/last_run.txt).

**Tests** ([tests/test_pipeline.py](tests/test_pipeline.py))
- This is the only code that decodes the mock's config, and it uses it only as ground truth.
- **Default mock:** stored rows match the mock's own `serp()` exactly; the duplicate store, the broken day, real empties, the hero stock-out and the competitor push are all detected.
- **Different seed, with the moved store turned on:**
  - a new duplicate pair;
  - a new broken day and different stores;
  - a different empty keyword;
  - stores S05 and S06 serving S01's data from 11-04.

  The checks have to catch all of it with no hints. They do, and they don't flag S07, which in that run is a genuinely separate store.
- **Kill test:** runs the shipped mock at its real rate, kills the crawler with SIGKILL after 120 or more pages, and restarts it. It asserts that nothing stored is fetched again, that the 429s were waited out, and that the result is complete and exact.

## What I left out

- **Accounts, deployment, multi-brand switching in the UI.** `BRAND` is an environment variable.
- **Store-level traffic weighting.** The data has none, so stores count equally. With order or traffic data per store, it's one change to the `SHARE` SQL.
- **Charting libraries.** The sparklines are about 20 lines of SVG.
- **Streaming in the ask-box.** Answers take 2–25s. Streaming would feel faster but adds code.
- **A scheduler.** The crawler is idempotent per day, so cron can run it.
- **Price and discount tracking.** The data has it, but the brief's questions are about visibility and stock.

## Running it every night: 40 stores × 150 keywords × 4 runs a day

**The volume:** 40 × 150 × 4 = **24,000 searches** a day, up to about 72,000 pages (18,000 per run). At the mock's 12 requests a second per client, one run takes about 25 minutes. That's fine, but these change:

1. **A run id instead of a day.** Today the key is (store, keyword, day). It becomes (store, keyword, run_ts). "Resume" means finishing the current run, and the checks compare runs as well as days.
2. **Priority instead of a flat queue.** Page 1 for every search first; the first screen is what matters. Deeper pages come only if time allows. The coverage check already reports a `first_screen_only` search honestly.
3. **Per-store limits and workers, on more than one IP or session where that's allowed.** Spread each run over its window instead of sending everything at once. Alert when a run's coverage drops below a threshold, instead of finding out in the morning.
4. **Storage:**
   - Postgres, or DuckDB with Parquet files partitioned by day, instead of a single SQLite file.
   - Raw responses go to object storage, keyed by run, store, keyword and page.
   - `brand_serp` and the daily views become tables built incrementally after each run, rather than rebuilt from scratch (the rebuild takes 1s now; at 4× and with 150 keywords it would grow).
5. **Checks per run, plus over time:** for example a store whose result set suddenly matches another store's, or a keyword whose total collapses overnight. The trust table stays the only gate in front of the page.
6. **Ask-box:** the same tool, pointed at the pre-aggregated tables. Add per-question logging, and put real questions from brand managers back into the eval set.

**For a real platform like Zepto**, the hard part isn't volume, it's access: bot checks, sessions that expire, and terms of use. See [zepto/README.md](zepto/README.md). At this scale I'd want a sanctioned route (a data partnership, or the brand's own platform dashboards and exports) before building more crawling.

## Where I disagreed with the AI's code

I built this with Claude (Claude Code). Where I overrode it, or where its first version was wrong and we changed it:

- **The decoded mock config is used only in tests.** The AI decoded the mock's hidden config early on. I ruled that the pipeline must never read it. Every check has to work from the data alone, and a test with a different seed and the moved store turned on proves they do.
- **A Next.js app, not a single HTML page.**
- **The Zepto signing recipe from blog posts.** The AI's first plan reused the request signature and CSRF approach from blogs. I asked for it to be tested against the live site. It was out of date (the endpoint, the app version and the signature all differ), and the search endpoint turned out not to need a signature at all.
- **The model provider.** The ask-box first used Claude. I switched it to Groq (`gpt-oss-120b`) behind an OpenAI-compatible interface so anyone can run it with their own key.
- **Concurrency.** The AI started with 16 workers. Measuring showed that made it slower against the mock's backlog of 5, so it's 6.
- **Retries.** The first crawler retried a dead page for about 28s, one page after another, so the 11-09 outage stalled the crawl. It now tries each page 4 times quickly, then makes a second pass.
- **Rival detection.** The first version ranked rivals by organic gain and named Nutrova. The real story was Brawn buying every ad slot. Rivals are now ranked by total first-screen slots.
- **Ask-box errors the eval caught:**
  - The model averaged per-city rows for a whole-keyword question, which gave the wrong number.
  - It counted total days out of stock instead of an ongoing run of days.

  Each fix was a view that answers the question directly, not more prompt text.
- **The eval itself.** Its first version failed a correct "we don't have sales data" answer because of a curly apostrophe, and failed a correct "down 6.1 pts" answer that didn't repeat last week's value. I loosened the matching for those cases, not the numbers.

## Chat logs

They're in [`chat-logs/`](chat-logs/). API keys and session cookies pasted during the chat have been redacted.
