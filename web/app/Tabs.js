"use client";
// One evidence panel at a time. The open tab lives in the URL hash (#tab-losses), so the action cards
// above can link straight to their evidence and a shared link opens on the same tab.
import { Children, useEffect, useRef, useState } from "react";

export default function Tabs({ tabs, children }) {
  const panels = Children.toArray(children);
  const [open, setOpen] = useState(tabs[0].id);
  const list = useRef(null);

  useEffect(() => {
    const fromHash = () => {
      const id = location.hash.replace("#tab-", "");
      if (tabs.some((t) => t.id === id)) {
        setOpen(id);
        list.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [tabs]);

  const pick = (id) => { setOpen(id); history.replaceState(null, "", `#tab-${id}`); };
  const onKey = (e) => {
    const i = tabs.findIndex((t) => t.id === open);
    const j = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : null;
    if (j == null) return;
    e.preventDefault();
    const next = tabs[(j + tabs.length) % tabs.length].id;
    pick(next);
    document.getElementById(`tabbtn-${next}`)?.focus();
  };

  return (
    <section className="evidence" aria-label="Evidence">
      <div className="ev-tabs" role="tablist" aria-label="Evidence" ref={list} onKeyDown={onKey}>
        {tabs.map((t) => (
          <button key={t.id} id={`tabbtn-${t.id}`} type="button" role="tab" aria-selected={open === t.id} aria-controls={`tab-${t.id}`}
                  tabIndex={open === t.id ? 0 : -1} onClick={() => pick(t.id)}>
            {t.label}{t.badge != null && <span className={`ev-badge ${t.tone ?? ""}`}>{t.badge}</span>}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => (
        <div key={t.id} id={`tab-${t.id}`} role="tabpanel" aria-labelledby={`tabbtn-${t.id}`} hidden={open !== t.id} className="ev-panel">
          {panels[i]}
        </div>
      ))}
    </section>
  );
}
