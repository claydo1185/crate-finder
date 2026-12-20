import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalize, cleanTitle, titleKey, artistParts, similarity, buildIndex, matchListing,
  matchInventory, summarize, usernameGuesses, parseDiscogsShop, siteDomain, sortBy, listingSortValue, SORTS,
  FORMATS, formatKind, inFormat, buildWantIndex, matchWant, searchTerms, searchText, searchMatches,
} from "../js/match.js";
import * as matchExports from "../js/match.js";

const T = (name, artists, album, extra = {}) => ({
  name, artists, album, albumArtists: extra.albumArtists || artists, albumType: extra.type || "album",
  playlist: extra.playlist || "Circuits",
});

test("normalize and titles", () => {
  assert.equal(normalize("The Beatles"), "beatles");
  assert.equal(normalize("Beyoncé"), "beyonce");
  assert.equal(normalize("Simon & Garfunkel"), "simon and garfunkel");
  assert.equal(normalize("坂本龍一"), "坂本龍一");
  assert.equal(cleanTitle("Abbey Road (Remastered 2019)"), "Abbey Road");
  assert.equal(cleanTitle("Nevermind - 20th Anniversary Edition"), "Nevermind");
  assert.equal(cleanTitle("(What's the Story) Morning Glory?"), "(What's the Story) Morning Glory?");
  assert.equal(titleKey("Timeless EP"), titleKey("Timeless"));
  assert.equal(titleKey("Space Babe E.P."), "space babe");
});

test("artist parts split collaborations but keep group names", () => {
  assert.deepEqual(artistParts("Hardsoul Feat. Ron Carroll"), ["Hardsoul Feat. Ron Carroll", "Hardsoul", "Ron Carroll"]);
  assert.ok(artistParts("Louie Vega & The Martinez Brothers").includes("Louie Vega & The Martinez Brothers"));
  assert.deepEqual(artistParts("Nirvana (2)"), ["Nirvana"]);
  assert.deepEqual(artistParts("Prince*"), ["Prince"]);
});

test("similarity basics", () => {
  assert.equal(similarity("", ""), 0);
  assert.equal(similarity("Rumours", "rumours"), 1);
  assert.ok(similarity("Rumours", "Tusk") < 0.3);
  assert.ok(similarity("Back Together", "Back Together (Remix)") >= 0.8);
});

test("similarity remembers bigrams without changing a score", () => {
  // The scores as worked out before bigrams were remembered: string pairs, counted afresh each time.
  const bigrams = (s) => {
    const m = new Map();
    for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) || 0) + 1);
    return m;
  };
  const before = (a, b) => {
    if (!a || !b) return 0;
    if (a === b) return 1;
    let score = 0;
    if (a.length >= 2 && b.length >= 2) {
      const A = bigrams(a), B = bigrams(b);
      let inter = 0;
      for (const [k, v] of A) if (B.get(k)) inter += Math.min(v, B.get(k));
      score = (2 * inter) / (a.length - 1 + (b.length - 1));
    }
    if (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a))) score = Math.max(score, 0.8);
    return score;
  };
  const words = ["aaaa", "aa", "abab", "baba", "a", "ab", "ba", "nana", "banana", "坂本龍一", "坂本", "😀x", "😀y",
    "moodymann", "moody mann", "back together", "back together remix", "kerri chandler", "kerri", "e", ""];
  for (const a of words) for (const b of words) assert.equal(matchExports.similarityNorm(a, b), before(a, b), `${a} / ${b}`);
  // Again after the remembered bigrams have filled up and been cleared.
  for (let i = 0; i < 60_000; i++) matchExports.similarityNorm(`x${i}`, "xy");
  for (const a of words) for (const b of words) assert.equal(matchExports.similarityNorm(a, b), before(a, b), `${a} / ${b}`);
});

