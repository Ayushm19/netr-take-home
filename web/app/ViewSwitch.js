// The report's two sources, as tabs at the top: QuickShelf (Part 2, Peakfuel) and Zepto (Part 1).
import Link from "next/link";
import { ZeptoMark } from "./ZeptoPanel.js";

export default function ViewSwitch({ view }) {
  return (
    <nav className="viewswitch" aria-label="Source">
      <Link href="/report" aria-current={view === "zepto" ? undefined : "page"}>
        <span className="vs-dot" aria-hidden="true" />QuickShelf<span className="vs-sub">Peakfuel · daily report</span>
      </Link>
      <Link href="/report?view=zepto" aria-current={view === "zepto" ? "page" : undefined}>
        <ZeptoMark size={18} />Zepto<span className="vs-sub">Bengaluru · live search</span>
      </Link>
    </nav>
  );
}
