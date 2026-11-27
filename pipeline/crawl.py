#!/usr/bin/env python3
"""Crawl QuickShelf into SQLite.

    python pipeline/crawl.py [--base http://127.0.0.1:8765] [--db data/quickshelf.db]

Safe to kill at any point and run again: every page is committed in its own
transaction, and pages already stored as `ok` are never fetched again. Pages
that failed are retried in a second pass, and again on the next run.

Only uses what QUICKSHELF_API.md documents. It knows nothing about how the mock
misbehaves; every response is validated against the documented contract.
"""
import argparse, json, math, random, sqlite3, sys, threading, time
import urllib.error, urllib.parse, urllib.request
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import date, datetime, timedelta, timezone

PAGE_SIZE = 8   # documented: "up to 8 results" per page
MAX_PAGES = 3   # documented: "Pages run 1 to 3 at most"
ATTEMPTS = 4    # quick tries per page per pass (429s don't count, they're waited out)
TIMEOUT = 15.0  # seconds; generous so a slow-but-valid store isn't turned into a failure

SCHEMA = """
CREATE TABLE IF NOT EXISTS stores(store_id TEXT PRIMARY KEY, name TEXT, city TEXT, lat REAL, lng REAL);
CREATE TABLE IF NOT EXISTS keywords(keyword TEXT PRIMARY KEY, monthly_searches INTEGER);
-- one row per requested page; status ok|failed. raw keeps the last response body for audit.
CREATE TABLE IF NOT EXISTS pages(
  store_id TEXT, keyword TEXT, day TEXT, page INTEGER,
  status TEXT, total INTEGER, has_next INTEGER, n_results INTEGER,
  attempts INTEGER, last_error TEXT, raw TEXT, fetched_at TEXT,
  PRIMARY KEY(store_id, keyword, day, page));
CREATE TABLE IF NOT EXISTS results(
  store_id TEXT, keyword TEXT, day TEXT, position INTEGER, page INTEGER,
  product_id TEXT, title TEXT, brand TEXT, price REAL, mrp REAL,
  in_stock INTEGER, sponsored INTEGER, crawled_at TEXT,
  PRIMARY KEY(store_id, keyword, day, position));
"""


class Limiter:
    """Client-side token bucket so we stay under the server's limit instead of bouncing off it."""

    def __init__(self, rate):
        self.rate, self.next, self.lock = rate, time.monotonic(), threading.Lock()

    def wait(self):
        with self.lock:
            now = time.monotonic()
            slot = max(self.next, now)  # our turn
            self.next = slot + 1 / self.rate
        if slot > now:
            time.sleep(slot - now)

    def back_off(self, seconds):
        """Server said slow down: push everyone's next slot out."""
        with self.lock:
            self.next = max(self.next, time.monotonic() + seconds)


class Client:
    def __init__(self, base, rate):
        self.base, self.limiter = base.rstrip("/"), Limiter(rate)

    def get(self, path, **params):
        """One HTTP GET. Returns (status, body_or_None, retry_after_or_None). Never raises for HTTP/network errors."""
        self.limiter.wait()
        url = "%s%s?%s" % (self.base, path, urllib.parse.urlencode(params)) if params else self.base + path
        try:
            with urllib.request.urlopen(url, timeout=TIMEOUT) as r:
                return r.status, json.loads(r.read()), None
        except urllib.error.HTTPError as e:
            retry = e.headers.get("Retry-After")
            return e.code, None, float(retry) if retry else None
        except (OSError, ValueError) as e:  # timeout, connection reset, bad JSON
            return 0, None, None

    def get_json(self, path, key):
        """For the small list endpoints: retry until we get the documented key."""
        for i in range(ATTEMPTS * 3):
            status, body, retry = self.get(path)
            if status == 200 and isinstance(body, dict) and isinstance(body.get(key), list):
                return body[key]
            if status == 429:
                self.limiter.back_off(retry or 1)
            else:
                time.sleep(min(8, 0.5 * 2 ** i))
        sys.exit("could not fetch %s" % path)


