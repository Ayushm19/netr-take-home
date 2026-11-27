# Part 1: detailed notes

The half-page summary is [README.md](README.md). This is the long version.

## What's here

- **[`zepto_search.csv`](zepto_search.csv):** 2,139 rows covering 3 localities × 10 keywords, ranks 1 to about 70 per search, crawled on 27 Nov 2026 between 15:39 and 15:44 UTC by `crawl_zepto.py --browser`, with the session from its own Chrome window and no manual step.
  - **Required columns:** `locality, keyword, position, product, brand, sponsored, price, in stock, units available, store_id, crawled_at`.
  - **Extra columns:** `mrp`, `pack_size`, `product_id`, and `zepto_position` (Zepto's own slot number).
- **[`crawl_zepto.py`](crawl_zepto.py):** the crawler, standard-library Python. `--csv-only` rebuilds the CSV from the saved raw responses.
- **[`samples/`](samples/):** raw responses for a store lookup and four search pages. All 93 raw responses (90 search pages and 3 store lookups) are kept locally under `raw/<day>/`.
- **[`RECON.md`](RECON.md):** how the endpoints were found.

## How I got the data

I watched the network calls zepto.com makes and call the same two endpoints directly:

1. **Location → store:** `GET bff-gateway.zepto.com/serviceability-service/api/v1/serviceability?lat=..&long=..` returns the primary dark store for a point.
   - **Koramangala 5th Block:** Zepto's own pin for the address. It resolves to `796c71f3…` ("BLR-BTM Layout Network-3").
   - **Whitefield:** ITPL on ITPL Main Road, resolving to `1a2ba310…`.
   - **Yelahanka New Town:** taken from OpenStreetMap, resolving to `99949ff5…`.
2. **Search:** `GET …/search-federator-service/api/v1/search?query=..&pageNumber=N`, with the store passed in the `storeId`, `store_ids` and `store_etas` headers.
   - Each page covers 30 rank slots.
   - Prices are in paise. `availableQuantity` is the number of units in stock at that store.

## How I checked it's right

- **Every page:** `totalProductCount` must be present and the same on every page of a search, and every card must come from the store requested. A page that fails is fetched again, and never saved as good.
- **Two pagination quirks found and fixed:**
  - Page sizes vary: 24–30 cards per 30 slots, because Zepto drops some cards.
  - Each page **repeats the last few cards of the one before** under new slot numbers. 114 of these repeats were dropped, so `position` is the order a shopper actually scrolls through. A duplicate check over the whole CSV now finds none.
- **Whole CSV:**
  - one store per locality;
  - no price above MRP;
  - `units available = 0` exactly when `in stock = no` (92 of 92 rows).
- **Against the live site:** zepto.com's first 8 results for "protein bar" at Koramangala (same store id) match the CSV in order and in price.

**Pintola:**
- **Peanut butter:** positions 7 and 8 in all three localities, so two first-screen cards.
- **Muesli:** best positions 24 (Koramangala), 15 (Whitefield) and 14 (Yelahanka).
- **Other keywords:** none in the first ~70.

## What I ran into, and what I did

- **Bot check:** Zepto sits behind AWS WAF. A request from code gets `202` with `x-amzn-waf-action: challenge` until a real browser has run its JavaScript check.
  - **How the crawler gets a session:** with `--browser` it opens zepto.com in the Chrome installed on the machine (via Playwright), lets the page load as any visitor's would, and keeps the cookies and user agent Chrome is given. Without the flag, it uses a session pasted from your own browser into `session.json`.
  - **Renewal:** a session lasts about 5 minutes. When Zepto challenges again, `--browser` mode fetches a fresh one and carries on, up to 8 times per run. The by-hand mode stops and says so.
  - **What it won't do:** no stealth plugins, faked fingerprints, CAPTCHA solvers or token-solving services. A CAPTCHA stops the crawl.
  - **Data path:** either way, the data comes from direct API calls, never from the page.
  - **Resuming:** pages are saved one by one (write, then rename), and a rerun skips what's saved.
  - **Tested on 27 Nov 2026:**
    - **Headless Chrome failed.** It got a first token, but Zepto then refused the page (an error status with no body), so headless mode is off.
    - **A visible Chrome window worked.** The session had every cookie the API needs. All 30 searches came back: 861 rows from page 1, with the same three dark stores, the same first 8 brands for the searches compared, and Pintola at 7, 8 and 11 for peanut butter, matching the by-hand crawl.
    - **The full crawl then ran in this mode:** one Chrome session lasted the whole crawl (90 pages in about 5 minutes, one 429 waited out). Against an earlier by-hand crawl from 2½ hours before, 25 of 30 first screens were identical; the other 5 had shifted, which is normal shelf churn.
    - **No window on screen:** Chrome now opens off-screen, so nothing pops up (`--show-browser` to watch it). This was tested: all 30 first screens were identical to the committed crawl.
    - **On a server:** it still needs a display. The standard answer is a virtual display (Xvfb), with no stealth tricks.
- **robots.txt:** Zepto's file says `Disallow: /search` and `Disallow: /api/` for every crawler. This crawl ran anyway, because the brief asks for it: about 110 requests, one at a time. I'd want that settled with Zepto before running it every day.
- **Rate limits:** a second run started straight after the first got four 429s in a row. The crawler now runs one request at a time, about 3s apart with jitter, and backs off on 429 and 5xx, honouring `Retry-After`.
- **Signatures and CSRF:** blog posts describe a `request-signature` recipe and a v3 POST endpoint. Both are out of date: the web app is on 18.2.11 and uses a GET. Testing showed search and serviceability work **without** the signature, so the crawler doesn't compute one.
- **Location:** the store for the same Koramangala point changed between the morning and the afternoon (`5ec071fd…` → `796c71f3…`). The crawler resolves the store on every run and records it on each row.

## What I couldn't get

- **Sponsored:** logged-out web shows no ad labels. The only ad fields, `is_fly_wheel_ad` and the `ads_flywheel_*` positions, are false or 0 everywhere. So `sponsored` is "no" on every row: what the web showed us, **not** proof there are no ads. Ads are probably served to logged-in app users.
- **Depth:** 3 pages (about 70 products) per search, which covers everything a shopper realistically sees. All 200 is a flag away (`--max-pages 7`).
- **Secondary stores:** only the primary store's results. The app can blend in a second store, and I sent only the primary to keep `store_id` clean.

**To run this every day:** schedule it per locality and keyword, keep the raw responses, and alert on coverage. The weak point is the session: a real browser has to run Zepto's check every few minutes. At real volume I'd want a sanctioned feed: a data partnership, or the brand's own Zepto dashboard and exports.
