import { test } from "node:test";
import assert from "node:assert/strict";
import { isFanList, nameDate, stationShows, playlistSongs, fanPicks, playlistSearches, albumCopy, DUMP } from "../js/fanlists.js";
import { showsOf, showLink } from "../js/crate.js";

test("a fans' playlist is one named after the DJ", () => {
  assert.equal(isFanList({ name: "Luke Una WWFM " }, "Luke Una"), true);
  assert.equal(isFanList({ name: "Luke Unabomber Worldwide" }, "Luke Una"), true); // his old name starts with his name
  assert.equal(isFanList({ name: "LUKE UNA | É SOUL" }, "Luke Una"), true);
  assert.equal(isFanList({ name: "UnaBomber Pt2 " }, "Luke Una"), false);
  assert.equal(isFanList({ name: "Fluke Unanimous" }, "Luke Una"), false); // not just letters in a row
  assert.equal(isFanList({ name: "Macca's picks" }, "Macca"), false); // one word is too common to go on
  assert.equal(isFanList(null, "Luke Una"), false);
});

test("a show's date comes from its name, however the year's written", () => {
  assert.equal(nameDate("Luke Una // 09-12-26"), Date.UTC(2026, 11, 9, 12));
  assert.equal(nameDate("Luke Una // 28-10-2022"), Date.UTC(2022, 9, 28, 12));
  assert.equal(nameDate("Luke Una // 12.11.2025"), Date.UTC(2025, 10, 12, 12));
  assert.ok(Number.isNaN(nameDate("Luke Una: Live From The Forest")));
  assert.ok(Number.isNaN(nameDate("Luke Una // 32-13-26")));
});

const upload = (user, name, created, key = `/${user}/${name.toLowerCase().replace(/\W+/g, "-")}/`) => ({
  key, name, created_time: created, user: { username: user }, tags: [{ name: "Jazz" }, { name: "House" }],
});

test("a DJ's radio shows are their uploads on the account that has most of them", () => {
  const results = [
    upload("worldwidefm", "Luke Una // 09-12-26", "2026-12-09T16:30:00Z"),
    upload("Mr_Scruff", "Mr Scruff B2B Luke Una - Hare And Hounds", "2024-12-18T10:00:00Z"),
    upload("worldwidefm", "Luke Una // 14-10-26", "2026-10-15T09:00:00Z"),
    upload("worldwidefm", "Brownswood Basement: Luke Una // 30-11-23", "2023-11-30T20:00:00Z"),
    upload("worldwidefm", "Gilles Peterson // 09-12-26", "2026-12-09T12:00:00Z"), // not his
    upload("worldwidefm", "Luke Una // 14-10-26", "2026-10-15T09:00:00Z"), // the same one twice
  ];
  const shows = stationShows(results, "Luke Una");
  assert.deepEqual(shows.map((s) => s.name), ["Luke Una // 09-12-26", "Luke Una // 14-10-26", "Brownswood Basement: Luke Una // 30-11-23"]);
  assert.equal(shows[1].date, Date.UTC(2026, 9, 14, 12)); // the day it went out, not the day after when it went up
  assert.equal(shows[0].url, "https://www.mixcloud.com/worldwidefm/luke-una-09-12-26/");
  assert.equal(shows[0].id, "fans:/worldwidefm/luke-una-09-12-26/");
  assert.deepEqual(shows[0].genres, ["Jazz", "House"]);
  assert.deepEqual(stationShows(results.slice(0, 2), "Luke Una"), []); // too few to say where his show is
  assert.deepEqual(stationShows(null, "Luke Una"), []);
});

test("a playlist's songs keep when they went in", () => {
  const songs = playlistSongs([{ items: [
    { added_at: "2026-01-16T20:01:00Z", item: { type: "track", name: "The Creator Has a Master Plan", artists: [{ name: "Leon Thomas" }], album: { name: "Spirits Known and Unknown" }, external_ids: { isrc: "USIM10300001" } } },
    { added_at: "2026-01-16T20:02:00Z", track: { name: "Let It Go", artists: [{ name: "Patrick Gibin" }, { name: "Kaidi Tatham" }] } },
    { added_at: "2026-01-16T20:03:00Z", is_local: true, item: { name: "My own file", artists: [{ name: "Me" }] } },
    { added_at: "2026-01-16T20:04:00Z", item: { type: "episode", name: "A podcast", artists: [] } },
    { added_at: null, item: { name: "No date", artists: [{ name: "Someone" }] } },
  ] }]);
  assert.deepEqual(songs, [
    { at: Date.parse("2026-01-16T20:01:00Z"), artist: "Leon Thomas", title: "The Creator Has a Master Plan", album: "Spirits Known and Unknown", isrc: "USIM10300001" },
    { at: Date.parse("2026-01-16T20:02:00Z"), artist: "Patrick Gibin & Kaidi Tatham", title: "Let It Go", album: "" },
  ]);
});

