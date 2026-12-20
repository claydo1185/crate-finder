import { test } from "node:test";
import assert from "node:assert/strict";
import { fingerprint, wantsKey, tracksKey, groupCopies, breather, countStock } from "../js/shopcount.js";
import { buildIndex, buildWantIndex, matchInventory, summarize, matchWant, inFormat } from "../js/match.js";

const T = (name, artists, album, playlist = "p1", extra = {}) => ({
  id: extra.id || "", name, artists, album, albumArtists: artists, albumType: "album", playlist, addedAt: extra.addedAt || 0,
});
const L = (id, artist, title, extra = {}) => ({ id, seller: "shop", artist, title, format: "Vinyl, LP, Album", releaseId: id, ...extra });

test("fingerprint is the same FNV-1a as the saved counts' signatures", () => {
  // The values the earlier version saved: changing them would make My shops count every shop again.
  assert.equal(fingerprint(""), "ztntfp");
  assert.equal(fingerprint("abc"), "7aigaz");
  assert.equal(fingerprint("a|b|c|all|1,2"), "1gh5veh");
  assert.notEqual(fingerprint("abc"), fingerprint("abd"));
});

test("wantsKey changes with what's on the wantlist, not when it was read or its order", () => {
  const a = { id: 1, artist: "Moodymann", names: ["Moodymann"], title: "Silence In The Secret Garden", added: 5 };
  const b = { id: 2, artist: "Theo Parrish", names: ["Theo Parrish"], title: "First Floor", added: 6 };
  assert.equal(wantsKey([a, b]), wantsKey([{ ...b, added: 9 }, a]));
  assert.notEqual(wantsKey([a, b]), wantsKey([a]));
  assert.notEqual(wantsKey([a]), wantsKey([{ ...a, title: "Black Mahogani" }]));
  assert.equal(wantsKey([]), wantsKey(null));
});

test("tracksKey changes with the songs, not with when they were read", () => {
  const songs = [T("Rain", ["Floating Points"], "Rain"), T("Silhouettes", ["Floating Points"], "Elaenia", "dj:nts:x", { addedAt: 7 })];
  assert.equal(tracksKey(songs), tracksKey(songs.map((t) => ({ ...t }))));
  assert.notEqual(tracksKey(songs), tracksKey(songs.slice(1)));
  assert.notEqual(tracksKey(songs), tracksKey([songs[0], { ...songs[1], addedAt: 8 }]));
  assert.notEqual(tracksKey(songs), tracksKey([songs[0], { ...songs[1], playlist: "dj:nts:y" }]));
});

test("groupCopies puts copies of one release together, in the order given", () => {
  const ls = [L(1, "A", "X"), L(2, "B", "Y"), { ...L(3, "A", "X"), releaseId: 1 }, { ...L(4, "C", "Z"), releaseId: null }];
  assert.deepEqual(groupCopies(ls).map((g) => g.map((l) => l.id)), [[1, 3], [2], [4]]);
  assert.deepEqual(groupCopies(ls.map((l) => ({ listing: l })), (m) => m.listing).map((g) => g.length), [2, 1, 1]);
});

test("breather waits only once its budget is used up", async () => {
  let clock = 0, pauses = 0;
  const breathe = breather(8, async () => { pauses += 1; }, () => clock);
  await breathe();
  clock = 5;
  await breathe();
  assert.equal(pauses, 0);
  clock = 9;
  await breathe();
  assert.equal(pauses, 1);
  clock = 12; // the budget starts again after a pause
  await breathe();
  assert.equal(pauses, 1);
});

/** The count as My shops worked it out before it was done a little at a time. */
function countAtOnce(stock, { index, djIndex, wantIndex, format }) {
  const fits = (l) => inFormat(l.format, format);
  const { records, artists } = summarize(matchInventory(stock, index));
  const mine = records.filter((m) => fits(m.listing));
  const djRecords = djIndex ? matchInventory(stock, djIndex).records.filter((m) => fits(m.listing)) : [];
  const wantRecords = [];
  if (wantIndex) {
    for (const l of stock) {
      const m = fits(l) && matchWant(l, wantIndex);
      if (m) wantRecords.push({ listing: l, ...m });
    }
  }
  const groups = groupCopies([...mine, ...wantRecords, ...djRecords], (m) => m.listing);
  return {
    records: groups.length,
    artists: artists.reduce((n, g) => n + g.listings.filter(fits).length, 0),
    djs: groupCopies(djRecords, (m) => m.listing).length,
    seen: groups.map((g) => Math.max(...g.map((m) => m.listing.seen || 0))).filter(Boolean),
  };
}

