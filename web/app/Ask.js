"use client";
// The ask-box, docked in the corner. Every answer comes with the SQL behind it.
// Opens from the dock button, from any link to #ask, or by pressing "/".
import { useEffect, useRef, useState } from "react";

const EXAMPLES = ["How did we do on protein bar this week?", "Why did we drop in Bengaluru?", "Is anything out of stock that shouldn't be?"];

function Chat() {
  const [turns, setTurns] = useState([]); // {role, content, trace?, error?}
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  const input = useRef(null);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }, [turns, busy]);

  async function send(text) {
    const question = text.trim();
    if (!question || busy) return;
    const next = [...turns, { role: "user", content: question }];
    setTurns(next); setQ(""); setBusy(true);
    try {
      const history = next.filter((t) => !t.error).map(({ role, content }) => ({ role, content }));
      const res = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ history }) });
      const data = await res.json();
      setTurns([...next, data.error ? { role: "assistant", content: data.error, error: true } : { role: "assistant", content: data.answer, trace: data.trace }]);
    } catch {
      setTurns([...next, { role: "assistant", content: "Couldn't reach the server.", error: true }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ask">
      <div className="turns" aria-live="polite">
        {turns.length === 0 && (
          <div className="examples">
            <p className="muted small" style={{ margin: "0 0 6px" }}>Ask in plain English. Every number comes from a query you can open and check.</p>
            {EXAMPLES.map((e) => <button key={e} type="button" className="chip" onClick={() => send(e)}>{e}<span aria-hidden="true">↵</span></button>)}
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className={`turn ${t.role}${t.error ? " error" : ""}`}>
            <p>{t.content}</p>
            {t.trace?.length > 0 && (
              <details>
                <summary>How I got this · {t.trace.length} {t.trace.length === 1 ? "query" : "queries"}</summary>
                {t.trace.map((s, j) => (
                  <div key={j} className="q">
                    <div className="purpose">{s.purpose}</div>
                    <pre>{s.sql}</pre>
                    <div className="label" style={{ marginTop: 8 }}>{s.error ? `error: ${s.error}` : `${s.row_count} row${s.row_count === 1 ? "" : "s"}`}</div>
                    {s.rows?.length > 0 && <pre>{s.rows.slice(0, 8).map((r) => JSON.stringify(r)).join("\n")}{s.row_count > 8 ? "\n…" : ""}</pre>}
                  </div>
                ))}
              </details>
            )}
          </div>
        ))}
        {busy && <div className="thinking" role="status"><i /><i /><i /> Querying the crawl…</div>}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(q); }}>
        <label htmlFor="ask-q" className="sr-only">Question</label>
        <input ref={input} id="ask-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Who took our slots on energy bar?" autoComplete="off" />
        <button type="submit" className="btn primary" disabled={busy || !q.trim()}>Ask <span aria-hidden="true">↵</span></button>
      </form>
    </div>
  );
}

export default function AskDock({ hello }) {
  const [open, setOpen] = useState(false);
  const [greet, setGreet] = useState(true);
  const [part, setPart] = useState("Hello");

  useEffect(() => {
    const h = new Date().getHours();
    setPart(h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening");
    const fromHash = () => { if (location.hash === "#ask") { setOpen(true); history.replaceState(null, "", location.pathname + location.search); } };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "/" && !/input|textarea/i.test(document.activeElement?.tagName)) { e.preventDefault(); setOpen(true); }
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("hashchange", fromHash); window.removeEventListener("keydown", onKey); };
  }, []);

  return (
    <div className="dock">
      {open ? (
        <section className="dock-panel" role="dialog" aria-label="Ask the data">
          <div className="tile-head">
            <h2><span className="orb" style={{ width: 22, height: 22 }} /> Ask the data</h2>
            <button type="button" className="x" onClick={() => setOpen(false)} aria-label="Close">×</button>
          </div>
          <Chat />
        </section>
      ) : (
        <>
          {greet && (
            <div className="dock-hello">
              <b>{part}.</b>{hello}
              <button type="button" onClick={() => setGreet(false)} aria-label="Dismiss">×</button>
            </div>
          )}
          <button type="button" className="dock-btn" onClick={() => setOpen(true)}>
            <span className="orb" /> Ask the data <kbd style={{ opacity: 0.6, font: "11px var(--mono)" }}>/</kbd>
          </button>
        </>
      )}
    </div>
  );
}
