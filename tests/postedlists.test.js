import { test } from "node:test";
import assert from "node:assert/strict";
import { POSTED, postedShows } from "../js/postedlists.js";
import { showsOf, songsOf, showLink } from "../js/crate.js";

test("a DJ's posted tracklists, by their name however they're followed", () => {
  const byMixcloud = postedShows({ source: "mixcloud", slug: "lukeuna", name: "Luke Una" });
  const byName = postedShows({ source: "pasted", slug: "luke-una", name: "luke una" });
  assert.ok(byMixcloud.length >= 2);
  assert.deepEqual(byName.map((s) => s.id), byMixcloud.map((s) => s.id));
  const dec = byMixcloud.find((s) => s.id === "posted:2026-12-09");
  assert.equal(dec.date, Date.UTC(2026, 11, 9, 12));
  assert.equal(dec.name, "Luke Una // 09-12-26"); // as Worldwide FM names its upload
  assert.equal(dec.posted, "Instagram");
  assert.match(dec.url, /^https:\/\/www\.instagram\.com\/p\/[\w-]+\/$/);
  assert.match(dec.art, /^https:\/\/thumbnailer\.mixcloud\.com\//); // the cover of the station's upload, for its sleeve
  assert.equal(dec.tracks.length, 25);
  assert.deepEqual(dec.tracks[0], { artist: "Sun Tan Club", title: "One Day In Summer" });
  assert.deepEqual(dec.tracks[11], { artist: "Leon Thomas", title: "Um, Um, Um" });
  assert.deepEqual(postedShows({ source: "nts", slug: "macca", name: "Macca" }), []);
});

test("records a DJ posts one at a time: one running list, newest first, each with its post", () => {
  const dj = { source: "pasted", slug: "bear-winder", name: "Bear Winder" };
  const [list, ...more] = postedShows(dj);
  assert.equal(more.length, 0);
  assert.equal(list.id, "posted:running");
  assert.equal(list.name, "Bear Winder Insta");
  assert.equal(list.running, true);
  assert.equal(list.url, "https://www.instagram.com/bear_winder/");
  assert.equal(list.date, list.tracks[0].added); // dated by the latest post
  assert.deepEqual(list.tracks[0], { artist: "Chewy/Simms", title: "Love Everlasting", added: Date.UTC(2026, 11, 19, 12), post: "https://www.instagram.com/reel/DhI4gGKBAFX/" });
  const two = list.tracks.filter((t) => t.post.includes("Dehgsufiuum")); // one reel, two records
  assert.deepEqual(two.map((t) => t.artist), ["K-Lone", "Dub Masters"]);
  const [show] = showsOf([{ dj, data: { shows: [list] } }]);
  assert.equal(show.running, true);
  assert.equal(show.source, "posted");
  assert.deepEqual(showLink(dj, list), { href: "https://www.instagram.com/bear_winder/", label: "Instagram" });
  const [first] = songsOf([show]);
  assert.deepEqual(first.plays, [{ show, at: null, added: Date.UTC(2026, 11, 19, 12), post: "https://www.instagram.com/reel/DhI4gGKBAFX/" }]);
  const [lukes] = showsOf([{ dj: { source: "mixcloud", slug: "lukeuna", name: "Luke Una" }, data: { shows: postedShows({ name: "Luke Una" }) } }]);
  assert.equal("running" in lukes, false); // a show is a show
  assert.equal("added" in songsOf([lukes])[0].plays[0], false);
});

test("every posted tracklist is well formed", () => {
  for (const dj of POSTED.filter((x) => x.running)) {
    const days = dj.posts.map((p) => p.date);
    assert.deepEqual([...days].sort().reverse(), days, `${dj.name}: newest first`);
    assert.equal(new Set(dj.posts.map((p) => p.post)).size, dj.posts.length, `${dj.name}: each post once`);
    for (const p of dj.posts) {
      assert.match(p.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.match(p.post, /^https:\/\/www\.instagram\.com\/(p|reel)\/[\w-]+\/$/);
      assert.ok(p.lines.split("\n").every((l) => / - /.test(l)), `${p.post}: every line is "Artist - Title"`);
    }
  }
  for (const dj of POSTED.filter((x) => !x.running)) {
    const shows = postedShows({ name: dj.name });
    const days = shows.map((s) => s.id);
    assert.equal(new Set(days).size, days.length, `${dj.name}: one tracklist a show`);
    assert.deepEqual([...days].sort().reverse(), days, `${dj.name}: newest first`);
    for (const s of shows) {
      assert.ok(Number.isFinite(s.date), s.id);
      if (s.art) assert.match(s.art, /^https:\/\/[\w.-]+\//, s.id);
      assert.ok(s.tracks.length >= 5, `${s.id}: ${s.tracks.length} tracks`);
      const lines = dj.shows.find((x) => `posted:${x.date}` === s.id).lines.split("\n").filter((l) => l.trim());
      assert.equal(s.tracks.length, lines.length, `${s.id}: every line is "Artist - Title"`);
      assert.ok(s.tracks.every((t) => t.artist && t.title), s.id);
    }
  }
});
