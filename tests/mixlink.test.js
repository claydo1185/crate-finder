import test from "node:test";
import assert from "node:assert/strict";
import {
  mixLink, linkKey, mixesdbForms, readMix, episodeSearch, stationUpload, ryserTracks, onRyser, ryserAnalyse, dueWaits,
} from "../js/mixlink.js";
import { parseTracklist } from "../js/djs.js";

test("links to mixes, as phones and browsers share them", () => {
  const shared = "https://www.mixcloud.com/worldwidefm/luke-una-11-11-26/?utm_medium=share&utm_source=clipboard&utm_content=show";
  assert.deepEqual(mixLink(shared), { site: "mixcloud", url: "https://www.mixcloud.com/worldwidefm/luke-una-11-11-26/", key: "worldwidefm/luke-una-11-11-26/" });
  assert.equal(mixLink(`Listen to this: ${shared}.`).key, "worldwidefm/luke-una-11-11-26/");
  assert.equal(mixLink("mixcloud.com/lukeuna/essential-mix").site, "mixcloud");
  assert.equal(mixLink("https://m.soundcloud.com/ra/mix-1?si=abc").url, "https://soundcloud.com/ra/mix-1");
  assert.equal(mixLink("https://on.soundcloud.com/AbC123").short, true);
  for (const u of ["https://youtu.be/vdE9kFL7aJE?si=x", "https://www.youtube.com/watch?t=3&v=vdE9kFL7aJE", "https://m.youtube.com/watch?v=vdE9kFL7aJE", "https://youtube.com/live/vdE9kFL7aJE"]) {
    assert.equal(mixLink(u)?.id, "vdE9kFL7aJE", u);
  }
  assert.deepEqual(mixLink("https://www.nts.live/shows/macca/episodes/macca-5th-december-2026"),
    { site: "nts", url: "https://www.nts.live/shows/macca/episodes/macca-5th-december-2026", show: "macca", episode: "macca-5th-december-2026" });
  assert.equal(mixLink("https://www.mixesdb.com/w/2025-03-01_-_Luke_Una_-_Essential_Mix").title, "2025-03-01 - Luke Una - Essential Mix");
  // Someone's whole account, a category, and plain text aren't a mix.
  for (const t of ["https://www.mixcloud.com/lukeuna/", "https://www.mixesdb.com/w/Category:Luke_Una", "https://soundcloud.com/ra", "Larry Heard – Alien", "", null]) {
    assert.equal(mixLink(t), null, String(t));
  }
});

test("the same mix's links compare the same", () => {
  assert.equal(linkKey("http://mixcloud.com/LukeUna/Essential-Mix"), linkKey("https://www.mixcloud.com/lukeuna/essential-mix/?x=1"));
  assert.equal(linkKey("https://youtu.be/vdE9kFL7aJE"), linkKey("https://www.youtube.com/watch?v=vdE9kFL7aJE&t=9"));
  assert.notEqual(linkKey("https://soundcloud.com/ra/mix"), linkKey("https://soundcloud.com/ra/mix-2"));
  assert.deepEqual(mixesdbForms(mixLink("https://mixcloud.com/lukeuna/essential/")), ["www.mixcloud.com/lukeuna/essential"]);
});

const WIKI = "== Tracklist ==\n# [00:00] Grupo Serenata - Sodade [Not On Label]\n# [06:20] Ella Andall - My Spirit Is Music\n# [09:00] ?\n# [12:00] Larry Heard - Alien\n";
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** Answers for the test: [[part of the address, answer], …]. */
async function reading(answers, link) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const hit = answers.find(([part]) => String(url).includes(part));
    if (!hit) throw new TypeError(`unexpected ${url}`);
    return hit[1] instanceof Response ? hit[1].clone() : json(hit[1]);
  };
  try {
    return await readMix(mixLink(link));
  } finally {
    globalThis.fetch = real;
  }
}
const page = { query: { pages: [{ pageid: 7, title: "2025-03-01 - Luke Una - Essential Mix", revisions: [{ slots: { main: { content: WIKI } } }] }] } };

