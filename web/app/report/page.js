import Link from "next/link";
import { morning } from "../../lib/morning.js";
import Nav from "../Nav.js";
import Footer from "../Footer.js";
import AskDock from "../Ask.js";
import { Delta, day, pct, pts, span } from "../Findings.js";
import { Gauge, Kpi, absPts, todo } from "../Tiles.js";

export const dynamic = "force-dynamic"; // read the database on every visit, not at build time
export const metadata = { title: "Today's report" };

export default async function Report({ searchParams }) {
  const { city } = await searchParams;
  const m = morning(city ?? null);
  const cov = m.coverage.find((c) => c.day === m.latest);
  const usable = cov.searches_expected - cov.excluded;
  const problems = m.checks.filter((c) => c.severity !== "info").length;
  const rivals = m.brands.filter((b) => b.brand !== m.brand);
  const topOrganic = rivals[0];
  const topAds = [...rivals].sort((a, b) => (b.sponsoredNow ?? 0) - (a.sponsoredNow ?? 0))[0];
  const maxShare = Math.max(...m.losses.flatMap((d) => [d.base, d.now]), 0.01);
  const weekday = new Date(m.latest + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  const actions = todo(m);
  const where = m.city ?? "all cities";

  return (
    <>
      <Nav active="report" />
      <main className="wrap dash" id="top">
        <div className="dash-head reveal">
          <div>
            <div className="label"><b>●</b> {m.brand} · QuickShelf search · data through {day(m.latest)} 2026</div>
            <h1>{weekday}&apos;s <em>shelf.</em></h1>
          </div>
        </div>

        <div className="dash-bar reveal d1">
          <nav className="tabs" aria-label="City">
            <Link href="/report" aria-current={m.city ? undefined : "page"}>All cities</Link>
            {m.cities.map((c) => <Link key={c} href={`/report?city=${encodeURIComponent(c)}`} aria-current={m.city === c ? "page" : undefined}>{c}</Link>)}
          </nav>
          <div className="controls">
            <span className="pill">
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4"><rect x="2" y="3" width="12" height="11" rx="2" /><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" /></svg>
              <span className="tnum">{span(m.recent)}</span><span className="muted">vs {span(m.base)}</span>
            </span>
            <a href="#quality" className={`pill${cov.first_screen_measured < usable || problems ? " warn" : ""}`}>
              <span className="dot" /><span className="tnum">{cov.first_screen_measured}/{usable}</span> measured{problems ? ` · ${problems} notes` : ""}
            </a>
          </div>
        </div>

        <div className="grid-3 reveal d2">
          <Kpi title="Organic first-screen share" tag="owned" icon="◆" tone="owned" color="var(--owned)"
            now={m.me?.organicNow} base={m.me?.organicBase} baseSpan={span(m.base)} days={m.days}
            mine={m.series[m.brand]?.organic} bench={m.series[topOrganic?.brand]?.organic} benchName={topOrganic?.brand} />
          <Kpi title="Sponsored share" tag="rented" icon="₹" tone="rented" color="var(--rented)"
            now={m.me?.sponsoredNow} base={m.me?.sponsoredBase} baseSpan={span(m.base)} days={m.days}
            mine={m.series[m.brand]?.sponsored} bench={m.series[topAds?.brand]?.sponsored} benchName={topAds?.brand} />
          <section className="tile wide-md">
            <div className="tile-head">
              <h2><span className="icon owned">✦</span>What to do today</h2>
              <span className="label">{where}</span>
            </div>
            <div className="tile-body">
              {actions.length ? (
                <ul className="recs">
                  {actions.map((a) => (
                    <li key={a.title}><span className={`icon ${a.tone}`}>{a.icon}</span><div><b>{a.title}</b><p>{a.text}</p></div></li>
                  ))}
                </ul>
              ) : <p className="muted">Nothing needs attention: no losses and nothing out of stock.</p>}
            </div>
          </section>
        </div>

        <div className="grid-3">
          <section className="tile span-2 wide-md" id="losses">
            <div className="tile-head">
              <h2><span className="icon down">↓</span>Where we lost ground</h2>
              <span className="label">organic share · {span(m.base)} → {span(m.recent)}</span>
            </div>
            <div className="tile-body">
              {m.losses.length ? (
                <ul className="losses">
                  {m.losses.map((d) => (
                    <li key={d.keyword + d.city}>
                      <div className="kw"><b>{d.keyword}</b><span>{d.city} · {d.searches.toLocaleString("en-IN")}/mo</span></div>
                      <div className="bars" aria-label={`${pct(d.base)} before, ${pct(d.now)} now`}>
                        <div><i className="was" style={{ width: `${(d.base / maxShare) * 100}%` }} /><span className="tnum">{pct(d.base)}</span></div>
                        <div><i className="now" style={{ width: `${(d.now / maxShare) * 100}%` }} /><span className="tnum">{pct(d.now)}</span></div>
                      </div>
                      <Delta x={d.delta} />
                      <div className="who">
                        {d.rival ? <><b>{d.rival.brand}</b> · ads {pct(d.rival.sponsoredBase)} → {pct(d.rival.sponsoredNow)}</> : "—"}
                        <div className="muted small">worst: {d.stores.slice(0, 2).map((s) => `${s.name} ${pts(s.delta)}`).join(", ")}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : <p className="muted">No keyword lost a meaningful share of organic slots.</p>}
            </div>
          </section>
          <section className="tile">
            <div className="tile-head">
              <h2><span className="icon plain">◐</span>Who owns the first screen</h2>
              <span className="label">organic</span>
            </div>
            <div className="tile-body"><Gauge brands={m.brands} me={m.brand} /></div>
          </section>
        </div>

        <div className="grid-3">
          <section className="tile">
            <div className="tile-head">
              <h2><span className="icon down">!</span>Out of stock where we rank</h2>
              <span className="label">3+ days</span>
            </div>
            <div className="tile-body">
              {m.stock.length ? (
                <ul className="plain">
                  {m.stock.map((s) => (
                    <li key={s.store + s.productId}><b>{s.product}</b><div className="small muted">{s.store} · {s.city} · out since {day(s.since)}, <span className="down tnum">{s.days} days</span></div></li>
                  ))}
                </ul>
              ) : <p className="muted">Nothing has been out of stock three days running.</p>}
              <p className="small muted" style={{ margin: 0 }}>{m.oosYesterday} more store × product pairs out 1–2 days, usually noise.</p>
            </div>
          </section>
          <section className="tile span-2 wide-md">
            <div className="tile-head">
              <h2><span className="icon plain">⇅</span>Competitors</h2>
              <span className="label">{span(m.recent)} vs {span(m.base)}</span>
            </div>
            <div className="tile-body scroll">
              <table>
                <thead><tr><th>Brand</th><th className="num">Organic</th><th className="num">Change</th><th className="num">Ad slots</th><th className="num">Change</th></tr></thead>
                <tbody>
                  {m.brands.map((b) => (
                    <tr key={b.brand}>
                      <td>{b.brand === m.brand ? <b>{b.brand} <span className="tag">us</span></b> : b.brand}</td>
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

        <section className="tile" id="quality">
          <div className="tile-head">
            <h2><span className="icon plain">✓</span>What was and wasn&apos;t measured</h2>
            <span className="label">all cities · check_log</span>
          </div>
          <div className="tile-body quality">
            <div>
              <div className="mini-cov" style={{ "--n": m.coverage.length }} role="img" aria-label="First-screen coverage by day">
                {m.coverage.map((c, i) => (
                  <i key={c.day} className={c.fully_measured < c.first_screen_measured ? "partial" : undefined}
                     title={`${day(c.day)}: ${c.first_screen_measured}/${c.searches_expected - c.excluded} first screens, ${c.fully_measured} complete`}
                     style={{ height: `${(100 * c.first_screen_measured) / (c.searches_expected - c.excluded)}%`, animationDelay: `${i * 0.03}s` }} />
                ))}
              </div>
              <p className="small muted" style={{ margin: "10px 0 0" }}>First screens measured per day, {day(m.days[0])}–{day(m.latest)}. Hatched: positions 9+ missing.</p>
            </div>
            <ul className="plain">
              {m.checks.map((c, i) => <li key={i} className="small"><span className={`sev ${c.severity}`}>{c.severity}</span>{c.message}</li>)}
            </ul>
          </div>
        </section>
      </main>
      <Footer share={pct(m.me?.organicNow)} latest={day(m.latest)} />
      <AskDock hello={` ${m.city ? `In ${m.city}, o` : "O"}rganic share is ${pct(m.me?.organicNow)}, ${m.me?.organicNow < m.me?.organicBase ? "down" : "up"} ${absPts(m.me?.organicNow - m.me?.organicBase)}. Ask me why.`} />
    </>
  );
}
