// The morning page, briefing first: what happened (3 sentences), what to do about it, then the
// evidence behind each point, one panel at a time.
import Link from "next/link";
import { morning } from "../../lib/morning.js";
import { hasData } from "../../lib/db.js";
import { status } from "../../lib/crawl.js";
import CrawlPanel from "../CrawlPanel.js";
import Empty from "../Empty.js";
import Nav from "../Nav.js";
import Footer from "../Footer.js";
import AskDock from "../Ask.js";
import Tabs from "../Tabs.js";
import ZeptoView from "../ZeptoPanel.js";
import ViewSwitch from "../ViewSwitch.js";
import { zepto } from "../../lib/zepto.js";
import { shownCsv, zeptoStatus } from "../../lib/zeptoRun.js";
import { Delta, Spark, day, pct, pts, span } from "../Findings.js";
import { Gauge, Kpi, absPts, todo } from "../Tiles.js";

export const dynamic = "force-dynamic"; // read the database on every visit, not at build time
export const metadata = { title: "Today's report" };

const dir = (x) => (Math.abs(x) < 0.0005 ? "flat" : x < 0 ? "down" : "up");

function Brief({ m }) {
  const change = m.me.organicNow - m.me.organicBase;
  const ads = m.me.sponsoredNow - m.me.sponsoredBase;
  const top = m.losses[0];
  const r = top?.rival;
  const stock = m.stock[0];
  const where = stock ? m.stock.filter((s) => s.productId === stock.productId).map((s) => s.store) : [];
  return (
    <section className="brief-card reveal d1" aria-label="This morning in three sentences">
      <div className="brief-text">
        <p>
          <span className="label">Visibility</span>
          Organic first-screen share is <b className="hl">{pct(m.me.organicNow)}</b> for {span(m.recent)},{" "}
          <b className={dir(change)}>{dir(change) === "flat" ? "flat" : `${dir(change)} ${absPts(change)}`}</b> on the {m.base.length} days before.
        </p>
        {top ? (
          <p>
            <span className="label">Biggest loss</span>
            “{top.keyword}” in {top.city} fell <b className="down">{absPts(top.delta)}</b>
            {r && r.sponsoredNow - (r.sponsoredBase ?? 0) > 0.1
              ? <>. <b>{r.brand}</b> took <b className="rent">{pct(r.sponsoredNow)}</b> of the ad slots there (was {pct(r.sponsoredBase ?? 0)}).</>
              : r ? <>; <b>{r.brand}</b> gained the most first-screen slots.</> : "."}
          </p>
        ) : <p><span className="label">Losses</span>No keyword lost a meaningful share.</p>}
        {stock ? (
          <p>
            <span className="label">Stock</span>
            <b>{stock.product}</b> has been out at {where.join(" and ")} for <b className="down">{stock.days} days</b>.
          </p>
        ) : <p><span className="label">Stock</span>Nothing of ours has been out three days running.</p>}
      </div>
      <aside className="brief-side">
        <div><span className="label">owned · organic</span><b className="tnum">{pct(m.me.organicNow)}</b><Delta x={change} /><Spark values={m.trend.map((t) => t.organic)} label="Organic share, 14 days" /></div>
        <div><span className="label">rented · ads</span><b className="tnum rent">{pct(m.me.sponsoredNow)}</b><Delta x={ads} /><Spark rented values={m.trend.map((t) => t.sponsored)} label="Sponsored share, 14 days" /></div>
      </aside>
    </section>
  );
}

// The Zepto tab: Part 1, independent of the QuickShelf data, so it works before any QuickShelf crawl.
function ZeptoTab() {
  return (
    <>
      <Nav active="report" />
      <main className="wrap dash" id="top">
        <ViewSwitch view="zepto" />
        <div className="dash-head reveal">
          <div>
            <div className="label"><b>●</b> Zepto · 3 Bengaluru addresses · results from Zepto&apos;s own search API</div>
            <h1>Zepto <em>search.</em></h1>
          </div>
        </div>
        <ZeptoView initial={{ run: zeptoStatus(), data: zepto("Pintola", shownCsv()) }} />
      </main>
    </>
  );
}

