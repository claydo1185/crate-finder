// What a record goes for on Discogs, learned from the prices the Bargain Hunter has checked, so it
// checks the records most likely to be underpriced first. Discogs gives apps prices one record at a
// time (about one a second), so which records get checked first is what finds the bargains.
//
// The model: the log of a record's going rate, in postages so currencies compare, is a straight line
// in what the shop's stock already says about it: how many people want it and have it, its format and
// its age. It starts from a rough guess (PRIOR) and learns from every price checked. A second line
// says how many copies are for sale, since "cheapest on Discogs" only counts with enough of them.

import { POSTAGE, gradeOf, CHEAPEST_MIN_FOR_SALE } from "./price.js";
import { formatKind } from "./match.js";

/** A price in "postages" (what it costs to post an LP), so prices in different currencies compare. */
export const inPostages = (p) => p.value / (POSTAGE[p.currency] ?? 10);

const REISSUE = new Set(["re", "rp", "reissue", "repress", "unofficial", "unofficial release"]);
const SMALL = new Set(['7"', "single", "flexi-disc"]);

/** What the shop's stock says about a record, as numbers (the first is always 1). */
export function features(l) {
  const tokens = String(l.format || "").toLowerCase().split(/[,+]/).map((t) => t.trim().replace(/^\d+\s*x\s*/, ""));
  const { kind } = formatKind(l.format);
  return [
    1,
    Math.log1p(l.want || 0),
    Math.log1p(l.have || 0),
    tokens.some((t) => REISSUE.has(t)) ? 1 : 0,
    tokens.some((t) => SMALL.has(t)) ? 1 : 0,
    kind === "cd" || kind === "cassette" ? 1 : 0,
    l.year > 0 && l.year < 1985 ? 1 : 0,
  ];
}

// The rough guess to start from: going rate ≈ want^0.8 / have^0.7, less for reissues, singles, CDs and
// tapes, more for older records; copies for sale ≈ have^0.77. sigma: how far off a guess tends to be.
const PRIOR = { b: [0.2, 0.8, -0.7, -0.3, -0.5, -0.8, 0.2], sigma: 0.8 };
const PRIOR_SALE = { b: [-1.6, 0, 0.77, 0.2, 0, 0, 0], sigma: 0.8 };
const PRIOR_CHECKS = 15; // the guess counts for this many checked records
const MIN_SIGMA = 0.25;

