#!/usr/bin/env python3
"""Decide what in the crawl can be trusted, then build the tables the page reads.

    python pipeline/checks.py [--db data/quickshelf.db]

Writes (rebuilt every run):
  serp_status  one row per store x keyword x day: full | first_screen_only | empty
               | not_measured | excluded, with the reason
  check_log    what each check found, in plain words
  brand_serp   brand x usable search: first-screen slots held, organic and sponsored apart
  views        v_daily, v_daily_kw, v_daily_city, v_daily_kw_city, v_stock, v_oos_now, v_coverage

Nothing here knows how the mock misbehaves. Every rule follows from the API
contract or from what real data must look like.
"""
import argparse, math, sqlite3
from collections import defaultdict
from itertools import combinations

PAGE_SIZE, MAX_PAGES, FIRST_SCREEN = 8, 3, 8   # FIRST_SCREEN: BACKGROUND.md, positions 1-8
DAY_COVERAGE_WARN = 0.98
DUP_MIN_OVERLAP = 3      # need this many comparable searches before calling two stores identical
ALIAS_DAY_SHARE = 0.8    # identical on this share of days -> same store under two ids

DERIVED = """
DROP TABLE IF EXISTS serp_status; DROP TABLE IF EXISTS check_log; DROP TABLE IF EXISTS brand_serp;
DROP VIEW IF EXISTS v_daily; DROP VIEW IF EXISTS v_daily_kw_city; DROP VIEW IF EXISTS v_stock;
DROP VIEW IF EXISTS v_coverage; DROP VIEW IF EXISTS v_daily_kw; DROP VIEW IF EXISTS v_daily_city; DROP VIEW IF EXISTS v_oos_now;
CREATE TABLE serp_status(store_id TEXT, keyword TEXT, day TEXT, status TEXT, total INTEGER,
  pages_needed INTEGER, pages_ok INTEGER, reason TEXT, PRIMARY KEY(store_id, keyword, day));
CREATE TABLE check_log(check_name TEXT, severity TEXT, message TEXT);
"""

BRAND_SERP = """
CREATE TABLE brand_serp AS
WITH usable AS (
  SELECT ss.store_id, st.name AS store_name, st.city, ss.keyword, k.monthly_searches AS searches, ss.day
  FROM serp_status ss JOIN stores st USING(store_id) JOIN keywords k USING(keyword)
  WHERE ss.status IN ('full', 'first_screen_only')),
fs AS (SELECT r.* FROM results r JOIN usable u USING(store_id, keyword, day) WHERE r.position <= {fs}),
tot AS (SELECT store_id, keyword, day, sum(sponsored = 0) AS organic_total, sum(sponsored = 1) AS sponsored_total
        FROM fs GROUP BY 1, 2, 3),
brands AS (SELECT DISTINCT brand FROM results)
SELECT u.store_id, u.store_name, u.city, u.keyword, u.searches, u.day, b.brand,
  t.organic_total, t.sponsored_total,
  coalesce(sum(fs.sponsored = 0), 0) AS organic_slots,
  coalesce(sum(fs.sponsored = 1), 0) AS sponsored_slots,
  min(CASE WHEN fs.sponsored = 0 THEN fs.position END) AS best_organic_pos,
  coalesce(sum(fs.in_stock = 0), 0) AS oos_slots
FROM usable u CROSS JOIN brands b
JOIN tot t ON t.store_id = u.store_id AND t.keyword = u.keyword AND t.day = u.day
LEFT JOIN fs ON fs.store_id = u.store_id AND fs.keyword = u.keyword AND fs.day = u.day AND fs.brand = b.brand
GROUP BY u.store_id, u.keyword, u.day, b.brand;
""".format(fs=FIRST_SCREEN)

# Shares are search-volume weighted: each search counts by its keyword's monthly_searches.
# Stores count equally (we have no per-store traffic).
SHARE = """
  sum(searches * 1.0 * organic_slots / organic_total) / sum(searches) AS organic_share,
  sum(CASE WHEN sponsored_total > 0 THEN searches * 1.0 * sponsored_slots / sponsored_total END)
    / sum(CASE WHEN sponsored_total > 0 THEN searches END) AS sponsored_share,
  -- all first-screen slots together: only for ranking "who took my slots", never shown as one number
  sum(searches * 1.0 * (organic_slots + sponsored_slots) / (organic_total + sponsored_total)) / sum(searches) AS slot_share,
  count(*) AS searches_measured"""