export default async function Report({ searchParams }) {
  const { city, view } = await searchParams;
  if (view === "zepto") return <ZeptoTab />;
  if (!hasData()) return <Empty active="report" />;
  const m = morning(city ?? null);
  const pipe = status();
  const rivals = m.brands.filter((b) => b.brand !== m.brand);
  const topOrganic = rivals[0];
  const topAds = [...rivals].sort((a, b) => (b.sponsoredNow ?? 0) - (a.sponsoredNow ?? 0))[0];
  const maxShare = Math.max(...m.losses.flatMap((d) => [d.base, d.now]), 0.01);
  const weekday = new Date(m.latest + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  const actions = todo(m);
  const problems = m.checks.filter((c) => c.severity !== "info").length;

  return (
    <>
      <Nav active="report" />
      <main className="wrap dash" id="top">
        <ViewSwitch view="quickshelf" />
        <div className="dash-head reveal">
          <div>
            <div className="label"><b>●</b> {m.brand} · QuickShelf search · data through {day(m.latest)} 2026 · {span(m.recent)} vs {span(m.base)}</div>
            <h1>{weekday}&apos;s <em>shelf.</em></h1>
          </div>
          <nav className="tabs" aria-label="City">
            <Link href="/report" aria-current={m.city ? undefined : "page"}>All cities</Link>
            {m.cities.map((c) => <Link key={c} href={`/report?city=${encodeURIComponent(c)}`} aria-current={m.city === c ? "page" : undefined}>{c}</Link>)}
          </nav>
        </div>
        <CrawlPanel initial={pipe} compact />

        <Brief m={m} />

        {actions.length > 0 && (
          <section aria-labelledby="do-h" className="reveal d2">
            <h2 id="do-h" className="label section-label"><b>✦</b> do today · {m.city ?? "all cities"}</h2>
            <div className="do-grid">
              {actions.map((a) => (
                <a key={a.title} href={`#tab-${a.tab}`} className={`do-card ${a.tone}`}>
                  <span className={`icon ${a.tone}`}>{a.icon}</span>
                  <b>{a.title}</b>
                  <p>{a.text}</p>
                  <span className="go">See the evidence →</span>
                </a>
              ))}
            </div>
          </section>
        )}

        <Tabs tabs={[
          { id: "visibility", label: "Visibility" },
          { id: "losses", label: "Where we lost", badge: m.losses.length, tone: m.losses.length ? "down" : "" },
          { id: "competitors", label: "Competitors" },
          { id: "stock", label: "Stock", badge: m.stock.length, tone: m.stock.length ? "down" : "" },
          { id: "data", label: "Data", badge: problems || null, tone: "warn" },
        ]}>
          {/* visibility */}
          <div className="ev-grid-2">
            <Kpi title="Organic first-screen share" tag="owned" icon="◆" tone="owned" color="var(--owned)"
              now={m.me.organicNow} base={m.me.organicBase} baseSpan={span(m.base)} days={m.days}
              mine={m.series[m.brand]?.organic} bench={m.series[topOrganic?.brand]?.organic} benchName={topOrganic?.brand} />
            <Kpi title="Sponsored share" tag="rented" icon="₹" tone="rented" color="var(--rented)"
              now={m.me.sponsoredNow} base={m.me.sponsoredBase} baseSpan={span(m.base)} days={m.days}
              mine={m.series[m.brand]?.sponsored} bench={m.series[topAds?.brand]?.sponsored} benchName={topAds?.brand} />
          </div>

          {/* losses */}
          <div className="ev-grid-31">
            <section className="tile">
              <div className="tile-head">
                <h3>Where we lost ground</h3>
                <span className="label">organic share · ranked by share of the drop</span>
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
              <div className="tile-head"><h3>Who owns the first screen</h3><span className="label">organic</span></div>
              <div className="tile-body"><Gauge brands={m.brands} me={m.brand} /></div>
            </section>
          </div>

          {/* competitors */}
          <section className="tile">
            <div className="tile-head"><h3>Competitors</h3><span className="label">{span(m.recent)} vs {span(m.base)}</span></div>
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

          {/* stock */}
          <section className="tile">
            <div className="tile-head"><h3>Out of stock where we rank</h3><span className="label">3+ days in a row, still out</span></div>
            <div className="tile-body">
              {m.stock.length ? (
                <ul className="plain">
                  {m.stock.map((s) => (
                    <li key={s.store + s.productId}><b>{s.product}</b><div className="small muted">{s.store} · {s.city} · out since {day(s.since)}, <span className="down tnum">{s.days} days</span> · seen on {s.keywords.replaceAll(",", ", ")}</div></li>
                  ))}
                </ul>
              ) : <p className="muted">Nothing has been out of stock three days running.</p>}
              <p className="small muted" style={{ margin: 0 }}>{m.oosYesterday} more store × product pairs out 1–2 days, usually noise.</p>
            </div>
          </section>

          {/* data */}
          <div className="ev-grid-2">
            <section className="tile" id="quality">
              <div className="tile-head"><h3>What was and wasn&apos;t measured</h3><span className="label">check_log</span></div>
              <div className="tile-body">
                <div className="mini-cov" style={{ "--n": m.coverage.length }} role="img" aria-label="First-screen coverage by day">
                  {m.coverage.map((c, i) => (
                    <i key={c.day} className={c.fully_measured < c.first_screen_measured ? "partial" : undefined}
                       title={`${day(c.day)}: ${c.first_screen_measured}/${c.searches_expected - c.excluded} first screens, ${c.fully_measured} complete`}
                       style={{ height: `${(100 * c.first_screen_measured) / (c.searches_expected - c.excluded)}%`, animationDelay: `${i * 0.03}s` }} />
                  ))}
                </div>
                <p className="small muted" style={{ margin: 0 }}>First screens measured per day, {day(m.days[0])}–{day(m.latest)}. Hatched: positions 9+ missing.</p>
                <ul className="plain">
                  {m.checks.map((c, i) => <li key={i} className="small"><span className={`sev ${c.severity}`}>{c.severity}</span>{c.message}</li>)}
                </ul>
              </div>
            </section>
            <CrawlPanel initial={pipe} />
          </div>
        </Tabs>
      </main>
      <Footer share={pct(m.me.organicNow)} latest={day(m.latest)} />
      <AskDock hello={` ${m.city ? `In ${m.city}, o` : "O"}rganic share is ${pct(m.me.organicNow)}, ${dir(m.me.organicNow - m.me.organicBase) === "down" ? "down" : "up"} ${absPts(m.me.organicNow - m.me.organicBase)}. Ask me why.`} />
    </>
  );
}
