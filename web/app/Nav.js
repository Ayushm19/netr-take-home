"use client";
// Full-width and borderless at the top of the page; once you scroll it tightens into a floating pill.
import Link from "next/link";
import { useEffect, useState } from "react";
import ThemeToggle from "./ThemeToggle.js";

export function Mark() {
  // three facings on a shelf; the tall one is ours
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <rect width="22" height="22" rx="6" fill="var(--ink)" />
      <rect x="5" y="10" width="3" height="6" rx="1" fill="var(--paper)" />
      <rect x="9.5" y="5" width="3" height="11" rx="1" fill="var(--owned)" />
      <rect x="14" y="12" width="3" height="4" rx="1" fill="var(--paper)" />
      <rect x="4" y="16.5" width="14" height="1.5" rx=".75" fill="var(--paper)" />
    </svg>
  );
}

export default function Nav({ active }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const here = (name) => (active === name ? "page" : undefined);

  return (
    <>
      <div className={`navwrap${scrolled ? " scrolled" : ""}`}>
        <nav className="nav" aria-label="Main">
          <Link href="/" className="logo"><Mark /> shelf<span>/</span>watch</Link>
          <div className="seg">
            <Link href="/" aria-current={here("home")}>Overview</Link>
            <Link href="/report" aria-current={here("report")}>Today&apos;s report</Link>
          </div>
          <div className="nav-links">
            {active === "home" ? (
              <>
                <a href="#morning">This morning</a>
                <a href="#trust">What we won&apos;t guess</a>
                <a href="#zepto">On Zepto</a>
                <Link className="btn primary" href="/report"><span className="long">Open the report</span><span className="short">Report</span> <span className="arrow">↗</span></Link>
              </>
            ) : (
              <>
                <a href="#losses">Losses</a>
                <a href="#quality">Data quality</a>
                <a className="btn primary" href="#ask"><span className="long">Ask the data</span><span className="short">Ask</span> <span className="arrow">↗</span></a>
              </>
            )}
          </div>
        </nav>
      </div>
      <ThemeToggle />
    </>
  );
}
