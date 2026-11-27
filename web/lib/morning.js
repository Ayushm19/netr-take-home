// Everything the morning page shows, computed from the views checks.py builds.
// Shares are search-volume weighted per day (see checks.py); a window is the mean of its daily values.
import { all, BRAND } from "./db.js";

export const RECENT_DAYS = 3; // "now": the last 3 days, so one noisy day can't drive the story
export const BASE_DAYS = 7; //   compared with the 7 days before
const STOCK_STREAK = 3; //       days out of stock in a row before we alert (single days are noise)

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function morning(city = null) {
  const cities = all("SELECT DISTINCT city FROM stores ORDER BY city").map((r) => r.city);
  if (!cities.includes(city)) city = null; // unknown city -> everything
  const days = all("SELECT DISTINCT day FROM serp_status ORDER BY day").map((r) => r.day);
  const latest = days.at(-1);
  const recent = days.slice(-RECENT_DAYS);
  const base = days.slice(-(RECENT_DAYS + BASE_DAYS), -RECENT_DAYS);
  const inWin = (d, w) => d >= w[0] && d <= w.at(-1);

  // --- headline trend (gaps stay gaps: a day with nothing measured is null, never 0)
  const daily = Object.groupBy(city ? all("SELECT * FROM v_daily_city WHERE city = ? ORDER BY day", city) : all("SELECT * FROM v_daily ORDER BY day"), (r) => r.brand);
  const ours = Object.fromEntries((daily[BRAND] || []).map((r) => [r.day, r]));
  const trend = days.map((d) => ({ day: d, organic: ours[d]?.organic_share ?? null, sponsored: ours[d]?.sponsored_share ?? null }));
  const winMean = (rows, key, w) => mean(rows.filter((r) => inWin(r.day, w) && r[key] != null).map((r) => r[key]));

  const brands = Object.entries(daily)
    .map(([brand, rows]) => ({
      brand,
      organicNow: winMean(rows, "organic_share", recent),
      organicBase: winMean(rows, "organic_share", base),
      sponsoredNow: winMean(rows, "sponsored_share", recent),
      sponsoredBase: winMean(rows, "sponsored_share", base),
    }))
    .sort((a, b) => b.organicNow - a.organicNow);
  const me = brands.find((b) => b.brand === BRAND);

  // --- where we lost ground: keyword x city, ranked by how much of the headline change it explains
  const cells = all("SELECT * FROM v_daily_kw_city WHERE ? IS NULL OR city = ?", city, city);
  const storesPerCity = Object.fromEntries(
    all("SELECT city, count(DISTINCT store_id) n FROM brand_serp GROUP BY city").map((r) => [r.city, r.n]));
  const byCell = Object.groupBy(cells, (r) => `${r.keyword}|${r.city}`);
  const weight = (kw, city) => (byCell[`${kw}|${city}`][0].monthly_searches || 0) * (storesPerCity[city] || 0);
  const totalWeight = Object.keys(byCell).reduce((s, k) => s + weight(...k.split("|")), 0);
  const drivers = Object.entries(byCell).map(([k, rows]) => {
    const [keyword, city] = k.split("|");
    const perBrand = Object.entries(Object.groupBy(rows, (r) => r.brand)).map(([brand, rs]) => ({
      brand,
      now: winMean(rs, "organic_share", recent),
      base: winMean(rs, "organic_share", base),
      sponsoredNow: winMean(rs, "sponsored_share", recent),
      sponsoredBase: winMean(rs, "sponsored_share", base),
      slotGain: winMean(rs, "slot_share", recent) - winMean(rs, "slot_share", base),
    }));
    const us = perBrand.find((b) => b.brand === BRAND) || {};
    const rival = perBrand
      .filter((b) => b.brand !== BRAND && !Number.isNaN(b.slotGain))
      .sort((a, b) => b.slotGain - a.slotGain)[0]; // who took the most first-screen slots, ads included
    const delta = us.now != null && us.base != null ? us.now - us.base : null;
    return { keyword, city, searches: rows[0].monthly_searches, now: us.now, base: us.base, delta,
             impact: delta == null ? 0 : (delta * weight(keyword, city)) / totalWeight, rival };
  });
  const losses = drivers.filter((d) => d.impact < -0.0005).sort((a, b) => a.impact - b.impact).slice(0, 6);

  // stores behind each loss, and our stock there
  const storeRows = all(
    `SELECT keyword, city, store_id, store_name, day, 1.0 * organic_slots / organic_total AS share, oos_slots
     FROM brand_serp WHERE brand = ? AND organic_total > 0 AND (? IS NULL OR city = ?)`, BRAND, city, city);
  for (const d of losses) {
    const rows = storeRows.filter((r) => r.keyword === d.keyword && r.city === d.city);
    d.stores = Object.values(Object.groupBy(rows, (r) => r.store_id))
      .map((rs) => ({
        name: rs[0].store_name,
        delta: mean(rs.filter((r) => inWin(r.day, recent)).map((r) => r.share)) - mean(rs.filter((r) => inWin(r.day, base)).map((r) => r.share)),
        oosRecent: rs.filter((r) => inWin(r.day, recent)).reduce((s, r) => s + r.oos_slots, 0),
      }))
      .sort((a, b) => a.delta - b.delta)
      .slice(0, 3);
  }

  // --- stock: products of ours out of stock on every sighting, several measured days in a row, still today
  const stock = all(
    `SELECT store_name store, city, title product, product_id productId, oos_since since, days_out days, keywords
     FROM v_oos_now WHERE brand = ? AND days_out >= ? AND (? IS NULL OR city = ?) ORDER BY days_out DESC`, BRAND, STOCK_STREAK, city, city);
  const oosYesterday = all("SELECT count(*) n FROM v_oos_now WHERE brand = ? AND days_out < ? AND (? IS NULL OR city = ?)", BRAND, STOCK_STREAK, city, city)[0].n;

  // --- trust
  const coverage = all("SELECT * FROM v_coverage ORDER BY day");
  const checks = all("SELECT check_name, severity, message FROM check_log ORDER BY CASE severity WHEN 'error' THEN 0 WHEN 'warn' THEN 1 ELSE 2 END");

  // daily series per brand, for charts (null = not measured that day)
  const series = Object.fromEntries(Object.entries(daily).map(([b, rows]) => {
    const at = Object.fromEntries(rows.map((r) => [r.day, r]));
    return [b, { organic: days.map((d) => at[d]?.organic_share ?? null), sponsored: days.map((d) => at[d]?.sponsored_share ?? null) }];
  }));
  return { city, cities, series, brand: BRAND, days, latest, recent, base, trend, me, brands, losses, stock, oosYesterday, coverage, checks,
           headline: headline({ me, losses, stock, recent, base }) };
}

