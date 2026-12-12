import { test } from "node:test";
import assert from "node:assert/strict";
import { videoId, releaseVideos, rankVideos, embedUrl, searchUrl, foundVideos, pickVideo } from "../js/youtube.js";

test("video ids come out of every kind of YouTube link, and junk gives none", () => {
  assert.equal(videoId("https://www.youtube.com/watch?v=PzYrr7K1dvU"), "PzYrr7K1dvU");
  assert.equal(videoId("http://youtu.be/PzYrr7K1dvU?t=30"), "PzYrr7K1dvU");
  assert.equal(videoId("https://www.youtube.com/embed/v-qZgZGd3DQ"), "v-qZgZGd3DQ");
  assert.equal(videoId("https://www.youtube.com/watch?feature=share&v=h5VTS0s9PCk"), "h5VTS0s9PCk");
  assert.equal(videoId("https://www.youtube.com/watch?v=http://94.2"), null); // on a real Discogs release
  assert.equal(videoId(""), null);
  assert.equal(videoId("https://www.youtube.com/watch?v=PzYrr7K1dvUx"), null); // 12 characters: not an id
});

test("a release's videos keep their order and lose duplicates and broken links", () => {
  const got = releaseVideos([
    { uri: "https://www.youtube.com/watch?v=PzYrr7K1dvU", title: "Archangel", duration: 241 },
    { uri: "https://www.youtube.com/watch?v=http://94.2", title: "x", duration: 1 },
    { uri: "https://youtu.be/PzYrr7K1dvU", title: "Burial - Archangel", duration: 241 },
    { uri: "https://www.youtube.com/watch?v=VVa_aCSA9Jc", title: " Near Dark ", duration: "237" },
  ]);
  assert.deepEqual(got, [
    { id: "PzYrr7K1dvU", title: "Archangel", duration: 241 },
    { id: "VVa_aCSA9Jc", title: "Near Dark", duration: 237 },
  ]);
  assert.deepEqual(releaseVideos(undefined), []);
});

// Burial – Untrue's videos on Discogs, in their order there (shortened).
const UNTRUE = [
  { id: "RLuep5Iwf0U", title: "Untitled", duration: 49 },
  { id: "PzYrr7K1dvU", title: "Archangel", duration: 241 },
  { id: "VVa_aCSA9Jc", title: "Near Dark", duration: 237 },
  { id: "mHIZbGhxJ9k", title: "Untrue", duration: 379 },
  { id: "JcQODLPJGfk", title: "Burial - Shell of Light (Official)", duration: 283 },
  { id: "v-qZgZGd3DQ", title: "Dog Shelter", duration: 182 },
];

test("the song's own video comes first, named plainly or after the artist", () => {
  const near = rankVideos(UNTRUE, { song: "Near Dark", title: "Untrue", artist: "Burial" });
  assert.equal(near[0].id, "VVa_aCSA9Jc");
  assert.equal(near[0].exact, true);
  assert.equal(near[1].id, "mHIZbGhxJ9k", "then the title track");
  assert.equal(near.at(-1).id, "RLuep5Iwf0U", "the short clip last");
  assert.equal(near.filter((v) => v.exact).length, 1);

  const shell = rankVideos(UNTRUE, { song: "Shell Of Light", artist: ["Burial"] });
  assert.equal(shell[0].id, "JcQODLPJGfk");
  assert.equal(shell[0].exact, true);
});

test("a remix's or edition's extra words still find the track", () => {
  const vids = [
    { id: "aaaaaaaaaaa", title: "Side A", duration: 300 },
    { id: "bbbbbbbbbbb", title: "Kerri Chandler - Rain (Original Mix)", duration: 400 },
  ];
  const got = rankVideos(vids, { song: "Rain - 2012 Remaster", artist: "Kerri Chandler" });
  assert.equal(got[0].id, "bbbbbbbbbbb");
  assert.equal(got[0].exact, true);
});