const tracks = [
  T("We Are The Magic", ["WheelUP"], "We Are The Magic"),
  T("Back Together", ["Hardsoul", "Ron Carroll"], "Back Together", { albumArtists: ["Hardsoul"], type: "single" }),
  T("Glutes", ["Patrice Bäumel"], "Glutes", { type: "single" }),
  T("Raindrops (Edit)", ["Pearson Sound"], "Raindrops", { type: "single" }),
  T("Some Song", ["Pearson Sound"], "Other Thing", { type: "single", playlist: "Mixed Bag" }),
  T("Track 1", ["Various Artists"], "Pulp Fiction (Music From The Motion Picture)", { albumArtists: ["Various Artists"] }),
  T("Feel It", ["Unknown Artist"], "Bootleg"),
];
const index = buildIndex(tracks);

test("index counts artists and skips non-artists", () => {
  assert.equal(index.artists.get("pearson sound").songs, 2);
  assert.deepEqual([...index.artists.get("pearson sound").playlists].sort(), ["Circuits", "Mixed Bag"]);
  assert.ok(!index.artists.has("unknown artist"));
  assert.ok(!index.artists.has("various artists"));
});

test("exact record matches", () => {
  let m = matchListing({ artist: "WheelUP", title: "We Are The Magic" }, index);
  assert.equal(m.kind, "record"); assert.ok(m.sure);
  m = matchListing({ artist: "Hardsoul Feat. Ron Carroll", title: "Back Together" }, index);
  assert.equal(m.kind, "record");
  assert.equal(m.matched, "Back Together");
  m = matchListing({ artist: "Patrice Bäumel", title: "Glutes EP" }, index);
  assert.equal(m.kind, "record");
  m = matchListing({ artist: "Various", title: "Pulp Fiction (Music From The Motion Picture)" }, index);
  assert.equal(m.kind, "record");
});

test("a single from an album names the song you play", () => {
  const idx = buildIndex([
    T("Silly Love Songs - 2014 Remaster", ["Wings"], "Wings At The Speed Of Sound (Archive Collection)"),
    T("Let 'Em In - 2014 Remaster", ["Wings"], "Wings At The Speed Of Sound (Archive Collection)"),
  ]);
  const m = matchListing({ artist: "Wings (2)", title: "Let 'Em In" }, idx);
  assert.equal(m.kind, "record");
  assert.equal(m.matched, "Let 'Em In");
});

test("other versions of a song are possible matches", () => {
  const idx = buildIndex([T("A Dreams A Dream - Ron Trent Refix", ["Soul II Soul", "Ron Trent"], "A Dreams A Dream (Ron Trent Refix)",
    { type: "single" })]);
  const m = matchListing({ artist: "Soul II Soul", title: "A Dreams A Dream" }, idx);
  assert.equal(m.kind, "record");
  assert.equal(m.sure, false);
});

test("artist matches and non-matches", () => {
  let m = matchListing({ artist: "Pearson Sound", title: "Something Else Entirely" }, index);
  assert.deepEqual(m, { kind: "artist", artistKey: "pearson sound" });
  assert.equal(matchListing({ artist: "Unknown Artist", title: "Feel It" }, index), null);
  assert.equal(matchListing({ artist: "Various", title: "Disco Hits" }, index), null);
  assert.equal(matchListing({ artist: "Simply Red", title: "Stars" }, index), null);
  // short guest names don't count, whole credits do
  const idx2 = buildIndex([T("Recognise", ["Arfa", "Joe"], "Recognise", { type: "single" })]);
  assert.equal(matchListing({ artist: "Tony Yayo Feat. Joe", title: "Curious" }, idx2), null);
  assert.deepEqual(matchListing({ artist: "Joe", title: "My Name Is Joe" }, idx2), { kind: "artist", artistKey: "joe" });
  // same title, wrong artist
  assert.equal(matchListing({ artist: "Someone Else", title: "We Are The Magic" }, index), null);
});

