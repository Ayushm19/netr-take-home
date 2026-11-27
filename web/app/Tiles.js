// Dashboard tiles shared by the report and the home page hero.
import Chart from "./Chart.js";
import { Delta, pct } from "./Findings.js";

export const absPts = (x) => `${Math.abs(x * 100).toFixed(1)} pts`;
const RIVAL_TONES = [72, 56, 44, 34, 26, 20]; // competitors are shades of ink: neutral, never good or bad

// What a brand manager should do about this morning, straight from the findings.
export function todo(m) {
  const out = [];
  for (const items of Object.values(Object.groupBy(m.stock, (s) => s.productId))) {
    const s = items[0];
    out.push({ tab: "stock", tone: "down", icon: "!", title: `Restock ${s.product}`,
      text: `Out at ${items.map((x) => x.store).join(" and ")} for ${s.days} days, while still ranking on ${s.keywords.replaceAll(",", ", ")}.` });
  }
  for (const d of m.losses.slice(0, 3)) {
    const r = d.rival;
    if (r && r.sponsoredNow - (r.sponsoredBase ?? 0) > 0.1)
      out.push({ tab: "losses", tone: "rented", icon: "₹", title: `Defend “${d.keyword}” in ${d.city}`,
        text: `${r.brand} now buys ${pct(r.sponsoredNow)} of the ad slots (was ${pct(r.sponsoredBase ?? 0)}). Our organic is down ${absPts(d.delta)}.` });
    else if (d.stores.some((s) => s.oosRecent))
      out.push({ tab: "stock", tone: "down", icon: "↓", title: `Check stock behind “${d.keyword}” in ${d.city}`,
        text: `Down ${absPts(d.delta)}; out-of-stock slots at ${d.stores.filter((s) => s.oosRecent).map((s) => s.name).join(", ")}.` });
    else
      out.push({ tab: "losses", tone: "plain", icon: "→", title: `Watch “${d.keyword}” in ${d.city}`,
        text: `Organic down ${absPts(d.delta)}${r ? `; ${r.brand} gained the most first-screen slots` : ""}.` });
  }
  return out.slice(0, 4);
}

export function Gauge({ brands, me }) {
  const items = brands.filter((b) => b.organicNow != null);
  const total = items.reduce((s, b) => s + b.organicNow, 0) || 1;
  const R = 100, C = 130, GAP = 0.025;
  const pt = (t) => [C + R * Math.cos(Math.PI * (1 - t)), C - R * Math.sin(Math.PI * (1 - t))];
  let acc = 0, ri = 0;
  const arcs = items.map((b) => {
    const t0 = acc / total + GAP / 2, t1 = (acc + b.organicNow) / total - GAP / 2;
    acc += b.organicNow;
    const [x0, y0] = pt(t0), [x1, y1] = pt(Math.max(t0, t1));
    const color = b.brand === me ? "var(--owned)" : `color-mix(in oklab, var(--ink) ${RIVAL_TONES[ri++] ?? 16}%, var(--card))`;
    return { ...b, color, d: `M${x0.toFixed(1)} ${y0.toFixed(1)} A${R} ${R} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}` };
  });
  const mine = items.find((b) => b.brand === me);
  return (
    <div className="gauge">
      <svg viewBox="0 0 260 140" role="img" aria-label="Share of organic first-screen slots by brand">
        {arcs.map((a, i) => <path key={a.brand} className="arc" d={a.d} fill="none" stroke={a.color} strokeWidth="22" style={{ animationDelay: `${0.1 * i}s` }} />)}
      </svg>
      <div className="center"><span className="label">{me}</span><b>{pct(mine?.organicNow)}</b><Delta x={mine?.organicNow - mine?.organicBase} /></div>
      <ul className="brand-list">
        {arcs.map((a) => (
          <li key={a.brand}>
            <i style={{ background: a.color }} />
            <span className={a.brand === me ? "me" : undefined}>{a.brand}</span>
            <span className="num">{pct(a.organicNow)}</span>
            <Delta x={a.organicNow - a.organicBase} neutral={a.brand !== me} unit="" />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Kpi({ title, tag, icon, tone, now, base, baseSpan, days, mine, bench, benchName, color, compact = false }) {
  const d = now - base;
  return (
    <section className="tile">
      <div className="tile-head">
        <h2><span className={`icon ${tone}`}>{icon}</span>{title}</h2>
        <span className={`tag${tone === "rented" ? " rented" : ""}`}>{tag}</span>
      </div>
      <div className="tile-body col">
        <div className="metric">
          <div className="value">{pct(now)}</div>
          <div className="vs"><b className={Math.abs(d) < 0.005 ? "" : d < 0 ? "down" : "up"}>{d < 0 ? "↓" : "↑"} {absPts(d)}</b>vs {baseSpan}</div>
        </div>
        <Chart compact={compact} days={days} label={`${title}, daily`} series={[
          { name: "Us", values: mine, color },
          ...(bench ? [{ name: `${benchName} (top rival)`, values: bench, color: "var(--rival)" }] : []),
        ]} />
      </div>
    </section>
  );
}