VIEWS = """
CREATE VIEW v_daily AS
SELECT brand, day, {share} FROM brand_serp WHERE organic_total > 0 GROUP BY brand, day;
CREATE VIEW v_daily_kw AS
SELECT brand, keyword, day, max(searches) AS monthly_searches, {share}, min(best_organic_pos) AS best_organic_pos
FROM brand_serp WHERE organic_total > 0 GROUP BY brand, keyword, day;
CREATE VIEW v_daily_city AS
SELECT brand, city, day, {share} FROM brand_serp WHERE organic_total > 0 GROUP BY brand, city, day;
CREATE VIEW v_daily_kw_city AS
SELECT brand, keyword, city, day, max(searches) AS monthly_searches, {share},
  min(best_organic_pos) AS best_organic_pos
FROM brand_serp WHERE organic_total > 0 GROUP BY brand, keyword, city, day;
CREATE VIEW v_stock AS  -- every sighting of a product at a store on a day, in any measured position
SELECT r.brand, r.store_id, st.name AS store_name, st.city, r.day, r.product_id, r.title,
  count(*) AS sightings, sum(r.in_stock = 0) AS oos_sightings, group_concat(DISTINCT r.keyword) AS keywords
FROM results r JOIN serp_status ss USING(store_id, keyword, day) JOIN stores st USING(store_id)
WHERE ss.status IN ('full', 'first_screen_only')
GROUP BY r.brand, r.store_id, r.day, r.product_id;
CREATE VIEW v_oos_now AS  -- products out of stock on every sighting since they were last seen in stock, still out on the latest day
WITH s AS (SELECT *, oos_sightings = sightings AS oos FROM v_stock),
l AS (SELECT brand, store_id, product_id, max(CASE WHEN NOT oos THEN day END) AS last_in_stock, max(day) AS last_seen
      FROM s GROUP BY brand, store_id, product_id)
SELECT s.brand, s.store_id, s.store_name, s.city, s.product_id, s.title, min(s.day) AS oos_since,
  count(*) AS days_out, l.last_in_stock, max(CASE WHEN s.day = l.last_seen THEN s.keywords END) AS keywords
FROM s JOIN l USING(brand, store_id, product_id)
WHERE l.last_seen = (SELECT max(day) FROM serp_status) AND s.day > coalesce(l.last_in_stock, '')
GROUP BY s.brand, s.store_id, s.product_id;
CREATE VIEW v_coverage AS
SELECT day, count(*) AS searches_expected,
  sum(status IN ('full', 'first_screen_only', 'empty')) AS first_screen_measured,
  sum(status IN ('full', 'empty')) AS fully_measured,
  sum(status = 'not_measured') AS not_measured, sum(status = 'excluded') AS excluded
FROM serp_status GROUP BY day;
""".format(share=SHARE)


