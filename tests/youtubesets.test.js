import { test } from "node:test";
import assert from "node:assert/strict";
import { timedTracks, videoTracks, isTheirSet, searchable, pastedTracks, load, forget, addPasted } from "../js/djs.js";
import { mixLink, readMix, pastedSet } from "../js/mixlink.js";
import { showsOf } from "../js/crate.js";
import { embedUrl, videoDetails } from "../js/youtube.js";

const LIST = "0:00 ID – ID\n4:20 MJ Cole - I Need Your Love\n7:00 Boccaccio Life – The Secret Wish (Club Mix)\n1:02:33 Chris Mack - Set It Off (Bang Mix)";
const TIMES = [["MJ Cole", 260], ["Boccaccio Life", 420], ["Chris Mack", 3753]];
const brief = (tracks) => tracks.map((t) => [t.artist, t.at]);

test("tracks with their times, however a comment writes them", () => {
  assert.deepEqual(brief(timedTracks(LIST)), TIMES);
  assert.deepEqual(brief(timedTracks("1. [04:20] MJ Cole - I Need Your Love\n02) 7:00 - 10:50 Boccaccio Life – The Secret Wish\n🔥 3 - 1:02:33 | Chris Mack - Set It Off")), TIMES);
  assert.deepEqual(brief(timedTracks("MJ Cole - I Need Your Love 4:20\nBoccaccio Life – The Secret Wish (07:00)\nChris Mack - Set It Off @ 1:02:33")), TIMES);
  assert.equal(timedTracks("MJ Cole - I Need Your Love 4:20\nA - B 5:00\nC - D 6:00")[0].title, "I Need Your Love");
  // A title wrapped mid-bracket keeps its time, as well as its name.
  assert.deepEqual(pastedTracks("4:20 MJ Cole - I Need Your Love\n7:00 Boccaccio Life - The Secret Wish (Club\nMix)\n10:50 Chris Mack - Set It Off")[1],
    { artist: "Boccaccio Life", title: "The Secret Wish (Club Mix)", at: 420 });
  // The songs' lengths, not when they come in.
  assert.deepEqual(brief(timedTracks("A - One (6:10)\nB - Two (4:02)\nC - Three (5:30)")), [["A", undefined], ["B", undefined], ["C", undefined]]);
});

test("chat and credits aren't a tracklist", () => {
  assert.deepEqual(timedTracks("What a set - love it\n12:30 that drop - wow"), []);
  assert.deepEqual(videoTracks("Camera – Jo Smith\nSound – Al Brown\nEdit – Di Jones\nhttps://x.com"), { tracks: [], by: "" });
  assert.deepEqual(timedTracks(null), []);
});

test("a description's tracklist comes first, then the fullest comment", () => {
  const said = videoTracks(`Live in London.\n\n🎵 TRACKLIST 🎵\nMJ Cole - Sincere\n\nArtful Dodger - Movin' Too Fast\nID - ID\nWookie – Scrappy\n\nFilmed by\nCamera – Jo Smith`, [LIST]);
  assert.deepEqual([said.by, said.tracks.map((t) => t.artist)], ["description", ["MJ Cole", "Artful Dodger", "Wookie"]]);
  const fans = videoTracks("Subscribe!", ["1:00 A - One\n2:00 B - Two\n3:00 C - Three", `${LIST}\n1:05:00 Wookie - Battle`, "nice"]);
  assert.deepEqual([fans.by, fans.tracks.length], ["comment", 4]);
});

test("whose set a video is", () => {
  const is = (title, channel = "Planet Wax", name = "Bear Winder") => isTheirSet({ title, channel }, name);
  assert.equal(is("Bear Winder | UK Garage set | Vibes N Culture (July 2026)"), true);
  assert.equal(is("Sykik b2b Bear Winder"), true);
  assert.equal(is("UKG in the kitchen", "Bear Winder"), true);
  assert.equal(is("UK Garage Mix ft. Bear Winder & more"), false);
  assert.equal(is("Garage House Mix (Bear Winder Remix)"), false);
  assert.equal(is("Best of 2026: MJ Cole, Bear Winder, Wookie"), false);
  assert.equal(is("Bear Windermere walk"), false);
  assert.deepEqual([searchable({ name: "Bear Winder" }), searchable({ name: "Macca" })], [true, false]);
});

test("a tracklist pasted with its set's link keeps its times and plays that set", async () => {
  const link = "https://www.mixmachina.com/set/bear-winder-uk-garage-set-vibes-n-culture-july-2026-5ziCYtHo8V8/?play=5ziCYtHo8V8&t=260";
  assert.deepEqual(mixLink(link), { site: "youtube", url: "https://www.youtube.com/watch?v=5ziCYtHo8V8", id: "5ziCYtHo8V8" });
  assert.equal(mixLink("https://www.mixmachina.com/artist/bear-winder/").site, "other");
  assert.deepEqual(brief(pastedTracks(`${link}\n${LIST}`)), TIMES);
  assert.deepEqual(pastedTracks("A – B"), [{ artist: "A", title: "B" }]); // no times, and one is enough when you paste it
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => { assert.match(String(url), /^https:\/\/www\.youtube\.com\/oembed/); return new Response('{"title":"Bear Winder | UK Garage set"}'); };
  try {
    assert.deepEqual(await pastedSet(`${link}\n${LIST}`), { id: "mix:youtube:5ziCYtHo8V8", url: "https://www.youtube.com/watch?v=5ziCYtHo8V8", name: "Bear Winder | UK Garage set" });
    assert.equal(await pastedSet(LIST), null);
  } finally {
    globalThis.fetch = real;
  }
});

