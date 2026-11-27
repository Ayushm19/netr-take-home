import Link from "next/link";
import { all, BRAND, hasData } from "../lib/db.js";
import Empty from "./Empty.js";
import { morning } from "../lib/morning.js";
import { zepto } from "../lib/zepto.js";
import Nav from "./Nav.js";
import Footer from "./Footer.js";
import TypeLoop from "./TypeLoop.js";
import Findings, { day, pct, span } from "./Findings.js";
import { Kpi, absPts, todo } from "./Tiles.js";

export const dynamic = "force-dynamic";

const n = (x) => Number(x).toLocaleString("en-IN");
const STATUS = [ // how each search is shown, in the order they stack
  ["full", "full", "Every page fetched and valid"],
  ["first_screen_only", "fso", "Positions 1–8 only; 9+ not measured"],
  ["empty", "empty", "Genuinely no results"],
  ["not_measured", "gap", "Not measured: a gap, never a zero"],
  ["excluded", "excl", "Left out: duplicate or wrong store"],
];
const QUESTIONS = ["Who took our slots on protein bar?", "How did we do in Pune this week?", "What's out of stock at Whitefield?", "Why did energy bar drop?"];

export default function Home() {
  if (!hasData()) return <Empty active="home" />;
  const m = morning();
  const [shape] = all("SELECT count(DISTINCT store_id) stores, count(DISTINCT keyword) keywords, count(DISTINCT day) days FROM serp_status");
  const byDay = Object.groupBy(all("SELECT day, status, count(*) n FROM serp_status GROUP BY 1, 2 ORDER BY 1"), (r) => r.day);
  const perDay = Object.values(byDay)[0]?.reduce((s, r) => s + r.n, 0) ?? 0;
  const z = zepto();
  const actions = todo(m).slice(0, 3);
  const rivals = m.brands.filter((b) => b.brand !== m.brand);
  const topAds = [...rivals].sort((a, b) => (b.sponsoredNow ?? 0) - (a.sponsoredNow ?? 0))[0];
  const stock = m.stock[0];
  const top = m.losses[0];
  const change = m.me.organicNow - m.me.organicBase;

  return (
    <>
      <Nav active="home" />
      <main id="top">
        {/* ---------- hero ---------- */}
        <section className="hero">
          <div className="aurora" aria-hidden="true"><i /><i /><i /><i /></div>
          <div className="wrap">
            <div className="tagline reveal"><b>Live</b>{BRAND} · {shape.stores} dark stores · data through {day(m.latest)}</div>
            <h1 className="reveal d1">Your shelf, before <em>standup.</em></h1>
            <p className="lede reveal d2">
              Every morning: where {BRAND} showed up in quick-commerce search, who took its slots, and what&apos;s out of stock.
              Checked before it&apos;s shown, and every answer comes with the query behind it.
            </p>
            <div className="ctas reveal d3">
              <Link href="/report" className="btn primary">Open today&apos;s report <span className="arrow">↗</span></Link>
              <a href="#morning" className="btn ghost">See this morning ↓</a>
            </div>

            <div className="stage">
              <div className="stage-frame">
                <div className="frame-bar">
                  <div className="lights" aria-hidden="true"><i /><i /><i /></div>
                  <span className="small"><b>Quick commerce</b> <span className="muted">· {BRAND}</span></span>
                  <div className="tabs" aria-hidden="true">
                    <span aria-current="page">All cities</span>{m.cities.map((c) => <span key={c}>{c}</span>)}
                  </div>
                  <span className="pill"><span className="tnum">{span(m.recent)}</span><span className="muted">vs {span(m.base)}</span></span>
                </div>
                <div className="frame-body">
                  <Kpi compact title="Organic share" tag="owned" icon="◆" tone="owned" color="var(--owned)"
                    now={m.me.organicNow} base={m.me.organicBase} baseSpan={span(m.base)} days={m.days}
                    mine={m.series[m.brand].organic} bench={m.series[rivals[0].brand].organic} benchName={rivals[0].brand} />
                  <Kpi compact title="Sponsored share" tag="rented" icon="₹" tone="rented" color="var(--rented)"
                    now={m.me.sponsoredNow} base={m.me.sponsoredBase} baseSpan={span(m.base)} days={m.days}
                    mine={m.series[m.brand].sponsored} bench={m.series[topAds.brand].sponsored} benchName={topAds.brand} />
                  <section className="tile">
                    <div className="tile-head"><h3><span className="icon owned">✦</span>What to do today</h3></div>
                    <div className="tile-body">
                      <ul className="recs">
                        {actions.map((a) => <li key={a.title}><span className={`icon ${a.tone}`}>{a.icon}</span><div><b>{a.title}</b></div></li>)}
                      </ul>
                    </div>
                  </section>
                </div>
              </div>

              {stock && (
                <Link href="/report" className="float float-a" style={{ textDecoration: "none" }}>
                  <div><b>Restock {stock.product.replace(`${BRAND} `, "")}</b><span className="muted">{m.stock.filter((s) => s.productId === stock.productId).map((s) => s.store).join(" · ")} · out {stock.days} days</span></div>
                  <span className="go" aria-hidden="true">↑</span>
                </Link>
              )}
              <div className="float float-b">
                <p>Good morning. Organic is {change < 0 ? "down" : "up"} {absPts(change)}{top?.rival ? <>: {top.rival.brand} bought {pct(top.rival.sponsoredNow)} of the ad slots on “{top.keyword}”.</> : "."}</p>
                <Link href="/report#ask" className="ask-line" aria-label="Ask the data">
                  <TypeLoop lines={QUESTIONS} />
                  <span className="send" aria-hidden="true">➤</span>
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* ---------- 01 this morning ---------- */}
        <section className="section wrap" id="morning" aria-labelledby="m-h">
          <div className="split">
            <div>
              <div className="label"><b>01</b> · this morning</div>
              <h2 id="m-h">Five cards, <em>thirty seconds.</em></h2>
              <p className="sub">Owned and rented visibility kept apart, weighted by how much each keyword is searched, and stock checked before a competitor gets the blame. Swipe through today&apos;s.</p>
              <ul className="said">
                {m.headline.map((s, i) => <li key={i}><span>0{i + 1}</span>{s}</li>)}
              </ul>
            </div>
            <Findings m={m} />
          </div>
        </section>

        {/* ---------- 02 trust ---------- */}
        <section className="section wrap" id="trust" aria-labelledby="t-h">
          <div className="label"><b>02</b> · what we won&apos;t guess</div>
          <h2 id="t-h">Not measured is <em>not zero.</em></h2>
          <p className="sub">Each column is one day&apos;s {n(perDay)} searches across {shape.keywords} keywords. A failed page stays a gap on every chart and in every answer, so a bad crawl can&apos;t pass for a bad day.</p>
          <div className="coverage" style={{ "--n": Object.keys(byDay).length }} role="img" aria-label="Search coverage by day, stacked by status">
            {Object.entries(byDay).map(([d, rows]) => {
              const total = rows.reduce((s, r) => s + r.n, 0);
              const get = (s) => rows.find((r) => r.status === s)?.n ?? 0;
              return (
                <div className="cov-col" key={d} title={`${day(d)}\n` + STATUS.map(([s, , l]) => `${l}: ${get(s)}`).join("\n")}>
                  <div className="cov-bar">{STATUS.map(([s, cls]) => <i key={s} className={cls} style={{ height: `${(100 * get(s)) / total}%` }} />)}</div>
                  <span className="label">{day(d).split(" ")[0]}</span>
                </div>
              );
            })}
          </div>
          <div className="legend">{STATUS.map(([s, cls, l]) => <span key={s}><i className={`swatch ${cls}`} />{l}</span>)}</div>
          <ul className="plain" style={{ marginTop: 28, maxWidth: 820 }}>
            {m.checks.slice(0, 4).map((c, i) => <li key={i}><span className={`sev ${c.severity}`}>{c.severity}</span>{c.message}</li>)}
          </ul>
        </section>

        {/* ---------- 03 zepto ---------- */}
        {z && (
          <section className="section wrap" id="zepto" aria-labelledby="z-h">
            <div className="label"><b>03</b> · on a real shelf</div>
            <h2 id="z-h">Same questions, <em>Zepto.</em></h2>
            <p className="sub">
              {n(z.rows)} results from Zepto&apos;s own search API for {z.localities.length} Bengaluru addresses and {z.keywords.length} keywords, crawled
              {" "}{new Date(z.crawledAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, each address resolved to its own dark store. Here&apos;s where {z.brand} landed.
            </p>
            <section className="tile" style={{ marginTop: 32 }}>
              <div className="tile-head"><h3><span className="icon owned">#</span>{z.brand}&apos;s best position per search</h3><span className="label">{z.stores} dark stores</span></div>
              <div className="tile-body scroll">
                <table>
                  <thead><tr><th>Keyword</th>{z.localities.map((l) => <th key={l} className="num">{l}</th>)}</tr></thead>
                  <tbody>
                    {z.table.map(([kw, cells]) => (
                      <tr key={kw}>
                        <td><b>{kw}</b></td>
                        {z.localities.map((l) => {
                          const c = cells[l];
                          return (
                            <td key={l} className="num">
                              {c ? <>#{c.best}{c.firstScreen ? <span className="delta up" style={{ marginLeft: 8 }}>{c.firstScreen} on first screen</span> : null}</> : <span className="muted">not in top ~70</span>}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="muted small" style={{ margin: 0 }}>
                  {z.outOfStock} of {n(z.rows)} cards were out of stock.
                  {" "}{z.sponsored ? `${z.sponsored} were sponsored.` : "No sponsored cards: Zepto's logged-out web shows no ads, so that column is what the web showed, not proof there are none."}
                </p>
              </div>
            </section>
          </section>
        )}
      </main>
      <Footer share={pct(m.me.organicNow)} latest={day(m.latest)} />
    </>
  );
}
