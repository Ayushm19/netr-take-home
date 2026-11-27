"use client";
// The theme switch hangs from the top of the page.
//   dark  -> a lamp, switched off: "pull for the lights" turns the page light.
//   light -> a roller blind: "pull the blinds" brings the slats down and the page goes dark.
// Both cords can be dragged, clicked or pressed (Enter / Space). Which one shows is pure CSS on
// [data-theme], so the server render never disagrees with the client. Reduced motion: no animation.
import { useRef, useState } from "react";

const STOP = 64;    // how far a cord pulls before it gets stiff
const TRIGGER = 30; // pull this far and let go to switch

function setTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem("theme", t); } catch { /* private mode: switches, just not remembered */ }
}

function Cord({ rest, label, onPull, ring = false }) {
  const [pull, setPull] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef(null);
  const spring = dragging ? "" : " spring";
  return (
    <div className="cord">
      <div className={"cord-line" + spring} style={{ height: rest + pull }} />
      <button
        type="button"
        className={`cord-handle${ring ? " ring" : ""}${spring}`}
        style={{ transform: `translateY(${rest + pull - 4}px)` }}
        aria-label={label}
        onPointerDown={(e) => { drag.current = { y: e.clientY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); setDragging(true); }}
        onPointerMove={(e) => {
          if (!drag.current || !dragging) return;
          const dy = Math.max(0, e.clientY - drag.current.y);
          if (dy > 3) drag.current.moved = true;
          setPull(dy <= STOP ? dy : STOP + (dy - STOP) * 0.15); // rubber-band past the stop
        }}
        onPointerUp={() => {
          if (!drag.current) return;
          if (pull >= TRIGGER) onPull();
          setDragging(false); setPull(0);
          setTimeout(() => { drag.current = null; }, 0); // the click after a drag must not fire again
        }}
        onPointerCancel={() => { setDragging(false); setPull(0); drag.current = null; }}
        onClick={() => {
          if (drag.current?.moved) return;
          setPull(TRIGGER + 6); // keyboard or plain click: a short tug, then the switch
          setTimeout(() => { setPull(0); onPull(); }, 150);
        }}
      />
    </div>
  );
}

export default function ThemeToggle() {
  const [fx, setFx] = useState(null); // "flash" | "blinds" while the switch animates

  const lightsOn = () => { setFx("flash"); setTheme("light"); setTimeout(() => setFx(null), 900); };
  const blindsDown = () => { setFx("blinds"); setTimeout(() => setTheme("dark"), 420); setTimeout(() => setFx(null), 1100); };

  return (
    <>
      <div className="hang toggle-lamp">
        <svg width="56" height="104" viewBox="0 0 56 104" aria-hidden="true">
          <line x1="28" y1="0" x2="28" y2="72" className="wire" />
          <rect className="shade" x="24" y="69" width="8" height="8" rx="1.5" />
          <path className="shade" d="M6 100 C6 86 15 77 28 77 C41 77 50 86 50 100 Z" />
          <circle className="bulb" cx="28" cy="100" r="6.5" />
        </svg>
        <div style={{ position: "absolute", left: 38, top: 98 }}>
          <Cord rest={34} label="Turn the lights on (light theme)" onPull={lightsOn} />
        </div>
        <span className="cord-hint" aria-hidden="true">pull for the lights ↓</span>
      </div>

      <div className="hang toggle-blind">
        <svg width="76" height="40" viewBox="0 0 76 40" aria-hidden="true">
          <rect className="roller" x="0" y="4" width="76" height="9" rx="4.5" />
          <rect className="fabric" x="5" y="13" width="66" height="16" />
          <path className="slats" d="M5 17.5 H71 M5 21.5 H71 M5 25.5 H71" />
          <rect className="roller" x="3" y="29" width="70" height="3.5" rx="1.75" />
        </svg>
        <div style={{ position: "absolute", left: 62, top: 32 }}>
          <Cord ring rest={40} label="Pull the blinds down (dark theme)" onPull={blindsDown} />
        </div>
        <span className="cord-hint" aria-hidden="true">pull the blinds ↓</span>
      </div>

      {fx === "flash" && <div className="fx-flash" aria-hidden="true" />}
      {fx === "blinds" && <div className="fx-blinds" aria-hidden="true" />}
    </>
  );
}
