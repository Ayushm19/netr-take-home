import Nav from "./Nav.js";
import CrawlPanel from "./CrawlPanel.js";
import { status } from "../lib/crawl.js";
import ViewSwitch from "./ViewSwitch.js";

// No checked data yet (fresh clone, or after "start over"): say so, and offer the crawl.
export default function Empty({ active }) {
  return (
    <>
      <Nav active={active} />
      <main className="wrap dash" id="top">
        {active === "report" && <ViewSwitch view="quickshelf" />}
        <div className="dash-head">
          <div>
            <div className="label"><b>●</b> no checked data yet</div>
            <h1>Nothing to <em>show</em> yet.</h1>
          </div>
        </div>
        <p className="muted" style={{ maxWidth: "62ch", margin: 0 }}>
          The page only shows data the checks have passed. Start the crawl: it fetches all 14 days from the QuickShelf
          mock, then runs the checks. Kill it whenever you like, and it carries on from where it stopped.
        </p>
        <CrawlPanel initial={status()} />
      </main>
    </>
  );
}
