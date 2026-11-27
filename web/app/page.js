import { morning, RECENT_DAYS } from "../lib/morning.js";
import Ask from "./Ask.js";

export const dynamic = "force-dynamic"; // read the database on every visit, not at build time

const pct = (x) => (x == null || Number.isNaN(x) ? "—" : `${(x * 100).toFixed(1)}%`);
const pts = (x) => (x == null || Number.isNaN(x) ? "—" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}`);
const day = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const span = (w) => `${day(w[0])} – ${day(w.at(-1))}`;

function Spark({ values, label }) {
  const W = 280, H = 56, P = 4;
  const nums = values.filter((v) => v != null);
  if (!nums.length) return null;
  const lo = Math.min(...nums), hi = Math.max(...nums), r = hi - lo || 1;
  const x = (i) => P + (i * (W - 2 * P)) / Math.max(1, values.length - 1);
  const y = (v) => H - P - ((v - lo) / r) * (H - 2 * P);
  // break the line at unmeasured days instead of drawing them as zero
  const segs = [];
  values.forEach((v, i) => {
    if (v == null) return;
    if (i === 0 || values[i - 1] == null) segs.push([]);
    segs.at(-1).push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  });
  const last = values.length - 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="spark" role="img" aria-label={label}>
      {segs.map((s, i) => <polyline key={i} points={s.join(" ")} />)}
      {values[last] != null && <circle cx={x(last)} cy={y(values[last])} r="3.5" />}
    </svg>
  );
}

export default function Page() {
  const m = morning();
  const cov = m.coverage.find((c) => c.day === m.latest);
  const usable = cov.searches_expected - cov.excluded;
  const problems = m.checks.filter((c) => c.severity !== "info").length;

  return (
    <main>
      <header className="top">
        <div>
          <div className="eyebrow">{m.brand} · QuickShelf search</div>
          <h1>Morning shelf report</h1>
          <div className="muted">Data through {day(m.latest)} 2026 · “now” = {span(m.recent)}, compared with {span(m.base)}</div>
        </div>
        <a href="#quality" className={`pill ${cov.first_screen_measured < usable ? "warn" : "ok"}`}>
          {cov.first_screen_measured}/{usable} searches measured on {day(m.latest)}
          {problems ? ` · ${problems} data notes` : ""}
        </a>
      </header>

      <section className="headline card" aria-label="Summary">
        {m.headline.map((s, i) => <p key={i}>{s}</p>)}
      </section>

      <section className="kpis">
        <div className="card kpi">
          <div className="kpi-label">Organic first-screen share <span className="tag">owned</span></div>
          <div className="kpi-value">{pct(m.me?.organicNow)} <span className={m.me?.organicNow < m.me?.organicBase ? "down" : "up"}>{pts(m.me?.organicNow - m.me?.organicBase)} pts</span></div>
          <Spark values={m.trend.map((t) => t.organic)} label="Daily organic first-screen share, 14 days" />
          <div className="muted small">Yesterday {pct(m.trend.at(-1).organic)} · share of organic slots in positions 1–8, weighted by search volume</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">Sponsored share <span className="tag rented">rented</span></div>
          <div className="kpi-value">{pct(m.me?.sponsoredNow)} <span className="neutral">{pts(m.me?.sponsoredNow - m.me?.sponsoredBase)} pts</span></div>
          <Spark values={m.trend.map((t) => t.sponsored)} label="Daily sponsored share, 14 days" />
          <div className="muted small">Yesterday {pct(m.trend.at(-1).sponsored)} · share of ad slots on the first screen</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">Out of stock, {RECENT_DAYS}+ days running</div>
          <div className={`kpi-value ${m.stock.length ? "down" : ""}`}>{m.stock.length}</div>
          <div className="muted small">store × product pairs still out today. {m.oosYesterday} more were out on {day(m.latest)} only, which is usually noise.</div>
        </div>
      </section>

      <div className="cols">
        <section className="card" aria-labelledby="loss-h">
          <h2 id="loss-h">Where we lost ground</h2>
          <p className="muted small">Our organic share by keyword and city, now vs before, ranked by how much of the overall drop each explains.</p>
          <div className="scroll">
            <table>
              <thead>
                <tr><th>Keyword · city</th><th className="num">Searches/mo</th><th className="num">Before → now</th><th>Who gained</th><th>Worst stores</th></tr>
              </thead>
              <tbody>
                {m.losses.map((d) => (
                  <tr key={d.keyword + d.city}>
                    <td><strong>{d.keyword}</strong><br /><span className="muted">{d.city}</span></td>
                    <td className="num">{d.searches.toLocaleString("en-IN")}</td>
                    <td className="num">{pct(d.base)} → {pct(d.now)}<br /><span className="down">{pts(d.delta)} pts</span></td>
                    <td>
                      {d.rival ? <>
                        <strong>{d.rival.brand}</strong><br />
                        <span className="muted small">organic {pts(d.rival.now - d.rival.base)} · ads {pct(d.rival.sponsoredBase)} → {pct(d.rival.sponsoredNow)}</span>
                      </> : "—"}
                    </td>
                    <td className="small">
                      {d.stores.map((s) => (
                        <div key={s.name}>{s.name} {pts(s.delta)}{s.oosRecent ? <span className="oos"> · {s.oosRecent} out-of-stock slots</span> : null}</div>
                      ))}
                    </td>
                  </tr>
                ))}
                {!m.losses.length && <tr><td colSpan={5} className="muted">No keyword lost meaningful share.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
        <Ask />
      </div>

      <section className="card" aria-labelledby="stock-h">
        <h2 id="stock-h">Out of stock where we rank</h2>
        {m.stock.length ? (
          <ul className="plain">
            {m.stock.map((s) => (
              <li key={s.store + s.productId}><strong>{s.product}</strong> at {s.store} ({s.city}): out since {day(s.since)}, {s.days} days. Seen on {s.keywords.replaceAll(",", ", ")}.</li>
            ))}
          </ul>
        ) : <p className="muted">Nothing has been out of stock {RECENT_DAYS}+ days in a row.</p>}
      </section>

      <section className="card" aria-labelledby="comp-h">
        <h2 id="comp-h">Competitors</h2>
        <div className="scroll">
          <table>
            <thead><tr><th>Brand</th><th className="num">Organic now</th><th className="num">Change</th><th className="num">Ad slots now</th><th className="num">Change</th></tr></thead>
            <tbody>
              {m.brands.map((b) => (
                <tr key={b.brand} className={b.brand === m.brand ? "me" : ""}>
                  <td>{b.brand}</td>
                  <td className="num">{pct(b.organicNow)}</td>
                  <td className="num">{pts(b.organicNow - b.organicBase)}</td>
                  <td className="num">{pct(b.sponsoredNow)}</td>
                  <td className="num">{pts(b.sponsoredNow - b.sponsoredBase)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" id="quality" aria-labelledby="q-h">
        <h2 id="q-h">Data quality: what was and wasn't measured</h2>
        <ul className="plain">
          {m.checks.map((c, i) => <li key={i}><span className={`sev ${c.severity}`}>{c.severity}</span> {c.message}</li>)}
        </ul>
        <details>
          <summary>Coverage by day</summary>
          <div className="scroll">
            <table>
              <thead><tr><th>Day</th><th className="num">Searches</th><th className="num">First screen measured</th><th className="num">All pages</th><th className="num">Not measured</th><th className="num">Excluded</th></tr></thead>
              <tbody>
                {m.coverage.map((c) => (
                  <tr key={c.day}><td>{day(c.day)}</td><td className="num">{c.searches_expected}</td><td className="num">{c.first_screen_measured}</td>
                    <td className="num">{c.fully_measured}</td><td className="num">{c.not_measured}</td><td className="num">{c.excluded}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
    </main>
  );
}
