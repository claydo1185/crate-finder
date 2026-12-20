import test from "node:test";
import assert from "node:assert/strict";
import { appLink } from "../js/links.js";
import { watchUrl, searchUrl } from "../js/youtube.js";

test("Spotify addresses become links that open the Spotify app", () => {
  assert.deepEqual(appLink("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC"),
    { url: "spotify:track:4uLU6hMCjMI75M1A2tKUQC", app: "Spotify" });
  assert.equal(appLink("https://open.spotify.com/playlist/37i9dQ").url, "spotify:playlist:37i9dQ");
  // A search keeps its encoding, awkward characters included.
  const q = encodeURIComponent("Sly & Robbie Boops: Here/There?");
  assert.equal(appLink(`https://open.spotify.com/search/${q}`).url, `spotify:search:${q}`);
});

test("YouTube videos and searches become links that open the YouTube app", () => {
  assert.deepEqual(appLink(watchUrl("dQw4w9WgXcQ")), { url: "youtube://www.youtube.com/watch?v=dQw4w9WgXcQ", app: "YouTube" });
  const search = searchUrl("Joe Smooth", "Promised Land");
  assert.equal(appLink(search).url, search.replace("https://", "youtube://"));
});

test("with Brave, YouTube videos and searches open in Brave; Spotify still opens its app", () => {
  const video = watchUrl("dQw4w9WgXcQ");
  assert.deepEqual(appLink(video, { brave: true }), { url: `brave://open-url?url=${encodeURIComponent(video)}`, app: "Brave" });
  // Brave reads the address back from url=, so a search's own & and ? must survive.
  const search = searchUrl("Sly & Robbie", "Boops?");
  const back = new URL(appLink(search, { brave: true }).url).searchParams.get("url");
  assert.equal(back, search);
  assert.equal(new URL(back).searchParams.get("search_query"), "Sly & Robbie Boops?");
  assert.equal(appLink("https://open.spotify.com/track/abc", { brave: true }).app, "Spotify");
  assert.equal(appLink("https://www.discogs.com/release/1", { brave: true }), null);
});

test("other addresses are left alone", () => {
  for (const href of ["https://www.discogs.com/release/1", "https://open.spotify.com/", "http://open.spotify.com/track/a",
    "https://open.spotify.com.evil.test/track/a", "#/shops", "", undefined]) {
    assert.equal(appLink(href), null, String(href));
  }
});