const pct = (x) => (x == null ? "not measured" : `${(x * 100).toFixed(1)}%`);
const pts = (x) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)} pts`;
const abs = (x) => `${Math.abs(x * 100).toFixed(1)} pts`;

function headline({ me, losses, stock, recent, base }) {
  if (!me || me.organicNow == null) return ["We couldn't measure visibility for the last few days. See data quality below."];
  const change = me.organicNow - me.organicBase;
  const dir = Math.abs(change) < 0.005 ? "flat" : change < 0 ? "down" : "up";
  const out = [`Organic first-screen share is ${pct(me.organicNow)} (last ${recent.length} days), ${dir} ${dir === "flat" ? "" : abs(change) + " "}vs the ${base.length} days before.`];
  const top = losses[0];
  if (top && change < 0) {
    const r = top.rival;
    const moves = [];
    if (r && r.sponsoredNow - (r.sponsoredBase ?? 0) > 0.1) moves.push(`took ${pct(r.sponsoredNow)} of the ad slots (was ${pct(r.sponsoredBase ?? 0)})`);
    if (r && r.now - r.base > 0.02) moves.push(`gained ${abs(r.now - r.base)} organic`);
    const why = moves.length ? ` ${r.brand} ${moves.join(" and ")} there.` : "";
    out.push(`Biggest loss: “${top.keyword}” in ${top.city}, down ${abs(top.delta)} organic.${why}`);
  }
  if (stock.length) {
    const p = stock[0];
    const where = stock.filter((s) => s.productId === p.productId).map((s) => s.store);
    out.push(`${p.product} has been out of stock at ${where.join(" and ")} for ${p.days} days.`);
  }
  return out;
}