test("matchInventory groups and summarize sorts", () => {
  const listings = [
    { id: 1, seller: "s", artist: "Pearson Sound", title: "A", price: { value: 9 } },
    { id: 2, seller: "s", artist: "Pearson Sound", title: "B", price: { value: 4 } },
    { id: 3, seller: "s", artist: "WheelUP", title: "We Are The Magic", price: { value: 35 } },
    { id: 3, seller: "s", artist: "WheelUP", title: "We Are The Magic", price: { value: 35 } }, // duplicate
    { id: 4, seller: "s", artist: "Nobody", title: "Nothing", price: { value: 1 } },
  ];
  const res = summarize(matchInventory(listings, index));
  assert.equal(res.records.length, 1);
  assert.equal(res.artists.length, 1);
  assert.deepEqual(res.artists[0].listings.map((l) => l.id), [2, 1]); // cheapest first
});

test("shop linking helpers", () => {
  assert.equal(siteDomain("https://www.snickarsrecords.com/"), "snickarsrecords.com");
  assert.equal(siteDomain("recordmania.se"), "recordmania.se");
  const g = usernameGuesses("Snickars Records", "https://www.snickarsrecords.com/");
  assert.ok(g.map((x) => x.toLowerCase()).includes("snickarsrecords"));
  assert.ok(usernameGuesses("Record Mania", "https://recordmania.se").includes("recordmania.se"));
  assert.ok(usernameGuesses("Fade Records", "https://www.fade.se/").map((x) => x.toLowerCase()).includes("fade-records"));
  assert.equal(parseDiscogsShop("https://www.discogs.com/seller/recordmania.se/profile"), "recordmania.se");
  assert.equal(parseDiscogsShop("https://www.discogs.com/user/RecordManiaSweden"), "RecordManiaSweden");
  assert.equal(parseDiscogsShop("https://www.discogs.com/sell/list?seller=Fade-records"), "Fade-records");
  assert.equal(parseDiscogsShop("snickarsrecords"), "snickarsrecords");
  assert.equal(parseDiscogsShop("not a link at all"), null);
});

test("index remembers when songs were last added", () => {
  const idx = buildIndex([
    { ...T("Glutes", ["Patrice Bäumel"], "Glutes", { type: "single" }), addedAt: 100 },
    { ...T("Glutes - Edit", ["Patrice Bäumel"], "Glutes", { type: "single", playlist: "Run" }), addedAt: 300 },
    { ...T("Other", ["Patrice Bäumel"], "Other"), addedAt: 200 },
  ]);
  assert.equal(idx.artists.get("patrice baumel").addedAt, 300);
  assert.equal(idx.records.find((r) => r.title === "Glutes").addedAt, 300);
  assert.equal(idx.records.find((r) => r.title === "Other").addedAt, 200);
});

test("sorting: directions, unknowns last, human string order", () => {
  const ls = [
    { id: 1, artist: "The Beatles", title: "Side 10", year: 1969, price: { value: 30 } },
    { id: 2, artist: "Abba", title: "side 2", year: 0, price: { value: 5 } },
    { id: 3, artist: "Chic (2)", title: "C'est Chic", year: 1978, price: null },
  ];
  const ids = (by, desc = SORTS[by].desc) => sortBy(ls, (l) => listingSortValue(l, by), { desc }).map((l) => l.id);
  assert.deepEqual(ids("price"), [2, 1, 3]); // cheapest first, no price last
  assert.deepEqual(ids("price", true), [1, 2, 3]); // dearest first, no price still last
  assert.deepEqual(ids("year"), [3, 1, 2]); // newest first, unknown year last
  assert.deepEqual(ids("artist"), [2, 1, 3]); // Abba, (The) Beatles, Chic
  assert.deepEqual(ids("title"), [3, 2, 1]); // C'est Chic, side 2, Side 10
  assert.deepEqual(sortBy([{ t: 5 }, { t: 9 }, { t: 0 }], (x) => x.t || null, { desc: true }).map((x) => x.t), [9, 5, 0]);
});

