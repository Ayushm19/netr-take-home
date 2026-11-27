"use client";
// Daily share chart: our line (solid, filled, draws in) against one benchmark (dashed).
// Unmeasured days are gaps, never zeros. Hover or focus to read a day.
import { useEffect, useId, useRef, useState } from "react";

const L = 36, R = 8, T = 10, B = 24; // plot margins, px

const fmt = (v) => (v == null ? "not measured" : `${(v * 100).toFixed(1)}%`);
const dayLabel = (iso) => String(Number(iso.slice(8, 10)));

function segments(values, x, y) {
  const segs = [];
  values.forEach((v, i) => {
    if (v == null) return;
    if (i === 0 || values[i - 1] == null) segs.push([]);
    segs.at(-1).push([x(i), y(v)]);
  });
  return segs;
}

export default function Chart({ days, series, label, compact = false }) {
  const id = useId().replace(/:/g, "");
  const [hover, setHover] = useState(null);
  const plot = useRef(null);
  const [[W, h], setSize] = useState([480, compact ? 120 : 180]);
  useEffect(() => { // draw at the real pixel size, so labels stay crisp and the plot fills its tile
    const ro = new ResizeObserver(([e]) => setSize([Math.max(160, e.contentRect.width), Math.max(90, e.contentRect.height)]));
    ro.observe(plot.current);
    return () => ro.disconnect();
  }, []);
  const all = series.flatMap((s) => s.values).filter((v) => v != null);
  const top = Math.max(0.1, Math.ceil((Math.max(...all, 0) * 1.1) / 0.1) * 0.1); // nice ceiling, 10% steps
  const ticks = [0, top / 2, top];
  const x = (i) => L + (i * (W - L - R)) / Math.max(1, days.length - 1);
  const y = (v) => T + (1 - v / top) * (h - T - B);
  const line = (pts) => pts.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(1)} ${b.toFixed(1)}`).join(" ");

  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(days.length - 1, Math.round(((px - L) / (W - L - R)) * (days.length - 1)))));
  };

  return (
    <div className={`chart${compact ? " compact" : ""}`}>
      <div className="plot" ref={plot}>
      <svg width={W} height={h} viewBox={`0 0 ${W} ${h}`} role="img" aria-label={label} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <defs>
          <linearGradient id={`fill-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: series[0].color, stopOpacity: 0.22 }} />
            <stop offset="1" style={{ stopColor: series[0].color, stopOpacity: 0 }} />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={L} x2={W - R} y1={y(t)} y2={y(t)} />
            <text className="tick" x={L - 8} y={y(t) + 3.5} textAnchor="end">{Math.round(t * 100)}%</text>
          </g>
        ))}
        {days.map((d, i) => (W / days.length < 28 ? i % 2 === 0 || i === days.length - 1 : true) && (
          <text key={d} className="tick" x={x(i)} y={h - 6} textAnchor="middle">{dayLabel(d)}</text>
        ))}
        {series.map((s, si) => segments(s.values, x, y).map((pts, k) => (
          <g key={`${si}-${k}`}>
            {si === 0 && pts.length > 1 && (
              <path d={`${line(pts)} L${pts.at(-1)[0]} ${y(0)} L${pts[0][0]} ${y(0)} Z`} fill={`url(#fill-${id})`} className="area" />
            )}
            <path d={line(pts)} pathLength={si === 0 ? 1 : undefined} className={si === 0 ? "ln draw" : "ln bench"} style={{ stroke: s.color }} />
          </g>
        )))}
        {hover != null && (
          <g>
            <line className="cursor" x1={x(hover)} x2={x(hover)} y1={T} y2={h - B} />
            {series.map((s) => s.values[hover] != null && <circle key={s.name} cx={x(hover)} cy={y(s.values[hover])} r="3.5" style={{ fill: s.color }} />)}
          </g>
        )}
      </svg>
      {hover != null && (
        <div className="tip" style={{ left: x(hover) }}>
          <div className="label">{new Date(days[hover] + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</div>
          {series.map((s) => <div key={s.name}><i style={{ background: s.color }} />{s.name} <b>{fmt(s.values[hover])}</b></div>)}
        </div>
      )}
      </div>
      {!compact && (
        <div className="chart-legend">
          {series.map((s, i) => <span key={s.name}><i className={i ? "dashed" : ""} style={{ background: i ? "none" : s.color, borderColor: s.color }} />{s.name}</span>)}
        </div>
      )}
    </div>
  );
}
