import { morning, RECENT_DAYS } from "../../lib/morning.js";
import Nav from "../Nav.js";
import Ask from "../Ask.js";
import Findings, { Delta, day, pct, pts, span } from "../Findings.js";

export const dynamic = "force-dynamic"; // read the database on every visit, not at build time
export const metadata = { title: "Today's report" };

export default function Report() {
  const m = morning();
  const cov = m.coverage.find((c) => c.day === m.latest);
  const usable = cov.searches_expected - cov.excluded;
  const problems = m.checks.filter((c) => c.severity !== "info").length;
  const weekday = new Date(m.latest + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });

  return (
    <>
      <Nav active="report" />
      <main className="wrap report">
        <div className="report-head reveal">
          <div>
            <div className="label"><b>●</b> {m.brand} · QuickShelf search · data through {day(m.latest)} 2026</div>
            <h1>{weekday}&apos;s <em>shelf.</em></h1>
            <div className="muted small">“Now” is {span(m.recent)}, compared with {span(m.base)}. Shares count positions 1–8 only.</div>
          </div>
          <a href="#quality" className={`pill${cov.first_screen_measured < usable ? " warn" : ""}`}>
            <span className="dot" />
            <span className="tnum">{cov.first_screen_measured}/{usable}</span> searches measured{problems ? ` · ${problems} data notes` : ""}
          </a>
        </div>

        <div className="top-grid">
          <div className="reveal d1"><Findings m={m} /></div>
          <div className="reveal d2"><Ask /></div>
        </div>

            <section className="card reveal d3" id="losses" aria-labelledby="loss-h">
              <div className="card-head">
                <h2 id="loss-h" className="card-title">Where we lost ground</h2>
                <span className="label">ranked by share of the overall drop</span>
              </div>
              <div className="scroll">
                <table>
                  <thead>
                    <tr><th>Keyword · city</th><th className="num">Searches/mo</th><th className="num">Before → now</th><th>Who gained</th><th>Worst stores</th></tr>
                  </thead>
                  <tbody>
                    {m.losses.map((d) => (
                      <tr key={d.keyword + d.city}>
                        <td><strong>{d.keyword}</strong><div className="muted small">{d.city}</div></td>
                        <td className="num">{d.searches.toLocaleString("en-IN")}</td>
                        <td className="num">{pct(d.base)} → {pct(d.now)}<div style={{ marginTop: 6 }}><Delta x={d.delta} /></div></td>
                        <td>
                          {d.rival ? <>
                            <strong>{d.rival.brand}</strong>
                            <div className="muted small tnum">organic {pts(d.rival.now - d.rival.base)} · ads {pct(d.rival.sponsoredBase)} → {pct(d.rival.sponsoredNow)}</div>
                          </> : "—"}
                        </td>
                        <td className="small">
                          {d.stores.map((s) => (
                            <div key={s.name} className="tnum">{s.name} <span className={s.delta < 0 ? "down" : "up"}>{pts(s.delta)}</span>{s.oosRecent ? <span className="rent"> · {s.oosRecent} out-of-stock slots</span> : null}</div>
                          ))}
                        </td>
                      </tr>
                    ))}
                    {!m.losses.length && <tr><td colSpan={5} className="muted">No keyword lost meaningful share.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>

            <div className="two">
            <section className="card" aria-labelledby="stock-h">
              <div className="card-head"><h2 id="stock-h" className="card-title">Out of stock where we rank</h2><span className="label">v_oos_now</span></div>
              {m.stock.length ? (
                <ul className="plain">
                  {m.stock.map((s) => (
                    <li key={s.store + s.productId}><strong>{s.product}</strong> at {s.store} ({s.city}): out since {day(s.since)}, <span className="down tnum">{s.days} days</span>. <span className="muted">Seen on {s.keywords.replaceAll(",", ", ")}.</span></li>
                  ))}
                </ul>
              ) : <p className="muted">Nothing has been out of stock {RECENT_DAYS}+ days in a row.</p>}
            </section>

            <section className="card" aria-labelledby="comp-h">
              <div className="card-head"><h2 id="comp-h" className="card-title">Competitors</h2><span className="label">{span(m.recent)} vs {span(m.base)}</span></div>
              <div className="scroll">
                <table>
                  <thead><tr><th>Brand</th><th className="num">Organic now</th><th className="num">Change</th><th className="num">Ad slots now</th><th className="num">Change</th></tr></thead>
                  <tbody>
                    {m.brands.map((b) => (
                      <tr key={b.brand} className={b.brand === m.brand ? "me" : ""}>
                        <td>{b.brand}{b.brand === m.brand ? <span className="muted small"> · us</span> : null}</td>
                        <td className="num">{pct(b.organicNow)}</td>
                        <td className="num"><Delta x={b.organicNow - b.organicBase} neutral={b.brand !== m.brand} unit="" /></td>
                        <td className="num rent">{pct(b.sponsoredNow)}</td>
                        <td className="num"><Delta x={b.sponsoredNow - b.sponsoredBase} neutral={b.brand !== m.brand} unit="" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            </div>

            <section className="card" id="quality" aria-labelledby="q-h">
              <div className="card-head"><h2 id="q-h" className="card-title">What was and wasn&apos;t measured</h2><span className="label">check_log</span></div>
              <ul className="plain">
                {m.checks.map((c, i) => <li key={i}><span className={`sev ${c.severity}`}>{c.severity}</span>{c.message}</li>)}
              </ul>
              <details>
                <summary>Coverage by day</summary>
                <div className="scroll">
                  <table>
                    <thead><tr><th>Day</th><th className="num">Searches</th><th className="num">First screen</th><th className="num">All pages</th><th className="num">Not measured</th><th className="num">Excluded</th></tr></thead>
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
    </>
  );
}