test("the player can start part of the way in", () => {
  assert.equal(new URL(embedUrl("5ziCYtHo8V8", "", { start: 260.4 })).searchParams.get("start"), "260");
  assert.equal(new URL(embedUrl("5ziCYtHo8V8")).searchParams.get("start"), null);
  assert.equal(videoDetails({ items: [{ id: "x", snippet: {}, contentDetails: { duration: "PT1H1M33S" } }] })[0].seconds, 3693);
});

// With a key: what YouTube would answer, standing in for it.
const DJ = { source: "pasted", slug: "bear-winder", name: "Bear Winder" };
const item = (id, title, description = "") => ({ id, snippet: { title, channelTitle: "Planet Wax", publishedAt: "2026-08-26T10:00:00Z", description, thumbnails: { medium: { url: `https://i.ytimg.com/vi/${id}/m.jpg` } } }, contentDetails: { duration: "PT1H1M33S" } });
const VIDEOS = [item("aaaaaaaaaaa", "Bear Winder | UK Garage set"), item("bbbbbbbbbbb", "Bear Winder at Vibes", LIST), item("ccccccccccc", "Bear Winder B2B Sykik"), item("ddddddddddd", "Bear Winder in Leeds")];
const COMMENTS = { aaaaaaaaaaa: "0:30 A - One\n3:00 B - Two\n6:00 C - Three", ddddddddddd: "1:00 A - One\n4:00 B - Two\n9:00 C - Three" }; // the same set, put up twice

async function withYoutube(run, { gone = [] } = {}) {
  const [real, store] = [globalThis.fetch, globalThis.localStorage];
  const asked = [];
  const items = new Map([["cf:youtubeKey", '"test-key"']]);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true,
    value: { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v), removeItem: (k) => items.delete(k) } });
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    if (u.hostname === "www.mixesdb.com") return json({ query: {} });
    assert.equal(u.origin + u.pathname.slice(0, 11), "https://www.googleapis.com/youtube/v3");
    const what = u.pathname.split("/").pop();
    asked.push(what);
    if (what === "search") return json({ items: [...VIDEOS, item("eeeeeeeeeee", "House Mix ft Bear Winder")].map((v) => ({ id: { videoId: v.id }, snippet: v.snippet })) });
    if (what === "videos") return json({ items: VIDEOS.filter((v) => u.searchParams.get("id").split(",").includes(v.id) && !gone.includes(v.id)) });
    const id = u.searchParams.get("videoId");
    if (id === "ccccccccccc") return json({ error: { errors: [{ reason: "commentsDisabled" }] } }, 403);
    return json({ items: [{ snippet: { topLevelComment: { snippet: { textDisplay: COMMENTS[id] || "" } } } }] });
  };
  try {
    return await run(asked, items);
  } finally {
    globalThis.fetch = real;
    Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: store });
  }
}

test("a DJ's YouTube sets: read once a day, each set once, only theirs", () => withYoutube(async (asked, items) => {
  await forget(DJ);
  const data = await load(DJ);
  assert.equal(data.youtube, "read");
  assert.deepEqual(data.shows.filter((s) => !s.running).map((s) => [s.id, s.tracks.length]).sort(), [["youtube:aaaaaaaaaaa", 3], ["youtube:bbbbbbbbbbb", 3]]); // and the records she posts (postedlists.js)
  assert.deepEqual(asked.sort(), ["commentThreads", "commentThreads", "commentThreads", "search", "videos"]); // not for the one whose description has it
  const [show] = showsOf([{ dj: DJ, data }]).filter((s) => s.video === "bbbbbbbbbbb");
  assert.deepEqual([show.source, show.link.href, show.tracks[0].at], ["youtube", "https://www.youtube.com/watch?v=bbbbbbbbbbb", 260]);
  await load(DJ);
  assert.equal(asked.length, 5); // saved
  items.delete("cf:youtubeKey");
  assert.equal((await load(DJ)).shows.filter((s) => s.youtube).length, 0); // no key, nothing of YouTube's kept
  await forget(DJ);
}));

test("a set you saved from a YouTube link is read again within 30 days, and dropped once it's gone", async () => {
  const old = Date.now() - 26 * 864e5;
  const save = (id) => addPasted(DJ, [{ artist: "Old", title: "Name" }], old, old, { id: `mix:youtube:${id}`, name: id, readAt: old });
  await forget(DJ);
  await withYoutube(async () => {
    await save("bbbbbbbbbbb");
    await save("aaaaaaaaaaa");
    const mine = (await load(DJ)).shows.filter((s) => s.pasted);
    assert.deepEqual(mine.map((s) => [s.name, s.tracks[0].artist]), [["bbbbbbbbbbb", "MJ Cole"]]);
    assert.ok(Date.now() - mine[0].readAt < 60e3);
  }, { gone: ["aaaaaaaaaaa"] });
  await forget(DJ);
});

test("a YouTube link is read with a key, and one that's gone says so", () => withYoutube(async () => {
  const mix = await readMix(mixLink("https://youtu.be/aaaaaaaaaaa"));
  assert.deepEqual([mix.from, mix.tracks.length, mix.seconds, typeof mix.readAt], ["YouTube, in a comment", 3, 3693, "number"]);
  await assert.rejects(readMix(mixLink("https://youtu.be/zzzzzzzzzzz")), /doesn't lead to a mix/);
}));