test("a mix's tracks come from MixesDB when its own page has none", async () => {
  const mix = await reading([
    ["api.mixcloud.com/lukeuna/essential/", { name: "Essential Mix 2025", created_time: "2025-07-24T19:41:11Z", audio_length: 7200, description: "From the heart.", sections: [] }],
    ["exturlusage", { query: { exturlusage: [
      { pageid: 6, url: "https://www.mixcloud.com/lukeuna/essential-2/" }, { pageid: 7, url: "https://www.mixcloud.com/lukeuna/essential/" }] } }],
    ["pageids=7", page],
  ], "https://www.mixcloud.com/lukeuna/essential/?utm=1");
  assert.equal(mix.from, "MixesDB");
  assert.deepEqual(mix.tracks.map((t) => t.title), ["Sodade", "My Spirit Is Music", "Alien"]);
  assert.equal(new Date(mix.date).toISOString().slice(0, 10), "2025-03-01"); // when it aired, not when it was uploaded
  assert.equal(mix.id, "mix:mixcloud.com/lukeuna/essential");
});

test("a SoundCloud description counts when it's a tracklist, not when it has a dash or two", async () => {
  const none = ["exturlusage", { query: { exturlusage: [] } }];
  const url = "https://soundcloud.com/ra/mix";
  const listed = await reading([["soundcloud.com/oembed", { title: "Mix by RA", description: "1. A – B\n2. C – D\n3. E – F" }], none], url);
  assert.deepEqual([listed.from, listed.tracks.length], ["SoundCloud", 3]);
  const blurb = await reading([["soundcloud.com/oembed", { title: "Mix by RA", description: "Out now – buy it" }], none], url);
  assert.deepEqual([blurb.from, blurb.tracks.length, blurb.name], ["", 0, "Mix by RA"]);
});