def validate(body, store, keyword, day, page):
    """Return None if `body` is a valid page per the documented contract, else why it isn't."""
    if not isinstance(body, dict):
        return "not_json_object"
    if body.get("store_id") != store:
        return "store_mismatch:%s" % body.get("store_id")  # we asked for one store and got another
    if body.get("keyword") != keyword or body.get("day") != day or body.get("page") != page:
        return "echo_mismatch"
    total, results = body.get("total"), body.get("results")
    if not isinstance(total, int) or isinstance(total, bool) or total < 0:
        return "missing_total"  # docs: total is always present on a valid response
    if not isinstance(results, list):
        return "missing_results"
    expected = max(0, min(PAGE_SIZE, total - (page - 1) * PAGE_SIZE))
    if len(results) != expected:
        return "count_mismatch:%d_of_%d" % (len(results), expected)
    if body.get("has_next") != (page * PAGE_SIZE < total):
        return "has_next_mismatch"
    for i, r in enumerate(results):
        if not isinstance(r, dict) or r.get("position") != (page - 1) * PAGE_SIZE + i + 1:
            return "bad_position"
        if not (isinstance(r.get("product_id"), str) and isinstance(r.get("brand"), str)
                and isinstance(r.get("in_stock"), bool) and isinstance(r.get("sponsored"), bool)
                and isinstance(r.get("price"), (int, float)) and isinstance(r.get("mrp"), (int, float))):
            return "bad_row"
    return None


