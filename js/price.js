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

// ---------------------------------------------------------------------------
// Bargain Hunter: records priced well below what they go for on Discogs, for their condition.

/** "Well below": at least this much less than what a copy in the same condition goes for. */
export const BARGAIN_SHARE = 0.3;
/** Grades worth checking when Discogs' price guide is available (it prices every condition). */
export const HUNT_GRADES = new Set(["M", "NM or M-", "VG+", "VG"]);
/** Without the guide, only copies in great shape count: the cheapest copy online could be worn. */
export const CHEAPEST_GRADES = new Set(["M", "NM or M-", "VG+"]);
/** "Cheapest on Discogs" only means something when there are other copies to beat. */
export const CHEAPEST_MIN_FOR_SALE = 5;
/** Records fewer people want than this rarely sell for much, and Discogs has little to go on. */
export const MIN_WANTS = 10;
/** ...unless more people want it than have it: a rare record, so it gets a look from this many. */
export const RARE_WANTS = 3;
/** A must-buy is at least this much under the going rate for its condition. */
export const MUST_BUY_SHARE = 0.6;
/**
 * Without the guide, a must-buy is a Mint or Near Mint copy that's the cheapest on Discogs, of a record
 * at least this many people want, and that at least MUST_BUY_DEMAND as many want as have...
 */
export const MUST_BUY_WANTS = 50;
export const MUST_BUY_DEMAND = 2 / 3;
/**
 * ...or only MUST_BUY_MANY_DEMAND as many, when it's the cheapest of MUST_BUY_FOR_SALE or more: beating
 * that many sellers says a lot by itself. (Records with lots for sale are ones lots of people have, so
 * they rarely reach two thirds. Jazz especially: collectors keep their jazz records.)
 * A VG+ copy needs more people to want it than have it: being the cheapest says less when it isn't
 * the best copy.
 */
export const MUST_BUY_FOR_SALE = 20;
export const MUST_BUY_MANY_DEMAND = 1 / 2;

/**
 * Webshops don't grade their second-hand records. They can still be "cheapest on Discogs" bargains,
 * marked "condition not listed", but never must-buys (the cheapest copy says less when it could be
 * worn), and they rank after graded copies: their score counts this much.
 */
export const UNGRADED_WEIGHT = 0.5;

/** A webshop's second-hand copy, whose condition isn't listed. */
export function ungraded(l) {
  return !!l?.offDiscogs && !gradeOf(l.condition);
}

/**
 * Which records to check first, from what the shop's stock already says (no extra requests):
 * records lots of people want, that few people have, at a low price. 0 means don't check it.
 * l: a listing with want/have (Discogs wantlist and collection counts). grades: HUNT_GRADES or CHEAPEST_GRADES.
 */
export function huntScore(l, grades = HUNT_GRADES) {
  const p = l?.price?.value;
  // Webshop records don't come with wantlist counts (want is null): every one in great shape is worth a look.
  const unknown = l?.want == null && l?.offDiscogs;
  const wanted = unknown || l?.want >= MIN_WANTS || (l?.want >= RARE_WANTS && l.want > (l.have || 0));
  const graded = grades.has(gradeOf(l?.condition));
  if (!l?.releaseId || !(p > 0) || !wanted || !(graded || ungraded(l))) return 0;
  const demand = unknown ? 1 : (l.want * l.want) / Math.max(l.want, l.have || 0); // wants, less for records everyone has
  const cost = p / (POSTAGE[l.price.currency] ?? 10); // in "postages", so currencies compare
  return ((graded ? 1 : UNGRADED_WEIGHT) * demand) / Math.max(cost, 0.1);
}

/**
 * Is this copy a bargain? market: {guide: {byGrade: {"Mint (M)": {value, currency}, ...}}, stats}.
 * guide is Discogs' price guide (what a copy in each condition goes for, from past sales, in your
 * Discogs currency); stats is the cheapest copy for sale now, in any condition (includes this one).
 * Returns null, or
 *   {kind: "below", saving, worth, grade, must}: at least BARGAIN_SHARE under the guide for its
 *     condition (worth is the guide in the shop's currency). Postage doesn't come into it: you buy
 *     in the shop;
 *   {kind: "cheapest", forSale, grade, must, next, saving}: no guide, but cheaper than every other
 *     copy for sale, of at least CHEAPEST_MIN_FOR_SALE (forSale counts this one), and in great
 *     condition, or a webshop's ungraded second-hand copy (grade ""; see ungraded()). next and
 *     saving: the next cheapest copy and how much less this one is, when that's known (see discount()).
 * must: too good to leave. At least MUST_BUY_SHARE under the going rate; or (no guide) a Mint or
 *   Near Mint copy that's the cheapest on Discogs, of a record at least MUST_BUY_WANTS people want,
 *   and at least two thirds as many want as have (so copies sell), or half as many when it's the
 *   cheapest of 20 or more; or a VG+ one of a record more people want than have.
 */
