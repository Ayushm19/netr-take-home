"use client";
// A pendant lamp hangs from the top of the page and is the theme switch.
//   light theme -> the bulb is on and lights the page; pull to switch it off.
//   dark theme  -> the bulb is off; pull for the lights.
// The cord can be dragged, clicked or pressed (Enter / Space). Everything that depends on the theme
// (bulb, beam, hint) is CSS on [data-theme], so the server render never disagrees with the client.
import { useEffect, useRef, useState } from "react";

const REST = 34;    // cord length at rest, px
const STOP = 64;    // how far it pulls before it gets stiff
const TRIGGER = 30; // pull this far and let go to switch

export default function ThemeToggle() {
  const [dark, setDark] = useState(true);
  const [pull, setPull] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [fx, setFx] = useState(null); // "on" | "off" while the switch animates
  const drag = useRef(null);

  useEffect(() => setDark(document.documentElement.dataset.theme !== "light"), []);

  function toggle() {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch { /* private mode: switches, just not remembered */ }
    setDark(next === "dark");
    setFx(next === "light" ? "on" : "off");
    setTimeout(() => setFx(null), 900);
  }

  const spring = dragging ? "" : " spring";
  return (
    <>
      <div className={`hang lamp${fx ? " sway" : ""}`}>
        <svg width="56" height="104" viewBox="0 0 56 104" aria-hidden="true">
          <defs>
            <linearGradient id="lamp-beam" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: "var(--glow)", stopOpacity: 0.5 }} />
              <stop offset="1" style={{ stopColor: "var(--glow)", stopOpacity: 0 }} />
            </linearGradient>
            <radialGradient id="lamp-halo">
              <stop offset="0" style={{ stopColor: "var(--glow)", stopOpacity: 0.85 }} />
              <stop offset="1" style={{ stopColor: "var(--glow)", stopOpacity: 0 }} />
            </radialGradient>
          </defs>
          <path className="beam" d="M10 100 L46 100 L110 330 L-54 330 Z" fill="url(#lamp-beam)" />
          <line x1="28" y1="0" x2="28" y2="72" className="wire" />
          <rect className="shade" x="24" y="69" width="8" height="8" rx="1.5" />
          <path className="shade" d="M6 100 C6 86 15 77 28 77 C41 77 50 86 50 100 Z" />
          <circle className="halo" cx="28" cy="101" r="18" fill="url(#lamp-halo)" />
          <circle className="bulb" cx="28" cy="100" r="6.5" />
        </svg>
        <div className="cord" style={{ position: "absolute", left: 38, top: 98 }}>
          <div className={"cord-line" + spring} style={{ height: REST + pull }} />
          <button
            type="button"
            className={"cord-handle" + spring}
            style={{ transform: `translateY(${REST + pull - 4}px)` }}
            aria-label={dark ? "Turn the lights on (light theme)" : "Turn the lights off (dark theme)"}
            aria-pressed={!dark}
            onPointerDown={(e) => { drag.current = { y: e.clientY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); setDragging(true); }}
            onPointerMove={(e) => {
              if (!drag.current || !dragging) return;
              const dy = Math.max(0, e.clientY - drag.current.y);
              if (dy > 3) drag.current.moved = true;
              setPull(dy <= STOP ? dy : STOP + (dy - STOP) * 0.15); // rubber-band past the stop
            }}
            onPointerUp={() => {
              if (!drag.current) return;
              if (pull >= TRIGGER) toggle();
              setDragging(false); setPull(0);
              setTimeout(() => { drag.current = null; }, 0); // the click after a drag must not fire again
            }}
            onPointerCancel={() => { setDragging(false); setPull(0); drag.current = null; }}
            onClick={() => {
              if (drag.current?.moved) return;
              setPull(TRIGGER + 6); // keyboard or plain click: a short tug, then the switch
              setTimeout(() => { setPull(0); toggle(); }, 150);
            }}
          />
        </div>
        <span className="cord-hint hint-dark" aria-hidden="true">pull for the lights ↓</span>
        <span className="cord-hint hint-light" aria-hidden="true">pull to switch off ↓</span>
      </div>
      {fx && <div className={`fx-${fx}`} aria-hidden="true" />}
    </>
  );
}