test("formats: Discogs format strings sorted into vinyl sizes, CD, cassette and other", () => {
  const kind = (f) => { const k = formatKind(f); return k.size ? `${k.kind}:${k.size}` : k.kind; };
  assert.equal(kind("LP, Album"), "vinyl:lp");
  assert.equal(kind("2xLP, Comp"), "vinyl:lp");
  assert.equal(kind("Box + 3xLP"), "vinyl:lp");
  assert.equal(kind('12", Promo'), "vinyl:12");
  assert.equal(kind('2x12", Promo'), "vinyl:12");
  assert.equal(kind('7", Single'), "vinyl:7");
  assert.equal(kind('10"'), "vinyl:10");
  assert.equal(kind('Flexi, 7"'), "vinyl:7");
  assert.equal(kind("CD, Album"), "cd");
  assert.equal(kind('CD, Single, 3"'), "cd"); // the 3" is the disc, not a record
  assert.equal(kind("CDr"), "cd");
  assert.equal(kind("Cass, Album"), "cassette");
  assert.equal(kind('Shellac, 10"'), "other"); // 78s
  assert.equal(kind('Laserdisc, 12"'), "other");
  assert.equal(kind("DVD"), "other");
  assert.equal(kind(""), "other");

  assert.ok(inFormat('7", Single', "vinyl"));
  assert.ok(inFormat('7", Single', "7"));
  assert.ok(!inFormat('7", Single', "lp"));
  assert.ok(!inFormat("CD, Album", "vinyl"));
  assert.ok(inFormat("CD, Album", "all"));
  assert.deepEqual(FORMATS.map(([k]) => k), ["all", "vinyl", "lp", "12", "10", "7", "cd", "cassette", "other"]);
});

test("previews: the song you play, by the right artist", () => {
  const { pickPreview } = matchExports;
  const results = [
    { trackName: "Folsom Prison Blues", artistName: "Johnny Cash Tribute Band", collectionName: "Hits", previewUrl: "https://a/1" },
    { trackId: 2, trackName: "Folsom Prison Blues (Live)", artistName: "Johnny Cash", collectionName: "At Folsom Prison (Live)", previewUrl: "https://a/2", trackViewUrl: "https://www.deezer.com/track/2" },
    { trackName: "Ring of Fire", artistName: "Johnny Cash", collectionName: "Ring of Fire", previewUrl: "https://a/3" },
  ];
  const song = pickPreview(results, { song: "Folsom Prison Blues", artist: ["Johnny Cash"] });
  assert.equal(song.url, "https://a/2");
  assert.equal(song.link, "https://www.deezer.com/track/2");
  assert.equal(song.id, 2);
  assert.equal(pickPreview(results, { song: "Hurt", artist: "Johnny Cash" }), null);
});

test("previews: a track from the record, or a single named like it", () => {
  const { pickPreview } = matchExports;
  const album = [
    { trackName: "Jellybones", artistName: "The Unicorns", collectionName: "Other Album", previewUrl: "https://a/0" },
    { trackName: "Tuff Ghost", artistName: "The Unicorns", collectionName: "Who Will Cut Our Hair When We're Gone? (Remastered)", previewUrl: "https://a/1" },
    { trackName: "The Clap", artistName: "The Unicorns", collectionName: "Who Will Cut Our Hair When We're Gone? (Remastered)", previewUrl: "https://a/2" },
  ];
  assert.equal(pickPreview(album, { title: "Who Will Cut Our Hair When We're Gone?", artist: "Unicorns, The" })?.url, "https://a/1");
  const single = [
    { trackName: "Playbox", artistName: "Purple Disco Machine", collectionName: "Exotica", previewUrl: "https://b/1" },
    { trackName: "Playbox", artistName: "Purple Disco Machine", collectionName: "Playbox - Single", previewUrl: "https://b/2" },
  ];
  assert.equal(pickPreview(single, { title: "Playbox", artist: "Purple Disco Machine" }).url, "https://b/2");
  // Discogs' "(2)" and "*" don't get in the way; no preview URL means no preview.
  assert.equal(pickPreview(single, { title: "Playbox", artist: "Purple Disco Machine (2)" })?.url, "https://b/2");
  assert.equal(pickPreview([{ ...single[1], previewUrl: "" }], { title: "Playbox", artist: "Purple Disco Machine" }), null);
});

