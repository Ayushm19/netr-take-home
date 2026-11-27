"use client";
// A pendant lamp in the top corner. Pull the cord to switch the lights: lights on = light theme.
// Drag it down past the stop, or click / press Enter for a short tug. Respects reduced motion (CSS).
import { useEffect, useRef, useState } from "react";

const REST = 34;    // cord length at rest, px
const STOP = 64;    // how far it pulls before it gets stiff
const TRIGGER = 30; // pull this far and let go to switch

export default function PullCord() {
  const [dark, setDark] = useState(false);
  const [pull, setPull] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [sways, setSways] = useState(0);
  const drag = useRef(null);

  useEffect(() => setDark(document.documentElement.dataset.theme === "dark"), []);

  function toggle() {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch { /* private mode: still switches, just not remembered */ }
    setDark(next === "dark");
    setSways((n) => n + 1);
  }

  const onPointerDown = (e) => {
    drag.current = { y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onPointerMove = (e) => {
    if (!drag.current || !dragging) return;
    const dy = Math.max(0, e.clientY - drag.current.y);
    if (dy > 3) drag.current.moved = true;
    setPull(dy <= STOP ? dy : STOP + (dy - STOP) * 0.15); // rubber-band past the stop
  };
  const onPointerUp = () => {
    if (!drag.current) return;
    if (pull >= TRIGGER) toggle();
    setDragging(false);
    setPull(0); // springs back (CSS)
    setTimeout(() => { drag.current = null; }, 0); // the click that follows a drag must not toggle again
  };
  const onClick = () => {
    if (drag.current?.moved) return;
    setPull(TRIGGER + 6); // keyboard or plain click: a short tug, then the switch
    setTimeout(() => { setPull(0); toggle(); }, 140);
  };

  const spring = dragging ? "" : " spring";
  return (
    <div className="lamp">
      <div key={sways} className={sways ? "sway" : undefined}>
        <svg width="56" height="104" viewBox="0 0 56 104" aria-hidden="true">
          <defs>
            <linearGradient id="lamp-beam" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: "var(--glow)", stopOpacity: 0.42 }} />
              <stop offset="1" style={{ stopColor: "var(--glow)", stopOpacity: 0 }} />
            </linearGradient>
          </defs>
          <path className="beam" d="M10 100 L46 100 L104 320 L-48 320 Z" fill="url(#lamp-beam)" />
          <line x1="28" y1="0" x2="28" y2="72" stroke="var(--ink-3)" strokeWidth="1.5" />
          <rect className="shade" x="24" y="69" width="8" height="8" rx="1.5" />
          <path className="shade" d="M6 100 C6 86 15 77 28 77 C41 77 50 86 50 100 Z" />
          <circle className="bulb" cx="28" cy="100" r="6.5" />
        </svg>
        <div className="cord">
          <div className={"cord-line" + spring} style={{ height: REST + pull }} />
          <button
            type="button"
            className={"cord-handle" + spring}
            style={{ top: 0, transform: `translateY(${REST + pull - 4}px)` }}
            aria-label={dark ? "Turn the lights on (light theme)" : "Turn the lights off (dark theme)"}
            aria-pressed={dark}
            title="Pull for the lights"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onClick={onClick}
          />
        </div>
      </div>
      <span className="cord-hint" style={{ opacity: sways ? 0 : 1 }} aria-hidden="true">pull for the lights ↓</span>
    </div>
  );
}
