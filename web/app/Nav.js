import Link from "next/link";
import PullCord from "./PullCord.js";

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
  const here = (name) => (active === name ? "page" : undefined);
  return (
    <header style={{ position: "relative" }}>
      <nav className="nav" aria-label="Main">
        <Link href="/" className="logo"><Mark /> shelf<span>/</span>watch</Link>
        <div className="seg">
          <Link href="/" aria-current={here("home")}>Overview</Link>
          <Link href="/report" aria-current={here("report")}>Today&apos;s report</Link>
        </div>
        <div className="nav-links">
          {active === "home" ? (
            <>
              <a href="#pipeline">How it works</a>
              <a href="#trust">What we won&apos;t guess</a>
              <a href="#zepto">On Zepto</a>
              <Link className="btn primary" href="/report">Open the report <span className="arrow">↗</span></Link>
            </>
          ) : (
            <>
              <a href="#losses">Losses</a>
              <a href="#quality">Data quality</a>
              <a className="btn primary" href="#ask">Ask the data <span className="arrow">↓</span></a>
            </>
          )}
        </div>
      </nav>
      <PullCord />
    </header>
  );
}