function erfc(x) {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806
    + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
/** The normal distribution: the share of it below x. */
export const cdf = (x) => 0.5 * erfc(-x / Math.SQRT2);
const pdf = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
/** For Y normal(0, 1): the average of Y, given Y is at least a. */
function above(a) {
  if (a > 8) return a + 1 / a;
  return pdf(a) / Math.max(1e-12, 1 - cdf(a));
}

const dot = (b, x) => b.reduce((s, v, j) => s + v * x[j], 0);

/** Solve A b = r (small, square). */
function solve(A, r) {
  const n = r.length;
  const M = A.map((row, i) => [...row, r[i]]);
  for (let i = 0; i < n; i += 1) {
    let p = i;
    for (let k = i + 1; k < n; k += 1) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    [M[i], M[p]] = [M[p], M[i]];
    for (let k = 0; k < n; k += 1) {
      if (k === i || !M[i][i]) continue;
      const f = M[k][i] / M[i][i];
      for (let j = i; j <= n; j += 1) M[k][j] -= f * M[i][j];
    }
  }
  return M.map((row, i) => (row[i] ? row[n] / row[i] : 0));
}

/**
 * A line through points [{x, y, atLeast}], pulled towards prior's. atLeast: y is only a lower bound
 * (the shop's own copy was the cheapest for sale, so what the others cost isn't known): those count
 * as what they'd be on average, given the line, which is worked out a few times over.
 */
function regress(points, prior) {
  const k = prior.b.length;
  const n = points.length;
  if (!n) return { b: prior.b.slice(), sigma: prior.sigma };
  // How strongly to hold each number to the guess: as much as PRIOR_CHECKS records tell about it
  // (that's how much the feature varies). The intercept (prices round here) follows the data soonest.
  const sum = Array(k).fill(0);
  const sq = Array(k).fill(0);
  for (const p of points) p.x.forEach((v, j) => { sum[j] += v; sq[j] += v * v; });
  const lam = sum.map((s, j) => (j ? PRIOR_CHECKS * (sq[j] / n - (s / n) ** 2 + 0.05) : 3));
  let b = prior.b.slice();
  let sigma = prior.sigma;
  const rounds = points.some((p) => p.atLeast) ? 6 : 1;
  for (let round = 0; round < rounds; round += 1) {
    const ys = points.map((p) => (p.atLeast ? Math.max(p.y, dot(b, p.x) + sigma * above((p.y - dot(b, p.x)) / sigma)) : p.y));
    const A = lam.map((l, i) => Array.from({ length: k }, (_, j) => (i === j ? l : 0)));
    const r = lam.map((l, j) => l * prior.b[j]);
    points.forEach((p, i) => {
      for (let a = 0; a < k; a += 1) {
        r[a] += p.x[a] * ys[i];
        for (let c = 0; c < k; c += 1) A[a][c] += p.x[a] * p.x[c];
      }
    });
    b = solve(A, r);
    let sse = 0;
    points.forEach((p, i) => { sse += (ys[i] - dot(b, p.x)) ** 2; });
    sigma = Math.max(MIN_SIGMA, Math.sqrt((sse + PRIOR_CHECKS * prior.sigma ** 2) / (n + PRIOR_CHECKS)));
  }
  return { b, sigma };
}

/**
 * What a checked record teaches: {x, y, atLeast, forSale} or null. items: the shop copies of one
 * release, in one currency; market: {guide} or {guide, stats} (see bargainVerdict in price.js).
 * y is the log of the going rate in postages: the price guide for the copy's condition when there is
 * one, else the cheapest copy for sale on Discogs.
 */
export function learnPoint(items, market) {
  const l = items[0]?.l || items[0];
  if (!l) return null;
  const x = features(l);
  const byGrade = market?.guide?.byGrade || {};
  if (Object.keys(byGrade).length) {
    const k = Object.keys(byGrade).find((c) => gradeOf(c) === gradeOf(l.condition));
    const ref = k && byGrade[k];
    return ref?.value > 0 ? { x, y: Math.log(inPostages(ref)), atLeast: false, forSale: 0 } : null;
  }
  const s = market?.stats;
  const low = s?.lowest;
  if (!(low?.value > 0)) return null;
  const ours = items.some((it) => {
    const p = (it.l || it).price;
    return p?.currency === low.currency && p.value - low.value <= Math.max(0.5, low.value * 0.02);
  });
  return { x, y: Math.log(inPostages(low)), atLeast: ours, forSale: s.forSale || 0 };
}

/** Learn from checked records (points from learnPoint). */
export function fit(points) {
  const sold = points.filter((p) => p.forSale > 0).map((p) => ({ x: p.x, y: Math.log(p.forSale) }));
  return { value: regress(points, PRIOR), sale: regress(sold, PRIOR_SALE), n: points.length };
}

/** The model before any price has been checked. */
export const START = fit([]);

/** What the model reckons a record usually goes for: the middle of its guess, in the price's currency. */
export function goingRate(model, l) {
  return Math.exp(dot(model.value.b, features(l))) * (POSTAGE[l.price?.currency] ?? 10);
}

/**
 * How much less than its going rate this copy is likely to cost, on average, in postages (0 when it
 * likely costs more). needForSale: only "cheapest of CHEAPEST_MIN_FOR_SALE or more" counts (no price
 * guide), so weigh by the chance that many are for sale.
 */
export function expectedGain(model, l, { needForSale = false } = {}) {
  if (!(l?.price?.value > 0)) return 0;
  const p = inPostages(l.price);
  const x = features(l);
  const mu = dot(model.value.b, x);
  const s = model.value.sigma;
  const d = (mu - Math.log(p)) / s;
  let gain = Math.exp(mu + (s * s) / 2) * cdf(d + s) - p * cdf(d);
  if (needForSale) gain *= 1 - cdf((Math.log(CHEAPEST_MIN_FOR_SALE - 0.5) - dot(model.sale.b, x)) / model.sale.sigma);
  return Math.max(0, gain);
}
