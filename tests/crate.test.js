import test from "node:test";
import assert from "node:assert/strict";
import { showLink, showsOf, songsOf, sortSongs, songText, credits, clock } from "../js/crate.js";
import { ntsEpisodes, ntsTracks, mixcloudEpisodes, asRecord, tracksOf } from "../js/djs.js";
import { buildIndex, recordKey, searchMatches, searchTerms } from "../js/match.js";

const SHANTI = { source: "nts", slug: "shanticeleste", name: "Shanti Celeste" };
const MACCA = { source: "nts", slug: "macca", name: "Macca" };
const t = (artist, title, more = {}) => ({ artist, title, ...more });
const pairs = [
  { dj: SHANTI, data: { shows: [
    { id: "dec-3", date: 300, name: "Shanti Celeste", art: "https://x/a.jpg", genres: ["House"], tracks: [t("Fresh And Low", "No Going Back", { at: 170, isrc: "UKPLG1800006" }), t("Unknown Artist", "Unknown Track")] },
    { id: "nov-5", date: 200, name: "Shanti Celeste w/ Zouzibabe", tracks: [t("Hector", "La Buena Onda"), t("FRESH AND LOW", "No going back")] },
    { id: "oct-8", date: 100, name: "No tracklist yet", tracks: [] },
  ] } },
  { dj: MACCA, data: { shows: [{ id: "nov-28", date: 250, name: "One Glove", tracks: [t("Hector", "La Buena Onda"), t("Larry Heard", "Alien")] }] } },
  { dj: { source: "pasted", slug: "x", name: "X" }, data: null },
];

test("shows from every DJ, newest first, without empty ones or tracks nobody named", () => {
  const shows = showsOf(pairs);
  assert.deepEqual(shows.map((s) => [s.djName, s.date, s.tracks.length]), [["Shanti Celeste", 300, 1], ["Macca", 250, 2], ["Shanti Celeste", 200, 2]]);
  assert.deepEqual([shows[0].key, shows[0].art, shows[0].genres], ["dj:nts:shanticeleste/dec-3", "https://x/a.jpg", ["House"]]);
  assert.equal(shows[0].link.href, "https://www.nts.live/shows/shanticeleste/episodes/dec-3");
});

test("each song once, with every show it's from", () => {
  const songs = songsOf(showsOf(pairs));
  assert.deepEqual(songs.map((s) => s.title), ["No Going Back", "La Buena Onda", "Alien"]);
  assert.deepEqual(songs[0].plays.map((p) => [p.show.date, p.at]), [[300, 170], [200, null]]);
  assert.equal(songs[0].isrc, "UKPLG1800006");
  assert.deepEqual(songs[1].djs, ["Macca", "Shanti Celeste"]);
  assert.deepEqual(sortSongs(songs, "most").map((s) => s.title), ["La Buena Onda", "No Going Back", "Alien"]); // two DJs beat one
  assert.deepEqual(sortSongs(songs, "az").map((s) => s.artist), ["Fresh And Low", "Hector", "Larry Heard"]);
  const find = (q) => songs.filter((s) => searchMatches(songText(s), searchTerms(q))).map((s) => s.title);
  assert.deepEqual([find("zouzi"), find("heard al"), find("xyz")], [["No Going Back", "La Buena Onda"], ["Alien"], []]);
});

test("a song finds its record in the DJs' index, for what's in your shops", () => {
  const index = buildIndex(tracksOf(MACCA, pairs[1].data));
  assert.ok(index.records.some((r) => r.key === recordKey(asRecord(t("Larry Heard", "Alien")))));
});

test("where each show is on the web", () => {
  const mc = { source: "mixcloud", slug: "lukeuna", name: "Luke Una" };
  assert.deepEqual(showLink(mc, { id: "/lukeuna/a/" }), { href: "https://www.mixcloud.com/lukeuna/a/", label: "Mixcloud" });
  assert.equal(showLink(mc, { id: "mixesdb:624141", mixesdb: true }).href, "https://www.mixesdb.com/w/index.php?curid=624141");
  assert.deepEqual(showLink(mc, { id: "mix:youtube:3fR-Qe-5jmI", pasted: true, credit: "https://ryser.id/s/4d0f" }),
    { href: "https://ryser.id/s/4d0f", label: "ryser.id" });
  assert.deepEqual(showLink(mc, { id: "mix:youtube:vdE9kFL7aJE", pasted: true }), { href: "https://www.youtube.com/watch?v=vdE9kFL7aJE", label: "YouTube" });
  assert.equal(showLink(mc, { id: "mix:on.soundcloud.com/abc", pasted: true, url: "https://on.soundcloud.com/AbC" }).href, "https://on.soundcloud.com/AbC");
  assert.equal(showLink(mc, { id: "pasted:1", pasted: true }), null);
});

test("NTS's and Mixcloud's details: artwork, genres, when a track came and its recording's code", () => {
  const [ep] = ntsEpisodes({ results: [{ episode_alias: "a", broadcast: "2026-12-03T13:00:00Z", name: "A ", genres: [{ value: "House" }], media: { picture_medium: "https://m/400.jpg" } }] });
  assert.deepEqual(ep, { id: "a", date: Date.parse("2026-12-03T13:00:00Z"), name: "A", art: "https://m/400.jpg", genres: ["House"] });
  assert.deepEqual(ntsTracks({ results: [{ artist: "A", title: "B", offset: 0, isrc_id: "X1" }, { artist: "C", title: "D", offset: null, offset_estimate: 60, isrc_id: null }] }),
    [{ artist: "A", title: "B", at: 0, isrc: "X1" }, { artist: "C", title: "D", at: 60 }]);
  assert.equal(mixcloudEpisodes({ data: [{ key: "/a/b/", pictures: { large: "https://p/300" }, tags: [{ name: "Disco" }] }] })[0].art, "https://p/300");
});

test("names filed by surname, and times", () => {
  assert.deepEqual(credits("Cabana, Sasha"), ["Cabana, Sasha", "Sasha Cabana"]);
  assert.deepEqual(credits("Simon & Garfunkel"), ["Simon & Garfunkel"]);
  assert.deepEqual([clock(170), clock(3754), clock(0), clock(null)], ["2:50", "1:02:34", "0:00", ""]);
});