test("previews: duets and Discogs' artist spellings", () => {
  const { pickPreview } = matchExports;
  const r = [{ trackName: "Jackson", artistName: "Johnny Cash & June Carter", collectionName: "Carryin' On", previewUrl: "https://c/1" }];
  assert.equal(pickPreview(r, { song: "Jackson", artist: "June Carter" })?.url, "https://c/1");
  assert.equal(pickPreview(r, { song: "Jackson", artist: "Johnny Cash*" })?.url, "https://c/1");
});

test("wantlist: the pressing you want, and other pressings of the same record", () => {
  const idx = buildWantIndex([
    { id: 36995, artist: "Herbert", names: ["Matthew Herbert", "Herbert"], title: "Bodily Functions", year: 2001, format: "3×Vinyl" },
    { id: 249504, artist: "Nirvana (2)", names: ["Nirvana (2)"], title: "Nevermind" },
    { id: 777, artist: "Various", names: ["Various"], title: "Sound System Culture" },
    { id: 888, artist: "Unknown Artist", names: ["Unknown Artist"], title: "Untitled" },
  ]);
  assert.equal(idx.size, 4);
  const sure = matchWant({ releaseId: 36995, artist: "Herbert", title: "Bodily Functions" }, idx);
  assert.equal(sure.exact, true);
  assert.equal(sure.want.year, 2001);
  // Another pressing: the shop lists it under the artist's full name, with an edition note.
  const other = matchWant({ releaseId: 1, artist: "Matthew Herbert", title: "Bodily Functions (Remastered)" }, idx);
  assert.equal(other.exact, false);
  assert.equal(other.want.id, 36995);
  assert.equal(matchWant({ releaseId: 2, artist: "Nirvana", title: "Nevermind" }, idx)?.exact, false); // Discogs' "(2)" goes
  assert.equal(matchWant({ releaseId: 3, artist: "Herbert", title: "Around The House" }, idx), null); // another record
  assert.equal(matchWant({ releaseId: 4, artist: "Someone Else", title: "Nevermind" }, idx), null); // same title, other artist
  assert.equal(matchWant({ releaseId: 5, artist: "Various", title: "Sound System Culture" }, idx)?.exact, false);
  assert.equal(matchWant({ releaseId: 6, artist: "Unknown Artist", title: "Untitled" }, idx), null); // every white label
  assert.equal(matchWant({ releaseId: 888, artist: "Unknown Artist", title: "Untitled" }, idx)?.exact, true); // unless it's that one
  assert.equal(matchWant({ releaseId: null, artist: "Nirvana", title: "Nevermind" }, idx)?.exact, false); // webshop, release not known yet
});

