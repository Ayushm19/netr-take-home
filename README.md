# Netr take-home

Two parts, one web app that shows both.

Netr's brief, `BACKGROUND.md` and `QUICKSHELF_API.md` are left out on purpose (they're Netr's); the mock is included because everything runs against it.

| The brief asks for | Where it is |
|---|---|
| **Part 1:** Zepto CSV, code, raw responses, half-page write-up | [`zepto/`](zepto/): [CSV](zepto/zepto_search.csv), [crawler](zepto/crawl_zepto.py), [samples](zepto/samples/), [write-up](zepto/README.md) |
| **Part 2:** crawler that carries on after a kill | [`pipeline/crawl.py`](pipeline/crawl.py) |
| Storage | SQLite, `data/quickshelf.db` (built by the crawler, not committed) |
| Checks | [`pipeline/checks.py`](pipeline/checks.py) |
| The morning page | `/report` in the web app ([`web/app/report/page.js`](web/app/report/page.js)) |
| Ask-box, and proof its answers are right | [`web/lib/ask.js`](web/lib/ask.js), eval in [`web/eval/eval.mjs`](web/eval/eval.mjs) (last run: [9/9](web/eval/last_run.txt)) |
| Model key from an environment variable | `GROQ_API_KEY`, or any OpenAI-compatible API (below) |
| Chat logs | [`chat-logs/`](chat-logs/) |

## How to run it

Needs Python 3.10+ (standard library only) and Node 22.13+.

```bash
python quickshelf_mock.py                 # terminal 1: the mock, on :8765
cd web && npm install
echo GROQ_API_KEY=gsk_... > .env.local    # the ask-box's model key
npm run dev                               # terminal 2: http://localhost:3000/report
```

On a fresh clone `/report` has no data yet and shows **Start crawl**. That runs the crawler, then the checks, and the report appears when they finish (a few minutes). The same thing from a terminal:

```bash
python pipeline/run.py                    # = crawl.py, then checks.py
```

### Killing and restarting the crawler

- **From the page:** the Data pipeline panel on `/report` has **Kill crawler** (a hard kill, like `kill -9`) and **Run now**. The next run says how many pages were already stored and fetches only the rest.
- **From a terminal:** stop `pipeline/crawl.py` any way you like and run it again. It prints `pass 1: N pages to fetch (M pages already stored)`.
- **Tested:** killed at 216 pages; the next run skipped those 216 and fetched the remaining 2,206. The result matches an uninterrupted crawl.

The page also runs the pipeline daily at 08:00 while the server is up (`CRAWL_AT=HH:MM` to change it).

### The ask-box with your own key

It talks to any OpenAI-compatible chat API. The key always comes from the environment (`web/.env.local`).
- **Default:** Groq, `openai/gpt-oss-120b`: set `GROQ_API_KEY`.
- **Another provider:** set `ASK_API_KEY`, `ASK_BASE_URL` (for example `https://api.openai.com/v1`) and `ASK_MODEL`. Only Groq has been tested.

### Tests

```bash
python -m unittest discover tests -v      # 12 tests, ~3.5 min, start their own mocks
cd web && npm run eval                    # the ask-box: 9 questions with known answers
```

### Part 1 from the app

The **Zepto** tab on `/report` shows where any brand ranks in the latest Zepto crawl, and can run a new one: pick the keywords, crawl, kill, resume, retry missing searches. It needs Chrome installed and `pip install playwright` (it drives your installed Chrome; nothing is downloaded). Only a crawl of the brief's 10 keywords writes `zepto/zepto_search.csv`.

## How it fits together

```
quickshelf_mock ─► pipeline/crawl.py ─► data/quickshelf.db ─► pipeline/checks.py ─► trust table + views
                    (every page, raw)                          (what can be trusted)        │
                                                    web/ (Next.js) ◄────────────────────────┘
                                                     ├─ /report   the morning page
                                                     └─ ask-box   model + read-only SQL tool
```

## Main choices, and why

**Crawler**
- **Resume comes from the database, not a checkpoint file.** Each page is saved in one transaction (raw body, parsed rows, `ok` or `failed`), so a kill never leaves half a page. A restart fetches whatever isn't stored as `ok`.
- **Skipping stored pages is safe here:** the mock serves fixed past days, and a past day can't change. On a live platform the key would include the run time (the Zepto crawler already works that way).
- **It checks every 200 against the documented contract:** store and keyword echoed back, `total` present, page size and `has_next` consistent, positions in order. That's how it catches the silent failures (an empty 200, another store's data) without knowing how the mock misbehaves.
- **Rate limits:** a token bucket stays under the limit; a 429 is waited out (`Retry-After`) and isn't counted as a failure. Other errors get 4 quick tries, then a second pass. A page that's down all day costs seconds and is stored as `failed`, never as empty.
- **6 workers, measured.** The mock's listen backlog is 5; more threads made it slower.

