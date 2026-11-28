# Part 1: Zepto search results (brand: Pintola)

- **The data:** [`zepto_search.csv`](zepto_search.csv), 2,152 rows covering 3 Bengaluru addresses × 10 keywords, ranks 1 to about 70 each, crawled on 28 Nov 2026.
- **The code:** [`crawl_zepto.py`](crawl_zepto.py). Run it with `python zepto/crawl_zepto.py --browser`, or from the Zepto tab on `/report`.
- **Raw responses:** [`samples/`](samples/).
- **More detail:** the long version is [NOTES.md](NOTES.md); how the endpoints were found is [RECON.md](RECON.md).

## How I got the data

I watched the calls zepto.com makes and call the same two endpoints directly from Python, without driving a page:

- **`serviceability?lat=&long=`:** each address becomes its dark store.
- **`search?query=&pageNumber=`:** that store's ranked results, 30 rank slots a page, 3 pages per search. This gives price, MRP, stock, and `availableQuantity` (the units in stock at that store).

Zepto sits behind AWS WAF, and a request from code is challenged until a real browser has passed its JavaScript check. So the only thing a browser does here is obtain that session cookie: either Chrome opened by `--browser`, or your own browser, pasted once. All results come from the API.

## How I checked it's right

- **Every page:** the result total stays the same across a search's pages, and every card comes from the store we asked for. A bad page is fetched again, never saved.
- **Pagination:** I found two quirks and handled them. Page sizes vary, and each page repeats the last few cards of the one before. The 114 repeats were dropped, so `position` is the order a shopper scrolls through, and a duplicate check finds none.
- **Whole CSV:** one store per address, no price above MRP, and units 0 exactly when out of stock (92 of 92).
- **Against the live site:** zepto.com's first 8 results for "protein bar" at Koramangala match the CSV in order and price. A separate crawl 2½ hours earlier had 25 of 30 first screens identical.

## What I ran into

- **Bot check:** handled with sessions, as above. A session lasts about 5 minutes and is renewed when challenged. Chrome opens off-screen, so nothing pops up. There are no stealth tricks or CAPTCHA solving, and headless Chrome is refused.
- **Rate limits:** one request every ~3s, honouring `Retry-After`.
- **Request signatures:** blog posts say they're needed; testing showed they aren't.
- **Location:** Koramangala's store changed during the day, so the store is resolved on every run.
- **robots.txt:** it disallows `/search` and `/api/`. I'd settle that with Zepto before running this daily.

## What I couldn't get

- **Sponsored:** logged-out web shows no ad marker, so the column is "no" everywhere. That's what we saw, not proof there are no ads.
- **Depth:** ranks beyond about 70 (`--max-pages 7` gets all 200).
- **Secondary stores:** only each address's primary store.

**Pintola:** peanut butter at positions 7 and 8 at every address (two first-screen cards). Its best position for muesli is 14–24. It doesn't appear in the top ~70 for any other keyword.
