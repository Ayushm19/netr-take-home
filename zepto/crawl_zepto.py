"""Zepto search crawler: 3 Bengaluru addresses x 10 keywords, straight from Zepto's own API.

    python zepto/crawl_zepto.py               crawl (resumes: pages already saved today are skipped)
    python zepto/crawl_zepto.py --csv-only    rebuild the CSV from saved raw responses

Calls the same two endpoints the zepto.com web app calls (found by watching its network traffic):
  serviceability-service/api/v1/serviceability?lat=&long=   address -> dark store
  search-federator-service/api/v1/search?query=&pageNumber=  ranked results for that store

Session: Zepto sits behind AWS WAF, which only lets a client through after a real browser has run its
JavaScript check. We don't try to beat that. Open zepto.com in your own browser, then in DevTools
console run
    copy(JSON.stringify({cookie: document.cookie, ua: navigator.userAgent}))
and paste the result into zepto/session.json. If Zepto challenges us again (HTTP 202 +
x-amzn-waf-action) the crawler stops and asks for a fresh session; it never retries around the check.
"""
import argparse, csv, datetime as dt, json, random, sys, time, urllib.error, urllib.parse, urllib.request, uuid
from pathlib import Path

HERE = Path(__file__).parent
API = "https://bff-gateway.zepto.com"
APP_VERSION = "18.2.11"  # what the web app sent on 27 Nov 2026

# Coordinates: Koramangala = the pin Zepto itself drops for "5th Block Koramangala"; Yelahanka from
# OpenStreetMap; Whitefield = ITPL on ITPL Main Road (OpenStreetMap has no point for the road itself).
LOCALITIES = [
    ("Koramangala 5th Block, 560095", 12.9352156, 77.6199608),
    ("Whitefield (ITPL Main Road), 560066", 12.9857, 77.7364),
    ("Yelahanka New Town, 560064", 13.0978039, 77.5811889),
]
KEYWORDS = ["protein bar", "peanut butter", "greek yogurt", "cold coffee", "energy drink",
            "dark chocolate", "muesli", "ice cream", "chips", "paneer"]
COLUMNS = ["locality", "keyword", "position", "product", "brand", "sponsored", "price", "in_stock",
           "units_available", "store_id", "crawled_at", "mrp", "pack_size", "product_id", "zepto_position"]


class Challenged(Exception):
    """Zepto's bot check wants a browser again: the session is no longer good."""


class Zepto:
    def __init__(self, session_file, delay):
        s = json.loads(Path(session_file).read_text(encoding="utf-8"))
        self.cookies = dict(c.split("=", 1) for c in s["cookie"].split("; ") if "=" in c)
        self.ua, self.delay, self.last = s["ua"], delay, 0.0

    def get(self, path, headers=None, cookies=None):
        jar = {**self.cookies, **(cookies or {})}
        unq = lambda k: urllib.parse.unquote(jar.get(k, ""))
        h = {"user-agent": self.ua, "accept": "application/json", "origin": "https://www.zepto.com",
             "referer": "https://www.zepto.com/", "appVersion": APP_VERSION, "platform": "WEB",
             "app_sub_platform": "WEB", "tenant": "ZEPTO", "marketplace_type": "SUPER_SAVER",
             "auth_from_cookie": "true", "X-WITHOUT-BEARER": "true",
             "deviceId": unq("device_id"), "device_id": unq("device_id"),
             "sessionId": unq("session_id"), "session_id": unq("session_id"),
             "x-xsrf-token": unq("XSRF-TOKEN"), "x-csrf-secret": unq("csrfSecret"),
             "cookie": "; ".join(f"{k}={v}" for k, v in jar.items()), **(headers or {})}
        for attempt in range(5):
            # polite pacing: one request at a time, ~delay s apart with jitter
            time.sleep(max(0, self.last + self.delay * random.uniform(0.7, 1.3) - time.monotonic()))
            rid = str(uuid.uuid4())
            req = urllib.request.Request(API + path, headers={**h, "requestId": rid, "request_id": rid})
            self.last = time.monotonic()
            try:
                with urllib.request.urlopen(req, timeout=20) as r:
                    if r.status == 202 or r.headers.get("x-amzn-waf-action"):
                        raise Challenged(f"{r.status} {r.headers.get('x-amzn-waf-action')}")
                    return json.loads(r.read())
            except urllib.error.HTTPError as e:
                if e.headers.get("x-amzn-waf-action") or e.code in (403, 405):
                    raise Challenged(f"{e.code} {e.headers.get('x-amzn-waf-action')}")
                if e.code != 429 and e.code < 500:
                    raise
                wait = float(e.headers.get("retry-after") or min(120, 15 * 2 ** attempt))
                print(f"  {e.code}, waiting {wait:.0f}s", file=sys.stderr)
                time.sleep(wait)
            except (urllib.error.URLError, TimeoutError) as e:
                print(f"  network error {e}, retrying", file=sys.stderr)
                time.sleep(2 ** attempt * 2)
        raise RuntimeError(f"gave up on {path}")

    def store_for(self, lat, lng):
        d = self.get(f"/serviceability-service/api/v1/serviceability?lat={lat}&long={lng}")["data"]
        if not d or not d.get("serviceable"):
            raise RuntimeError(f"Zepto does not deliver to {lat},{lng}")
        primary = next(s for s in d["stores"] if s["storeConstruct"] == "PRIMARY_STORE")
        return primary["storeId"], d

    def search(self, store, lat, lng, keyword, page):
        q = urllib.parse.quote(keyword)
        return self.get(f"/search-federator-service/api/v1/search?query={q}&mode=AUTOSUGGEST&pageNumber={page}",
                        headers={"storeId": store, "store_id": store, "store_ids": store,
                                 "store_etas": json.dumps({store: 15})},
                        # tell it where "we" are too, so nothing falls back to the session's own location
                        cookies={"latitude": str(lat), "longitude": str(lng),
                                 "user_position": urllib.parse.quote(json.dumps({"latitude": lat, "longitude": lng}))})