export function bargainVerdict(l, market) {
  const p = l?.price;
  if (p?.value == null || !market) return null;
  const grade = gradeOf(l.condition);
  const byGrade = market.guide?.byGrade || {};
  const ref = byGrade[Object.keys(byGrade).find((k) => gradeOf(k) === grade)];
  if (ref?.value > 0) {
    // The guide is in your Discogs currency; listings say what they cost in it too.
    const mine = p.currency === ref.currency ? p : l.mine?.currency === ref.currency ? l.mine : null;
    if (mine?.value > 0) {
      const worth = { value: Math.round(((ref.value * p.value) / mine.value) * 100) / 100, currency: p.currency };
      const saving = 1 - mine.value / ref.value;
      if (saving < BARGAIN_SHARE) return null;
      return { kind: "below", saving, worth, grade, must: saving >= MUST_BUY_SHARE };
    }
  }
  const s = market.stats;
  const low = s?.lowest;
  if (!low || low.currency !== p.currency) return null;
  const cheapest = p.value - low.value <= Math.max(0.5, low.value * 0.02); // currency rounding
  // Copies for sale, this one included: Discogs counts a Discogs shop's own copy, not a webshop's.
  const copies = (s.forSale || 0) + (l.offDiscogs ? 1 : 0);
  if (!cheapest || !(CHEAPEST_GRADES.has(grade) || ungraded(l)) || !(copies >= CHEAPEST_MIN_FOR_SALE)) return null;
  const have = l.have || 0;
  const demand = grade === "VG+" ? l.want > have
    : l.want >= (copies >= MUST_BUY_FOR_SALE ? MUST_BUY_MANY_DEMAND : MUST_BUY_DEMAND) * have;
  const must = grade !== "" && l.want >= MUST_BUY_WANTS && demand;
  const { next, saving } = discount(l, s);
  return { kind: "cheapest", forSale: copies, grade, must, next, saving };
}

/**
 * How much less this copy costs than the next cheapest copy for sale on Discogs: {next, saving}
 * (saving: a share, 0.25 = 25% less), or {next: null, saving: null} when that isn't known.
 * It's known for webshop copies: they aren't on Discogs, so its cheapest copy is someone else's.
 * For a Discogs shop's copy it isn't: when it's the cheapest, Discogs' "lowest price" is this copy,
 * and Discogs doesn't tell apps what the next one costs.
 */
export function discount(l, stats) {
  const low = stats?.lowest;
  const p = l?.price;
  if (!l?.offDiscogs || !(low?.value > 0) || p?.value == null || low.currency !== p.currency) return { next: null, saving: null };
  return { next: low, saving: Math.max(0, 1 - p.value / low.value) };
}

/**
 * How far under Discogs' price guide for its condition a copy is, for sorting bargains by "Biggest
 * discount": {guide, saving}, guide being what the guide says a copy in this condition goes for, in
 * the copy's currency, and saving a share (0.6 = 60% under; below 0 when it costs more). Or
 * {guide: null, saving: null} when it isn't known: no guide for its condition, no grade (webshops'
 * second-hand records), or no way to price it in the guide's currency.
 * guide: {byGrade: {"Mint (M)": {value, currency}, ...}}, in your Discogs currency. Discogs listings
 * say what they cost in it (l.mine); for others, rate: how many of the guide's currency one of the
 * copy's is worth.
 * The guide runs high (the cheapest copy for sale is typically under a third of it), so it orders
 * bargains but doesn't decide them.
 */
export function guideDiscount(l, guide, rate = null) {
  const none = { guide: null, saving: null };
  const p = l?.price;
  const grade = gradeOf(l?.condition);
  const byGrade = guide?.byGrade || {};
  const ref = byGrade[Object.keys(byGrade).find((k) => gradeOf(k) === grade)];
  if (!grade || !(ref?.value > 0) || !(p?.value > 0)) return none;
  const mine = p.currency === ref.currency ? p.value
    : l.mine?.currency === ref.currency ? l.mine.value
      : rate > 0 ? p.value * rate : null;
  if (!(mine > 0)) return none;
  const value = Math.round(((ref.value * p.value) / mine) * 100) / 100;
  return { guide: { value, currency: p.currency }, saving: 1 - mine / ref.value };
}
