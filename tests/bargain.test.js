import { test } from "node:test";
import assert from "node:assert/strict";
import { bargainVerdict, huntScore, discount, ungraded, guideDiscount, CHEAPEST_GRADES } from "../js/price.js";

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
    { kind: "cheapest", forSale: 11, grade: "VG+", must: false, next: null, saving: null }); // what the next copy costs isn't known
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

// Webshop records (a shop's own Common Ground webshop) aren't on Discogs, so Discogs' cheapest copy
// is someone else's: how much less the shop's copy is, is known. They come without wantlist counts.
const webshop = (price, condition = "New (M)", extra = {}) =>
  listing(price, condition, { want: null, have: null, offDiscogs: true, ...extra });

test("webshop copies: cheaper than every copy on Discogs, and by how much", () => {
  const v = bargainVerdict(webshop(aud(30)), stats(40, 4));
  assert.equal(v.kind, "cheapest");
  assert.equal(v.forSale, 5); // the 4 on Discogs, and this one
  assert.deepEqual(v.next, aud(40));
  assert.equal(v.saving, 0.25);
  assert.equal(v.must, false); // no wantlist counts yet
  assert.equal(bargainVerdict(webshop(aud(30)), stats(40, 3)), null); // only 3 others to beat
  assert.equal(bargainVerdict(webshop(aud(45)), stats(40, 9)), null); // dearer than Discogs' cheapest
  assert.equal(bargainVerdict(webshop(aud(40)), stats(40, 9)).saving, 0); // the same price: cheapest, but no discount
});

test("webshop copies become must-buys once Discogs' wantlist counts are in", () => {
  assert.equal(bargainVerdict(webshop(aud(30), "New (M)", { want: 300, have: 400 }), stats(40, 9)).must, true);
  assert.equal(bargainVerdict(webshop(aud(30), "New (M)", { want: 30, have: 400 }), stats(40, 9)).must, false);
});

test("webshop second-hand copies: bargains, condition not listed, never must-buys", () => {
  const v = bargainVerdict(webshop(aud(30), "Second hand"), stats(40, 9));
  assert.deepEqual(v, { kind: "cheapest", forSale: 10, grade: "", must: false, next: aud(40), saving: 0.25 });
  assert.equal(bargainVerdict(webshop(aud(30), "Second hand", { want: 900, have: 100 }), stats(40, 30)).must, false);
  assert.equal(bargainVerdict(webshop(aud(45), "Second hand"), stats(40, 9)), null); // dearer
  assert.ok(ungraded(webshop(aud(30), "Second hand")));
  assert.ok(!ungraded(webshop(aud(30))) && !ungraded(listing(aud(30), "Mint (M)")));
  // On Discogs a copy always has a grade; one that somehow doesn't still isn't a bargain.
  assert.equal(bargainVerdict(listing(aud(19.95), "", { want: 60, have: 80 }), stats(19.95, 11)), null);
});

test("discount: known for webshop copies only", () => {
  assert.deepEqual(discount(webshop(aud(30)), { lowest: aud(40), forSale: 4 }), { next: aud(40), saving: 0.25 });
  assert.deepEqual(discount(listing(aud(30), "Mint (M)"), { lowest: aud(30), forSale: 4 }), { next: null, saving: null });
  assert.deepEqual(discount(webshop(aud(30)), { lowest: gbp(20), forSale: 4 }), { next: null, saving: null }); // other currency
  assert.deepEqual(discount(webshop(aud(30)), { lowest: null, forSale: 0 }), { next: null, saving: null });
});

test("hunt: every webshop copy is worth a look, new ones and cheaper ones first", () => {
  assert.ok(huntScore(webshop(aud(20)), CHEAPEST_GRADES) > huntScore(webshop(aud(60)), CHEAPEST_GRADES));
  assert.ok(huntScore(webshop(aud(60)), CHEAPEST_GRADES) > 0);
  // Second hand (not graded): worth a look, but after a new copy at the same price.
  assert.ok(huntScore(webshop(aud(20), "Second hand"), CHEAPEST_GRADES) > 0);
  assert.ok(huntScore(webshop(aud(20), "Second hand"), CHEAPEST_GRADES) < huntScore(webshop(aud(20)), CHEAPEST_GRADES));
  assert.equal(huntScore(listing(aud(20), "Good (G)"), CHEAPEST_GRADES), 0); // worn, on Discogs
  assert.equal(huntScore(webshop(aud(20), "New (M)", { releaseId: null }), CHEAPEST_GRADES), 0); // release not known yet
});

test("discount on the price guide: by condition, in the guide's currency", () => {
  const sek = (value) => ({ value, currency: "SEK" });
  const g = { byGrade: { "Mint (M)": sek(400), "Near Mint (NM or M-)": sek(358), "Very Good Plus (VG+)": sek(274) } };
  const same = guideDiscount({ price: sek(100), condition: "Near Mint (NM or M-)" }, g);
  assert.deepEqual(same.guide, sek(358));
  assert.equal(Math.round(same.saving * 100), 72);
  // A Discogs shop abroad: the listing says what it costs in your currency.
  const abroad = guideDiscount({ price: aud(20), mine: sek(140), condition: "Mint (M)" }, g);
  assert.equal(abroad.saving, 0.65);
  assert.deepEqual(abroad.guide, aud(57.14));
  // A webshop's new record (graded Mint), priced in AUD: needs the exchange rate.
  assert.deepEqual(guideDiscount(webshop(aud(20)), g), { guide: null, saving: null });
  assert.equal(guideDiscount(webshop(aud(20)), g, 7).saving, 0.65);
  // Unknown: second hand with no grade, a grade the guide doesn't price, no guide.
  assert.equal(guideDiscount(webshop(aud(20), "Second hand"), g, 7).saving, null);
  assert.equal(guideDiscount({ price: sek(100), condition: "Good (G)" }, g).saving, null);
  assert.equal(guideDiscount({ price: sek(100), condition: "Mint (M)" }, null).saving, null);
  // Dearer than the guide: a negative discount, so it sorts last.
  assert.ok(guideDiscount({ price: sek(500), condition: "Mint (M)" }, g).saving < 0);
});
