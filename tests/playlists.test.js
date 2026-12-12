import test from "node:test";
import assert from "node:assert/strict";
import { inOrder, sameSong, whereSongsAre } from "../js/playlists.js";

test("the same song on another release is the same song; a remix isn't", () => {
  assert.equal(sameSong("Eternal Spring", ["Jack Wyllie"]), sameSong("Eternal Spring", "Jack Wyllie"));
  assert.equal(sameSong("Eternal Spring - Remastered 2011", ["Jack Wyllie"]), sameSong("eternal spring", ["JACK WYLLIE", "Someone Else"]));
  assert.notEqual(sameSong("Eternal Spring (Four Tet Remix)", ["Jack Wyllie"]), sameSong("Eternal Spring", ["Jack Wyllie"]));
  assert.equal(sameSong("Eternal Spring (Four Tet Remix)", ["Jack Wyllie"]), sameSong("Eternal Spring - Four Tet Remix", ["Jack Wyllie"]));
  assert.equal(sameSong("Eternal Spring (Original Mix)", ["Jack Wyllie"]), sameSong("Eternal Spring", ["Jack Wyllie"]));
  assert.notEqual(sameSong("Eternal Spring - Live", ["Jack Wyllie"]), sameSong("Eternal Spring", ["Jack Wyllie"]));
  assert.equal(sameSong("", ["Jack Wyllie"]), "");
  assert.equal(sameSong("Untitled", []), "");
});

test("knows which playlists a song is in, by its id or its name", () => {
  const where = whereSongsAre([
    { id: "dig", at: 100, tracks: [{ id: "a", name: "Smoke Rings", artists: ["Jonny Nash"] }] },
    { id: "sun", at: 100, tracks: [{ id: "a2", name: "Smoke Rings", artists: ["Jonny Nash"] }, { id: "b", name: "Other", artists: ["X"] }] },
    { id: "new" }, // not read yet
  ]);
  assert.deepEqual([...where.get("a")], ["dig"]);
  assert.deepEqual([...where.get(sameSong("Smoke Rings", "Jonny Nash"))], ["dig", "sun"]);
  assert.equal(where.get("zz"), undefined);
});

test("a song the app added counts until its playlist is read again", () => {
  const added = { c: { key: "k|c", in: { dig: 200 } }, d: { key: "k|d", in: { dig: 50 } } };
  const where = whereSongsAre([{ id: "dig", at: 100, tracks: [] }], added);
  assert.deepEqual([...where.get("c")], ["dig"]);
  assert.deepEqual([...where.get("k|c")], ["dig"]);
  assert.equal(where.get("d"), undefined); // you took it out on Spotify since
});

test("playlists: last used first, then Spotify's order; only ones you can add to", () => {
  const list = [{ id: "a", readable: true }, { id: "b", readable: false }, { id: "c", readable: true }, { id: "d", readable: true }];
  assert.deepEqual(inOrder(list, ["d", "b", "c"]).map((p) => p.id), ["d", "c", "a"]);
  assert.deepEqual(inOrder(list).map((p) => p.id), ["a", "c", "d"]);
});
