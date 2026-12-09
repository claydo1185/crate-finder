import { test } from "node:test";
import assert from "node:assert/strict";
import { priceVerdict, gradeOf } from "../js/price.js";

const eur = (value) => ({ value, currency: "EUR" });
const aud = (value) => ({ value, currency: "AUD" });
const stats = (value, forSale = 10, currency = "EUR") => ({ lowest: value == null ? null : { value, currency }, forSale });

test("the shop's copy is the cheapest (allowing for currency rounding)", () => {
  assert.equal(priceVerdict(eur(20), stats(20)).level, "good");
  assert.equal(priceVerdict(eur(20.3), stats(20)).level, "good");
  assert.equal(priceVerdict(eur(1.4), stats(1)).level, "good");
});

test("cheaper online, but not by more than the postage", () => {
  assert.equal(priceVerdict(eur(25), stats(20)).level, "fair");
  assert.equal(priceVerdict(eur(30), stats(20)).level, "fair");
});

test("much cheaper online", () => {
  const v = priceVerdict(eur(45), stats(20, 26));
  assert.equal(v.level, "high");
  assert.deepEqual(v.lowest, eur(20));
  assert.equal(v.forSale, 26);
});

test("postage depends on the currency", () => {
  const sek = (value) => ({ value, currency: "SEK" });
  assert.equal(priceVerdict(sek(300), stats(250, 5, "SEK")).level, "fair");
  assert.equal(priceVerdict(sek(400), stats(250, 5, "SEK")).level, "high");
});

test("a copy in better condition can cost more and still be fair", () => {
  // A new, sealed reissue against the cheapest copy online (any condition).
  const mint = priceVerdict(aud(71.4), stats(45.58, 35, "AUD"), "Mint (M)");
  assert.equal(mint.level, "fair");
  assert.equal(mint.grade, "M");
  // The same price for a VG copy is pricey.
  assert.equal(priceVerdict(aud(71.4), stats(45.58, 35, "AUD"), "Very Good (VG)").level, "high");
  // Even a Mint copy can be pricey.
  assert.equal(priceVerdict(aud(100), stats(45.58, 35, "AUD"), "Mint (M)").level, "high");
  // Near Mint gets a little less room than Mint.
  assert.equal(priceVerdict(eur(37), stats(20), "Near Mint (NM or M-)").level, "fair");
  assert.equal(priceVerdict(eur(37), stats(20), "Very Good Plus (VG+)").level, "high");
  // Within the postage anyway, so condition didn't matter.
  assert.equal(priceVerdict(eur(25), stats(20), "Mint (M)").grade, "");
});

test("grades from Discogs conditions", () => {
  assert.equal(gradeOf("Near Mint (NM or M-)"), "NM or M-");
  assert.equal(gradeOf("Mint (M)"), "M");
  assert.equal(gradeOf(""), "");
});

test("nothing to compare", () => {
  assert.equal(priceVerdict(eur(20), stats(null, 0)), null);
  assert.equal(priceVerdict(null, stats(20)), null);
  assert.equal(priceVerdict(eur(20), stats(20, 3, "USD")), null);
  assert.equal(priceVerdict(eur(20), undefined), null);
});

test("the sleeve counts too: a worn sleeve takes away what a great record adds", () => {
  // Against a cheapest copy of A$45.58, A$75 is fair for a Near Mint copy (postage A$18, plus 40%), not a VG+ one (plus 15%).
  const nm = "Near Mint (NM or M-)";
  assert.equal(priceVerdict(aud(75), stats(45.58, 35, "AUD"), nm, "Near Mint (NM or M-)").level, "fair");
  assert.equal(priceVerdict(aud(75), stats(45.58, 35, "AUD"), nm, "Generic").level, "fair"); // plain sleeves go by the record
  const vgPlus = priceVerdict(aud(75), stats(45.58, 35, "AUD"), nm, "Very Good Plus (VG+)");
  assert.equal(vgPlus.level, "high"); // NM record, VG+ sleeve: priced as a VG+ copy
  assert.equal(priceVerdict(aud(66), stats(45.58, 35, "AUD"), nm, "Very Good Plus (VG+)").grade, "VG+");
  assert.equal(priceVerdict(aud(75), stats(45.58, 35, "AUD"), nm, "Very Good (VG)").level, "high");
  assert.equal(priceVerdict(aud(75), stats(45.58, 35, "AUD"), nm, "No Cover").level, "high");
  assert.equal(priceVerdict(aud(75), stats(45.58, 35, "AUD"), "Very Good Plus (VG+)", "Mint (M)").level, "high"); // a better sleeve doesn't lift the record
});
