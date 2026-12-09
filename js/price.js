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

/** Discogs' grades, best first. */
export const GRADE_ORDER = ["M", "NM or M-", "VG+", "VG", "G+", "G", "F", "P"];
/** A copy with no sleeve at all (see copyGrade()). */
export const NO_COVER = "No Cover";

/**
 * A copy's grade for bargains: its record's, or its sleeve's when that's worse. Buyers on Discogs look
 * at both, and a worn sleeve takes as much off what a copy sells for as a worn record. A generic sleeve,
 * or one the shop didn't grade, leaves the record's grade (singles mostly came in plain sleeves).
 * NO_COVER when the sleeve is missing, which is never good enough for a bargain. "" when the record
 * isn't graded (webshops' second-hand records).
 * l: a listing with condition (the record's) and sleeve, e.g. "Near Mint (NM or M-)", "Generic", "No Cover".
 */
export function copyGrade(l) {
  const media = gradeOf(l?.condition);
  if (!media) return "";
  const sleeve = String(l?.sleeve || "").trim();
  if (/^no cover$/i.test(sleeve)) return NO_COVER;
  const rank = (g) => GRADE_ORDER.indexOf(g);
  const s = gradeOf(sleeve);
  return rank(media) >= 0 && rank(s) > rank(media) ? s : media;
}

/**
 * price: the shop's {value, currency}. stats: {lowest: {value, currency} | null, forSale}.
 * condition and sleeve: the shop copy's record and sleeve conditions, e.g. "Mint (M)", "Generic". The
 * copy's condition is the worse of the two (see copyGrade()): a worn sleeve takes away what a great
 * record adds.
 * Returns {level, lowest, forSale, grade} with level "good" (no cheaper copy on Discogs), "fair"
 * (cheaper online, but not by more than the postage plus what this copy's better condition is worth)
 * or "high". grade is set when the condition made the difference. Null when there's nothing to compare.
 */
export function priceVerdict(price, stats, condition = "", sleeve = "") {
  const p = price?.value;
  const low = stats?.lowest?.value;
  if (p == null || low == null || stats.lowest.currency !== price.currency) return null;
  const diff = p - low;
  const out = { lowest: stats.lowest, forSale: stats.forSale || 0, grade: "" };
  // Prices are converted between currencies, so the shop's own copy may come back a little off.
  if (diff <= Math.max(0.5, low * 0.02)) return { level: "good", ...out };
  const postage = POSTAGE[price.currency] ?? low * 0.15;
  const grade = copyGrade({ condition, sleeve });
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
  const graded = grades.has(copyGrade(l)); // the record and its sleeve
  if (!l?.releaseId || !(p > 0) || !wanted || !(graded || ungraded(l))) return 0;
  const demand = unknown ? 1 : (l.want * l.want) / Math.max(l.want, l.have || 0); // wants, less for records everyone has
  const cost = p / (POSTAGE[l.price.currency] ?? 10); // in "postages", so currencies compare
  return ((graded ? 1 : UNGRADED_WEIGHT) * demand) / Math.max(cost, 0.1);
}

// ---------------------------------------------------------------------------
// Flips: what you'd make buying a bargain and selling it on Discogs.

/** Selling on Discogs costs about this share of the price: its 9% selling fee, and about 3% to take the payment. */
export const SELL_FEES = 0.12;
/** The profit worth a trip, in pounds, unless you pick another. */
export const FLIP_TARGET = 50;
export const FLIP_TARGETS = [20, 50, 100, 200];
/**
 * About how many of each currency a pound buys, to put the target in a shop's currency (December 2026:
 * AUD and SEK from Discogs' own conversion, the others rounded). Near enough for a target.
 */
export const PER_GBP = {
  GBP: 1, EUR: 1.15, USD: 1.33, CAD: 1.85, AUD: 1.97, NZD: 2.25, JPY: 205, CHF: 1.07, MXN: 24, BRL: 7.2, SEK: 13.4, ZAR: 23.5,
};
/**
 * When a Discogs shop's copy is the cheapest, Discogs doesn't say what the next copy costs. Making the
 * target needs the next one to cost at least `need`: more than this many times the copy's price is a
 * long shot, so a hunt for money doesn't check those (and they aren't shown as possible flips).
 */
export const LONG_SHOT = 3;

/** The least a Discogs shop's copy can cost, in pounds, and still be worth checking for the target (see couldFlip()). */
export const flipFloor = (targetGBP = FLIP_TARGET) => targetGBP / (LONG_SHOT * (1 - SELL_FEES) - 1);

/** A price in pounds, roughly; null for a currency PER_GBP doesn't know. */
export function inGBP(p) {
  const rate = PER_GBP[p?.currency];
  return rate && p.value != null ? p.value / rate : null;
}

