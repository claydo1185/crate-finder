import { test } from "node:test";
import assert from "node:assert/strict";

const kept = new Map();
globalThis.localStorage = {
  getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k),
};
const { keyIn } = await import("../js/welcome.js");
const shops = await import("../js/shops.js");

test("a Discogs key is found in whatever was copied with it", () => {
  const key = "abcdefghijABCDEFGHIJabcdefghijABCDEFGHIJ";
  assert.equal(keyIn(key), key);
  assert.equal(keyIn(` Current token: ${key}\n`), key);
  assert.equal(keyIn(`${key}x`), ""); // 41 letters
  assert.equal(keyIn("https://www.discogs.com/settings/developers"), "");
  assert.equal(keyIn(null), "");
});

const builtIn = { key: "osm:node/1", name: "Built in", lat: 1, lon: 2, discogs: ["someone"] };
const online = { key: "manual:seller", name: "Seller", lat: null, lon: null, discogs: ["seller"] };
const found = { key: "osm:node/2", name: "Found", lat: 1, lon: 2, discogs: [] };

test("somebody new starts with no shops, and picks their own", () => {
  kept.clear();
  shops.settleMine();
  prefsSet("discogsToken", "x"); // connected later: still somebody new
  for (const s of [builtIn, online, found]) assert.equal(shops.isMine(s), false);
  shops.setMine(found, true);
  shops.setMine(builtIn, true);
  assert.deepEqual([shops.isMine(found), shops.isMine(builtIn), shops.isMine(online)], [true, true, false]);
  shops.addOnline();
  assert.equal(shops.isMine(online), true);
  shops.setMine(online, false);
  assert.equal(shops.isMine(online), false);
});

test("somebody who used the app before shops were picked keeps every one they had", () => {
  kept.clear();
  prefsSet("discogsToken", "x");
  prefsSet("links", { [found.key]: { users: ["found"], shop: { ...found } }, "osm:node/3": { users: [], shop: { key: "osm:node/3" } } });
  shops.settleMine();
  for (const s of [builtIn, online, found]) assert.equal(shops.isMine(s), true);
  assert.equal(shops.isMine({ key: "osm:node/3", lat: 1, lon: 1, discogs: [] }), false); // unlinked: it wasn't in
  shops.setMine(builtIn, false);
  assert.equal(shops.isMine(builtIn), false);
});

function prefsSet(key, value) {
  kept.set(`cf:${key}`, JSON.stringify(value));
}