def items_of(body):
    """product cards, in page order (they come in 3-wide PRODUCT_GRID widgets)"""
    return [it for w in body.get("layout") or []
            for it in (((w.get("data") or {}).get("resolver") or {}).get("data") or {}).get("items") or []
            if isinstance(it, dict) and "productResponse" in it]


def find(o, key):
    """first value of `key` anywhere inside o"""
    if isinstance(o, dict):
        if key in o:
            return o[key]
        o = list(o.values())
    for v in o if isinstance(o, list) else []:
        r = find(v, key)
        if r is not None:
            return r
    return None


def check_page(body, store, page, total_seen):
    """None if the page is trustworthy, else what's wrong. Catches the silent failures: wrong store,
    a result count that changes mid-search, an empty page that says there's more."""
    items = items_of(body)
    if "totalProductCount" not in body or "layout" not in body:
        return "missing totalProductCount/layout"
    if total_seen is not None and body["totalProductCount"] != total_seen:
        return f"total changed {total_seen} -> {body['totalProductCount']}"
    if not items and page == 0 and body["totalProductCount"] > 0:
        return "no items but totalProductCount > 0"
    wrong = {it["productResponse"].get("storeId") for it in items} - {store}
    if wrong:
        return f"items from other stores {wrong}"
    return None


def rows_of(body, locality, keyword, page, crawled_at, offset):
    out = []
    for i, it in enumerate(items_of(body)):
        pr = it["productResponse"]
        tags = json.dumps(find(pr, "tagsV2") or find(pr, "tags") or "").lower()
        sponsored = bool(find(it, "is_fly_wheel_ad")) or '"ad"' in tags or "sponsor" in tags
        price = pr.get("discountedSellingPrice") or pr.get("sellingPrice")
        out.append({
            "locality": locality, "keyword": keyword, "position": offset + i + 1,
            "product": pr["product"]["name"], "brand": pr["product"].get("brand") or "",
            "sponsored": "yes" if sponsored else "no",
            "price": f"{price / 100:.2f}" if price is not None else "",
            "in_stock": "no" if pr.get("outOfStock") else "yes",
            "units_available": pr.get("availableQuantity", ""),
            "store_id": pr.get("storeId", ""), "crawled_at": crawled_at,
            "mrp": f"{pr['mrp'] / 100:.2f}" if pr.get("mrp") is not None else "",
            "pack_size": (pr.get("productVariant") or {}).get("formattedPacksize", ""),
            "product_id": (pr.get("productVariant") or {}).get("id", ""),
            # Zepto's own slot number: 30 slots a page, with gaps where it drops a card, so
            # `position` above is the order the shopper actually sees
            "zepto_position": it.get("position"),
        })
    return out


