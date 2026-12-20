import { test } from "node:test";
import assert from "node:assert/strict";

// A phone's storage, for the token and the saved times (stock goes to memory: there's no IndexedDB here).
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const dg = await import("../js/discogs.js");
dg.setToken("test-token");

const listing = (id) => ({
  id, condition: "Near Mint (NM or M-)", price: { value: 10, currency: "GBP" }, posted: "2026-12-20T10:00:00-08:00",
  release: { id: 5000 + id, artist: `Artist ${id}`, title: `Title ${id}`, format: "LP" },
});

/** A shop of 250 records on 3 pages: page 1 comes straight away, the rest when let go. */
function fakeShop(name) {
  let letGo;
  const gate = new Promise((ok) => { letGo = ok; });
  const pagesAsked = [];
  const fetch = async (url) => {
    const u = new URL(String(url));
    if (u.pathname === `/users/${name}`) return Response.json({ username: name, num_for_sale: 250 });
    const page = Number(u.searchParams.get("page"));
    pagesAsked.push(page);
    if (page > 1) await gate;
    const ids = Array.from({ length: page < 3 ? 100 : 50 }, (_, i) => (page - 1) * 100 + i + 1);
    return Response.json({ pagination: { items: 250, pages: 3, page }, listings: ids.map(listing) });
  };
  return { fetch, letGo, pagesAsked };
}

test("opening a shop again while its stock is still being read carries on from there, with no second download", async () => {
  const shop = fakeShop("SharedShop");
  const real = globalThis.fetch;
  globalThis.fetch = shop.fetch;
  try {
    const first = [], second = [];
    let firstBatch;
    const started = new Promise((ok) => { firstBatch = ok; });
    const a = dg.loadInventory("SharedShop", { onBatch: (b) => { first.push(...b); firstBatch(); } });
    await started; // page 1 is in; pages 2 and 3 are on their way
    let progress = null;
    const b = dg.loadInventory("SharedShop", { onBatch: (x) => second.push(...x), onProgress: (p) => { progress = p; } });
    await new Promise((ok) => setTimeout(ok));
    assert.equal(second.length, 100, "the second gets what's been read so far straight away");
    assert.equal(progress?.loaded, 100);
    shop.letGo();
    const [outA, outB] = await Promise.all([a, b]);
    assert.equal(outA, outB, "one download, shared");
    assert.equal(outB.listings.length, 250);
    assert.equal(new Set(second.map((l) => l.id)).size, 250, "the second got every record");
    assert.equal(progress.done, true);
    assert.deepEqual(shop.pagesAsked.sort(), [1, 2, 3], "each page read once");
  } finally {
    globalThis.fetch = real;
  }
});

test("stock saved on the phone is announced, so My shops can count it again", async () => {
  const shop = fakeShop("AnnouncedShop");
  const real = globalThis.fetch;
  globalThis.fetch = shop.fetch;
  const saved = [];
  dg.onStockSaved((seller) => saved.push(seller));
  try {
    shop.letGo();
    await dg.loadInventory("AnnouncedShop", {});
    assert.deepEqual(saved, ["AnnouncedShop"]);
    assert.ok(dg.savedAt("AnnouncedShop") > 0);
  } finally {
    globalThis.fetch = real;
  }
});
