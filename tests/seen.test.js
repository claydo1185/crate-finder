import { test } from "node:test";
import assert from "node:assert/strict";
import { seenMarker } from "../js/discogs.js";

const DAY = 864e5;
const T0 = Date.parse("2026-12-01T12:00:00Z"); // when the saved stock was read
const NOW = T0 + 3 * DAY;
const iso = (ms) => new Date(ms).toISOString();
const stock = (listings, extra = {}) => ({ at: T0, fullAt: T0, listings, ...extra });

test("the first read of a shop marks nothing: it's all new to the app, not new in the shop", () => {
  const ls = [{ id: 1, posted: iso(NOW) }];
  assert.deepEqual(seenMarker(null, NOW)(ls), ls);
  assert.deepEqual(seenMarker(stock([]), NOW)(ls), ls);
});

test("listings the app hadn't seen are marked when it saw them; known ones keep their mark", () => {
  const mark = seenMarker(stock([{ id: 1 }, { id: 2, seen: T0 - DAY }]), NOW);
  const [a, b, c] = mark([{ id: 1 }, { id: 2 }, { id: 3, posted: iso(NOW - DAY) }]);
  assert.equal(a.seen, undefined);
  assert.equal(b.seen, T0 - DAY);
  assert.equal(c.seen, NOW);
});

test("webshops don't say when a record went up: a record the app hadn't seen is new", () => {
  const [l] = seenMarker(stock([{ id: "a" }]), NOW)([{ id: "b", posted: "" }]);
  assert.equal(l.seen, NOW);
});

test("a Discogs listing that went up well before the last read was missed then, not new", () => {
  const mark = seenMarker(stock([{ id: 1 }]), NOW);
  const [old, edge] = mark([{ id: 2, posted: iso(T0 - 10 * DAY) }, { id: 3, posted: iso(T0 - 3600e3) }]);
  assert.equal(old.seen, undefined);
  assert.equal(edge.seen, NOW); // within a day of the read: Discogs' times can lag
});

test("after a read that missed pages, only listings Discogs says are new count", () => {
  const mark = seenMarker(stock([{ id: 1 }], { fullAt: 0 }), NOW);
  const [web, older, newer] = mark([{ id: "w", posted: "" }, { id: 2, posted: iso(T0 - 5 * DAY) }, { id: 3, posted: iso(T0 + DAY) }]);
  assert.equal(web.seen, undefined);
  assert.equal(older.seen, undefined);
  assert.equal(newer.seen, NOW);
});
