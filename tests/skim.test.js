import test from "node:test";
import assert from "node:assert/strict";
import {
  skimStep, afterFind, skipFor, timeLeft, skimTime, clockTime, aboutMinutes, guessDj, followedIn, isStation, stopAt, shazamFinds, shazamPlaylist, pastKnown, firstStop, unnamed,
} from "../js/skim.js";

test("a skim hears 6 seconds, then jumps two minutes on", () => {
  assert.deepEqual(skimStep(0, 5, 7200), { from: 0, seek: null, done: false });
  assert.deepEqual(skimStep(0, 6.2, 7200), { from: 120, seek: 120, done: false });
  assert.deepEqual(skimStep(120, 121, 7200), { from: 120, seek: null, done: false });
  // Still on its way to the stop it was sent to: let it get there.
  assert.deepEqual(skimStep(120, 118, 7200), { from: 120, seek: null, done: false });
  // Moved by hand, back or forward: that's where it listens now.
  assert.deepEqual(skimStep(600, 300, 7200), { from: 300, seek: null, done: false });
  assert.deepEqual(skimStep(600, 2000, 7200), { from: 2000, seek: null, done: false });
  // The last stop, and nothing left worth hearing after it.
  assert.deepEqual(skimStep(7080, 7091, 7200), { from: 7080, seek: null, done: true });
  assert.equal(skimStep(6960, 6971, 7200).seek, 7080);
  // Not the sign-off in the last half-minute.
  assert.equal(skimStep(7020, 7031, 7200).seek, 7140);
  assert.equal(skimStep(7060, 7071, 7200).done, true);
  // The player hasn't said where it is yet.
  assert.deepEqual(skimStep(0, undefined, 7200), { from: 0, seek: null, done: false });
  // Other spacing can be asked for.
  assert.deepEqual(skimStep(0, 12.5, 7200, { every: 60, listen: 12 }), { from: 60, seek: 60, done: false });
});

test("a skim jumps past what ryser.id has already named", () => {
  const known = [[0, 298], [372, 521], [1340, 1861]];
  assert.equal(pastKnown(100, known), 318); // in the first song: just past it
  assert.equal(pastKnown(295, known), 318); // would hear its end: past it too
  assert.equal(pastKnown(330, known), 330); // in the gap
  assert.equal(pastKnown(370, known), 541); // would hear the next one start
  assert.equal(pastKnown(500, [[400, 520], [530, 700]]), 720); // two in a row
  assert.equal(firstStop(4019, known), 318);
  assert.equal(firstStop(0), 30); // its length not known yet
  assert.equal(firstStop(7200), 30);
  assert.deepEqual(skimStep(318, 325, 4019, { known }), { from: 541, seek: 541, done: false });
  assert.equal(skimStep(1300, 1307, 4019, { known }).seek, 1881);
  // Fewer stops, so less time.
  assert.ok(skimTime(4019, { known }) < skimTime(4019));
  assert.equal(skimTime(4019, { known: [[0, 4019]] }), 0); // all named: nothing to skim
  // How much is left to find, from the first stop to the sign-off.
  assert.equal(unnamed(4019), 4019 - 60);
  assert.equal(unnamed(4019, known), 4019 - 60 - (298 - 30) - (521 - 372) - (1861 - 1340));
  assert.equal(unnamed(4019, [[0, 5000]]), 0);
  assert.equal(unnamed(4019, [[100, 400], [200, 300]]), 4019 - 60 - 300); // overlapping
  assert.equal(unnamed(0, known), 0);
});

test("how long a skim takes", () => {
  assert.equal(skimTime(7200), 450); // two hours: 60 stops of 7.5 s (6 heard, 1.5 jumping), under 8 minutes
  assert.equal(skimTime(7027), 443); // the Shanti Celeste show, 1:57:07: about 7 minutes
  assert.equal(timeLeft(3600, 7200), 225);
  assert.equal(timeLeft(0, 0), 0);
  assert.equal(clockTime(7110), "1:58:30");
  assert.equal(clockTime(1385), "23:05");
  assert.equal(aboutMinutes(690), "about 12 min");
  assert.equal(aboutMinutes(20), "under a minute");
  assert.equal(aboutMinutes(6000), "about 1 h 40 min");
});