**Storage:** SQLite in WAL mode, one file. The checks, the page and the ask-box all read it (the web app through Node's built-in `node:sqlite`, read-only). No server to run.

**Checks** run before anything is shown and give every store × keyword × day a status:

| status | meaning | shown as |
|---|---|---|
| `full` | every page fetched and valid | measured |
| `first_screen_only` | page 1 fine, later pages failed | positions 1–8 measured, 9+ "not measured" |
| `empty` | the shelf really is empty | a measured zero |
| `not_measured` | fetch failed, or a suspicious empty | a gap, never 0 |
| `excluded` | duplicate store, or another store's data | left out, with the reason |

All decided from the data: a store whose results match another's on most days is a duplicate (S07 = S03); an empty that happens every day is real (matcha powder in Pune), one that comes and goes is not. Every gap is written in plain words to `check_log`, which the page and the ask-box both show.

**Metrics** (per BACKGROUND.md): first screen only (positions 1–8); organic ("owned") and sponsored ("rented") always kept apart; searches weighted by the keyword's monthly volume; a window is the average of its daily values.

**The morning page** is built for a 30-second read: three sentences (visibility, biggest loss, stock), then "do today" cards, each linking to its evidence (visibility charts, losses, competitors, stock, data quality). City tabs recompute everything. No UI or chart libraries.

**Ask-box:** the model has one tool, `run_sql`: a single `SELECT` on a read-only connection, with capped results. It can't state a number it didn't query. Every answer has a "How I got this" section listing each query and its rows. Pre-built views cover each scope a question can have, so the model picks a view instead of writing aggregations.

**How I know its answers are right:** the eval's expected answers are computed from the raw results, not from the views the model reads. Numbers must match within ±1 pt; other questions must name the right thing (the rival and how it gained, the out-of-stock stores, "not measured", "we don't have sales data"). An answer with a number but no query fails. Offline checks cover the SQL guardrails.

## What I left out

- **Accounts and multi-brand switching.** `BRAND` is an environment variable.
- **Per-store traffic weighting.** The data has none, so stores count equally.
- **Streaming ask-box answers.** They take 2–25 s.
- **A real job scheduler.** The 08:00 run is a timer in the web server; in production it would be cron or a queue.
- **Price and discount tracking.** The data has it; the brief's questions are about visibility and stock.
- **Crawling from a deployed site.** The app can be deployed (e.g. Vercel, root `web/`) as a read-only snapshot: `npm run snapshot` writes `web/data/snapshot.db`, and crawl buttons are disabled there. Crawling needs Python and the mock next to it.

## Running it every night: 40 stores × 150 keywords × 4 times a day

That's 24,000 searches a day, up to ~72,000 pages; at the mock's rate one run takes ~25 min. What changes:

1. **Key by run, not by day:** (store, keyword, run time). Resume means finishing the current run.
2. **Page 1 of every search first**, deeper pages if time allows. The checks already report first-screen-only searches.
3. **Per-store pacing**, spread over the run's window, and an alert when a run's coverage drops instead of finding out in the morning.
4. **Storage:** Postgres (or DuckDB + Parquet by day); raw responses in object storage; summary tables built incrementally per run.
5. **Checks across runs too:** e.g. a store whose results suddenly match another's, or a keyword whose total collapses overnight.
6. **Ask-box** pointed at the summary tables, with real questions logged and added to the eval.

For a real platform like Zepto the hard part is access (bot checks, expiring sessions, terms of use), not volume; see [zepto/README.md](zepto/README.md).

## Where I disagreed with the AI's code

Built with Claude Code. Where I overrode it, or its first version was wrong:

- **The mock's hidden config is used only in tests.** The AI decoded it early; I ruled the pipeline must work from the data alone. A test with a different seed and a moved store proves it does.
- **Zepto request signing from blog posts.** I asked for it to be tested live: it was out of date, and the search endpoint needs no signature at all.
- **Model provider:** switched from Claude to Groq behind an OpenAI-compatible interface, so anyone can run it with their own key.
- **Concurrency:** 16 workers → 6, after measuring.
- **Retries:** the first version retried a dead page for ~28 s each, stalling the crawl on the outage day. Now 4 quick tries, then a second pass.
- **Rival detection:** it first blamed Nutrova (organic gain). The real story was Brawn buying every ad slot, so rivals are ranked by total first-screen slots.
- **Ask-box errors the eval caught:** averaging per-city rows for a whole-keyword question, and counting days out of stock instead of an ongoing run. Fixed with views that answer the question directly, not more prompt text.
- **The eval itself** failed two correct answers (a curly apostrophe; a correct change quoted without last week's value). I loosened the matching for those, not the numbers.

## Chat logs

All sessions are in [`chat-logs/`](chat-logs/), as the raw transcript (`.jsonl`) and a readable version (`.md`). API keys, session cookies and personal details are redacted by [`chat-logs/export.py`](chat-logs/export.py).