const index = buildIndex([
  T("Pyramid Song", ["Radiohead"], "Amnesiac"),
  T("Windowlicker", ["Aphex Twin"], "Windowlicker"),
  T("Teardrop", ["Massive Attack"], "Mezzanine"),
]);
const djIndex = buildIndex([T("Can You Feel It", ["Mr. Fingers"], "Can You Feel It", "dj:nts:a")]);
const wantIndex = buildWantIndex([{ id: 900, artist: "Pharoah Sanders", names: ["Pharoah Sanders"], title: "Karma" }]);

test("countStock counts the shop's All: playlists, wantlist and DJs, each record once", async () => {
  const stock = [
    L(1, "Radiohead", "Amnesiac", { seen: 50 }),
    { ...L(2, "Radiohead", "Amnesiac", { seen: 70 }), releaseId: 1 }, // another copy of the same release
    L(3, "Radiohead", "Kid A"), // an artist you play
    L(4, "Massive Attack", "Mezzanine", { format: "CD, Album" }),
    L(5, "Mr. Fingers", "Can You Feel It"), // your DJs
    L(900, "Pharoah Sanders", "Karma"), // your wantlist
    { ...L(6, "Aphex Twin", "Windowlicker"), releaseId: 900 }, // on your playlists, and the release you want: once
    L(7, "Nobody", "Nothing"),
  ];
  // Amnesiac (two copies), Mezzanine, Karma with the Windowlicker copy of the same release, Can You Feel It.
  const n = await countStock(stock, { index, djIndex, wantIndex, format: "all" });
  assert.deepEqual(n, { records: 4, artists: 1, djs: 1, seen: [70] });
  assert.deepEqual(n, countAtOnce(stock, { index, djIndex, wantIndex, format: "all" }));
  const vinyl = await countStock(stock, { index, djIndex, wantIndex, format: "vinyl" });
  assert.equal(vinyl.records, 3); // not the Mezzanine CD
  assert.deepEqual(vinyl, countAtOnce(stock, { index, djIndex, wantIndex, format: "vinyl" }));
  assert.deepEqual(await countStock(stock, { index }), countAtOnce(stock, { index, format: "all" }));
});

test("countStock without your playlists (still coming from Spotify) counts your wantlist and DJs", async () => {
  const stock = [L(1, "Radiohead", "Amnesiac"), L(5, "Mr. Fingers", "Can You Feel It"), L(900, "Pharoah Sanders", "Karma")];
  assert.deepEqual(await countStock(stock, { index: null, djIndex, wantIndex, format: "all" }), { records: 2, artists: 0, djs: 1, seen: [] });
  assert.deepEqual(await countStock(stock, { index: null }), { records: 0, artists: 0, djs: 0, seen: [] });
});

test("countStock a little at a time gives the same count as all at once", async () => {
  const names = ["Radiohead", "Aphex Twin", "Massive Attack", "Mr. Fingers", "Pharoah Sanders", "Burial"];
  const titles = ["Amnesiac", "Windowlicker", "Mezzanine", "Can You Feel It", "Karma", "Untrue", "Kid A"];
  const stock = Array.from({ length: 1500 }, (_, i) => L(i + 1, names[i % names.length], titles[(i * 7) % titles.length], {
    releaseId: i % 3 ? 1000 + (i % 40) : null, seen: i % 11 ? 0 : i, format: i % 4 ? "Vinyl, LP" : "CD",
  }));
  stock.push({ ...stock[10] }); // Discogs repeats a listing now and then
  let pauses = 0;
  const breathe = async () => { pauses += 1; };
  for (const format of ["all", "vinyl", "cd"]) {
    assert.deepEqual(await countStock(stock, { index, djIndex, wantIndex, format, breathe }), countAtOnce(stock, { index, djIndex, wantIndex, format }));
  }
  assert.ok(pauses > 10, "it stopped for breath between slices");
});