test("a name inside a longer one isn't a match, but the artist before it is fine", () => {
  const vids = [
    { id: "aaaaaaaaaaa", title: "Rain Dance", duration: 300 },
    { id: "bbbbbbbbbbb", title: "KERRI CHANDLER RAIN", duration: 400 },
    { id: "ccccccccccc", title: "Untitled", duration: 49 },
  ];
  const rain = rankVideos(vids, { song: "Rain", artist: "Kerri Chandler" });
  assert.equal(rain[0].id, "bbbbbbbbbbb");
  assert.deepEqual(rain.map((v) => v.exact), [true, false, false]);
  const record = rankVideos(vids, { title: "Zqx Untitled Dubplate", artist: "Kerri Chandler" });
  assert.equal(record.at(-1).id, "ccccccccccc", "a short clip named inside the record's title isn't its title track");
});

test("no song: the title track first, else the first full track", () => {
  assert.equal(rankVideos(UNTRUE, { title: "Untrue", artist: "Burial" })[0].id, "mHIZbGhxJ9k");
  const got = rankVideos(UNTRUE, { title: "Kindred", artist: "Burial" });
  assert.equal(got[0].id, "PzYrr7K1dvU", "the 49-second intro waits");
  assert.equal(got[0].exact, false);
  assert.deepEqual(rankVideos([], { title: "Untrue" }), []);
});

test("another song on the record isn't taken for the one you play", () => {
  const got = rankVideos(UNTRUE, { song: "Ghost Hardware", title: "Untrue", artist: "Burial" });
  assert.equal(got.some((v) => v.exact), false);
  assert.equal(got[0].id, "mHIZbGhxJ9k");
});

test("player and search addresses", () => {
  const url = new URL(embedUrl("PzYrr7K1dvU", "https://claydo1185.github.io"));
  assert.equal(url.origin, "https://www.youtube-nocookie.com");
  assert.equal(url.pathname, "/embed/PzYrr7K1dvU");
  assert.equal(url.searchParams.get("playsinline"), "1");
  assert.equal(url.searchParams.get("enablejsapi"), "1");
  assert.equal(url.searchParams.get("origin"), "https://claydo1185.github.io");
  assert.equal(url.searchParams.get("autoplay"), "1");
  assert.equal(new URL(embedUrl("PzYrr7K1dvU", "", { autoplay: false })).searchParams.get("autoplay"), "0"); // kept ready, silent
  assert.equal(searchUrl(["Burial", "Kode9"], "Near Dark"), "https://www.youtube.com/results?search_query=Burial%20Near%20Dark");
});

test("the app may embed YouTube's player, check a video, and still open the Deezer frame", async () => {
  const { readFileSync } = await import("node:fs");
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  const frames = csp.match(/frame-src ([^;]+)/)?.[1] || "";
  assert.ok(frames.includes("'self'"), "frame-src keeps 'self' for deezer.html");
  assert.ok(frames.includes("https://www.youtube-nocookie.com"));
  assert.match(csp, /connect-src [^;]*https:\/\/www\.youtube\.com/);
  assert.doesNotMatch(csp, /script-src [^;]*youtube/, "no YouTube script runs in the app itself");
});

test("a song's video among YouTube's search results: the right song, artist and mix", () => {
  const v = (id, title, channel = "Some Channel") => ({ id: { videoId: id }, snippet: { title, channelTitle: channel } });
  const found = foundVideos({ items: [
    v("remix", "Fresh &amp; Low - No Going Back (Dub Remix)"), v("topic", "No Going Back", "Fresh And Low - Topic"),
    v("other", "Fresh &amp; Low - Little I"), v("cover", "No Going Back (cover)", "A Band"), { id: { channelId: "x" } }] });
  assert.deepEqual(found[0], { id: "remix", title: "Fresh & Low - No Going Back (Dub Remix)", channel: "Some Channel" });
  const pick = (song, artist) => pickVideo(found, { song, artist })?.id;
  assert.equal(pick("No Going Back", "Fresh And Low"), "topic"); // not the remix, though it's listed first
  assert.equal(pick("No Going Back (Dub Remix)", "Fresh & Low"), "remix");
  assert.equal(pick("Something Else", "Fresh And Low"), undefined);
  assert.equal(pick("No Going Back", "Someone Else"), undefined); // not a cover
  assert.equal(pickVideo(foundVideos({ items: [v("a", "Bizarre Inc - Playing With Knives")] }), { song: "Bizarre Inc", artist: "Bizarre Inc" }), null);
  assert.equal(pickVideo(foundVideos({}), { song: "x", artist: "y" }), null);
});
