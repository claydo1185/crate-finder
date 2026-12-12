import test from "node:test";
import assert from "node:assert/strict";
import { mixLink, linkKey, mixesdbForms, readMix } from "../js/mixlink.js";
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
