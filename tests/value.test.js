import { test } from "node:test";
import assert from "node:assert/strict";
import { features, fit, START, learnPoint, expectedGain, goingRate, cdf } from "../js/value.js";

const gbp = (value) => ({ value, currency: "GBP" });
const rec = (want, have, price, extra = {}) => ({ releaseId: 1, want, have, price: gbp(price), condition: "Near Mint (NM or M-)", format: "LP, Album", year: 1975, ...extra });

// A made-up market: going rate in postages = e^(-1 + 0.9 ln want - 0.5 ln have), reissues half that.
const truth = (l) => Math.exp(-1 + 0.9 * Math.log1p(l.want) - 0.5 * Math.log1p(l.have)) * (l.format.includes("RE") ? 0.5 : 1);
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const noise = () => Math.sqrt(-2 * Math.log(rand())) * Math.cos(2 * Math.PI * rand());
const market = (n, { shopPrice } = {}) => Array.from({ length: n }, () => {
  const l = rec(Math.round(Math.exp(1.6 + rand() * 7)), Math.round(Math.exp(1.6 + rand() * 7.5)), 10, { format: rand() < 0.3 ? "LP, Album, RE" : "LP, Album" });
  const low = truth(l) * 8 * Math.exp(0.3 * noise()); // GBP: 8 a postage
  if (shopPrice) l.price = gbp(shopPrice(low));
  return { l, m: { stats: { lowest: gbp(Math.min(low, l.price.value)), forSale: Math.max(1, Math.round(Math.log1p(l.have) * 3)) } } };
});

test("reads the stock: wants, haves, reissues, singles, tapes and CDs, age", () => {
  assert.deepEqual(features(rec(99, 0, 10, { format: "2xLP, Album, RE", year: 1999 })).map((v) => +v.toFixed(2)), [1, 4.61, 0, 1, 0, 0, 0]);
  assert.deepEqual(features(rec(0, 0, 10, { format: '7", Single', year: 1968 })).slice(3), [0, 1, 0, 1]);
  assert.deepEqual(features(rec(0, 0, 10, { format: "Cass, Album", year: null })).slice(3), [0, 0, 1, 0]);
});

test("starts from a sensible guess: wanted, scarce records go for more", () => {
  assert.ok(goingRate(START, rec(1000, 300, 10)) > 3 * goingRate(START, rec(300, 3000, 10)));
  assert.ok(goingRate(START, rec(300, 3000, 10, { format: "CD, Album" })) < goingRate(START, rec(300, 3000, 10)));
});

test("learns the market from checked prices", () => {
  const points = market(400, { shopPrice: (low) => low * (0.8 + rand()) }).map(({ l, m }) => learnPoint([l], m)).filter(Boolean);
  const model = fit(points);
  for (const l of [rec(50, 20, 10), rec(2000, 8000, 10), rec(500, 500, 10, { format: "LP, RE" })]) {
    const guess = goingRate(model, l);
    const real = truth(l) * 8;
    assert.ok(Math.abs(Math.log(guess / real)) < 0.25, `${l.want}/${l.have}: guessed ${guess.toFixed(1)}, really ${real.toFixed(1)}`);
  }
  assert.ok(model.value.sigma < 0.45);
});

test("a shop copy that's the cheapest says the others cost at least that much", () => {
  // Shops price most records under the market, so the cheapest copy on Discogs is often theirs.
  const checked = market(400, { shopPrice: (low) => low * (0.4 + rand()) });
  const points = checked.map(({ l, m }) => learnPoint([l], m)).filter(Boolean);
  assert.ok(points.some((p) => p.atLeast) && points.some((p) => !p.atLeast));
  const l = rec(500, 500, 10);
  const real = truth(l) * 8;
  const naive = fit(points.map((p) => ({ ...p, atLeast: false })));
  const err = (model) => Math.abs(Math.log(goingRate(model, l) / real));
  assert.ok(goingRate(naive, l) < real); // taking them at face value guesses too low
  assert.ok(err(fit(points)) < err(naive));
});

test("checks the copies likely to be furthest under their going rate first", () => {
  const sought = expectedGain(START, rec(1000, 300, 10));
  assert.ok(sought > expectedGain(START, rec(300, 3000, 10))); // common
  assert.ok(sought > expectedGain(START, rec(1000, 300, 60))); // dearer
  assert.ok(expectedGain(START, rec(20, 2000, 40)) < 0.05); // far over the going rate
  assert.equal(expectedGain(START, rec(20, 2000, 0)), 0);
  // Without the guide only "cheapest of 5 or more" counts: rare records rarely have that many for sale.
  assert.ok(expectedGain(START, rec(6, 3, 5), { needForSale: true }) < expectedGain(START, rec(6, 3, 5)) / 2);
});

test("the price guide teaches by condition", () => {
  const m = { guide: { byGrade: { "Near Mint (NM or M-)": gbp(40), "Very Good (VG)": gbp(12) } } };
  assert.equal(Math.exp(learnPoint([rec(10, 10, 10)], m).y), 5);
  assert.equal(learnPoint([rec(10, 10, 10, { condition: "Good (G)" })], m), null);
  assert.equal(learnPoint([rec(10, 10, 10)], {}), null);
  assert.ok(Math.abs(cdf(1.96) - 0.975) < 1e-4);
});