test("no tracklist, a bad link and a site that's down are told apart", async () => {
  const none = ["exturlusage", { query: { exturlusage: [] } }];
  const url = "https://www.mixcloud.com/worldwidefm/luke-una-11-11-26/";
  const mix = await reading([["api.mixcloud.com", { name: "Luke Una // 11-11-26", audio_length: 10938, sections: [] }], none], url);
  assert.deepEqual([mix.tracks, mix.name, mix.seconds], [[], "Luke Una // 11-11-26", 10938]);
  await assert.rejects(reading([["api.mixcloud.com", json({}, 404)], none], url), /doesn't lead to a mix/);
  await assert.rejects(reading([["api.mixcloud.com", { sections: [] }], ["exturlusage", json({}, 503)]], url), { status: 503 });
});

test("lines copied from TrackID.ninja lose its links, and its unknowns are left out", () => {
  assert.deepEqual(parseTracklist("10:54 Hus Kingpin – All Saints Eve · Spotify · Deezer · YouTube\n12:40 ID – ID Know it?\n12:58 Beanz – Beanz · Spotify"),
    [{ artist: "Hus Kingpin", title: "All Saints Eve" }, { artist: "Beanz", title: "Beanz" }]);
});

test("NTS: the show's tracklist, without its unknown tracks", async () => {
  const mix = await reading([
    ["nts.live/api/v2/shows/macca/episodes/dec-5", { name: "Macca", broadcast: "2026-12-05T09:00:00+00:00", embeds: { tracklist: { results: [
      { artist: "Larry Heard", title: "Alien" }, { artist: "Unknown Artist", title: "Unknown Track" }, { artist: "Moodymann", title: "Shades Of Jae" }] } } }],
    ["exturlusage", { query: { exturlusage: [] } }],
  ], "https://www.nts.live/shows/macca/episodes/dec-5");
  assert.deepEqual([mix.from, mix.tracks.map((t) => t.artist)], ["NTS", ["Larry Heard", "Moodymann"]]);
});

test("a Worldwide FM episode plays from the station's Mixcloud, found by its name and date", async () => {
  const link = mixLink("https://www.worldwidefm.net/episode/breakfast-club-coco-15-12-2026");
  assert.deepEqual(link, { site: "worldwidefm", url: "https://www.worldwidefm.net/episode/breakfast-club-coco-15-12-2026", slug: "breakfast-club-coco-15-12-2026" });
  assert.equal(mixLink("https://www.worldwidefm.net/shows/luke-una"), null);
  assert.deepEqual(episodeSearch("breakfast-club-coco-15-12-2026"), { words: "breakfast club coco", date: "15-12-26" });
  assert.deepEqual(episodeSearch("luke-una-4-6-2021"), { words: "luke una", date: "04-06-21" });
  assert.deepEqual(episodeSearch("special"), { words: "special", date: "" });
  const results = [
    { key: "/someone/breakfast-club-coco-15-12-26/", name: "Breakfast Club Coco // 15-12-26", user: { username: "someone" } }, // a re-upload
    { key: "/worldwidefm/breakfast-club-coco-coco-maria-24-11-26/", name: "Breakfast Club Coco: Coco Maria // 24-11-26", user: { username: "worldwidefm" } },
    { key: "/worldwidefm/breakfast-club-coco-coco-maria-15-12-26/", name: "Breakfast Club Coco: Coco Maria // 15-12-26", user: { username: "worldwidefm" } },
  ];
  assert.equal(stationUpload(results, "worldwidefm", episodeSearch("breakfast-club-coco-15-12-2026")), "worldwidefm/breakfast-club-coco-coco-maria-15-12-26/");
  assert.equal(stationUpload([{ key: "/worldwidefm/luke-una-4-6-21/", name: "Luke Una // 04-06-21", user: { username: "worldwidefm" } }],
    "worldwidefm", episodeSearch("luke-una-4-6-2021")), "worldwidefm/luke-una-4-6-21/");
  assert.equal(stationUpload(results, "worldwidefm", episodeSearch("new-voices-15-12-2026")), "");

  const none = ["exturlusage", { query: { exturlusage: [] } }];
  const mix = await reading([
    ["api.mixcloud.com/search/", { data: results }],
    ["api.mixcloud.com/worldwidefm/breakfast-club-coco-coco-maria-15-12-26/", { name: "Breakfast Club Coco: Coco Maria // 15-12-26", audio_length: 7178, user: { name: "Worldwide FM" }, sections: [] }],
    none,
  ], "https://www.worldwidefm.net/episode/breakfast-club-coco-15-12-2026");
  assert.deepEqual([mix.url, mix.uploader, mix.seconds, mix.tracks.length, mix.shared],
    ["https://www.mixcloud.com/worldwidefm/breakfast-club-coco-coco-maria-15-12-26/", "Worldwide FM", 7178, 0, "https://www.worldwidefm.net/episode/breakfast-club-coco-15-12-2026"]);
  await assert.rejects(reading([["api.mixcloud.com/search/", { data: [] }]], "https://www.worldwidefm.net/episode/nothing-1-1-2020"), /Couldn't find that show/);
});

test("an NTS show with no tracklist says where its audio is", async () => {
  const mix = await reading([
    ["nts.live/api/v2/shows/shanticeleste/episodes/", { name: "SHANTI CELESTE W/ SINÉAD", broadcast: "2026-10-08T12:00:00+00:00", embeds: { tracklist: { results: [] } },
      audio_sources: [{ url: "https://www.mixcloud.com/NTSRadio/shanti-celeste-081026/", source: "mixcloud" }, // Mixcloud caps jumps: SoundCloud first
        { url: "https://soundcloud.com/user-202286394-991268468/shanti-celeste-w-sinead-081026?utm_medium=api", source: "soundcloud" }] }],
    ["exturlusage", { query: { exturlusage: [] } }],
  ], "https://www.nts.live/shows/shanticeleste/episodes/shanticeleste-8th-october-2026");
  assert.deepEqual([mix.tracks.length, mix.uploader, mix.audio], [0, "NTS", "https://soundcloud.com/user-202286394-991268468/shanti-celeste-w-sinead-081026?utm_medium=api"]);
});

// As ryser.id answered for the Jayda G Boiler Room set on 2026-12-15, shortened.
const RYSER_SET = {
  id: "4d0f", url: "https://ryser.id/s/4d0f", title: "Jayda G | Boiler Room London: Jayda G", duration_seconds: 4019, identified_tracks: 3,
  tracks: [
    { index: 0, start_seconds: 0, end_seconds: 297.773, artist: "Prospect Park", title: "Till You Surrender (DJ Fudge Disco Mix)", status: "matched", bpm: 123 },
    { index: 2, start_seconds: 372.216, end_seconds: 521.102, artist: "Capri & Divas of Color", title: "One More Time", status: "matched" },
    { index: 3, start_seconds: 521.102, end_seconds: 600, artist: "ID", title: "ID", status: "matched" },
    { index: 17, start_seconds: 1339.977, end_seconds: 1712.193, artist: "Quentin Harris", title: "My Joy", status: "matched" },
    { index: 18, start_seconds: 1712.193, end_seconds: 1861.079, artist: "Someone", title: "Maybe", status: "unsure" },
  ],
};

test("ryser.id's tracklist for a set", () => {
  const got = ryserTracks(RYSER_SET);
  assert.equal(got.name, "Jayda G | Boiler Room London: Jayda G");
  assert.equal(got.credit, "https://ryser.id/s/4d0f");
  assert.equal(got.seconds, 4019);
  assert.deepEqual(got.tracks.map((t) => [t.artist, t.at]), [["Prospect Park", 0], ["Capri & Divas of Color", 372], ["Quentin Harris", 1340]]);
  assert.deepEqual(got.known, [[0, 297.773], [372.216, 521.102], [1339.977, 1712.193]]);
  assert.deepEqual(ryserTracks(null).tracks, []);
  assert.equal(ryserTracks({ ...RYSER_SET, url: "https://elsewhere.example/s/1" }).credit, ""); // only its own pages
});

test("ryser.id is asked by the set's link, and not having it is no error", async () => {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, opts) => {
    asked.push([String(url), opts?.credentials]);
    if (String(url).includes("/search?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D3fR-Qe-5jmI")) {
      return json({ found: true, set: { id: "4d0f", url: "https://ryser.id/s/4d0f", identified_tracks: 3 } });
    }
    if (String(url).endsWith("/sets/4d0f")) return json(RYSER_SET);
    if (String(url).includes("/search?url=")) return json({ found: false, analyse_url: "https://ryser.id/?url=x" }, 404);
    throw new TypeError(`unexpected ${url}`);
  };
  try {
    const got = await onRyser("https://www.youtube.com/watch?v=3fR-Qe-5jmI");
    assert.equal(got.tracks.length, 3);
    assert.equal(asked[0][1], "omit"); // no cookies
    assert.equal(await onRyser("https://www.mixcloud.com/worldwidefm/luke-una-11-11-26/"), null);
    globalThis.fetch = async () => { throw new TypeError("offline"); };
    assert.equal(await onRyser("https://soundcloud.com/a/b"), null);
    assert.equal(await onRyser(""), null);
  } finally {
    globalThis.fetch = real;
  }
});

test("sending a show to ryser.id, and waiting for it", () => {
  assert.equal(ryserAnalyse("https://www.mixcloud.com/worldwidefm/luke-una-11-11-26/"),
    "https://ryser.id/?url=https%3A%2F%2Fwww.mixcloud.com%2Fworldwidefm%2Fluke-una-11-11-26%2F"); // as its own lookup gives it
  const now = Date.parse("2026-12-15T12:00:00Z");
  const min = 60e3;
  const w = (id, since, last) => ({ mix: { id }, since: now - since, last: now - last });
  const { ask, keep } = dueWaits([w("a", 2 * min, 2 * min), w("b", 30 * min, 6 * min), w("c", 15 * 1440 * min, 6 * min), { since: now }], now);
  assert.deepEqual(keep.map((x) => x.mix.id), ["a", "b"]); // c waited too long; the last isn't a show
  assert.deepEqual(ask.map((x) => x.mix.id), ["b"]); // a was looked up 2 minutes ago
  assert.deepEqual(dueWaits(null, now), { ask: [], keep: [] });
});
