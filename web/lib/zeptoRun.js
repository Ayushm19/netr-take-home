// Runs Part 1's Zepto crawler from the page: python zepto/crawl_zepto.py --browser --day <run id>.
// The crawler gets its session from an off-screen Chrome and calls Zepto's API directly. Each run saves
// its pages under zepto/raw/<run id>/ and rebuilds zepto/zepto_search.csv at the end.
//   - a new run gets a new id (date + time), so it fetches Zepto fresh: search results are live
//   - a run that was killed or stopped keeps its id, so "Resume" carries on from its saved pages
// Never on the read-only snapshot (no Chrome, no Python there).
import { spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { READ_ONLY, ROOT } from "./db.js";

const DATA = path.join(ROOT, "data");
const LOG = path.join(DATA, "zepto.log");
const STATE = path.join(DATA, "zepto-run.json"); // the last run, so a server restart still knows what to resume
const PYTHON = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
const ADDRESSES = 3; // the brief's 3 Bengaluru addresses (fixed in crawl_zepto.py)
const BRIEF_KEYWORDS = ["protein bar", "peanut butter", "greek yogurt", "cold coffee", "energy drink",
  "dark chocolate", "muesli", "ice cream", "chips", "paneer"]; // same list as crawl_zepto.py

// same rule as crawl_zepto.py's keyword_list: each keyword also names a file under zepto/raw/
function cleanKeywords(list) {
  const kws = [...new Set((Array.isArray(list) ? list : []).map((k) => String(k).trim().toLowerCase()).filter(Boolean))];
  const bad = kws.filter((k) => k.length > 40 || !/^[\p{L}\p{N} &'-]+$/u.test(k));
  if (!kws.length || kws.length > 30 || bad.length) return { error: `Keywords: 1–30, letters, digits, spaces, & ' - only${bad.length ? ` (not: ${bad.join(", ")})` : ""}.` };
  return { keywords: kws };
}

const job = (globalThis.__zeptoJob ??= { child: null });
const running = () => Boolean(job.child && job.child.exitCode === null && job.child.signalCode === null);
const read = (f, fb) => { try { return readFileSync(/*turbopackIgnore: true*/ f, "utf8"); } catch { return fb; } };
const last = () => { try { return JSON.parse(read(STATE, "null")); } catch { return null; } };
const save = (r) => { mkdirSync(DATA, { recursive: true }); writeFileSync(STATE, JSON.stringify(r)); };
const pad = (n) => String(n).padStart(2, "0");
const newId = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;

// searches with page 1 saved in this run's folder: the crawler's own files are the progress
function done(id) {
  const dir = path.join(ROOT, "zepto", "raw", id ?? "");
  if (!id || !existsSync(/*turbopackIgnore: true*/ dir)) return 0;
  return readdirSync(/*turbopackIgnore: true*/ dir, { withFileTypes: true }).filter((d) => d.isDirectory())
    .reduce((n, d) => n + readdirSync(/*turbopackIgnore: true*/ path.join(dir, d.name)).filter((f) => f.endsWith("_p0.json")).length, 0);
}

// where the crawler is, from its own output
function stage(lines) {
  const at = lines.findLastIndex((l) => /: store \S+$/.test(l));
  const store = lines[at];
  const kw = lines.slice(at + 1).findLast((l) => /^ {2}\S.* p\d+: /.test(l)); // only this address's searches
  if (!store) return { id: "session", label: "Getting a Zepto session (Chrome, off-screen)" };
  if (lines.at(-1)?.includes("getting a fresh session")) return { id: "session", label: "Zepto asked again: getting a fresh session" };
  const where = store.split(",")[0].replace(/ \(.*/, "");
  return { id: "search", label: kw ? `${where} · ${kw.trim().split(" p")[0]}` : `${where} · finding its dark store` };
}

// searches the crawler gave up on (it says "still bad ... skipping"), by address
function missing(lines) {
  let where = null;
  const out = [];
  for (const l of lines) {
    if (/: store \S+$/.test(l)) where = l.split(",")[0].replace(/ \(.*/, "");
    const m = l.match(/^ {2}(.+) p\d+: still bad \((.+)\)/);
    if (m) out.push({ where, keyword: m[1], why: m[2] });
  }
  return out;
}

export function zeptoStatus() {
  const lines = read(LOG, "").split(/\r?\n/).filter((l) => l.trim());
  const r = last();
  const isRunning = running();
  const state = isRunning ? "running" : r?.outcome ?? "idle";
  const keywords = r?.keywords ?? BRIEF_KEYWORDS;
  const total = ADDRESSES * keywords.length;
  const n = Math.min(total, done(r?.id));
  let eta = null; // from this run's own pace; searches it skipped on a resume don't count
  if (isRunning && n > r.doneAtStart) eta = Math.round(((total - n) * (Date.now() - Date.parse(r.startedAt)) / 1000) / (n - r.doneAtStart));
  // the crawler's own last word when it stops early: a bot check, Playwright missing, a network error
  const why = !isRunning && state === "failed"
    ? lines.findLast((l) => /challenged|Playwright|No session|Error|gave up|refused/i.test(l)) ?? lines.at(-1) ?? null : null;
  return {
    readOnly: READ_ONLY, state, runId: r?.id ?? null, startedAt: r?.startedAt ?? null, endedAt: r?.endedAt ?? null,
    progress: { done: n, total }, stage: isRunning ? stage(lines) : null, eta, why, keywords, briefKeywords: BRIEF_KEYWORDS,
    // killed, stopped, or finished with searches Zepto wouldn't answer: the next start can fill the gaps
    resumable: !isRunning && r && n < total ? n : null,
    missing: isRunning ? [] : missing(lines),
    log: lines.slice(-6),
  };
}

export function startZepto(list = BRIEF_KEYWORDS, fresh = false) {
  if (READ_ONLY) return { error: "This is a read-only snapshot; the Zepto crawl runs on a machine with Chrome." };
  if (running()) return { error: "A Zepto crawl is already running." };
  const { keywords, error } = cleanKeywords(list);
  if (error) return { error };
  const prev = last();
  // carry on with a killed run only if it's the same search; a different keyword list is a new run
  const sameAsLast = JSON.stringify(prev?.keywords ?? BRIEF_KEYWORDS) === JSON.stringify(keywords);
  const same = JSON.stringify(BRIEF_KEYWORDS) === JSON.stringify(keywords);
  const resume = !fresh && prev && sameAsLast && done(prev.id) < ADDRESSES * keywords.length;
  const id = resume ? prev.id : newId();
  // Part 1's deliverable CSV is only written by a crawl of the brief's keywords; any other list gets its own
  const csv = same ? path.join("zepto", "zepto_search.csv") : path.join("zepto", "raw", id, "search.csv");
  mkdirSync(DATA, { recursive: true });
  writeFileSync(LOG, resume ? `resuming run ${id}\n` : "");
  const out = openSync(LOG, "a");
  // detached on POSIX so a kill can take Chrome down with it (its own process group)
  const child = spawn(/*turbopackIgnore: true*/ PYTHON, ["-u", path.join("zepto", "crawl_zepto.py"), "--browser", "--day", id, "--keywords", keywords.join(","), "--out", csv],
    { cwd: ROOT, stdio: ["ignore", out, out], windowsHide: true, detached: process.platform !== "win32" });
  closeSync(out);
  job.child = child;
  const run = { id, keywords, csv, lastCsv: prev?.lastCsv ?? null, startedAt: new Date().toISOString(), doneAtStart: done(id), outcome: "running" };
  save(run);
  child.on("exit", (code) => {
    const now = last() ?? run;
    if (now.id === id && now.outcome === "running") save({ ...now, endedAt: new Date().toISOString(), outcome: code === 0 ? "finished" : "failed",
                                                              lastCsv: code === 0 ? now.csv : now.lastCsv });
  });
  child.on("error", (e) => writeFileSync(LOG, `could not start ${PYTHON}: ${e.message}\n`));
  return {};
}

/** The CSV the Zepto tab shows: the last crawl that finished (the brief's CSV until another one does). */
export function shownCsv() {
  return path.join(/*turbopackIgnore: true*/ ROOT, last()?.lastCsv ?? path.join("zepto", "zepto_search.csv"));
}

export function killZepto() {
  if (!running()) return { error: "Nothing is running." };
  save({ ...last(), endedAt: new Date().toISOString(), outcome: "killed" });
  // the crawler may have an off-screen Chrome open for a session: kill the whole tree, not just Python
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(job.child.pid), "/T", "/F"], { windowsHide: true });
  else process.kill(-job.child.pid, "SIGKILL");
  return {};
}
