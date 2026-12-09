import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bargainVerdict, huntScore, discount, ungraded, guideDiscount, CHEAPEST_GRADES, flipOf, couldFlip, moneyOrder, inGBP, flipFloor,
  copyGrade, NO_COVER,
} from "../js/price.js";

const aud = (value) => ({ value, currency: "AUD" });
const gbp = (value) => ({ value, currency: "GBP" });
const listing = (price, condition, extra = {}) => ({ releaseId: 1, price, condition, want: 100, have: 50, ...extra });
const guide = (byGrade) => ({ guide: { byGrade } });
const stats = (value, forSale, currency = "AUD") => ({ stats: { lowest: { value, currency }, forSale } });
/** The verdict's fields that say what kind of bargain it is (not what it's worth reselling). */
const kindOf = (v) => v && { kind: v.kind, forSale: v.forSale, grade: v.grade, must: v.must, next: v.next, saving: v.saving };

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
  assert.deepEqual(kindOf(bargainVerdict(listing(aud(19.95), "Very Good Plus (VG+)", { want: 60, have: 80 }), stats(19.95, 11))),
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
  assert.deepEqual(kindOf(v), { kind: "cheapest", forSale: 10, grade: "", must: false, next: aud(40), saving: 0.25 });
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

// Flips: what you'd make reselling a bargain on Discogs, after its fees (about 12%). £50 is about A$98.50.
const near = (a, b) => Math.abs(a - b) < 0.01;

test("flip money: profit when the next copy is known, what it would need when it isn't", () => {
  const known = flipOf(webshop(aud(40)), aud(200)); // sells for A$200: A$176 after fees
  assert.ok(near(known.profit, 136));
  assert.ok(near(known.target, 98.5));
  assert.equal(known.flip, true);
  assert.ok(near(known.need, (40 + 98.5) / 0.88)); // the next copy would need to be about A$157
  const short = flipOf(webshop(aud(40)), aud(150)); // A$92 profit: under £50
  assert.equal(short.flip, false);
  const unknown = flipOf(listing(gbp(30), "Mint (M)"), null);
  assert.equal(unknown.profit, null);
  assert.equal(unknown.flip, false);
  assert.ok(near(unknown.need, 80 / 0.88)); // £50 profit if it sells for about £91
  assert.equal(flipOf(listing(gbp(30), "Mint (M)"), null, 100).need, 130 / 0.88); // a £100 target
  assert.equal(flipOf(listing({ value: 30, currency: "XYZ" }, "Mint (M)"), null), null); // a currency it can't convert
  assert.equal(flipOf(webshop(aud(40)), gbp(200)).profit, null); // the next copy in another currency
  assert.equal(Math.round(inGBP(aud(197))), 100);
});

test("a webshop copy you'd make £50 on is a bargain however few copies Discogs has", () => {
  const v = bargainVerdict(webshop(aud(40)), stats(200, 2)); // 2 on Discogs, the cheapest A$200
  assert.equal(v.kind, "cheapest");
  assert.equal(v.flip, true);
  assert.ok(near(v.profit, 136));
  assert.equal(v.must, true); // wantlist counts not in yet: a flip is a must-buy
  assert.equal(bargainVerdict(webshop(aud(40)), stats(150, 2)), null); // only A$92 profit, and too few copies to say much
  assert.equal(bargainVerdict(webshop(aud(40)), stats(200, 0)), null); // none on Discogs: nothing to sell against
  // Once the counts are in, it needs a few people to want it, or it may not sell.
  assert.equal(bargainVerdict(webshop(aud(40), "New (M)", { want: 4, have: 30 }), stats(200, 2)).must, false);
  assert.equal(bargainVerdict(webshop(aud(40), "New (M)", { want: 25, have: 300 }), stats(200, 2)).must, true);
  // Second hand, condition not listed: a flip if it's in good shape, so never a must-buy.
  const used = bargainVerdict(webshop(aud(40), "Second hand"), stats(200, 2));
  assert.deepEqual([used.flip, used.must], [true, false]);
  // A Discogs shop's copy: what the next copy costs isn't known, so it's never a known flip.
  const dg = bargainVerdict(listing(aud(80), "Near Mint (NM or M-)", { want: 20, have: 90 }), stats(80, 7));
  assert.deepEqual([dg.flip, dg.profit, dg.must], [false, null, false]);
  assert.ok(near(dg.need, (80 + 98.5) / 0.88));
  assert.equal(bargainVerdict(listing(aud(80), "Near Mint (NM or M-)"), stats(80, 3)), null); // still needs 5 copies
});

test("a hunt for money checks webshop copies, and Discogs shops' copies dear enough to make it", () => {
  assert.equal(couldFlip(listing(aud(40), "Mint (M)")), false); // would need the next at A$157, almost 4 times as much
  assert.equal(couldFlip(listing(aud(70), "Mint (M)")), true); // A$191: under 3 times
  assert.equal(couldFlip(listing(gbp(30), "Mint (M)")), false); // for £50, about £31 and up
  assert.equal(couldFlip(listing(gbp(32), "Mint (M)")), true);
  assert.equal(couldFlip(listing(gbp(15), "Mint (M)"), 20), true); // a £20 target: £15 is enough
  assert.equal(couldFlip(webshop(aud(5))), true); // a webshop copy: the check says exactly
  assert.equal(Math.round(flipFloor(50)), 30); // what the list says: "£31 or more"
  assert.ok(couldFlip(listing(gbp(Math.ceil(flipFloor(50))), "Mint (M)")) && !couldFlip(listing(gbp(30), "Mint (M)")));
});

test("Most money: known flips, most profit first; then possible ones, dearest first; then small profits", () => {
  const item = (l, s) => ({ l, v: bargainVerdict(l, s) });
  const big = item(webshop(aud(40)), stats(300, 6)); // A$224 profit
  const flip = item(webshop(aud(40)), stats(200, 6)); // A$136
  const small = item(webshop(aud(40)), stats(60, 6)); // A$12.80
  const dear = item(listing(aud(150), "Mint (M)"), stats(150, 9)); // next price unknown
  const cheaper = item(listing(aud(70), "Mint (M)"), stats(70, 9));
  const order = [small, cheaper, flip, dear, big].sort(moneyOrder);
  assert.deepEqual(order, [big, flip, dear, cheaper, small]);
});

test("a copy's grade is its record's or its sleeve's, whichever is worse", () => {
  const nm = "Near Mint (NM or M-)";
  assert.equal(copyGrade({ condition: nm, sleeve: "Very Good Plus (VG+)" }), "VG+");
  assert.equal(copyGrade({ condition: "Very Good Plus (VG+)", sleeve: "Mint (M)" }), "VG+"); // a better sleeve doesn't lift the record
  assert.equal(copyGrade({ condition: nm, sleeve: "Generic" }), "NM or M-"); // singles mostly came in plain sleeves
  assert.equal(copyGrade({ condition: nm, sleeve: "Not Graded" }), "NM or M-");
  assert.equal(copyGrade({ condition: nm, sleeve: "" }), "NM or M-");
  assert.equal(copyGrade({ condition: nm, sleeve: "No Cover" }), NO_COVER);
  assert.equal(copyGrade({ condition: "Second hand", sleeve: "" }), ""); // webshops don't grade second-hand records
  assert.equal(copyGrade({ condition: "New (M)", sleeve: "" }), "M");
});

test("bargains weigh the sleeve: a worn or missing cover is no bargain, and a VG+ one is a VG+ copy", () => {
  const nm = (sleeve, extra = {}) => listing(aud(19.95), "Near Mint (NM or M-)", { sleeve, want: 120, have: 150, ...extra });
  assert.equal(bargainVerdict(nm("Near Mint (NM or M-)"), stats(19.95, 11)).must, true); // NM all round, 120 want / 150 have
  const vgPlus = bargainVerdict(nm("Very Good Plus (VG+)"), stats(19.95, 11));
  assert.equal(vgPlus.grade, "VG+");
  assert.equal(vgPlus.must, false); // a VG+ copy needs more people to want it than have it
  assert.equal(bargainVerdict(nm("Very Good (VG)"), stats(19.95, 11)), null); // worn sleeve
  assert.equal(bargainVerdict(nm("No Cover"), stats(19.95, 11)), null);
  assert.equal(bargainVerdict(nm("Generic"), stats(19.95, 11)).grade, "NM or M-");
  // Hunts skip them, so no price check is spent on them.
  assert.equal(huntScore(nm("Good Plus (G+)"), CHEAPEST_GRADES), 0);
  assert.ok(huntScore(nm("Generic"), CHEAPEST_GRADES) > 0);
});

test("the price guide is read at the worse of the record's and the sleeve's grade", () => {
  const g = guide({ "Near Mint (NM or M-)": aud(60), "Very Good (VG)": aud(30) });
  const copy = listing(aud(25), "Near Mint (NM or M-)", { sleeve: "Very Good (VG)" });
  assert.equal(bargainVerdict(copy, g), null); // 58% off a NM copy, but it's a VG copy: 17% off
  assert.equal(Math.round(guideDiscount(copy, g.guide).saving * 100), 17);
});