/**
 * The money in a copy if you resold it on Discogs, in the copy's currency, after Discogs' fees:
 * {profit, need, target, flip}. next: the next cheapest copy on Discogs, when that's known (for a
 * webshop's copy, Discogs' cheapest is someone else's). targetGBP: the profit you're after, in pounds.
 *   profit: what you'd make selling at the next copy's price (you'd sell at once), or null if unknown;
 *   need: what the next copy has to cost for you to make the target;
 *   flip: the profit is known, and it's the target or more.
 * Null for a currency PER_GBP doesn't know.
 */
export function flipOf(l, next, targetGBP = FLIP_TARGET) {
  const p = l?.price;
  const rate = PER_GBP[p?.currency];
  if (!(p?.value > 0) || !rate) return null;
  const target = targetGBP * rate;
  const keep = 1 - SELL_FEES;
  const profit = next?.value > 0 && next.currency === p.currency ? next.value * keep - p.value : null;
  return { profit, need: (p.value + target) / keep, target, flip: profit != null && profit >= target };
}

/**
 * Worth checking when you're after money? A webshop's copy always is: the check says exactly how much
 * cheaper it is than Discogs. A Discogs shop's copy, only when the next copy needn't cost over
 * LONG_SHOT times as much for you to make the target (so dearer records: for £50, about £31 or more).
 */
export function couldFlip(l, targetGBP = FLIP_TARGET) {
  if (l?.offDiscogs) return true;
  const m = flipOf(l, null, targetGBP);
  return !!m && m.need <= LONG_SHOT * l.price.value;
}

/**
 * The order for "Most money": known flips first, most profit first; then copies that could make it
 * (the cheapest on Discogs, next price unknown), dearest first, since they need the smallest jump;
 * then known smaller profits. a, b: {l, v} with v from bargainVerdict.
 */
export function moneyOrder(a, b) {
  const tier = (x) => (x.v.flip ? 0 : x.v.profit == null ? 1 : 2);
  const gbp = (x) => (tier(x) === 1 ? inGBP(x.l.price) : inGBP({ value: x.v.profit, currency: x.l.price.currency })) ?? -Infinity;
  return tier(a) - tier(b) || gbp(b) - gbp(a);
}

/**
 * Is this copy a bargain? market: {guide: {byGrade: {"Mint (M)": {value, currency}, ...}}, stats}.
 * The copy's condition is its record's or its sleeve's, whichever is worse (see copyGrade()).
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
 *   cheapest of 20 or more; or a VG+ one of a record more people want than have; or a graded copy
 *   you'd make the target on (a flip), of a record at least MIN_WANTS people want (or not known yet).
 * "cheapest" verdicts also say what it's worth reselling (see flipOf(), for targetGBP in pounds):
 *   profit (known for webshop copies, else null), need, and flip. A webshop copy that's a flip is a
 *   bargain however few copies Discogs has: how much cheaper it is, is known.
 */
export function bargainVerdict(l, market, targetGBP = FLIP_TARGET) {
  const p = l?.price;
  if (p?.value == null || !market) return null;
  const grade = copyGrade(l);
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
  const { next, saving } = discount(l, s);
  const money = flipOf(l, next, targetGBP);
  const enough = copies >= CHEAPEST_MIN_FOR_SALE || (money?.flip && copies >= 2);
  if (!cheapest || !(CHEAPEST_GRADES.has(grade) || ungraded(l)) || !enough) return null;
  const have = l.have || 0;
  const demand = grade === "VG+" ? l.want > have
    : l.want >= (copies >= MUST_BUY_FOR_SALE ? MUST_BUY_MANY_DEMAND : MUST_BUY_DEMAND) * have;
  const sells = l.want == null || l.want >= MIN_WANTS;
  const must = grade !== "" && ((l.want >= MUST_BUY_WANTS && demand) || (!!money?.flip && sells));
  return {
    kind: "cheapest", forSale: copies, grade, must, next, saving,
    profit: money?.profit ?? null, need: money?.need ?? null, flip: !!money?.flip,
  };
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
 * {guide: null, saving: null} when it isn't known: no guide for its condition (the record's or the
 * sleeve's, whichever is worse), no grade (webshops' second-hand records), or no way to price it in
 * the guide's currency.
 * guide: {byGrade: {"Mint (M)": {value, currency}, ...}}, in your Discogs currency. Discogs listings
 * say what they cost in it (l.mine); for others, rate: how many of the guide's currency one of the
 * copy's is worth.
 * The guide runs high (the cheapest copy for sale is typically under a third of it), so it orders
 * bargains but doesn't decide them.
 */
export function guideDiscount(l, guide, rate = null) {
  const none = { guide: null, saving: null };
  const p = l?.price;
  const grade = copyGrade(l); // the record and its sleeve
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
