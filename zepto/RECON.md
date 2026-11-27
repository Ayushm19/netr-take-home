# Zepto recon notes (27 Nov 2026)

How these were found: opened zepto.com in a real browser, set the delivery location to
"5th Block Koramangala", searched, and logged the XHRs the site itself makes (an XHR hook in
the page plus the page's resource timing). Nothing below is from blog posts unless it says so.

## Endpoints the web app calls

| What | Call |
|---|---|
| Search (current) | `GET https://bff-gateway.zepto.com/search-federator-service/api/v1/search?query=<q>&mode=AUTOSUGGEST&pageNumber=<0..>` |
| Typed-ahead suggestions | same URL with `mode=TYPED` (suggestions only, no product grid) |
| Search filters | `GET .../user-search-service/api/v3/search/filters` |
| Page layout | `GET .../lms/api/v2/get_page` |
| Location -> store (per blog posts, not yet re-checked) | `GET .../serviceability-service/api/v1/serviceability?lat=&long=` |

Blog posts and open-source scrapers (e.g. ShopLense, Oct 2026) still use
`POST /user-search-service/api/v3/search` with app version 15.18.2. The web app is now on
18.2.11 and uses the federator GET above, so those write-ups are out of date.

## Headers the search call sends

- Identity: `deviceId`/`device_id`, `sessionId`/`session_id` (also cookies), a fresh `requestId`/`request_id` per call.
- Store: `storeId`, `store_id`, `store_ids` (primary + a second store), `store_etas` (JSON of store -> ETA minutes).
  Koramangala 5th Block -> primary store `5ec071fd-78df-41f6-b3ae-7298d9f96a3d`, ETA 13 min.
- Signing: `request-signature` (sha256 hex). `x-timezone` = sha256(request-signature), confirmed.
  The older recipe from blog posts (sha256 of sorted body|deviceId|method|requestId|secret|url joined by "|")
  no longer matches in any of the variants tried (path / path+query / full URL, csrf secret or empty).
- CSRF: `x-csrf-secret` and `x-xsrf-token`, from the `csrfSecret` and `XSRF-TOKEN` cookies.
- App: `appVersion` 18.2.11, `platform: WEB`, `app_sub_platform: WEB`, `tenant: ZEPTO`, `marketplace_type: SUPER_SAVER`,
  `compatible_components` (long feature list), `auth_from_cookie: true`, `X-WITHOUT-BEARER: true`.
- Cookies: `aws-waf-token`, `device_id`, `session_id`, `latitude`, `longitude`, `user_position`, `serviceability`,
  `csrfSecret`, `XSRF-TOKEN`, `marketplace`, plus analytics cookies.

## Bot check

Zepto is behind AWS WAF on CloudFront. A plain HTTP client (Python requests, browser user agent)
gets `202`, an empty body and `x-amzn-waf-action: challenge` on both www.zepto.com and the
bff-gateway API. A real browser runs the JavaScript challenge and receives the `aws-waf-token`
cookie; every API call then carries it. Without that token there is no data.

## Response shape (search)

- Top level: `layout[]` (widgets), `pageProductCount` (30), `totalProductCount` (e.g. 200), `currentPage`, `hasReachedEnd`, `nextPageParams`.
- Products are in widgets `PRODUCT_GRID / SEARCHED_PRODUCTS_<offset>`, 3 per widget, 30 per page.
- Each item: `{position, index, productResponse}`. `position` is 0-based and runs across the page.
- `productResponse`: `product.name`, `product.brand`, `sellingPrice` / `discountedSellingPrice` / `mrp` in **paise**,
  `outOfStock`, **`availableQuantity` (units in stock at that store)**, `storeId`,
  `productVariant.formattedPacksize`, `productVariant.id`.
- Sponsored: no "Ad" label on the page and no ad tag in `meta.tagsV2` for "peanut butter" / "protein bar" at this store
  (the only tag is `DISCOUNT`). `productVariant.meta` has `is_fly_wheel_ad` (always false here) and
  `ads_deboosting_*` / `ads_flywheel_*` position fields. Unverified how a paid slot is marked; logged-out web may not get ads.

Example: "peanut butter" @ Koramangala, page 0, positions 0-11: Sundrop, MyFitness, Sundrop, Disano, MyFitness,
MyFitness, **Pintola (6), Pintola (7)**, Disano, Sundrop, **Pintola (10)**, MyFitness. Available units 2-8 each.
