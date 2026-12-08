// "Is this a good price?": a shop's price against the cheapest copy for sale on Discogs.

/**
 * Roughly what it costs to post one LP, in each currency Discogs sellers can use. Buying the
 * cheapest copy online means paying about this on top, so a shop can charge that much more and
 * still be a fair deal.
 */
export const POSTAGE = {
  EUR: 10, GBP: 8, USD: 12, CAD: 15, AUD: 18, NZD: 20, JPY: 1500, CHF: 10, MXN: 200, BRL: 50, SEK: 110, ZAR: 180,
};

/**
 * Discogs only tells apps the price of the cheapest copy, in any condition, and that's usually a
 * well-played one. A copy in better shape is worth more, so it can cost this much more (as a share
 * of the cheapest price) and still be fair. Keyed by the grade in brackets in Discogs' condition.
 */
export const CONDITION_PREMIUM = { M: 0.6, "NM or M-": 0.4, "VG+": 0.15 };
export const GRADE_NAMES = { M: "Mint", "NM or M-": "Near Mint", "VG+": "VG+" };

/** "Near Mint (NM or M-)" -> "NM or M-" */
export function gradeOf(condition) {
  const m = /\(([^)]+)\)/.exec(condition || "");
  return m ? m[1] : "";
}

/**
 * price: the shop's {value, currency}. stats: {lowest: {value, currency} | null, forSale}.
 * condition: the shop copy's record condition, e.g. "Mint (M)".
 * Returns {level, lowest, forSale, grade} with level "good" (no cheaper copy on Discogs), "fair"
 * (cheaper online, but not by more than the postage plus what this copy's better condition is worth)
 * or "high". grade is set when the condition made the difference. Null when there's nothing to compare.
 */
export function priceVerdict(price, stats, condition = "") {
  const p = price?.value;
  const low = stats?.lowest?.value;
  if (p == null || low == null || stats.lowest.currency !== price.currency) return null;
  const diff = p - low;
  const out = { lowest: stats.lowest, forSale: stats.forSale || 0, grade: "" };
  // Prices are converted between currencies, so the shop's own copy may come back a little off.
  if (diff <= Math.max(0.5, low * 0.02)) return { level: "good", ...out };
  const postage = POSTAGE[price.currency] ?? low * 0.15;
  const grade = gradeOf(condition);
  const premium = low * (CONDITION_PREMIUM[grade] || 0);
  const level = diff <= postage + premium ? "fair" : "high";
  return { level, ...out, grade: premium && diff > postage ? grade : "" };
}