const show = (date, name) => ({ id: `fans:/worldwidefm/${name}/`, date: Date.parse(`${date}T12:00:00Z`), name, url: `https://www.mixcloud.com/worldwidefm/${name}/` });
const song = (when, artist, title) => ({ at: Date.parse(when), artist, title });

test("fans' songs go to the show just before they were added", () => {
  const shows = [show("2025-12-10", "dec"), show("2026-01-14", "jan"), show("2026-02-11", "feb"), show("2026-02-26", "feb2")];
  const santi = { name: "Luke Una WWFM", owner: "Santi", url: "https://open.spotify.com/playlist/santi", songs: [
    song("2025-12-12T10:00:00Z", "Joe Henderson", "Black Narcissus"),
    song("2025-12-16T10:00:00Z", "Larry Heard", "Burning 4 You"),
    song("2026-01-16T09:00:00Z", "Leon Thomas", "The Creator Has a Master Plan"),
    song("2026-01-14T15:30:00Z", "Kenny Rankin", "Berimbau"), // added while it was on
    song("2026-02-18T10:00:00Z", "Crazy P", "If Life Could Be This Way"), // before the second February show
  ] };
  const picks = fanPicks(shows, [santi]);
  assert.deepEqual(picks.map((p) => p.name), ["feb", "jan", "dec"]); // newest first; feb2 had none
  assert.deepEqual(picks[1].tracks, [
    { artist: "Kenny Rankin", title: "Berimbau" }, { artist: "Leon Thomas", title: "The Creator Has a Master Plan" },
  ]); // in the order they were added
  assert.deepEqual(picks[0].fans, [{ name: "Luke Una WWFM", owner: "Santi", url: "https://open.spotify.com/playlist/santi", songs: 1 }]);
  assert.equal(picks[2].url, "https://www.mixcloud.com/worldwidefm/dec/");
});

test("songs added long after a show, before any show, or copied in bulk, go nowhere", () => {
  const shows = [show("2026-01-14", "jan"), show("2026-03-11", "mar")];
  const bulk = Array.from({ length: DUMP + 1 }, (_, i) => song(`2026-03-13T10:${String(i % 60).padStart(2, "0")}:00Z`, `Artist ${i}`, `Song ${i}`));
  const alz = { name: "LUKE UNA | É SOUL", owner: "Alz", url: "https://open.spotify.com/playlist/alz", songs: [
    song("2026-02-20T10:00:00Z", "Barrabas", "Mellow Blow"), // 37 days after January's: a guess too far
    song("2025-12-01T10:00:00Z", "Laid Back", "White Horse"), // before the first show it knows
    ...bulk, // a whole old playlist copied in one day
    song("2026-04-06T10:00:00Z", "Harris & Orr", "Spread Love"), // 26 days after March's
  ] };
  const picks = fanPicks(shows, [alz]);
  assert.deepEqual(picks.map((p) => [p.name, p.tracks.map((t) => t.title)]), [["mar", ["Spread Love"]]]);
});

test("two fans' playlists add up, each song once, and the one with more songs is named first", () => {
  const shows = [show("2026-12-09", "dec")];
  const a = { name: "Luke Una", owner: "emtee1974", url: "u1", songs: [song("2026-12-17T10:00:00Z", "Musique", "Love Massage")] };
  const b = { name: "Luke Una October 2026", owner: "Pink Noodle", url: "u2", songs: [
    song("2026-12-13T10:00:00Z", "Musique", "Love Massage"), song("2026-12-13T10:01:00Z", "Musique", "Keep On Jumpin'"),
  ] };
  const [dec] = fanPicks(shows, [a, b]);
  assert.deepEqual(dec.tracks.map((t) => t.title), ["Love Massage", "Keep On Jumpin'"]);
  assert.deepEqual(dec.fans.map((f) => [f.owner, f.songs]), [["Pink Noodle", 2], ["emtee1974", 1]]);
  assert.deepEqual(fanPicks([], [a]), []);
  assert.deepEqual(fanPicks(shows, []), []);
});

