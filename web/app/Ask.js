"use client";
import { useState } from "react";

const EXAMPLES = ["How did we do on protein bar this week?", "Why did we drop in Bengaluru?", "Is anything out of stock that shouldn't be?"];

export default function Ask() {
  const [turns, setTurns] = useState([]); // {role, content, trace?, error?}
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(text) {
    const question = text.trim();
    if (!question || busy) return;
    const next = [...turns, { role: "user", content: question }];
    setTurns(next);
    setQ("");
    setBusy(true);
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
    <section className="card ask" id="ask" aria-labelledby="ask-h">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 id="ask-h" className="card-title">Ask the data</h2>
        <span className="label">every number is a query you can check</span>
      </div>
      <div className="turns" aria-live="polite">
        {turns.length === 0 && (
          <div className="examples">
            {EXAMPLES.map((e) => (
              <button key={e} type="button" className="chip" onClick={() => send(e)}>{e}<span aria-hidden="true">↵</span></button>
            ))}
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
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(q); }}>
        <label htmlFor="ask-q" className="sr-only">Question</label>
        <input id="ask-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Who took our slots on energy bar?" autoComplete="off" />
        <button type="submit" className="btn primary" disabled={busy || !q.trim()}>Ask <span aria-hidden="true">↵</span></button>
      </form>
    </section>
  );
}
