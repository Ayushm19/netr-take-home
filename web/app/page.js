import Link from "next/link";
import { all, BRAND } from "../lib/db.js";
import { morning } from "../lib/morning.js";
import { zepto } from "../lib/zepto.js";
import Nav, { Mark } from "./Nav.js";
import Findings, { day, pct } from "./Findings.js";

export const dynamic = "force-dynamic";

const n = (x) => Number(x).toLocaleString("en-IN");
const STATUS = [ // how each search is shown, in the order they stack
  ["full", "full", "Every page fetched and valid"],
  ["first_screen_only", "fso", "Positions 1–8 only; 9+ not measured"],
  ["empty", "empty", "Genuinely no results"],
  ["not_measured", "gap", "Not measured: a gap, never a zero"],
  ["excluded", "excl", "Left out: duplicate or wrong store"],
];

// the kind of query the ask-box writes for "how did we do on protein bar this week?", run live
const EXAMPLE_SQL = `SELECT CASE WHEN day > date(?, '-7 days')
            THEN 'this week' ELSE 'week before' END AS window,
       round(avg(organic_share) * 100, 1)   AS organic,
       round(avg(sponsored_share) * 100, 1) AS sponsored
FROM v_daily_kw
WHERE brand = ? AND keyword = 'protein bar'
  AND day > date(?, '-14 days')
GROUP BY 1 ORDER BY 1`;

