"use client";
// The data pipeline, live: when it last ran, when it runs next (daily), and, while it runs, which stage
// it's in, how far along, how fast, and what it skipped because it was already stored. "Kill" is a
// hard kill; the next run's "already stored" count is the proof that it carried on.
//   <CrawlPanel initial compact />  one line, for the report header
//   <CrawlPanel initial />          the full panel
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const STAGES = [
  ["lists", "Stores & keywords"],
  ["crawl", "Crawl every search"],
  ["retry", "Retry failures"],
  ["checks", "Data checks"],
  ["ready", "Report updated"],
];
const OUTCOME = { finished: "Finished", killed: "Killed mid-run", failed: "Stopped with an error", running: "Running" };
const n = (x) => Number(x ?? 0).toLocaleString("en-IN");
const when = (iso) => new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const clock = (iso) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const DAYS_SHOWN = "1–14 Nov 2026"; // QUICKSHELF_API.md
const day = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const dur = (s) => (s < 60 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);
function ago(iso) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : when(iso);
}

function usePipeline(initial) {
  const router = useRouter();
  const [s, setS] = useState(initial);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mounted, setMounted] = useState(false); // times are rendered in the viewer's timezone, after mount
  const live = useRef(initial);

  useEffect(() => {
    setMounted(true);
    let alive = true, timer;
    const tick = async () => {
      try {
        const next = await (await fetch("/api/crawl", { cache: "no-store" })).json();
        if (!alive) return;
        // a run just ended and the checks rebuilt the tables: load the new numbers into the page
        if (live.current.state === "running" && next.state !== "running" && next.ready) router.refresh();
        live.current = next;
        setS(next);
      } catch { /* server reloading; try again */ }
      if (alive && !live.current.readOnly) timer = setTimeout(tick, live.current.state === "running" ? 1000 : 10000);
    };
    timer = setTimeout(tick, 1000);
    return () => { alive = false; clearTimeout(timer); };
  }, [router]);

  async function act(action) {
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/crawl", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
      const next = await res.json().catch(() => null);
      if (!next) return setError(`The server couldn't ${action} the crawl (HTTP ${res.status}).`);
      live.current = next;
      setS(next);
      if (next.error) setError(next.error);
      if (action === "reset") router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return { s, error, busy, mounted, act };
}

function progress(s) {
  if (s.stage.id === "checks" || s.stage.id === "ready") return { pct: 1 };
  // each pass has its own bar: the stepper above says which pass it is
  const w = s.stage.id === "retry" ? s.retry : s.work;
  if (!w) return { pct: 0 };
  return { pct: Math.min(0.99, w.done / w.total) };
}
const tried = (r) => (r.tried != null ? `tried ${n(r.tried)} pages, ${n(r.fetched)} came back ok` : `fetched ${n(r.fetched)} pages`);
function lastLine(r) {
  const t = ago(r.endedAt);
  if (r.outcome !== "finished") return `${OUTCOME[r.outcome]} ${t}`;
  return r.tried != null && !r.fetched ? `Checked ${t} · no new pages` : `Updated ${t}`;
}