test("record search finds artist, title, label and catalogue number", () => {
  const l = { artist: "Burial", title: "Untrue", label: "Hyperdub", catno: "HDBLP 002" };
  const finds = (q, listing = l) => searchMatches(searchText(listing), searchTerms(q));
  assert.deepEqual(searchTerms("The Burial – Untrue"), ["burial", "untrue"]);
  assert.ok(finds("burial"));
  assert.ok(finds("burial untrue"));
  assert.ok(finds("Untrue BURIAL")); // any order, any case
  assert.ok(finds("unt")); // the start of a word
  assert.ok(!finds("rue")); // but not the middle of one
  assert.ok(finds("hyperdub"));
  assert.ok(finds("hdblp002")); // catalogue number without its space
  assert.ok(finds("hdblp 002"));
  assert.ok(finds("002"));
  assert.ok(!finds("burial kindred")); // every word has to be there
  assert.ok(!finds(""));
  assert.ok(!finds("the"));
  assert.ok(finds("smiths queen", { artist: "The Smiths", title: "The Queen Is Dead", label: "Rough Trade", catno: "ROUGH 96" }));
  assert.ok(finds("beyonce", { artist: "Beyoncé", title: "Lemonade", label: "", catno: "none" }));
  assert.ok(!finds("none", { artist: "X", title: "Y", label: "", catno: "none" })); // "none" isn't a catalogue number
  assert.ok(finds("lp002", l)); // digits can be anywhere in the catalogue number
});

test("a DJ's track misspelt in their list is still found by My shops' search", () => {
  const { stockQuery, cleanTitle: clean } = matchExports;
  // Luke Una's list says "Eagles Pray"; the record is Eagles Prey's. The record match forgives it...
  const song = { artist: "Eagles Pray", title: "Tonto's Drum" };
  const idx = buildIndex([T(song.title, [song.artist], song.title, { type: "single" })]);
  const a = { artist: "Eagles Prey", title: "Tonto's Drum", label: "Gems", catno: "GEMS004", seller: "a", id: 1 };
  const b = { artist: "Eagles Prey (2)", title: "Tonto's Drum (Remixes)", label: "Gems", catno: "GEMS 004", seller: "b", id: 2 };
  assert.equal(matchListing(a, idx)?.sure, true);
  // ...but the search wants every word, so the DJ's spelling finds neither copy. The shops' spelling finds both.
  const finds = (q, l) => searchMatches(searchText(l), searchTerms(q));
  assert.ok(!finds(`${song.artist} ${clean(song.title)}`, a));
  const q = stockQuery(song, [a, b]);
  assert.equal(q, "Eagles Prey Tonto's Drum");
  assert.ok(finds(q, a) && finds(q, b));
  // Spelt the same, the DJ's own words are kept.
  assert.equal(stockQuery({ artist: "Burial", title: "Untrue" }, [{ artist: "Burial", title: "Untrue", label: "Hyperdub", catno: "HDBLP002" }]), "Burial Untrue");
});

test("Spotify: the song itself, the right version of it, or a song from the record", () => {
  const { pickSpotifySong } = matchExports;
  const t = (id, name, artists, album) => ({ id, name, artists: artists.map((a) => ({ name: a })), album: { name: album, uri: `spotify:album:${album}` } });
  const tracks = [
    t("1", "Promised Land", ["Style Council"], "Covers"),
    t("2", "Promised Land - Club Mix", ["Joe Smooth"], "Promised Land"),
    t("3", "Promised Land", ["Joe Smooth", "Anthony Thomas"], "House Classics"),
    t("4", "Purple Haze", ["Joe Smooth"], "Promised Land"),
  ];
  assert.equal(pickSpotifySong(tracks, { song: "Promised Land", artist: "Joe Smooth" }).id, "3");
  assert.equal(pickSpotifySong(tracks, { song: "Promised Land (Club Mix)", artist: ["Joe Smooth"] }).id, "2");
  assert.deepEqual(pickSpotifySong(tracks, { title: "Promised Land", artist: "Joe Smooth (2)" }),
    { id: "2", name: "Promised Land - Club Mix", album: "spotify:album:Promised Land", image: "" });
  assert.equal(pickSpotifySong(tracks, { song: "Promised Land", artist: "Someone Else" }), null); // not a cover
  assert.equal(pickSpotifySong(tracks, { title: "Rejoice", artist: "Joe Smooth" }), null);
  assert.equal(pickSpotifySong([null, { id: "", name: "x" }], { song: "x", artist: "y" }), null);
  assert.equal(pickSpotifySong(undefined, { song: "x", artist: "y" }), null);
});
