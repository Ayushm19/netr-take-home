// This morning's findings, as swipe-deck cards. Every number comes from morning() (lib/morning.js).
import { Fragment } from "react";
import SwipeDeck from "./SwipeDeck.js";

export const pct = (x) => (x == null || Number.isNaN(x) ? "—" : `${(x * 100).toFixed(1)}%`);
export const pts = (x) => (x == null || Number.isNaN(x) ? "—" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}`);
export const day = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const span = (w) => { // "12–14 Nov", or "29 Oct–4 Nov" across months
  const [a, b] = [day(w[0]), day(w.at(-1))];
  return a.split(" ")[1] === b.split(" ")[1] ? `${a.split(" ")[0]}–${b}` : `${a}–${b}`;
};

export function Delta({ x, neutral = false, unit = " pts" }) {
  if (x == null || Number.isNaN(x)) return <span className="delta flat">not measured</span>;
  const cls = neutral || Math.abs(x) < 0.005 ? "flat" : x < 0 ? "down" : "up";
  return <span className={`delta ${cls}`}>{pts(x)}{unit}</span>;
}

export function Spark({ values, label, rented = false }) {
  const W = 140, H = 40, P = 3;
  const nums = values.filter((v) => v != null);
  if (!nums.length) return null;
  const lo = Math.min(...nums), hi = Math.max(...nums), r = hi - lo || 1;
  const x = (i) => P + (i * (W - 2 * P)) / Math.max(1, values.length - 1);
  const y = (v) => H - P - ((v - lo) / r) * (H - 2 * P);
  const segs = []; // break the line at unmeasured days instead of drawing them as zero
  values.forEach((v, i) => {
    if (v == null) return;
    if (i === 0 || values[i - 1] == null) segs.push([]);
    segs.at(-1).push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  });
  const last = values.length - 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`spark${rented ? " rented" : ""}`} role="img" aria-label={label}>
      <line className="base" x1={P} x2={W - P} y1={H - P} y2={H - P} />
      {segs.map((s, i) => <polyline key={i} points={s.join(" ")} />)}
      {values[last] != null && <circle cx={x(last)} cy={y(values[last])} r="3" />}
    </svg>
  );
}

export default function Findings({ m }) {
  const cov = m.coverage.find((c) => c.day === m.latest);
  const top = m.losses[0];
  const r = top?.rival;
  const stockOut = m.stock[0];
  const where = stockOut ? m.stock.filter((s) => s.productId === stockOut.productId).map((s) => s.store) : [];
  const problems = m.checks.filter((c) => c.severity !== "info");
  const win = `${span(m.recent)} vs ${span(m.base)}`;

  const cards = [
    <Fragment key="c1">
      <div className="label"><span>01 · Owned</span><span className="tag">organic</span></div>
      <div className="big">{pct(m.me?.organicNow)} <Delta x={m.me?.organicNow - m.me?.organicBase} /></div>
      <p className="say">of the organic first-screen slots are ours. Yesterday it was <strong>{pct(m.trend.at(-1).organic)}</strong>.</p>
      <Spark values={m.trend.map((t) => t.organic)} label="Organic share, daily, 14 days" />
      <div className="src">v_daily · positions 1–8 · weighted by monthly searches · {win}</div>
    </Fragment>,
    <Fragment key="c2">
      <div className="label"><span>02 · Rented</span><span className="tag rented">sponsored</span></div>
      <div className="big rent">{pct(m.me?.sponsoredNow)} <Delta x={m.me?.sponsoredNow - m.me?.sponsoredBase} /></div>
      <p className="say">of the paid first-screen slots. Kept apart from organic, because it&apos;s gone the day the budget stops.</p>
      <Spark rented values={m.trend.map((t) => t.sponsored)} label="Sponsored share, daily, 14 days" />
      <div className="src">v_daily · sponsored slots only · {win}</div>
    </Fragment>,
    top ? (
      <Fragment key="c3">
        <div className="label"><span>03 · Biggest loss</span><span>{top.city}</span></div>
        <div className="big down">{pts(top.delta)}<small>pts organic</small></div>
        <p className="say">
          <strong>“{top.keyword}”</strong> went from {pct(top.base)} to {pct(top.now)}.
          {r && r.sponsoredNow - (r.sponsoredBase ?? 0) > 0.1
            ? <> <strong>{r.brand}</strong> took {pct(r.sponsoredNow)} of the ad slots there, up from {pct(r.sponsoredBase ?? 0)}.</>
            : r ? <> <strong>{r.brand}</strong> gained the most first-screen slots.</> : null}
        </p>
        <div className="src">v_daily_kw_city · worst store: {top.stores[0]?.name} {pts(top.stores[0]?.delta)} pts · {win}</div>
      </Fragment>
    ) : (
      <Fragment key="c4">
        <div className="label"><span>03 · Losses</span></div>
        <div className="big up">None</div>
        <p className="say">No keyword lost a meaningful share of organic slots.</p>
      </Fragment>
    ),
    <Fragment key="c5">
      <div className="label"><span>04 · Stock</span><span>{m.stock.length ? "act today" : "clear"}</span></div>
      <div className={`big${m.stock.length ? " down" : ""}`}>{m.stock.length}<small>{m.stock.length === 1 ? "store × product" : "store × products"} out 3+ days</small></div>
      <p className="say">
        {stockOut
          ? <><strong>{stockOut.product}</strong> has been out of stock at {where.join(" and ")} for {stockOut.days} days, since {day(stockOut.since)}. Ranking doesn&apos;t help a product nobody can buy.</>
          : "Nothing of ours has been out of stock three days running."}
      </p>
      <div className="src">v_oos_now · out on every sighting since last seen in stock · {m.oosYesterday} more out 1–2 days (noise)</div>
    </Fragment>,
    <Fragment key="c6">
      <div className="label"><span>05 · What we measured</span><span>{day(m.latest)}</span></div>
      <div className="big">{cov.first_screen_measured}<small>/ {cov.searches_expected} searches</small></div>
      <p className="say">
        {cov.excluded ? <>{cov.excluded} left out on purpose. </> : null}
        {problems.length ? <>{problems.length} data {problems.length === 1 ? "note" : "notes"}: {problems[0].message.split(":")[0]}…</> : "Every search was measured."}
      </p>
      <div className="src">serp_status · check_log · gaps are shown as gaps, never as zero</div>
    </Fragment>,
  ];
  const titles = ["Owned visibility", "Rented visibility", "Biggest loss", "Out of stock", "What we measured"];
  return <SwipeDeck cards={cards} titles={titles} label="This morning's findings" />;
}
