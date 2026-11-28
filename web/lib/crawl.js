// Runs the Part 2 pipeline from the web server: crawl, then checks.
//   - on demand (Run now), and on a schedule (daily at CRAWL_AT, default 08:00, server's local time)
//   - kill: a hard kill, like kill -9. The crawler commits every page as it lands, so the next run
//     carries on from the last saved page; this file only starts/stops it and reports progress.
// On Vercel (or QS_READONLY=1) the site serves a read-only snapshot and none of this runs.
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { FILE, READ_ONLY, ROOT, all, closeDb, hasData } from "./db.js";

const DATA = path.dirname(FILE);
const LOG = path.join(DATA, "crawl.log");
const RUNS = path.join(DATA, "runs.json");
const BASE = process.env.QS_BASE || "http://127.0.0.1:8765";
const PYTHON = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
export const CRAWL_AT = process.env.CRAWL_AT || "08:00";
const DAYS = 14; // the mock serves 2026-11-01..14, crawl.py's default range
const PAGE_SIZE = 8, MAX_PAGES = 3; // QUICKSHELF_API.md

// One crawl per server, on globalThis so a dev-server hot reload doesn't forget it.
// ponytail: in-memory; if the web server itself restarts mid-crawl, that crawl just finishes on its own.
const job = (globalThis.__crawlJob ??= { child: null, run: null, exit: null, nextRun: null, timer: null });
const running = () => Boolean(job.child && job.child.exitCode === null && job.child.signalCode === null);
const read = (f, fallback) => { try { return readFileSync(/*turbopackIgnore: true*/ f, "utf8"); } catch { return fallback; } };
const history = () => { try { return JSON.parse(read(RUNS, "[]")); } catch { return []; } };
const note = (line) => { mkdirSync(DATA, { recursive: true }); appendFileSync(LOG, `— ${line} at ${new Date().toLocaleTimeString("en-GB")}\n`); };

function saveRun(run) {
  mkdirSync(DATA, { recursive: true });
  writeFileSync(RUNS, JSON.stringify([run, ...history().filter((r) => r.startedAt !== run.startedAt)].slice(0, 10), null, 1));
}

// pages the whole crawl needs: page 1 of every search, plus pages 2..3 once page 1 tells us the total
function counts(since) {
  if (!existsSync(/*turbopackIgnore: true*/ FILE)) return null;
  try {
    const [p] = all(`SELECT count(*) AS stored, coalesce(sum(status = 'ok'), 0) AS ok, coalesce(sum(status = 'failed'), 0) AS failed,
                            coalesce(sum(status = 'ok' AND fetched_at >= ?1), 0) AS fetchedThisRun,
                            coalesce(sum(fetched_at >= ?1), 0) AS triedThisRun FROM pages`, since ?? "9999");
    const [s] = all(`WITH s AS (SELECT max(CASE WHEN page = 1 AND status = 'ok' THEN total END) AS total
                                FROM pages GROUP BY store_id, keyword, day)
                     SELECT count(*) AS known, coalesce(sum(CASE WHEN total IS NULL OR total = 0 THEN 1
                              ELSE min(${MAX_PAGES}, (total + ${PAGE_SIZE - 1}) / ${PAGE_SIZE}) END), 0) AS knownPages FROM s`);
    const [e] = all("SELECT (SELECT count(*) FROM stores) * (SELECT count(*) FROM keywords) AS n");
    const searches = e.n * DAYS;
    return { ...p, searches, planned: s.knownPages + Math.max(0, searches - s.known) };
  } catch {
    return null; // the crawler hasn't created its tables yet
  }
}

// where the current run is, from the crawler's own output since this run started
function stage(lines) {
  if (lines.includes("ready")) return { id: "ready" };
  if (lines.some((l) => l.startsWith("running checks"))) return { id: "checks" };
  const pass = [...lines].reverse().find((l) => /^pass \d+:/.test(l));
  if (pass) {
    const [, n, todo, stored] = pass.match(/^pass (\d+): (\d+) pages to fetch \((\d+) pages already stored\)/) || [];
    return { id: n === "1" ? "crawl" : "retry", toFetch: Number(todo), alreadyStored: Number(stored) };
  }
  return { id: "lists" };
}

