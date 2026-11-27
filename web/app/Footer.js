import Link from "next/link";
import { Mark } from "./Nav.js";

// A shelf-edge price tag swings over the wordmark, showing today's real organic share.
export default function Footer({ share, latest }) {
  return (
    <footer className="footer">
      <div className="wrap footer-top">
        <div>
          <Link href="/" className="logo"><Mark /> shelf<span>/</span>watch</Link>
          <p>Where your brand stood on the quick-commerce shelf this morning, checked before it&apos;s shown. Data through {latest}.</p>
        </div>
        <div>
          <h4>Product</h4>
          <ul>
            <li><Link href="/">Overview</Link></li>
            <li><Link href="/report">Today&apos;s report</Link></li>
            <li><Link href="/report#ask">Ask the data</Link></li>
          </ul>
        </div>
        <div>
          <h4>The data</h4>
          <ul>
            <li><Link href="/#trust">What we won&apos;t guess</Link></li>
            <li><Link href="/report#quality">Data quality</Link></li>
            <li><Link href="/#zepto">The Zepto crawl</Link></li>
          </ul>
        </div>
        <div>
          <h4>Built with</h4>
          <ul>
            <li><span>Python stdlib crawler</span></li>
            <li><span>SQLite, read-only</span></li>
            <li><span>Next.js 16 · gpt-oss-120b</span></li>
          </ul>
        </div>
      </div>

      <div className="footer-stage" aria-hidden="true">
        <div className="spot" />
        <div className="shelf-tag">
          <svg width="132" height="176" viewBox="0 0 132 176">
            <line x1="66" y1="0" x2="66" y2="70" stroke="#5b5d59" strokeWidth="1.2" />
            <path d="M28 70 H104 a8 8 0 0 1 8 8 V156 a8 8 0 0 1 -8 8 H28 a8 8 0 0 1 -8 -8 V78 a8 8 0 0 1 8 -8 Z" fill="#f2f0e8" />
            <circle cx="66" cy="82" r="4" fill="#0b0d0c" />
            <rect x="20" y="96" width="92" height="22" fill="#0f7a52" />
            <text x="66" y="111" textAnchor="middle" fill="#fff" style={{ font: "500 9px var(--mono)", letterSpacing: ".12em" }}>ORGANIC · TODAY</text>
            <text x="66" y="146" textAnchor="middle" fill="#15171a" style={{ font: "800 30px var(--display)", letterSpacing: "-.04em" }}>{share}</text>
          </svg>
        </div>
        <p className="wordmark">shelf/watch</p>
      </div>

      <div className="wrap footer-bottom">
        <span>© 2026 shelf/watch · built for the Netr take-home</span>
        <span><a href="#top">Back to top ↑</a></span>
      </div>
    </footer>
  );
}