def crawl(args, raw):
    z = Zepto(args.session, args.delay)
    for locality, lat, lng in LOCALITIES:
        slug = locality.split(",")[0].split(" (")[0].lower().replace(" ", "_")
        store, svc = z.store_for(lat, lng)
        (raw / slug).mkdir(parents=True, exist_ok=True)
        (raw / slug / "serviceability.json").write_text(json.dumps(svc, indent=1), encoding="utf-8")
        print(f"{locality}: store {store}")
        for kw in KEYWORDS:
            total, page = None, 0
            while page < args.max_pages:
                f = raw / slug / f"{kw.replace(' ', '_')}_p{page}.json"
                if f.exists():  # resume: already fetched today
                    saved = json.loads(f.read_text(encoding="utf-8"))
                    body, total = saved["body"], saved["body"]["totalProductCount"]
                else:
                    for attempt in range(3):
                        body = z.search(store, lat, lng, kw, page)
                        problem = check_page(body, store, page, total)
                        if not problem:
                            break
                        print(f"  {kw} p{page}: {problem}, refetching", file=sys.stderr)
                    else:
                        print(f"  {kw} p{page}: still bad ({problem}), skipping rest of keyword", file=sys.stderr)
                        break
                    total = body["totalProductCount"]
                    # write-then-rename so a kill never leaves half a file that looks done
                    tmp = f.with_suffix(".tmp")
                    tmp.write_text(json.dumps({"locality": locality, "keyword": kw, "page": page, "store_id": store,
                                               "lat": lat, "lng": lng, "crawled_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                                               "body": body}), encoding="utf-8")
                    tmp.replace(f)
                    print(f"  {kw} p{page}: {len(items_of(body))} items (total {total})")
                if body.get("hasReachedEnd") or not items_of(body):
                    break
                page += 1


def build_csv(raw, out, max_pages=None):
    rows, problems, seen, repeats = [], [], set(), 0
    for f in sorted(raw.glob("*/*_p*.json"), key=lambda p: (p.parent.name, p.stem.rsplit("_p", 1)[0], int(p.stem.rsplit("_p", 1)[1]))):
        s = json.loads(f.read_text(encoding="utf-8"))
        if max_pages is not None and s["page"] >= max_pages:
            continue  # same depth for every search
        offset = sum(1 for r in rows if r["locality"] == s["locality"] and r["keyword"] == s["keyword"])
        for r in rows_of(s["body"], s["locality"], s["keyword"], s["page"], s["crawled_at"], 0):
            # Each page repeats the last few cards of the previous one (new slot numbers, same product).
            # The app shows them once, so keep the first sighting and number positions after that.
            k = (r["locality"], r["keyword"], r["product_id"])
            if k in seen:
                repeats += 1
                continue
            seen.add(k)
            offset += 1
            r["position"] = offset
            rows.append(r)
    print(f"dropped {repeats} cards repeated across page boundaries")
    for loc in {r["locality"] for r in rows}:  # every card in a locality must come from the store we asked for
        stores = {r["store_id"] for r in rows if r["locality"] == loc}
        if len(stores) != 1:
            problems.append(f"{loc}: results from {len(stores)} stores {stores}")
    for r in rows:
        if not r["price"] or not r["product"]:
            problems.append(f"missing price/name: {r['product']} in {r['locality']} / {r['keyword']}")
        if r["mrp"] and r["price"] and float(r["price"]) > float(r["mrp"]):
            problems.append(f"price above MRP: {r['product']} in {r['locality']}")
    with open(out, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, COLUMNS)
        w.writeheader()
        w.writerows(rows)
    searches = {(r["locality"], r["keyword"]) for r in rows}
    print(f"{out}: {len(rows)} rows, {len(searches)}/{len(LOCALITIES) * len(KEYWORDS)} searches")
    for p in problems:
        print("CHECK:", p)
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--session", default=HERE / "session.json")
    ap.add_argument("--day", default=dt.date.today().isoformat(), help="raw responses go under zepto/raw/<day>/")
    ap.add_argument("--delay", type=float, default=3.0, help="seconds between requests (1.5 s drew 429s)")
    ap.add_argument("--max-pages", type=int, default=3, help="each page is 30 rank slots (7 = all 200); 3 fits one ~5 min session")
    ap.add_argument("--csv-only", action="store_true")
    ap.add_argument("--out", default=HERE / "zepto_search.csv")
    args = ap.parse_args()
    raw = HERE / "raw" / args.day
    if not args.csv_only:
        if not Path(args.session).exists():
            sys.exit(f"No session at {args.session}. On zepto.com in your browser, DevTools console, run\n"
                     "  copy(JSON.stringify({cookie: document.cookie, ua: navigator.userAgent}))\n"
                     "then paste into that file.")
        try:
            crawl(args, raw)
        except Challenged as e:
            sys.exit(f"Zepto's bot check challenged us ({e}). Refresh zepto/session.json from your browser and rerun; "
                     "pages already saved are kept.")
    build_csv(raw, args.out, args.max_pages)


if __name__ == "__main__":
    main()