export function status() {
  const lines = read(LOG, "").split(/\r?\n/).filter((l) => l.trim());
  const from = lines.map((l) => l.startsWith("— started")).lastIndexOf(true);
  const isRunning = running();
  const state = isRunning ? "running" : job.exit?.killed ? "killed" : job.exit ? (job.exit.code === 0 ? "finished" : "failed") : "idle";
  const pages = counts(job.run?.startedAt?.slice(0, 19));
  const st = stage(from >= 0 ? lines.slice(from + 1) : []);
  // This run's work only: pages it has to fetch (missing or failed before), and how many it has tried.
  // Pages stored by earlier runs aren't progress. Pass 2 re-tries pages pass 1 already tried, so it's
  // measured on its own: its "N pages to fetch", and pages written since we first saw it start.
  let rate = null, eta = null, work = null, retry = null;
  if (isRunning && pages && job.run) {
    const secs = (Date.now() - Date.parse(job.run.startedAt)) / 1000;
    const total = Math.max(1, pages.planned - (job.run.storedBefore ?? 0));
    work = { total, done: Math.min(total, pages.triedThisRun) };
    // pass 2 will re-try what pass 1 couldn't get: guess that from pass 1's failure rate so far
    let left = total - work.done + Math.round(total * (pages.triedThisRun - pages.fetchedThisRun) / Math.max(1, pages.triedThisRun));
    if (st.id === "retry") {
      job.run.retryAt ??= new Date().toISOString().slice(0, 19); // ponytail: up to one poll late; display only
      const [r] = all("SELECT count(*) AS n FROM pages WHERE fetched_at >= ?", job.run.retryAt);
      retry = { total: st.toFetch, done: Math.min(st.toFetch, r.n) };
      left = retry.total - retry.done;
    }
    const attempts = work.done + (retry?.done ?? 0); // page fetches this run, both passes
    rate = secs > 5 && attempts ? attempts / secs : null;
    eta = rate ? Math.round(left / rate) + 5 : null; // +5 s for the checks
  }
  // what's still failing, grouped, so the page can say why instead of just "110 failed"
  let failures = [];
  if (pages?.failed) {
    try {
      failures = all(`SELECT day, last_error AS error, count(*) AS n, min(page) AS minPage,
                             group_concat(DISTINCT store_id) AS stores
                      FROM pages WHERE status = 'failed' GROUP BY day, last_error ORDER BY n DESC LIMIT 4`);
    } catch { /* tables mid-rebuild */ }
  }
  return {
    readOnly: READ_ONLY, state, run: job.run, stage: st, pages, work, retry, failures, rate, eta,
    log: lines.slice(-8), history: history(), schedule: { at: CRAWL_AT, next: job.nextRun }, ready: hasData(),
  };
}

export async function start(trigger = "manual") {
  if (READ_ONLY) return { error: "This is a read-only snapshot; crawls run on the machine next to the data source." };
  if (running()) return { error: "A crawl is already running." };
  try {
    await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(2000) });
  } catch {
    return { error: `The QuickShelf mock isn't answering at ${BASE}. Start it first: python quickshelf_mock.py` };
  }
  const before = counts();
  note(`started (${trigger}), ${before?.stored ? `carrying on from ${before.stored} stored pages` : "empty database"}`);
  const out = openSync(LOG, "a");
  const child = spawn(/*turbopackIgnore: true*/ PYTHON, ["-u", path.join("pipeline", "run.py"), "--db", FILE, "--base", BASE],
    { cwd: ROOT, stdio: ["ignore", out, out], windowsHide: true });
  closeSync(out); // the child has its own copy
  const run = { startedAt: new Date().toISOString(), trigger, storedBefore: before?.ok ?? 0 }; // good pages it won't refetch
  Object.assign(job, { child, run, exit: null });
  saveRun({ ...run, outcome: "running" });
  child.on("exit", (code, signal) => {
    job.exit ??= { code, signal, killed: false };
    const c = counts(run.startedAt.slice(0, 19));
    saveRun({ ...run, endedAt: new Date().toISOString(), outcome: job.exit.killed ? "killed" : code === 0 ? "finished" : "failed",
              fetched: c?.fetchedThisRun ?? 0, tried: c?.triedThisRun ?? 0, ok: c?.ok ?? 0, failed: c?.failed ?? 0 });
  });
  child.on("error", (e) => { job.exit = { code: -1, killed: false }; note(`could not start ${PYTHON}: ${e.message}`); });
  return {};
}

export function kill() {
  if (!running()) return { error: "Nothing is running." };
  job.exit = { code: null, killed: true };
  job.child.kill("SIGKILL"); // like kill -9 (TerminateProcess on Windows): no cleanup, nothing gets to save
  note("killed mid-run");
  return {};
}

export function reset() {
  if (READ_ONLY) return { error: "This is a read-only snapshot." };
  if (running()) return { error: "Kill the crawl before starting over." };
  // Empty the database rather than delete the file: Windows won't delete a file a reader has open.
  // The crawler recreates its tables on the next start.
  closeDb();
  if (existsSync(/*turbopackIgnore: true*/ FILE)) {
    const w = new DatabaseSync(FILE);
    const objs = w.prepare("SELECT type, name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'").all();
    for (const { name } of objs.filter((o) => o.type === "view")) w.exec(`DROP VIEW IF EXISTS "${name}"`);
    for (const { name } of objs.filter((o) => o.type === "table")) w.exec(`DROP TABLE IF EXISTS "${name}"`);
    w.exec("VACUUM");
    w.close();
  }
  writeFileSync(LOG, "");
  writeFileSync(RUNS, "[]");
  Object.assign(job, { child: null, run: null, exit: null });
  return {};
}

/** Daily run at CRAWL_AT (server's local time). Called once when the server starts (instrumentation.js). */
export function schedule() {
  if (READ_ONLY || job.timer) return;
  const [h, m] = CRAWL_AT.split(":").map(Number);
  const arm = () => {
    const next = new Date();
    next.setHours(h, m, 0, 0);
    if (next <= new Date()) next.setDate(next.getDate() + 1);
    job.nextRun = next.toISOString();
    job.timer = setTimeout(async () => { job.timer = null; await start("schedule"); arm(); }, next - Date.now());
  };
  arm();
}
