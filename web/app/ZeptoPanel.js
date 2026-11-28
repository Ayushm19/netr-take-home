"use client";
// Part 1 as the report's Zepto tab. Left: type a brand (suggestions come from the brands Zepto actually
// returned) and see where it ranks at the brief's 3 addresses. Right: edit the keywords, then crawl;
// progress, kill and resume. The crawl collects every brand, so picking a brand only re-reads it.
import { useEffect, useMemo, useRef, useState } from "react";

const pct = (x) => `${(x * 100).toFixed(1)}%`;
const when = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const OUT = { finished: "Last run finished", killed: "Last run killed", failed: "Last run stopped" };
const KW_OK = /^[\p{L}\p{N} &'-]{1,40}$/u; // same rule as the crawler: each keyword also names a file
const mins = (s) => (s < 60 ? `${s} s` : `${Math.round(s / 60)} min`);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function ZeptoMark({ size = 22 }) {
  return (
    <svg className="zmark" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="6" fill="#5a1e9c" />
      <path d="M7.5 8h9l-9 8h9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// best matches first: starts with what you typed, then a word starts with it, then contains it, then
// has its letters in order ("ygb" -> Yoga Bar). Ties go to the brand with more cards.
function rank(brands, q) {
  const s = q.trim().toLowerCase();
  if (!s) return brands;
  const score = (name) => {
    const n = name.toLowerCase();
    if (n.startsWith(s) || s.startsWith(n + " ")) return 0; // "wellcore creatine" still finds WellCore
    if (n.split(/[\s&'-]+/).some((w) => w.startsWith(s))) return 1;
    if (n.includes(s)) return 2;
    let i = 0;
    for (const c of n) if (c === s[i]) i++;
    return i === s.length ? 3 : null;
  };
  return brands.map((b) => ({ ...b, sc: score(b.name) })).filter((b) => b.sc != null).sort((a, b) => a.sc - b.sc || b.n - a.n);
}

function Hi({ text, q }) {
  const i = q ? text.toLowerCase().indexOf(q.trim().toLowerCase()) : -1;
  if (i < 0 || !q.trim()) return text;
  const j = i + q.trim().length;
  return <>{text.slice(0, i)}<b>{text.slice(i, j)}</b>{text.slice(j)}</>;
}

function BrandSearch({ brands, keywords, value, onPick }) {
  const [q, setQ] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef(null);
  const shown = useRef(value); // what the box should fall back to when you leave it without picking
  const list = useMemo(() => rank(brands, q).slice(0, 8), [brands, q]);
  useEffect(() => { shown.current = value; setQ(value); }, [value]);
  const pick = (name) => {
    if (name) { shown.current = name; setQ(name); onPick(name); }
    setOpen(false);
    input.current?.blur(); // so the next click starts a fresh search instead of appending to this one
  };

  function onKey(e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); setOpen(true);
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : -1) + list.length) % Math.max(1, list.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (list[active]) pick(list[active].name); // only brands that are in the data; nothing to show for the rest
      else setOpen(true);
    } else if (e.key === "Escape" && open) {
      e.preventDefault(); setOpen(false); // close the list, not the drawer
    }
  }

  return (
    <div className="zsearch">
      <svg className="zsearch-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
      <input ref={input} value={q} placeholder="Type a brand: Amul, Yoga Bar, Pintola…" aria-label="Brand"
             spellCheck={false} autoComplete="off" autoCorrect="off"
             role="combobox" aria-expanded={open} aria-controls="zsug" aria-autocomplete="list"
             aria-activedescendant={open && list[active] ? `zsug-${active}` : undefined}
             onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
             onFocus={(e) => { e.target.select(); setOpen(true); }}
             onMouseUp={(e) => { if (q === shown.current) { e.preventDefault(); e.currentTarget.select(); } }} // a click keeps the whole name selected, so typing replaces it
             onBlur={() => { setOpen(false); setQ(shown.current); }} onKeyDown={onKey} />
      {q && (
        <button type="button" className="zsearch-x" aria-label="Clear"
                onMouseDown={(e) => { e.preventDefault(); setQ(""); setOpen(true); setActive(0); input.current?.focus(); }}>✕</button>
      )}
      {open && (
        <ul id="zsug" role="listbox" className="zsug">
          {list.length ? list.map((b, i) => (
            <li key={b.name} id={`zsug-${i}`} role="option" aria-selected={i === active}
                onMouseDown={(e) => { e.preventDefault(); pick(b.name); }} onMouseEnter={() => setActive(i)}>
              <span><Hi text={b.name} q={q} /></span><span className="muted tnum small">in {b.searches} {b.searches === 1 ? "search" : "searches"} · {b.n} {b.n === 1 ? "listing" : "listings"}</span>
            </li>
          )) : (
            <li className="none">
              <b>No “{q.trim()}” in this crawl.</b> It searched Zepto for {keywords.join(", ")} at the 3 addresses, and a brand
              shows up here only if Zepto listed it for one of them. To check another product, add its keyword and crawl.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function usePolled(initial) {
  const [v, setV] = useState(initial);
  const [brand, setBrand] = useState(initial.data?.brand ?? "Pintola");
  const now = useRef(brand);
  now.current = brand;
  const load = async () => {
    try { setV(await (await fetch(`/api/zepto?brand=${encodeURIComponent(now.current)}`, { cache: "no-store" })).json()); } catch { /* reloading */ }
  };
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } load(); }, [brand]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // poll only while a crawl runs; the poll after it ends brings in the new CSV
    if (v.run.state !== "running") return;
    const t = setTimeout(load, 2000);
    return () => clearTimeout(t);
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  return { v, setV, brand, setBrand };
}

// The keywords to search, as removable chips; type and press Enter (or a comma) to add one.
function KeywordEditor({ value, onChange, brief, disabled }) {
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState(null);
  function add(text) {
    const kws = text.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean);
    const bad = kws.find((k) => !KW_OK.test(k));
    if (bad) return setErr(`“${bad}”: letters, digits, spaces and & ' - only, up to 40 characters.`);
    const next = [...new Set([...value, ...kws])];
    if (next.length > 30) return setErr("Up to 30 keywords per crawl (90 searches, about 15 min).");
    setErr(null); setDraft(""); onChange(next);
  }
  return (
    <div className="kwed">
      <div className="kwed-box" onClick={(e) => e.currentTarget.querySelector("input")?.focus()}>
        {value.map((k) => (
          <span key={k} className="kw-chip">{k}
            {!disabled && <button type="button" aria-label={`Remove ${k}`} onClick={() => onChange(value.filter((x) => x !== k))}>✕</button>}
          </span>
        ))}
        {!disabled && (
          <input value={draft} placeholder={value.length ? "Add a keyword…" : "Type a keyword, press Enter"} aria-label="Add a keyword"
                 spellCheck={false} autoComplete="off"
                 onChange={(e) => { setErr(null); e.target.value.endsWith(",") ? add(e.target.value) : setDraft(e.target.value); }}
                 onKeyDown={(e) => {
                   if (e.key === "Enter") { e.preventDefault(); if (draft.trim()) add(draft); }
                   else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
                 }}
                 onBlur={() => draft.trim() && add(draft)} />
        )}
      </div>
      {err && <p className="small down" role="alert" style={{ margin: 0 }}>{err}</p>}
      {!disabled && !same(value, brief) && (
        <button type="button" className="linkish small" onClick={() => { setErr(null); onChange(brief); }}>Reset to the brief&apos;s {brief.length} keywords</button>
      )}
    </div>
  );
}

export default function ZeptoView({ initial }) {
  const { v, setV, brand, setBrand } = usePolled(initial);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [keywords, setKeywords] = useState(initial.run.keywords);
  useEffect(() => setMounted(true), []);

  async function act(action, fresh = false) {
    setBusy(true); setError(null);
    try {
      const next = await (await fetch("/api/zepto", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, brand, keywords, fresh }) })).json();
      setV(next);
      if (next.error) setError(next.error);
    } catch { setError("The server didn't answer."); } finally { setBusy(false); }
  }

  const { run, data: z } = v;
  const running = run.state === "running";
  const p = run.progress;
  const cells = Object.fromEntries(z?.table ?? []);
  const best = z?.table.flatMap(([k, byLoc]) => Object.entries(byLoc).map(([l, c]) => ({ k, l, ...c }))).sort((a, b) => a.best - b.best)[0];
  const searches = 3 * keywords.length;
  const resume = run.resumable != null && same(keywords, run.keywords); // a changed list is a new crawl

  return (
    <div className="zview">
      <section className="tile zp-results" aria-labelledby="zr-h">
        <div className="tile-head">
          <h2 id="zr-h"><ZeptoMark size={20} />Where a brand ranks on Zepto</h2>
          <span className="label">
            {z ? `${z.localities.length} addresses × ${z.keywords.length} keywords · ${z.rows.toLocaleString("en-IN")} results${mounted && z.crawledAt ? ` · crawled ${when(z.crawledAt)}` : ""}` : "not crawled yet"}
          </span>
        </div>
        <div className="tile-body">
          {z ? <BrandSearch brands={z.brands} keywords={z.keywords} value={brand} onPick={setBrand} />
             : <p className="muted" style={{ margin: 0 }}>No Zepto crawl yet. Pick your keywords and start one.</p>}

          {z && (z.found ? (
            <>
              <div className="zstats">
                <div><span className="label">on the first screen</span><b className="tnum">{z.onFirstScreen}<small>/{z.searches}</small></b><span className="small muted">searches, positions 1–8</span></div>
                <div><span className="label">organic first-screen share</span><b className="tnum up">{z.organicShare == null ? "—" : pct(z.organicShare)}</b><span className="small muted">of all brands&apos; slots</span></div>
                <div><span className="label">best rank</span><b className="tnum">#{best.best}</b><span className="small muted">{best.k} · {best.l}</span></div>
              </div>
              {!z.sponsored && <p className="small muted" style={{ margin: 0 }}>Zepto showed no ads to our logged-out session, so ad share isn&apos;t measured.</p>}

              <div className="zheat" style={{ "--cols": z.localities.length }} role="table" aria-label={`${brand} rank by keyword and address`}>
                <div role="row" className="zh-row zh-head"><span role="columnheader">keyword</span>{z.localities.map((l) => <span key={l} role="columnheader">{l}</span>)}</div>
                {[...z.keywords].sort((a, b) => (cells[a] ? 0 : 1) - (cells[b] ? 0 : 1)).map((k) => (
                  <div role="row" className="zh-row" key={k}>
                    <span role="rowheader">{k}</span>
                    {z.localities.map((l) => {
                      const c = cells[k]?.[l];
                      const tone = !c ? "none" : c.best <= 8 ? "fs" : c.best <= 30 ? "mid" : "low";
                      return (
                        <span role="cell" key={l} className={`zh-cell ${tone}`} title={c ? `Best: ${c.top}. ${c.n} ${brand} products in these results.` : "not in the results fetched"}>
                          {c ? <><b>#{c.best}</b><i>{c.firstScreen ? `${c.firstScreen} on 1st screen` : "below the fold"}</i>{c.oos ? <i className="oos">{c.oos} of {c.n} out of stock</i> : null}</> : "—"}
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
              <p className="zlegend small muted">
                <span className="zh-cell fs" />first screen <span className="zh-cell mid" />9–30 <span className="zh-cell low" />31+ <span className="zh-cell none" />not found
              </p>
            </>
          ) : (
            <p className="zempty">Zepto showed no <b>{brand}</b> products in these {z.searches} searches. Pick one of the suggestions.</p>
          ))}
        </div>
      </section>

      <aside className="tile zp-crawl" aria-labelledby="zc-h">
        <div className="tile-head">
          <h2 id="zc-h"><span className="icon plain">⟳</span>Crawl Zepto</h2>
          <span className="label">{running ? "running" : "fresh results, every run"}</span>
        </div>
        <div className="tile-body">
          {run.readOnly ? (
            <p className="muted small" style={{ margin: 0 }}>Read-only snapshot: the Zepto crawl runs on a machine with Chrome.</p>
          ) : running ? (
            <div className="zrun">
              <div className="zrun-top"><span className="pdot live" /><b className="small">{run.stage?.label ?? "Starting"}</b></div>
              <div className={`zrun-bar${run.stage?.id === "session" && !p.done ? " wait" : ""}`} aria-hidden="true"><i style={{ width: `${Math.max(2, (100 * p.done) / p.total)}%` }} /></div>
              <div className="zrun-top">
                <span className="muted small tnum">{p.done} of {p.total} searches{run.eta != null ? ` · ~${mins(run.eta)} left` : ""}</span>
                <button type="button" className="chip-btn danger push" disabled={busy} onClick={() => act("kill")}>Kill</button>
              </div>
              <span className="label">searching</span>
              <KeywordEditor value={run.keywords} brief={run.briefKeywords} disabled />
            </div>
          ) : (
            <>
              <div className="zfield">
                <span className="label">keywords · {keywords.length}</span>
                <KeywordEditor value={keywords} onChange={setKeywords} brief={run.briefKeywords} />
              </div>
              <div className="zfield">
                <span className="label">addresses · fixed by the brief</span>
                <p className="small muted" style={{ margin: 0 }}>Koramangala 5th Block 560095 · Whitefield (ITPL Main Road) 560066 · Yelahanka New Town 560064</p>
              </div>
              {mounted && run.endedAt && (
                <p className={`small ${run.state === "finished" && !run.missing.length ? "muted" : "down"}`} style={{ margin: 0 }}>
                  {OUT[run.state]} {when(run.endedAt)}{run.resumable != null ? ` with ${run.resumable} of ${p.total} searches` : ""}{run.why ? `: ${run.why}` : ""}.
                </p>
              )}
              {run.missing.length > 0 && (
                <div className="zmiss small">
                  <b>Zepto didn&apos;t answer {run.missing.length === 1 ? "1 search" : `${run.missing.length} searches`}</b> properly (tried 3 times each):
                  <ul>{run.missing.map((m) => <li key={m.where + m.keyword}>{m.where} · {m.keyword} <span className="muted">({m.why})</span></li>)}</ul>
                  Retrying usually works; the rest of the run is kept.
                </div>
              )}
              <button type="button" className="btn primary zgo" disabled={busy || !keywords.length} onClick={() => act("start")}>
                {resume ? (run.state === "finished" ? `Retry ${p.total - run.resumable} missing ${p.total - run.resumable === 1 ? "search" : "searches"}` : `Resume crawl (${run.resumable}/${p.total} saved)`)
                        : `Crawl ${searches} searches`}
              </button>
              {resume && <button type="button" className="linkish small" disabled={busy} onClick={() => act("start", true)}>Or start a fresh crawl of all {searches}</button>}
              <p className="small muted" style={{ margin: 0 }}>
                {keywords.length} keywords × 3 addresses, about {mins(searches * 10)}. Chrome opens off-screen for a session; results come from Zepto&apos;s own API.
                {!same(keywords, run.briefKeywords) && " Custom keywords: saved with this run, so Part 1’s CSV (the brief’s 10) is left as it is."}
              </p>
            </>
          )}
          {error && <p className="small down" role="alert" style={{ margin: 0 }}>{error}</p>}
        </div>
      </aside>
    </div>
  );
}
