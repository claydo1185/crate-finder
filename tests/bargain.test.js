import { test } from "node:test";
import assert from "node:assert/strict";
import { bargainVerdict, huntScore, CHEAPEST_GRADES } from "../js/price.js";

const aud = (value) => ({ value, currency: "AUD" });
const gbp = (value) => ({ value, currency: "GBP" });
const listing = (price, condition, extra = {}) => ({ releaseId: 1, price, condition, want: 100, have: 50, ...extra });
const guide = (byGrade) => ({ guide: { byGrade } });
const stats = (value, forSale, currency = "AUD") => ({ stats: { lowest: { value, currency }, forSale } });

test("well below the price guide for its condition", () => {
  const v = bargainVerdict(listing(aud(20), "Near Mint (NM or M-)"), guide({ "Near Mint (NM or M-)": aud(40), "Very Good (VG)": aud(15) }));
  assert.equal(v.kind, "below");
  assert.equal(Math.round(v.saving * 100), 50);
  assert.deepEqual(v.worth, aud(40));
});

test("condition counts: the same price is no bargain for a worn copy", () => {
  const g = guide({ "Near Mint (NM or M-)": aud(40), "Very Good (VG)": aud(22) });
  assert.equal(bargainVerdict(listing(aud(20), "Near Mint (NM or M-)"), g).kind, "below");
  assert.equal(bargainVerdict(listing(aud(20), "Very Good (VG)"), g), null);
});

test("not far enough below; postage doesn't come into it (you buy in the shop)", () => {
  assert.equal(bargainVerdict(listing(aud(32), "Mint (M)"), guide({ "Mint (M)": aud(40) })), null); // 20% off
  assert.equal(bargainVerdict(listing(aud(3), "Mint (M)"), guide({ "Mint (M)": aud(8) })).kind, "below"); // A$5 off is 62% off
});

test("guide in your Discogs currency, shop in another", () => {
  // A$20 is about £10 here; the guide says a VG+ copy goes for £20, about A$40.
  const v = bargainVerdict(listing(aud(20), "Very Good Plus (VG+)", { mine: gbp(10) }), guide({ "Very Good Plus (VG+)": gbp(20) }));
  assert.equal(v.kind, "below");
  assert.deepEqual(v.worth, aud(40));
  // Without the price in your currency there's nothing to compare.
  assert.equal(bargainVerdict(listing(aud(20), "Very Good Plus (VG+)"), guide({ "Very Good Plus (VG+)": gbp(20) })), null);
});

test("without the guide: the cheapest of many copies, in great condition", () => {
  assert.deepEqual(bargainVerdict(listing(aud(19.95), "Very Good Plus (VG+)", { want: 60, have: 80 }), stats(19.95, 11)),
    { kind: "cheapest", forSale: 11, grade: "VG+", must: false });
  assert.equal(bargainVerdict(listing(aud(19.95), "Very Good (VG)"), stats(19.95, 11)), null); // worn
  assert.equal(bargainVerdict(listing(aud(19.95), "Mint (M)"), stats(19.95, 2)), null); // few to beat
  assert.equal(bargainVerdict(listing(aud(29.95), "Mint (M)"), stats(16.5, 8)), null); // not cheapest
});

test("a guide that says no isn't overruled by being the cheapest", () => {
  const m = { ...guide({ "Mint (M)": aud(25) }), ...stats(20, 30) };
  assert.equal(bargainVerdict(listing(aud(20), "Mint (M)"), m), null);
});

test("nothing to go on", () => {
  assert.equal(bargainVerdict(listing(aud(20), "Mint (M)"), null), null);
  assert.equal(bargainVerdict(listing(null, "Mint (M)"), stats(20, 9)), null);
  assert.equal(bargainVerdict(listing(aud(20), "Mint (M)"), guide({})), null);
});

test("check wanted, scarce, cheap records first", () => {
  const scarce = huntScore(listing(aud(12), "Very Good Plus (VG+)", { want: 195, have: 36 }));
  const common = huntScore(listing(aud(12), "Very Good Plus (VG+)", { want: 195, have: 4000 }));
  const dear = huntScore(listing(aud(60), "Very Good Plus (VG+)", { want: 195, have: 36 }));
  assert.ok(scarce > common && scarce > dear);
  assert.equal(huntScore(listing(aud(12), "Very Good Plus (VG+)", { want: 3 })), 0); // hardly wanted
  assert.ok(huntScore(listing(aud(12), "Very Good Plus (VG+)", { want: 4, have: 2 })) > 0); // rare: more want it than have it
  assert.equal(huntScore(listing(aud(12), "Very Good Plus (VG+)", { want: 2, have: 1 })), 0); // too little to go on
  assert.equal(huntScore(listing(aud(12), "Good (G)")), 0); // worn
  assert.equal(huntScore(listing(aud(12), "Very Good (VG)"), CHEAPEST_GRADES), 0); // only great copies without a guide
  assert.equal(huntScore(listing(aud(12), "Mint (M)", { want: undefined })), 0); // stock saved before want counts
});

test("must-buys: well under half the going rate, or the cheapest great copy of a wanted record", () => {
  const g = guide({ "Near Mint (NM or M-)": aud(60) });
  assert.equal(bargainVerdict(listing(aud(22), "Near Mint (NM or M-)"), g).must, true); // 63% off, A$38 off
  assert.equal(bargainVerdict(listing(aud(25), "Near Mint (NM or M-)"), g).must, false); // 58% off: a bargain, not a must
  assert.equal(bargainVerdict(listing(aud(38), "Near Mint (NM or M-)"), g).must, false); // 37% off: a bargain
  assert.equal(bargainVerdict(listing(aud(10), "Near Mint (NM or M-)"), guide({ "Near Mint (NM or M-)": aud(30) })).must, true); // 67% off, however few dollars
  const nm = (extra, forSale = 10) => bargainVerdict(listing(aud(19.95), "Near Mint (NM or M-)", extra), stats(19.95, forSale));
  assert.equal(nm({ want: 300, have: 400 }).must, true);
  assert.equal(nm({ want: 300, have: 500 }).must, false); // under two thirds as many want it as have it
  assert.equal(nm({ want: 112, have: 209 }, 29).must, true); // ...but it beats 28 other copies, and over half as many want it
  assert.equal(nm({ want: 112, have: 209 }, 19).must, false); // 18 others isn't enough for the lower bar
  assert.equal(nm({ want: 100, have: 201 }, 29).must, false); // under half as many want it as have it
  assert.equal(nm({ want: 40, have: 50 }).must, false); // too few people want it
  assert.equal(nm({ want: 174, have: 210 }, 6).must, true); // a few copies, but people want it as much as have it
  assert.equal(nm({ want: 149, have: 327 }, 23).must, false); // lots for sale, because lots of people have it
  assert.equal(nm({ want: 300, have: 400 }, 4), null); // too few copies to beat: not a bargain at all
  assert.equal(nm({ want: 60, have: 108 }, 16).must, false); // was a must-buy under the first rules
  const vgPlus = (extra) => bargainVerdict(listing(aud(24.95), "Very Good Plus (VG+)", extra), stats(24.95, 5));
  assert.equal(vgPlus({ want: 145, have: 112 }).must, true); // VG+: more people want it than have it
  assert.equal(vgPlus({ want: 300, have: 400 }).must, false); // VG+ needs more than Near Mint does
  assert.equal(vgPlus({ want: 40, have: 20 }).must, false); // too few people want it
  assert.equal(bargainVerdict(listing(aud(19.95), "Very Good (VG)", { want: 300, have: 100 }), stats(19.95, 20)), null); // worn: not a bargain without the guide
});