def run(db):
    db.executescript(DERIVED)
    log = []

    def note(check, severity, msg):
        log.append((check, severity, msg))

    store_name = dict(db.execute("SELECT store_id, name FROM stores"))
    store_pos = {s: (lat, lng) for s, lat, lng in db.execute("SELECT store_id, lat, lng FROM stores")}

    # 1. Status of every search we asked for, from the pages table.
    pages = defaultdict(dict)
    for s, k, d, p, status, total, err in db.execute(
            "SELECT store_id, keyword, day, page, status, total, last_error FROM pages"):
        pages[(s, k, d)][p] = (status, total, err)
    serp = {}
    for key, ps in pages.items():
        p1 = ps.get(1)
        if not p1 or p1[0] != "ok":
            serp[key] = ["not_measured", None, None, 0, "page 1 failed: %s" % (p1[2] if p1 else "never fetched")]
            continue
        total = p1[1]
        needed = min(MAX_PAGES, math.ceil(total / PAGE_SIZE))
        ok = sum(1 for p in range(1, needed + 1) if ps.get(p, ("",))[0] == "ok")
        if total == 0:
            serp[key] = ["empty", 0, 0, 0, None]
        elif ok == needed:
            serp[key] = ["full", total, needed, ok, None]
        else:
            errs = sorted({ps[p][2] for p in range(2, needed + 1) if p in ps and ps[p][0] != "ok"})
            serp[key] = ["first_screen_only", total, needed, ok, "pages after 1 failed: %s" % ", ".join(errs)]

    # Failures, by cause, so the page can say *why* something wasn't measured.
    for err, n in db.execute("SELECT last_error, count(*) FROM pages WHERE status='failed' GROUP BY 1 ORDER BY 2 DESC"):
        note("fetch_failures", "warn", "%d pages still failed after retries: %s" % (n, err))
    for s, k, d, err in db.execute("SELECT store_id, keyword, day, last_error FROM pages "
                                   "WHERE status='failed' AND last_error LIKE 'store_mismatch:%' "
                                   "GROUP BY store_id, day"):
        note("store_mismatch", "error", "%s (%s) on %s answered as store %s; that store-day is not measured"
             % (s, store_name.get(s), d, err.split(":", 1)[1]))

    # 2. Two store ids serving identical results = one store counted twice (or a silent redirect).
    sig = {}
    for s, k, d, pid, stock, price in db.execute(
            "SELECT store_id, keyword, day, product_id, in_stock, price FROM results WHERE page=1 ORDER BY position"):
        sig.setdefault((s, k, d), []).append((pid, stock, price))
    by_day = defaultdict(lambda: defaultdict(dict))
    for (s, k, d), v in sig.items():
        by_day[d][s][k] = tuple(v)
    dup_days = defaultdict(set)  # (a, b) -> days identical
    pair_days = defaultdict(int)  # (a, b) -> days comparable
    for d, stores in by_day.items():
        for a, b in combinations(sorted(stores), 2):
            common = stores[a].keys() & stores[b].keys()
            if len(common) < DUP_MIN_OVERLAP:
                continue
            pair_days[(a, b)] += 1
            if all(stores[a][k] == stores[b][k] for k in common):
                dup_days[(a, b)].add(d)
    excluded_store, excluded_store_day = {}, {}
    for (a, b), days in sorted(dup_days.items()):
        same_spot = " (same coordinates)" if store_pos.get(a) == store_pos.get(b) else ""
        if len(days) >= ALIAS_DAY_SHARE * pair_days[(a, b)]:
            excluded_store[b] = "duplicate of %s: identical results on %d of %d days%s" % (a, len(days), pair_days[(a, b)], same_spot)
            note("duplicate_store", "error", "%s (%s) is the same store as %s (%s): identical results on %d/%d days%s. "
                 "Counting %s only, so it isn't double-counted." % (b, store_name.get(b), a, store_name.get(a),
                                                                    len(days), pair_days[(a, b)], same_spot, a))
        else:
            for d in sorted(days):
                for s in (a, b):  # can't tell which one is wrong, so trust neither
                    excluded_store_day[(s, d)] = "identical to %s on %s" % (b if s == a else a, d)
                note("duplicate_store_day", "error", "%s and %s returned identical results on %s; both not measured that day"
                     % (a, b, d))
    for key, row in serp.items():
        s, k, d = key
        if s in excluded_store:
            row[0], row[4] = "excluded", excluded_store[s]
        elif (s, d) in excluded_store_day and row[0] != "not_measured":
            row[0], row[4] = "excluded", excluded_store_day[(s, d)]

    # 3. Empty results: real if that store has no results for that keyword on any measured day,
    #    suspect if it has results on other days (looks like a quiet failure).
    by_sk = defaultdict(list)
    for (s, k, d), row in serp.items():
        if row[0] in ("empty", "full", "first_screen_only"):
            by_sk[(s, k)].append((d, row))
    always_empty = defaultdict(list)
    for (s, k), rows in by_sk.items():
        empties = [r for d, r in rows if r[0] == "empty"]
        if empties and len(empties) < len(rows):
            for r in empties:
                r[0], r[4] = "not_measured", "empty on this day but has results on other days"
            note("suspect_empty", "warn", "%s (%s) / %s: empty on %d of %d days; those days treated as not measured"
                 % (s, store_name.get(s), k, len(empties), len(rows)))
        elif empties:
            always_empty[k].append(s)
    for k, ss in sorted(always_empty.items()):
        note("genuinely_empty", "info", "'%s' returns no results at %d store(s) on every day (%s). Treated as a real empty "
             "shelf, not a gap." % (k, len(ss), ", ".join(store_name.get(s, s) for s in sorted(ss))))

    db.executemany("INSERT INTO serp_status VALUES(?,?,?,?,?,?,?,?)", [k + tuple(v) for k, v in serp.items()])

    # 4. Coverage per day: anything below the bar gets named.
    for d, exp, fs, full, nm, ex in db.execute(
            "SELECT day, count(*), sum(status IN ('full','first_screen_only','empty')), sum(status IN ('full','empty')),"
            " sum(status='not_measured'), sum(status='excluded') FROM serp_status GROUP BY day ORDER BY day"):
        usable = exp - ex
        if usable and fs / usable < DAY_COVERAGE_WARN:
            note("day_coverage", "warn", "%s: first screen measured for only %d of %d searches" % (d, fs, usable))
        if usable and full / usable < DAY_COVERAGE_WARN:
            stores = [r[0] for r in db.execute("SELECT DISTINCT store_id FROM serp_status WHERE day=? AND "
                                               "status='first_screen_only' ORDER BY 1", (d,))]
            note("day_coverage", "warn", "%s: positions 9+ missing for %d of %d searches (stores: %s). First-screen "
                 "numbers are fine; deeper rank numbers for that day are not measured."
                 % (d, fs - full, usable, ", ".join(stores)))

    # 5. Row-level sanity. These don't drop data, they're reported.
    for check, sql in [
        ("price_above_mrp", "SELECT count(*) FROM results WHERE price > mrp"),
        ("bad_price", "SELECT count(*) FROM results WHERE price <= 0 OR mrp <= 0"),
        ("dup_product_in_search", "SELECT count(*) FROM (SELECT 1 FROM results GROUP BY store_id, keyword, day, "
                                  "product_id HAVING count(*) > 1)"),
    ]:
        n = db.execute(sql).fetchone()[0]
        if n:
            note(check, "warn", "%d rows: %s" % (n, check.replace("_", " ")))

    db.executemany("INSERT INTO check_log VALUES(?,?,?)", log)
    db.executescript(BRAND_SERP + VIEWS)
    db.commit()
    return log


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default="data/quickshelf.db")
    a = ap.parse_args(argv)
    db = sqlite3.connect(a.db)
    for check, sev, msg in run(db):
        print("[%s] %s: %s" % (sev, check, msg))
    for row in db.execute("SELECT status, count(*) FROM serp_status GROUP BY 1"):
        print("  %-18s %d" % row)


if __name__ == "__main__":
    main()