export default function CrawlPanel({ initial, compact = false }) {
  const { s, error, busy, mounted, act } = usePipeline(initial);
  const running = s.state === "running";
  const last = s.history.find((r) => r.outcome !== "running");
  const { pct } = progress(s);
  const stageLabel = STAGES.find(([id]) => id === s.stage.id)?.[1];
  const etaText = s.eta != null ? `~${dur(s.eta)} left` : "estimating…";

  if (compact) {
    return (
      <div className={`pipe-slim${running ? " on" : ""}`} aria-live="polite">
        {s.readOnly ? (
          <><span className="pdot" /><span>Read-only snapshot{mounted && last?.endedAt ? ` · crawled ${when(last.endedAt)}` : ""}</span></>
        ) : running ? (
          <>
            <span className="pdot live" /><b>Updating</b><span className="muted">{stageLabel}</span>
            <span className="slim-bar" aria-hidden="true"><i style={{ width: `${pct * 100}%` }} /></span>
            <span className="tnum muted">{Math.round(pct * 100)}% · {etaText}</span>
            <button type="button" className="chip-btn danger push" disabled={busy} onClick={() => act("kill")}>Kill</button>
          </>
        ) : (
          <>
            <span className={`pdot ${s.state === "killed" || s.state === "failed" ? "bad" : "ok"}`} />
            <span>{mounted && last?.endedAt ? lastLine(last) : "Data pipeline"}</span>
            {mounted && s.schedule.next && <span className="muted">· next run {when(s.schedule.next)}</span>}
            <button type="button" className="chip-btn push" disabled={busy} onClick={() => act("start")}>Run now</button>
            <a href="#tab-data" className="chip-btn">Details</a>
          </>
        )}
        {error && <span className="down small" role="alert">{error}</span>}
      </div>
    );
  }

  const active = STAGES.findIndex(([id]) => id === s.stage.id);
  return (
    <section className="tile pipe" aria-labelledby="pipe-h">
      <div className="tile-head">
        <h2 id="pipe-h"><span className="icon plain">⟳</span>Data pipeline</h2>
        <span className="label">{s.readOnly ? "read-only snapshot" : `runs daily at ${s.schedule.at}${mounted && s.schedule.next ? ` · next ${when(s.schedule.next)}` : ""}`}</span>
      </div>
      <div className="tile-body">
        {s.readOnly ? (
          <p className="muted" style={{ margin: 0 }}>
            This deployed copy serves a snapshot of the checked crawl{mounted && last?.endedAt ? ` from ${when(last.endedAt)}` : ""}. The crawler runs
            next to the data source (daily at {s.schedule.at}) and can be started, killed and restarted there.
          </p>
        ) : running ? (
          <>
            <ol className="steps-track">
              {STAGES.map(([id, label], i) => (
                <li key={id} className={i < active ? "done" : i === active ? "now" : undefined}>
                  <span className="mark" aria-hidden="true">{i < active ? "✓" : i + 1}</span>{label}
                </li>
              ))}
            </ol>
            <div className="big-progress">
              <div className="row">
                <b className="tnum">{Math.round(pct * 100)}%</b>
                <span className="muted tnum">
                  {s.retry ? `${n(s.retry.done)} of ${n(s.retry.total)} failed pages retried`
                    : s.work ? `${n(s.work.done)} of ~${n(s.work.total)} pages to fetch` : "starting"}
                  {s.rate ? ` · ${s.rate.toFixed(1)} pages/s` : ""} · {etaText}
                </span>
              </div>
              <div className="bar"><i style={{ width: `${pct * 100}%` }} /></div>
            </div>
            <div className="stat-row">
              <div><span className="label">tried this run</span><b className="tnum">{n(s.pages?.triedThisRun)}</b>
                <span className="small muted">{n(s.pages?.fetchedThisRun)} came back ok</span></div>
              <div><span className="label">already stored, skipped</span><b className="tnum">{n(s.stage.alreadyStored ?? s.run?.storedBefore)}</b></div>
              <div><span className="label">failing right now</span><b className={`tnum${s.pages?.failed ? " rent" : ""}`}>{n(s.pages?.failed)}</b>
                <span className="small muted">retried later in this run, and next run</span></div>
            </div>
            <div className="pipe-actions">
              <button type="button" className="btn danger" disabled={busy} onClick={() => act("kill")}>Kill crawler</button>
              <span className="muted small">Kill it any time. The next run carries on from the last saved page.</span>
            </div>
          </>
        ) : (
          <>
            {last ? (
              <p className="last-run">
                <span className={`badge ${last.outcome}`}>{OUTCOME[last.outcome]}</span>
                {mounted && <> {clock(last.endedAt)} · took {dur((Date.parse(last.endedAt) - Date.parse(last.startedAt)) / 1000)}</>}
                {" "}· {tried(last)}{last.storedBefore ? `, skipped ${n(last.storedBefore)} already stored` : ""}
                {last.failed ? <>, <span className="rent">{n(last.failed)} still failing</span></> : null}
              </p>
            ) : (
              <p className="muted" style={{ margin: 0 }}>{s.pages?.stored ? `${n(s.pages.stored)} pages stored.` : "Nothing crawled yet."} Each run fetches what's missing, retries failures, then re-runs the checks.</p>
            )}
            {s.pages?.ok > 0 && (
              <div className="pipe-why small">
                <p><b>Why stored pages are skipped.</b> QuickShelf serves fixed past days ({DAYS_SHOWN}). What a shopper saw on a past day
                  can&apos;t change, so a page stored once is final. Only pages that failed are fetched again, every run.</p>
                {s.failures?.map((f) => (
                  <p key={f.day + f.error}>
                    <b className="rent">Still failing: {n(f.n)} pages</b> on {day(f.day)} at {f.stores.split(",").sort().join(", ")}. The server answers
                    {" "}<code>{f.error.replace("http_", "")}</code> every time{f.minPage > 1 ? ` for pages ${f.minPage}+ only` : ""}, so this looks like an outage on
                    their side, not ours.{f.minPage > 1 ? " Page 1 works, so first-screen share is measured; positions 9+ are reported as not measured." : " These searches are reported as not measured."}
                  </p>
                ))}
              </div>
            )}
            <div className="pipe-actions">
              <button type="button" className="btn primary" disabled={busy} onClick={() => act("start")}>{s.pages?.stored ? "Run now" : "Start crawl"}</button>
              {s.pages?.stored ? <ResetButton busy={busy} onReset={() => act("reset")} /> : null}
            </div>
          </>
        )}
        {error && <p className="small down" role="alert" style={{ margin: 0 }}>{error}</p>}

        {mounted && s.history.length > 0 && (
          <div className="scroll">
            <table className="runs">
              <thead><tr><th>Run</th><th>How</th><th>Outcome</th><th className="num">Took</th><th className="num">Ok / tried</th><th className="num">Skipped</th></tr></thead>
              <tbody>
                {s.history.slice(0, 5).map((r) => (
                  <tr key={r.startedAt}>
                    <td>{when(r.startedAt)}</td>
                    <td className="muted">{r.trigger === "schedule" ? `daily ${s.schedule.at}` : "manual"}</td>
                    <td><span className={`badge ${r.outcome}`}>{OUTCOME[r.outcome]}</span></td>
                    <td className="num">{r.endedAt ? dur((Date.parse(r.endedAt) - Date.parse(r.startedAt)) / 1000) : "…"}</td>
                    <td className="num">{r.fetched == null ? "…" : r.tried != null ? `${n(r.fetched)} / ${n(r.tried)}` : n(r.fetched)}</td>
                    <td className="num">{n(r.storedBefore)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {s.log.length > 0 && (
          <details>
            <summary>Crawler log</summary>
            <pre className="crawl-log">{s.log.join("\n")}</pre>
          </details>
        )}
      </div>
    </section>
  );
}

function ResetButton({ busy, onReset }) {
  const [sure, setSure] = useState(false);
  if (!sure) return <button type="button" className="btn ghost" disabled={busy} onClick={() => setSure(true)}>Start over</button>;
  return (
    <span className="confirm">
      <span className="small">Delete all crawled data? The report stays empty until a new crawl finishes.</span>
      <button type="button" className="btn danger" disabled={busy} onClick={() => { setSure(false); onReset(); }}>Delete</button>
      <button type="button" className="btn ghost" onClick={() => setSure(false)}>Cancel</button>
    </span>
  );
}