def fetch_page(client, store, keyword, day, page, backoff):
    """Fetch one page with a few quick retries. Returns a page record (status ok or failed).
    Fails fast on purpose: an outage is better retried in the next pass than slept through here."""
    err, attempts, waits, body = None, 0, 0, None
    while attempts < ATTEMPTS and waits < 100:
        status, body, retry = client.get("/v1/search", store=store, keyword=keyword, day=day, page=page)
        if status == 429:
            waits += 1
            client.limiter.back_off(retry or 1)
            continue
        attempts += 1
        err = validate(body, store, keyword, day, page) if status == 200 else "http_%d" % status
        if err is None:
            break
        if attempts < ATTEMPTS:
            time.sleep(min(8, backoff * 2 ** attempts) * random.uniform(0.5, 1.5))
    return {"store_id": store, "keyword": keyword, "day": day, "page": page,
            "status": "ok" if err is None else "failed", "error": err, "attempts": attempts,
            "body": body, "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}


def n_pages(total):
    return min(MAX_PAGES, math.ceil(total / PAGE_SIZE))


def save(db, rec):
    b = rec["body"] if isinstance(rec["body"], dict) else {}
    with db:  # one transaction per page: a kill never leaves half a page
        db.execute("INSERT OR REPLACE INTO pages VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", (
            rec["store_id"], rec["keyword"], rec["day"], rec["page"], rec["status"],
            b.get("total") if rec["status"] == "ok" else None, int(bool(b.get("has_next"))),
            len(b.get("results") or []), rec["attempts"], rec["error"],
            json.dumps(rec["body"]) if rec["body"] is not None else None, rec["fetched_at"]))
        if rec["status"] == "ok":
            db.executemany("INSERT OR REPLACE INTO results VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", [
                (rec["store_id"], rec["keyword"], rec["day"], r["position"], rec["page"], r["product_id"],
                 r.get("title"), r["brand"], r["price"], r["mrp"], int(r["in_stock"]), int(r["sponsored"]),
                 rec["fetched_at"]) for r in b["results"]])


def connect(path):
    db = sqlite3.connect(path, check_same_thread=False)
    db.execute("PRAGMA journal_mode=WAL")
    db.executescript(SCHEMA)
    return db


def days_between(a, b):
    d0, d1 = date.fromisoformat(a), date.fromisoformat(b)
    return [(d0 + timedelta(i)).isoformat() for i in range((d1 - d0).days + 1)]


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8765")
    ap.add_argument("--db", default="data/quickshelf.db")
    ap.add_argument("--from", dest="start", default="2026-11-01")  # documented range
    ap.add_argument("--to", dest="end", default="2026-11-14")
    ap.add_argument("--rate", type=float, default=10.0, help="requests/second we allow ourselves")
    ap.add_argument("--workers", type=int, default=6)  # mock listen backlog is 5; more = SYN retries
    ap.add_argument("--passes", type=int, default=2, help="extra passes retry what failed, after time has passed")
    ap.add_argument("--backoff", type=float, default=0.3, help="base seconds between retries of one page")
    a = ap.parse_args(argv)

    db = connect(a.db)
    client = Client(a.base, a.rate)
    stores = client.get_json("/v1/stores", "stores")
    keywords = client.get_json("/v1/keywords", "keywords")
    with db:
        db.executemany("INSERT OR REPLACE INTO stores VALUES(?,?,?,?,?)",
                       [(s["store_id"], s["name"], s["city"], s["lat"], s["lng"]) for s in stores])
        db.executemany("INSERT OR REPLACE INTO keywords VALUES(?,?)",
                       [(k["keyword"], k["monthly_searches"]) for k in keywords])

    days = days_between(a.start, a.end)
    pool = ThreadPoolExecutor(a.workers)
    try:
        for n in range(1, a.passes + 1):
            if not crawl_pass(db, client, pool, stores, keywords, days, a.backoff, n):
                break
    except KeyboardInterrupt:
        print("interrupted; rerun to continue", flush=True)
        pool.shutdown(wait=False, cancel_futures=True)
        raise SystemExit(130)
    pool.shutdown()
    left = db.execute("SELECT count(*) FROM pages WHERE status='failed'").fetchone()[0]
    print("done. %d pages still failed (rerun to retry them; checks.py reports what is unmeasured)" % left)


def crawl_pass(db, client, pool, stores, keywords, days, backoff, n):
    """Fetch every page not yet stored as ok. Resume and retry are the same thing: this.
    Returns False if there was nothing left to do."""
    done = {tuple(r) for r in db.execute("SELECT store_id, keyword, day, page FROM pages WHERE status='ok'")}
    totals = {(s, k, d): t for s, k, d, t in db.execute(
        "SELECT store_id, keyword, day, total FROM pages WHERE status='ok' AND page=1")}
    jobs = []
    for d in days:
        for s in stores:
            for k in keywords:
                key = (s["store_id"], k["keyword"], d)
                # page 1 unknown -> fetch it, its total decides the rest when it lands
                pages = [1] if key not in totals else range(1, n_pages(totals[key]) + 1)
                jobs += [key + (p,) for p in pages if key + (p,) not in done]
    print("pass %d: %d pages to fetch (%d pages already stored)" % (n, len(jobs), len(done)), flush=True)
    if not jobs:
        return False
    random.shuffle(jobs)  # spread each store's searches out, so one slow store can't stall every worker at once
    pending = {pool.submit(fetch_page, client, *j, backoff) for j in jobs}
    ok = failed = 0
    while pending:
        finished, pending = wait(pending, return_when=FIRST_COMPLETED)
        for f in finished:
            rec = f.result()
            save(db, rec)
            ok += rec["status"] == "ok"
            failed += rec["status"] != "ok"
            if rec["status"] == "ok" and rec["page"] == 1:  # now we know how many pages this search has
                key = (rec["store_id"], rec["keyword"], rec["day"])
                pending |= {pool.submit(fetch_page, client, *key, p, backoff)
                            for p in range(2, n_pages(rec["body"]["total"]) + 1) if key + (p,) not in done}
            if (ok + failed) % 500 == 0:
                print("  pages ok=%d failed=%d, %d in flight" % (ok, failed, len(pending)), flush=True)
    print("  pass %d finished: pages ok=%d failed=%d" % (n, ok, failed), flush=True)
    return True


if __name__ == "__main__":
    main()
