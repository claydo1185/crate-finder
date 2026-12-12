import test from "node:test";
import assert from "node:assert/strict";
import { askFor, cardOf, catnosIn, priceOf, records, resultOf, seenOn, songsOn, verdictOf, wordsIn } from "../js/scan.js";
import { buildIndex } from "../js/match.js";

const result = (id, over = {}) => resultOf({ id, master_id: 1, title: "Daft Punk - Random Access Memories", year: "2013", country: "US", label: ["Columbia", "Columbia"],
  catno: "88883716861", format: ["Vinyl", "LP", "Album"], thumb: "https://i.discogs.com/x.jpg", community: { want: 10, have: 100 }, user_data: { in_wantlist: false, in_collection: false }, ...over });

test("a search result, tidied", () => {
  const r = result(5);
  assert.deepEqual([r.artist, r.title, r.year, r.label, r.catno, r.format], ["Daft Punk", "Random Access Memories", 2013, "Columbia", "88883716861", "Vinyl, LP, Album"]);
  assert.equal(resultOf({ id: 1, title: "Nirvana (2) - Songs - Of Life" }).artist, "Nirvana");
  assert.equal(resultOf({ id: 1, title: "Nirvana (2) - Songs - Of Life" }).title, "Songs - Of Life");
});

test("pressings of a record go together, the one you're likely holding first", () => {
  const got = records([
    result(1, { format: ["CD", "Album"], community: { want: 1, have: 9000 } }), result(2), result(3, { community: { want: 1, have: 400 } }),
    result(4, { master_id: 9, title: "Other - Thing", community: { want: 1, have: 5 } }),
  ]);
  assert.deepEqual(got.map((g) => [g.best.id, g.others.map((o) => o.id)]), [[3, [2, 1]], [4, []]]);
  const mine = records([result(2), result(3, { user_data: { in_collection: true } }), result(4, { community: { have: 9999 } })]);
  assert.equal(mine[0].best.id, 3); // the one you own
  const read = records([result(2, { catno: "BST 84195", community: { have: 900 } }), result(3, { catno: "BLP-4195", community: { have: 5 } })], "BLP 4195");
  assert.equal(read[0].best.id, 3); // the number on the label says which
  assert.deepEqual(records([]), []);
});

test("what you typed: a barcode, a catalogue number or words", () => {
  assert.deepEqual(askFor("8 88837 16861 8"), { barcode: "888837168618" });
  assert.deepEqual(askFor(" BLP 4195 "), { catno: "BLP 4195" });
  assert.deepEqual(askFor("WARPLP92"), { catno: "WARPLP92" });
  assert.deepEqual(askFor("88883716861"), { catno: "88883716861" });
  assert.deepEqual(askFor("Burial Untrue"), { q: "Burial Untrue" });
  assert.deepEqual(askFor("808 State"), { q: "808 State" });
  assert.equal(askFor("  "), null);
});

test("catalogue numbers among the words on a label", () => {
  const lines = ["BLUE NOTE", "STEREO 33 1/3 RPM", "BLP 4195", "SIDE 1", "MAIDEN VOYAGE", "A1", "P 1965 LIBERTY RECORDS", "LC 0133", "MADE IN USA 1966"].map((text) => ({ text, conf: 85 }));
  assert.equal(catnosIn(lines)[0], "BLP 4195");
  assert.ok(!catnosIn(lines).some((c) => /^(LC|A1|P |USA|RPM)/.test(c)));
  assert.equal(catnosIn([{ text: "WARPLP92 (P)+(C) 2001", conf: 90 }])[0], "WARPLP92");
  assert.equal(catnosIn([{ text: "cat no. HYP 004", conf: 70 }])[0], "HYP 004");
  assert.equal(catnosIn([{ text: "R-1234567 distributed", conf: 70 }])[0], "R-1234567");
  assert.deepEqual(catnosIn([{ text: "Just some words", conf: 90 }]), []);
});

test("knows the right record from what's printed on it", () => {
  const lines = [{ text: "HERBIE HANC0CK" }, { text: "Maiden Voyage" }, { text: "BLP 4195" }];
  assert.ok(seenOn({ artist: "Herbie Hancock", title: "Maiden Voyage" }, lines) > 0.9);
  assert.ok(seenOn({ artist: "Some Band", title: "Other Record" }, lines) < 0.2);
  assert.equal(wordsIn([{ text: "Maiden Voyage", conf: 90, size: 40 }, { text: "all rights reserved", conf: 90, size: 8 }, { text: "Herbie Hancock", conf: 90, size: 50 },
    { text: "~|~", conf: 90, size: 90 }, { text: "Side one", conf: 90, size: 20 }]), "maiden voyage herbie hancock side one");
});