test("whose mix it is, from how stations title their shows", () => {
  const cases = [
    ["Breakfast Club Coco: Coco Maria // 15-12-26", "Worldwide FM", "Coco Maria"],
    ["New Voices: Mayu Amano // 15-12-26", "Worldwide FM", "Mayu Amano"],
    ["DJ Sotofett presents Resonance of Dub: with Kambo Super Sound // 11-12-26", "Worldwide FM", "DJ Sotofett"],
    ["Love Cuts: Lovellious w/ Wbeeza // 11-12-26", "Worldwide FM", "Lovellious"],
    ["Gilles Peterson (Brownswood 20 Special) // 10-12-26", "Worldwide FM", "Gilles Peterson"],
    ["Gilles Peterson w/ Munir Hossn // 26-11-26", "Worldwide FM", "Gilles Peterson"],
    ["Luke Una // 09-12-26", "Worldwide FM", "Luke Una"],
    ["COLA REN // 11-12-26", "Worldwide FM", "COLA REN"],
    ["Miche (Live From DJOON) // 04-12-26", "Worldwide FM", "Miche"],
    ["Rio De La Plata Groove: Nachete w/ Coqui Reca (El Calefon) // 10-12-26", "Worldwide FM", "Nachete"],
    ["Ebbed Tide by Byzantia Harlow", "Do!! You!!! Radio", "Byzantia Harlow"],
    ["Miles Away from the Disco Shed 15.12.26", "Do!! You!!! Radio", "Miles Away from the Disco Shed"],
    ["Bear Winder | Planet Wax", "Planet Wax", "Bear Winder"],
    ["Shanti Celeste @ Boiler Room London", "Boiler Room", "Shanti Celeste"],
    ["Macca - 12th December 2026", "NTS Radio", "Macca"],
    ["Summer Sunset Mix 2024", "Bear Winder", "Bear Winder"], // their own upload, and the title names nobody
    ["", "Charlie Bones", "Charlie Bones"],
    ["Archangel", "Burial - Topic", "Burial"],
    ["", "NTS Radio", ""],
  ];
  for (const [title, by, want] of cases) assert.equal(guessDj(title, by), want, title);
  assert.equal(isStation("Do!! You!!! Radio"), true);
  assert.equal(isStation("Worldwide FM"), true);
  assert.equal(isStation("Luke Una"), false);
});

test("a mix by a DJ you already follow is theirs", () => {
  const list = [{ source: "mixcloud", slug: "lukeuna", name: "Luke Una" }, { source: "nts", slug: "macca", name: "Macca" },
    { source: "pasted", slug: "gilles-peterson", name: "Gilles Peterson" }, { source: "pasted", slug: "una", name: "Una" }];
  assert.equal(followedIn(list, "Luke Una // 09-12-26", "Worldwide FM").slug, "lukeuna"); // not "Una"
  assert.equal(followedIn(list, "Gilles Peterson w/ Munir Hossn // 26-11-26", "Worldwide FM").slug, "gilles-peterson");
  assert.equal(followedIn(list, "The One Glove Breakfast Show w/ Macca", "NTS").slug, "macca");
  assert.equal(followedIn(list, "Maccabees live", ""), null); // a whole word, not part of one
  assert.equal(followedIn(list, "Summer mix", "Luke Una").slug, "lukeuna");
  assert.equal(followedIn([], "Luke Una", ""), null);
});

test("what Shazam found during a skim, and where in the mix", () => {
  const start = Date.parse("2026-12-15T10:00:00Z");
  const log = [{ wall: start, at: 0 }, { wall: start + 14e3, at: 60 }, { wall: start + 28e3, at: 120 }];
  assert.equal(stopAt(log, start + 20e3), 60);
  assert.equal(stopAt(log, start - 1), null);
  assert.equal(stopAt(log, start + 28e3 + 60e3), null); // reached Spotify long after: no time
  const songs = [
    { name: "Before", artists: ["Someone"], addedAt: start - 3600e3 },
    { name: "Mystic Dub", artists: ["Kambo"], addedAt: start + 30e3, seconds: 412 },
    { name: "Alien", artists: ["Larry Heard"], addedAt: start + 9e3 },
    { name: "Alien", artists: ["Larry Heard"], addedAt: start + 15e3 }, // heard at two stops
    { name: "Synced Later", artists: ["A", "B"], addedAt: start + 600e3 },
    { name: "Next Day", artists: ["C"], addedAt: start + 864e5 },
  ];
  assert.deepEqual(shazamFinds(songs, { startedAt: start, endedAt: start + 40e3, log }), [
    { artist: "Larry Heard", title: "Alien", at: 0 },
    { artist: "Kambo", title: "Mystic Dub", at: 120, seconds: 412 },
    { artist: "A, B", title: "Synced Later" },
  ]);
});

test("the playlist Shazam fills", () => {
  const lists = [{ name: "Shazam Faves", readable: false }, { name: "Digging", readable: true }, { name: "My Shazam Tracks", readable: true }];
  assert.equal(shazamPlaylist(lists).name, "My Shazam Tracks");
  assert.equal(shazamPlaylist([{ name: "Digging", readable: true }]), null);
});

test("the app may show Mixcloud's and SoundCloud's players, and search Mixcloud", async () => {
  const { readFileSync } = await import("node:fs");
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  const frames = csp.match(/frame-src ([^;]+)/)?.[1] || "";
  for (const origin of ["https://player-widget.mixcloud.com", "https://w.soundcloud.com", "https://www.youtube-nocookie.com"]) assert.ok(frames.includes(origin), origin);
  assert.match(csp, /connect-src [^;]*https:\/\/api\.mixcloud\.com/);
  assert.match(csp, /connect-src [^;]*https:\/\/ryser\.id[ ;]/); // its tracklist lookup
  assert.doesNotMatch(csp, /script-src [^;]*(mixcloud|soundcloud)/, "their players run in their own frames, not in the app");
});

test("once Shazam names a song, the skim goes on past it, further for a longer song", () => {
  assert.equal(skipFor(0), 120); // its length isn't known: two minutes
  assert.equal(skipFor(200), 90); // a 3-minute single
  assert.equal(skipFor(420), 180); // a 7-minute club track: the most
  assert.equal(skipFor(100), 75); // an interlude: the least
  assert.equal(afterFind(60, 0, 420), 180);
  assert.equal(afterFind(60, 0), 120);
  assert.equal(afterFind(240, 60, 200), 240); // already past that
  assert.equal(afterFind(180, null, 300), 180); // no time known: as it was
});