test("in the DJs tab, fans' picks link to the show and say whose they are", () => {
  const dj = { source: "mixcloud", slug: "lukeuna", name: "Luke Una" };
  const picked = { ...show("2026-12-09", "luke-una-09-12-26"), tracks: [{ artist: "Musique", title: "Love Massage" }],
    fans: [{ name: "Luke Una October 2026", owner: "Pink Noodle", url: "https://open.spotify.com/playlist/x", songs: 1 }] };
  assert.deepEqual(showLink(dj, picked), { href: "https://www.mixcloud.com/worldwidefm/luke-una-09-12-26/", label: "Mixcloud" });
  const [s] = showsOf([{ dj, data: { shows: [picked] } }]);
  assert.equal(s.source, "fans");
  assert.equal(s.fans[0].owner, "Pink Noodle");
  const [own] = showsOf([{ dj, data: { shows: [{ id: "/lukeuna/x/", date: 1, name: "Mix", tracks: [{ artist: "A", title: "B" }] }] } }]);
  assert.equal(own.fans, null);
});

test("fans' playlists are searched for by name, and with this year and last, as fans name a month's list", () => {
  assert.deepEqual(playlistSearches("Luke Una", Date.UTC(2027, 0, 5)), [
    { q: "Luke Una", pages: 5 }, { q: "Luke Una 2027", pages: 1 }, { q: "Luke Una 2026", pages: 1 },
  ]);
});

test("a batch that's mostly whole albums is a compilation copied in, not a show's picks", () => {
  const comp = (n, album) => Array.from({ length: n }, (_, i) => ({ artist: `A${i}`, title: `T${i}`, album }));
  const picks = [{ artist: "Norman Connors", title: "Welcome", album: "Slew Foot" }, { artist: "Cro-Magnon", title: "Patchwork Jazz", album: "Joints" }];
  assert.equal(albumCopy([...comp(15, "Luke Una Presents É Soul Cultura, Vol. 2"), ...comp(14, "Luke Una Presents É Soul Cultura"), ...picks]), true);
  assert.equal(albumCopy(picks), false);
  assert.equal(albumCopy([...comp(3, "Slow Motion"), ...picks, ...picks]), false); // three from one record among others is fine
  const shows = [show("2026-03-11", "mar")];
  const alz = { name: "LUKE UNA | É SOUL", owner: "Alz", url: "alz", songs: comp(13, "Luke Una Presents É Soul Cultura, Vol. 3")
    .map((x, i) => ({ ...x, at: Date.parse(`2026-04-06T10:${String(i).padStart(2, "0")}:00Z`) })) };
  const santi = { name: "Luke Una WWFM", owner: "Santi", url: "santi", songs: [song("2026-03-13T10:00:00Z", "Larry Heard", "Burning 4 You")] };
  const [mar] = fanPicks(shows, [alz, santi]);
  assert.deepEqual(mar.tracks.map((t) => t.title), ["Burning 4 You"]);
  assert.deepEqual(mar.fans.map((f) => f.owner), ["Santi"]);
});

test("a playlist that's mostly compilations copied in counts for nothing, even its odd single songs", () => {
  const shows = [show("2026-01-14", "jan"), show("2026-02-26", "feb")];
  const vol = (n, album, day) => Array.from({ length: n }, (_, i) => ({ artist: `A${album.length}${i}`, title: `T${i}`, album, at: Date.parse(`${day}T10:${String(i).padStart(2, "0")}:00Z`) }));
  const borja = { name: "Luke Una Presents É Soul Cultura Vol. 3, 2 & 1", owner: "Borja Alemany", url: "borja", songs: [
    ...vol(15, "Luke Una Presents É Soul Cultura, Vol. 2", "2026-01-30"), ...vol(14, "Luke Una Presents É Soul Cultura", "2026-01-31"),
    song("2026-03-05T10:00:00Z", "Grupo Serenata", "Sodade, Tem Pena D'Mim"),
  ] };
  assert.deepEqual(fanPicks(shows, [borja]), []);
});