const track = (name, artist, over = {}) => ({ id: name, name, artists: [artist], album: name, albumArtists: [artist], albumType: "single", playlist: "p1", addedAt: 1, ...over });
const card = cardOf({
  id: 7, title: "Dance Party", artists: [{ name: "Various" }], labels: [{ name: "Label (3)", catno: "L 1" }], formats: [{ name: "Vinyl", descriptions: ["LP", "Comp"] }],
  tracklist: [{ type_: "heading", title: "Side A" }, { type_: "track", position: "A1", title: "Smoke Rings (Extended Mix)", artists: [{ name: "Jonny Nash (2)" }] },
    { type_: "track", position: "A2", title: "Nothing You Know", artists: [{ name: "Nobody" }] }, { type_: "track", position: "B1", title: "Smoke Rings", artists: [{ name: "Another Band" }] }],
  lowest_price: 12.5, num_for_sale: 3, community: { want: 4, have: 2 },
}, "GBP");

test("a release's page, tidied, and your songs on it", () => {
  assert.deepEqual([card.artist, card.label, card.format, card.tracks.length], ["Various", "Label", "Vinyl, LP, Comp", 3]);
  assert.deepEqual([card.stats.lowest, card.stats.forSale], [{ value: 12.5, currency: "GBP" }, 3]);
  const idx = buildIndex([track("Smoke Rings", "Jonny Nash"), track("Smoke Rings", "Jonny Nash", { playlist: "p2", album: "LP" }), track("Elsewhere", "Nobody")]);
  assert.deepEqual(songsOn(card, idx), [{ pos: "A1", title: "Smoke Rings (Extended Mix)", name: "Smoke Rings", playlists: ["p1", "p2"] }]);
  assert.deepEqual(songsOn(card, null), []);
  assert.deepEqual(cardOf({ id: 1 }, "GBP").tracks, []);
});

test("prices as people type them", () => {
  assert.deepEqual(["12", "£12.50", "12,5", "kr 1 200", "1,200", "", "free"].map(priceOf), [12, 12.5, 12.5, 1200, 1200, 0, 0]);
});

test("what to do with it", () => {
  const word = (x) => { const v = verdictOf(x); return `${v.word}/${v.tone}`; };
  assert.equal(word({}), "Not one of yours/no");
  assert.equal(word({ own: "this", songs: 3, price: "good" }), "You've got it/stop");
  assert.equal(word({ own: "other", songs: 3 }), "You've got it/stop");
  assert.equal(word({ own: "other", want: "this" }), "You want this/go"); // you want this pressing as well
  assert.equal(word({ songs: 2, price: "good" }), "Buy it/go");
  assert.equal(word({ record: true, price: "fair" }), "Buy it/go");
  assert.equal(word({ want: "other", price: "high" }), "Too dear/no");
  assert.equal(word({ djs: ["Macca"], price: "fair" }), "Have a listen/listen");
  assert.equal(word({ djs: ["Macca"], price: "high" }), "Too dear/no");
  assert.equal(word({ artist: "Burial" }), "Have a listen/listen");
  assert.equal(word({ profit: true, price: "good" }), "Buy to sell/go");
  assert.equal(verdictOf({ djs: ["Macca", "Luke Una", "Charlie Bones"] }).why, "Macca and 2 more of your DJs played it.");
  assert.equal(verdictOf({ songs: 2 }).why, "2 of your songs are on it.");
  // It only says what it checked.
  assert.equal(verdictOf({}).why, "It isn't on your playlists or wantlist, and your DJs haven't played it.");
  assert.deepEqual(verdictOf({ unread: ["playlists"] }), { word: "Not sure yet", tone: "no", why: "It isn't on your wantlist, and your DJs haven't played it. Not checked yet: your playlists." });
  assert.deepEqual(verdictOf({ unread: ["djs"] }), { word: "Not one of yours", tone: "no", why: "It isn't on your playlists or wantlist. Not checked yet: your DJs' shows." });
  assert.equal(verdictOf({ unread: ["playlists", "wants", "djs", "owned"] }).why, "Not checked yet: your playlists, your wantlist and your DJs' shows.");
  assert.equal(verdictOf({ songs: 1, unread: ["owned"] }).why, "It's on your playlists. Not checked yet: your collection.");
  assert.equal(verdictOf({ profit: true, unread: ["playlists"] }).why, "Well under its price on Discogs.");
});
