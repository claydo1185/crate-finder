import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shopText, findShops } from "../js/shopsearch.js";

const shop = (name, x, address = "") => ({ key: name + x, name, address, x });
const index = (list) => list.map((s) => ({ shop: s, text: shopText(s) }));
const names = (r) => r.found.map((s) => s.name + s.x);
const byX = (s) => Math.abs(s.x); // "distance": how far x is from 0

test("each word you type starts a word of the shop's name", () => {
  const items = index([shop("Rough Trade East", 1), shop("Phonica Records", 2), shop("Sounds of the Universe", 3)]);
  assert.deepEqual(names(findShops("trade", items, byX)), ["Rough Trade East1"]);
  assert.deepEqual(names(findShops("rade", items, byX)), []);
  assert.deepEqual(names(findShops("PHON", items, byX)), ["Phonica Records2"]);
  assert.deepEqual(names(findShops("sounds of the universe", items, byX)), ["Sounds of the Universe3"]);
  assert.deepEqual(names(findShops("  ", items, byX)), []);
});

test("names run together, accents and & still find the shop", () => {
  const items = index([shop("Rough Trade", 1), shop("Disques Café", 2), shop("Rock & Roll Records", 3)]);
  assert.deepEqual(names(findShops("roughtrade", items, byX)), ["Rough Trade1"]);
  assert.deepEqual(names(findShops("cafe", items, byX)), ["Disques Café2"]);
  assert.deepEqual(names(findShops("rock and roll", items, byX)), ["Rock & Roll Records3"]);
});

test("a word from the address narrows it down, but the address alone isn't a shop", () => {
  const items = index([shop("Rough Trade", 1, "Brick Lane 91, London"), shop("Rough Trade", 2, "Nelson Street 3, Bristol")]);
  assert.deepEqual(names(findShops("rough trade bristol", items, byX)), ["Rough Trade2"]);
  assert.deepEqual(names(findShops("bristol", items, byX)), []);
});

test("nearest first, and shops with every word in their name before ones that need the address", () => {
  const items = index([shop("Kristina Records", 50), shop("Records Plus", -3), shop("Second Hand Records", 9),
    shop("Vinyl Hut", 1, "Records Lane 2")]);
  assert.deepEqual(names(findShops("records", items, byX)), ["Records Plus-3", "Second Hand Records9", "Kristina Records50"]);
  const near = index([shop("Rough Records", 2, "Leeds"), shop("Rough Trade", 1, "Leeds")]);
  assert.deepEqual(names(findShops("rough records", near, byX)), ["Rough Records2"]);
  assert.deepEqual(names(findShops("rough leeds", near, byX)), ["Rough Trade1", "Rough Records2"]);
});

test("gives the nearest few, and how many there are in all", () => {
  const items = index(Array.from({ length: 20 }, (_, i) => shop("Records", 20 - i)));
  const r = findShops("rec", items, byX, 5);
  assert.equal(r.total, 20);
  assert.deepEqual(r.found.map((s) => s.x), [1, 2, 3, 4, 5]);
});

test("searches every record shop in the world quickly", () => {
  const { shops } = JSON.parse(readFileSync(new URL("../data/world-shops.json", import.meta.url), "utf8"));
  const items = index(shops.map(([id, name, lat, lon, , address = ""]) => ({ key: id, name, address, x: lat + lon })));
  const t0 = performance.now();
  const r = findShops("records", items, byX);
  assert.ok(performance.now() - t0 < 100);
  assert.equal(r.found.length, 8);
  assert.ok(r.total > 100);
  for (const s of r.found) assert.match(s.name, /records/i);
});
