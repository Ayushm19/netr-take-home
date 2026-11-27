"use client";
// This morning's findings as a stack of cards. Fling the top one aside (mouse or touch), use the
// arrow buttons, or focus the deck and press ← / →. Cards below the top are inert to screen readers.
import { useRef, useState } from "react";

const FLING = 90; // px of drag that counts as a swipe

export default function SwipeDeck({ cards, titles, label }) {
  const n = cards.length;
  const [top, setTop] = useState(0);   // index of the card on top
  const [dx, setDx] = useState(0);
  const [out, setOut] = useState(0);   // -1 / 1 while the top card flies off
  const start = useRef(null);

  const go = (step) => {
    if (out) return;
    if (step < 0) { setTop((t) => (t - 1 + n) % n); return; }
    setOut(dx < 0 ? -1 : 1);
    setTimeout(() => { setTop((t) => (t + 1) % n); setOut(0); setDx(0); }, 220);
  };

  const onPointerDown = (e) => { start.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); };
  const onPointerMove = (e) => { if (start.current != null) setDx(e.clientX - start.current); };
  const onPointerUp = () => {
    if (start.current == null) return;
    start.current = null;
    if (Math.abs(dx) > FLING) go(1); else setDx(0);
  };

  return (
    <div
      className="deck"
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
        if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
      }}
    >
      <div className="deck-stack">
        {cards.map((card, i) => {
          const depth = (i - top + n) % n;
          const isTop = depth === 0;
          const style = isTop
            ? { transform: out ? `translateX(${out * 120}%) rotate(${out * 14}deg)` : `translateX(${dx}px) rotate(${dx / 22}deg)`, opacity: out ? 0 : 1 }
            : { transform: `translateY(${Math.min(depth, 2) * 9}px) scale(${1 - Math.min(depth, 2) * 0.045})`, transformOrigin: "50% 100%", opacity: depth > 2 ? 0 : 1 - depth * 0.15, zIndex: 3 - depth };
          return (
            <article
              key={i}
              className={`deck-card${isTop ? " top" : ""}${isTop && start.current != null ? " dragging" : ""}`}
              style={style}
              aria-hidden={!isTop}
              inert={!isTop}
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${n}: ${titles[i]}`}
              {...(isTop ? { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp } : {})}
            >
              {card}
            </article>
          );
        })}
      </div>
      <div className="deck-nav">
        <button type="button" onClick={() => go(-1)} aria-label="Previous finding">←</button>
        <button type="button" onClick={() => go(1)} aria-label="Next finding">→</button>
        <div className="pips" aria-hidden="true">{cards.map((_, i) => <i key={i} className={i === top ? "on" : undefined} />)}</div>
        <span className="label" aria-live="polite">{String(top + 1).padStart(2, "0")} / {String(n).padStart(2, "0")} · {titles[top]}</span>
      </div>
    </div>
  );
}