export default function Home() {
  const m = morning();
  const [pages] = all("SELECT count(*) total, sum(status = 'ok') ok, sum(attempts) attempts FROM pages");
  const failed = all("SELECT last_error, count(*) n, group_concat(DISTINCT day) days, group_concat(DISTINCT store_id) stores FROM pages WHERE status = 'failed' GROUP BY 1");
  const [shape] = all("SELECT count(DISTINCT store_id) stores, count(DISTINCT keyword) keywords, count(DISTINCT day) days FROM serp_status");
  const [cities] = all("SELECT count(DISTINCT city) n FROM stores");
  const [results] = all("SELECT count(*) n FROM results");
  const statuses = Object.fromEntries(all("SELECT status, count(*) n FROM serp_status GROUP BY 1").map((r) => [r.status, r.n]));
  const byDay = Object.groupBy(all("SELECT day, status, count(*) n FROM serp_status GROUP BY 1, 2 ORDER BY 1"), (r) => r.day);
  const example = all(EXAMPLE_SQL, m.latest, BRAND, m.latest);
  const notes = m.checks.slice(0, 4);
  const z = zepto();
  const perDay = Object.values(byDay)[0]?.reduce((s, r) => s + r.n, 0) ?? 0;
  const sql = EXAMPLE_SQL.replace("?", `'${m.latest}'`).replace("?", `'${BRAND}'`).replace("?", `'${m.latest}'`);

  return (
    <>
      <Nav active="home" />
      <main>
        {/* ---------- hero ---------- */}
        <section className="hero wrap">
          <div className="tagline label reveal"><span className="dot" /> crawled · checked · then shown</div>
          <h1 className="reveal d1">Your shelf, before <em>standup.</em></h1>
          <p className="lede reveal d2">
            Where {BRAND} stood in quick-commerce search this morning: {shape.stores} dark stores, {shape.keywords} keywords,
            {" "}{cities.n} cities, {shape.days} days. Every number is checked before it&apos;s shown, and every answer comes with the query behind it.
          </p>
          <div className="ctas reveal d3">
            <Link href="/report" className="btn primary">Open today&apos;s report <span className="arrow">↗</span></Link>
            <a href="#pipeline" className="btn ghost">How a number gets here ↓</a>
          </div>

          <div className="window reveal d4">
            <div className="window-bar">
              <div className="lights" aria-hidden="true"><i /><i /><i /></div>
              <span className="small">This morning · {BRAND}</span>
              <span className="label">live · data through {day(m.latest)}</span>
            </div>
            <div className="window-body">
              <div><Findings m={m} /></div>
              <div className="brief">
                <div className="label">the 30-second version</div>
                {m.headline.map((s, i) => <p key={i}>{s}</p>)}
                <div className="label">then ask</div>
                <div className="examples">
                  {["Who took our slots on energy bar?", "What's out of stock at Whitefield?"].map((q) => (
                    <Link key={q} href="/report#ask" className="chip">{q}<span aria-hidden="true">↗</span></Link>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="note">↑ swipe the cards: they&apos;re today&apos;s real numbers</div>
        </section>

        {/* ---------- 01 pipeline ---------- */}
        <section className="section wrap" id="pipeline" aria-labelledby="p-h">
          <div className="section-head">
            <div className="label"><b>01</b> · how a number gets here</div>
            <h2 id="p-h">Four steps, <em>no</em> guesses.</h2>
            <p className="sub">The crawler only trusts the API&apos;s contract, the checks only trust the data, and the page only shows what the checks let through.</p>
          </div>
          <div className="steps">
            <div className="step">
              <div className="t">01 crawl</div>
              <div><h3>Fetch it, and survive being killed.</h3>
                <p>Every page is validated, then committed in its own transaction. Stop the crawler at any point and the next run fetches only what&apos;s missing. Rate limits are waited out; failures get a second pass.</p></div>
              <pre className="code">
                {`pages      ${n(pages.total).padStart(7)}  requested\n  `}<span className="k">ok</span>{`     ${n(pages.ok).padStart(7)}\n`}
                {failed.map((f) => <span key={f.last_error}>{"  "}<span className="d">failed</span>{` ${n(f.n).padStart(7)}  ${f.last_error} on ${f.days.split(",").map(day).join(", ")}\n`}</span>)}
                {`attempts   ${n(pages.attempts).padStart(7)}  `}<span className="c"># 429s waited out, not counted</span>{`\nresults    ${n(results.n).padStart(7)}  rows`}
              </pre>
            </div>
            <div className="step">
              <div className="t">02 check</div>
              <div><h3>Decide what can be trusted.</h3>
                <p>Every store × keyword × day gets a status before anything reads it. Duplicate stores, a store answering for another, and broken empties are found from the data alone.</p></div>
              <pre className="code wrap-code">
                {STATUS.map(([s]) => <span key={s}><span className={s === "full" ? "k" : s === "excluded" || s === "not_measured" ? "w" : undefined}>{s.padEnd(18)}</span>{`${n(statuses[s] ?? 0).padStart(5)}\n`}</span>)}
                <span className="c">{`# ${notes.find((c) => c.check_name === "duplicate_store")?.message.split(":")[0] ?? "no duplicate stores"}`}</span>
              </pre>
            </div>
            <div className="step">
              <div className="t">03 show</div>
              <div><h3>One page, read in thirty seconds.</h3>
                <p>Owned and rented visibility kept apart and weighted by how much each keyword is searched. Losses ranked by how much of the drop they explain, with stock checked before a competitor gets the blame.</p></div>
              <pre className="code wrap-code">{m.headline.map((s, i) => <span key={i}><span className="c">{"› "}</span>{s}{"\n"}</span>)}</pre>
            </div>
            <div className="step">
              <div className="t">04 ask</div>
              <div><h3>Ask in English, get the SQL too.</h3>
                <p>The model can only answer through a read-only query tool, and every query comes back with its answer. A 9-question eval checks it against numbers worked out from the raw rows.</p></div>
              <pre className="code">{sql}{"\n\n"}{example.map((r) => <span key={r.window}><span className="k">{r.window.padEnd(13)}</span>{`organic ${r.organic}%   sponsored ${r.sponsored}%\n`}</span>)}</pre>
            </div>
          </div>
        </section>

        {/* ---------- 02 trust ---------- */}
        <section className="section wrap" id="trust" aria-labelledby="t-h">
          <div className="section-head">
            <div className="label"><b>02</b> · what we won&apos;t guess</div>
            <h2 id="t-h">Not measured is <em>not zero.</em></h2>
            <p className="sub">Each column is one day&apos;s {n(perDay)} searches. A failed page stays a gap on every chart and in every answer, so a bad crawl can&apos;t pass for a bad day.</p>
          </div>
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
          <ul className="plain" style={{ marginTop: 24, maxWidth: 820 }}>
            {notes.map((c, i) => <li key={i}><span className={`sev ${c.severity}`}>{c.severity}</span>{c.message}</li>)}
          </ul>
        </section>

        {/* ---------- 03 zepto ---------- */}
        {z && (
          <section className="section wrap" id="zepto" aria-labelledby="z-h">
            <div className="section-head">
              <div className="label"><b>03</b> · on a real shelf</div>
              <h2 id="z-h">Same questions, <em>Zepto.</em></h2>
              <p className="sub">
                {n(z.rows)} results from Zepto&apos;s own search API for {z.localities.length} Bengaluru addresses and {z.keywords.length} keywords, crawled
                {" "}{new Date(z.crawledAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, each address resolved to its own dark store. Here&apos;s where {z.brand} landed.
              </p>
            </div>
            <div className="card" style={{ marginTop: 32 }}>
              <div className="scroll">
                <table>
                  <thead><tr><th>Keyword</th>{z.localities.map((l) => <th key={l} className="num">{l}</th>)}</tr></thead>
                  <tbody>
                    {z.table.map(([kw, cells]) => (
                      <tr key={kw}>
                        <td><strong>{kw}</strong></td>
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
              </div>
              <p className="muted small" style={{ margin: "14px 0 0" }}>
                Best position = the first {z.brand} card a shopper scrolls to. {z.outOfStock} of {n(z.rows)} cards were out of stock.
                {" "}{z.sponsored ? `${z.sponsored} were sponsored.` : "No sponsored cards: Zepto's logged-out web shows no ads, so that column is what the web showed, not proof there are none."}
              </p>
            </div>
          </section>
        )}

        <footer className="wrap foot-bar">
          <Link href="/" className="logo"><Mark /> shelf<span>/</span>watch</Link>
          <span className="label">{BRAND} data from the QuickShelf mock · {pct(m.me?.organicNow)} organic now · built for the Netr take-home</span>
        </footer>
      </main>
    </>
  );
}
