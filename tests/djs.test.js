import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseLink, djName, ntsEpisodes, mixcloudEpisodes, ntsTracks, mixcloudTracks, tracksOf, key, pageOf, DEFAULT_DJS,
  parseStamp, londonTime, trackidEpisodes, trackidTracks, TRACKID_SHOWS, parseTracklist, fromName,
  tracklistDate, mixesdbName, mixesdbCategories, mixesdbDate, mixesdbSets, mixesdbTracks, ntsShowNamed,
} from "../js/djs.js";
import { buildIndex, matchInventory } from "../js/match.js";

test("links to an NTS show or a Mixcloud page name the DJ", () => {
  assert.deepEqual(parseLink("https://www.nts.live/shows/macca"), { source: "nts", slug: "macca" });
  assert.deepEqual(parseLink("nts.live/shows/shanticeleste/episodes/shanti-celeste-3rd-december-2026"), { source: "nts", slug: "shanticeleste" });
  assert.deepEqual(parseLink("https://www.mixcloud.com/do_you_radio/"), { source: "mixcloud", slug: "do_you_radio" });
  assert.deepEqual(parseLink("mixcloud.com/lukeuna/luke-una-electric-chair/"), { source: "mixcloud", slug: "lukeuna" });
  assert.deepEqual(parseLink("  https://m.mixcloud.com/dj-bear-winder  "), { source: "mixcloud", slug: "dj-bear-winder" });
  assert.equal(parseLink("https://www.nts.live/"), null); // the station, not a show
  assert.equal(parseLink("https://www.nts.live/explore"), null);
  assert.equal(parseLink("https://www.mixcloud.com/discover/house/"), null); // a Mixcloud page, not a DJ
  assert.equal(parseLink("https://www.instagram.com/lukeuna/"), null);
  assert.deepEqual(parseLink("https://doyoutrackid.com/archive?month=december&year=2026"), { source: "trackid", slug: "breakfast" });
  assert.equal(parseLink("not a link at all"), null);
});

test("a show's name gives the DJ's", () => {
  assert.equal(djName("The One Glove Breakfast Show w/ Macca"), "Macca");
  assert.equal(djName("Shanti Celeste"), "Shanti Celeste");
  assert.equal(djName(""), "");
});

test("NTS and Mixcloud shows, newest first as they come", () => {
  const nts = ntsEpisodes({ results: [
    { episode_alias: "macca-5th-december-2026", broadcast: "2026-12-05T09:00:00Z", name: "Macca" },
    { name: "no alias" },
  ] });
  assert.deepEqual(nts, [{ id: "macca-5th-december-2026", date: Date.parse("2026-12-05T09:00:00Z"), name: "Macca" }]);
  const mc = mixcloudEpisodes({ data: [{ key: "/do_you_radio/breakfast-111226/", created_time: "2026-12-11T10:00:00Z", name: "Breakfast" }] });
  assert.deepEqual(mc, [{ id: "/do_you_radio/breakfast-111226/", date: Date.parse("2026-12-11T10:00:00Z"), name: "Breakfast" }]);
  assert.deepEqual(ntsEpisodes(null), []);
  assert.deepEqual(mixcloudEpisodes({}), []);
});

test("tracklists from NTS and Mixcloud, skipping tracks without an artist or title", () => {
  assert.deepEqual(ntsTracks({ results: [
    { artist: " Joseph Allred ", title: "Candlelight", uid: "x" },
    { artist: "", title: "ID" },
  ] }), [{ artist: "Joseph Allred", title: "Candlelight" }]);
  assert.deepEqual(mixcloudTracks({ sections: [
    { track: { name: "Rain", artist: { name: "Kerri Chandler" } } },
    { chapter: "Talk" },
  ] }), [{ artist: "Kerri Chandler", title: "Rain" }]);
  assert.deepEqual(mixcloudTracks({ sections: [] }), []); // Luke Una, Do!! You!!!: no tracklists
});

test("a DJ's tracks match a shop's records like a playlist's songs", () => {
  const dj = { source: "nts", slug: "Macca", name: "Macca" };
  assert.equal(key(dj), "dj:nts:macca");
  assert.equal(pageOf(dj), "https://www.nts.live/shows/Macca");
  const data = { shows: [
    { id: "a", date: 1000, name: "Macca", tracks: [{ artist: "Gregory Uhlmann, Josh Johnson, Sam Wilkes", title: "The Fool on the Hill" }] },
    { id: "b", date: 2000, name: "Macca", tracks: [{ artist: "Joseph Allred", title: "Candlelight" }] },
    { id: "c", date: 3000, name: "Macca", tracks: [] },
  ] };
  const tracks = tracksOf(dj, data);
  assert.equal(tracks.length, 2);
  assert.deepEqual(tracks[1], {
    id: null, name: "Candlelight", artists: ["Joseph Allred"], album: "Candlelight", albumArtists: ["Joseph Allred"],
    albumType: "single", playlist: "dj:nts:macca", addedAt: 2000, show: "Macca",
  });
  assert.ok(tracks[0].artists.includes("Sam Wilkes")); // "A, B, C" is three artists too
  assert.deepEqual(tracksOf(dj, null), []);

  const index = buildIndex(tracks);
  const stock = [
    { seller: "s", id: 1, artist: "Joseph Allred", title: "Candlelight", format: "12\"" },
    { seller: "s", id: 2, artist: "Gregory Uhlmann", title: "The Fool On The Hill", format: "7\"" },
    { seller: "s", id: 3, artist: "Joseph Allred", title: "Another Record", format: "LP" },
  ];
  const { records } = matchInventory(stock, index);
  assert.deepEqual(records.map((m) => m.listing.id).sort(), [1, 2]);
  const candle = records.find((m) => m.listing.id === 1);
  assert.ok(candle.sure);
  assert.ok(candle.record.playlists.has("dj:nts:macca"));
  assert.equal(candle.record.addedAt, 2000); // when it was played
});

test("the DJs followed to start with", () => {
  assert.deepEqual(DEFAULT_DJS.map(key), ["dj:nts:macca", "dj:nts:shanticeleste", "dj:mixcloud:lukeuna", "dj:trackid:breakfast", "dj:pasted:bear-winder"]);
  assert.deepEqual(DEFAULT_DJS[4], fromName("Bear Winder")); // the same as adding her by name
  assert.equal(pageOf(DEFAULT_DJS[3]), "https://doyoutrackid.com/");
});

const breakfast = TRACKID_SHOWS.breakfast;

test("track ID times, in London time, summer and winter", () => {
  assert.equal(parseStamp("2026-12-11 09:37:12+0000"), Date.parse("2026-12-11T09:37:12Z"));
  assert.equal(parseStamp("2026-07-10 09:06:31+0100"), Date.parse("2026-07-10T08:06:31Z"));
  assert.ok(Number.isNaN(parseStamp("yesterday")));
  assert.deepEqual(londonTime(Date.parse("2026-12-11T09:30:00Z")), { day: "2026-12-11", hour: 9 });
  assert.deepEqual(londonTime(Date.parse("2026-07-10T08:30:00Z")), { day: "2026-07-10", hour: 9 }); // British Summer Time
  assert.deepEqual(londonTime(Date.parse("2026-07-10T23:30:00Z")), { day: "2026-07-11", hour: 0 });
});

test("the breakfast show's days: weekdays, today once it has started", () => {
  const days = (now, n) => trackidEpisodes(breakfast, Date.parse(now), n).map((e) => e.id);
  assert.deepEqual(days("2026-12-12T10:00:00Z", 6), // a Saturday
    ["2026-12-11", "2026-12-10", "2026-12-09", "2026-12-08", "2026-12-07", "2026-12-04"]);
  assert.deepEqual(days("2026-12-11T08:30:00Z", 2), ["2026-12-10", "2026-12-09"]); // before 9am
  assert.deepEqual(days("2026-12-11T09:05:00Z", 1), ["2026-12-11"]);
  assert.deepEqual(days("2026-10-26T09:30:00Z", 2), ["2026-10-26", "2026-10-23"]); // the Monday after the clocks go back
  assert.equal(trackidEpisodes(breakfast, Date.now()).length, 30);
});

test("the breakfast show's tracks from a day's log: 9am to 1pm London time, each once", () => {
  const log = { tracks: [
    { artist: "Afia Mala", title: "Aidelie", album: "From Africa", played_datetime: "2026-12-11 01:05:40+0000" },
    { artist: "Curió Curió", title: "Bem Querer", album: "Bem Querer / Amor Doente", played_datetime: "2026-12-11 09:14:02+0000" },
    { artist: "Sister Nancy", title: "Bam Bam", album: "Reggae Anthology", played_datetime: "2026-12-11 09:05:00+0000" },
    { artist: "Sister Nancy", title: "Bam Bam", album: "Reggae Anthology", played_datetime: "2026-12-11 09:06:10+0000" },
    { artist: "K Hand", title: "Make Me Laugh", album: "Sounds", played_datetime: "2026-12-11 12:59:00+0000" },
    { artist: "Late Show", title: "After One", album: "", played_datetime: "2026-12-11 13:00:00+0000" },
    { artist: "", title: "Unknown", album: "", played_datetime: "2026-12-11 10:00:00+0000" },
    { artist: "Bad Time", title: "No Time", album: "", played_datetime: "soon" },
  ] };
  assert.deepEqual(trackidTracks(log, breakfast, "2026-12-11"), [
    { artist: "Sister Nancy", title: "Bam Bam", album: "Reggae Anthology" },
    { artist: "Curió Curió", title: "Bem Querer", album: "Bem Querer / Amor Doente" },
    { artist: "K Hand", title: "Make Me Laugh", album: "Sounds" },
  ]);
  // In summer the log says +0100: 9am London is 8am UTC.
  const summer = { tracks: [{ artist: "A", title: "B", album: "", played_datetime: "2026-07-10 09:00:05+0100" }] };
  assert.equal(trackidTracks(summer, breakfast, "2026-07-10").length, 1);
  assert.deepEqual(trackidTracks(null, breakfast, "2026-12-11"), []);
});

test("a track ID album matches a record of that name, as well as one named after the track", () => {
  const dj = DEFAULT_DJS[3];
  const tracks = tracksOf(dj, { shows: [{ id: "2026-12-11", date: 5, name: "Breakfast", tracks: [
    { artist: "DJ Shadow", title: "Why Hip-Hop Sucks In '96", album: "Endtroducing....." },
    { artist: "Sister Nancy", title: "Bam Bam", album: "Reggae Anthology: Winston Riley - Quintessential Techniques" },
  ] }] });
  assert.equal(tracks[0].album, "Endtroducing.....");
  assert.equal(tracks[0].albumType, "album");
  const { records } = matchInventory([
    { seller: "s", id: 1, artist: "DJ Shadow", title: "Endtroducing.....", format: "2xLP" },
    { seller: "s", id: 2, artist: "Sister Nancy", title: "Bam Bam", format: "7\"" },
    { seller: "s", id: 3, artist: "DJ Shadow", title: "The Private Press", format: "2xLP" },
  ], buildIndex(tracks));
  assert.deepEqual(records.map((m) => m.listing.id).sort(), [1, 2]);
  assert.ok(records.every((m) => m.sure && m.record.playlists.has("dj:trackid:breakfast")));
});

test("a pasted post's tracks: any dash or \"by\", without numbers, times, bullets and emoji", () => {
  const post = [
    "My latest 3 hour show is now up on Worldwide FM - listen back, download and play in your kitchen 👇",
    "https://www.worldwidefm.net/episode/luke-una-11-11-2026",
    "Tracklist:",
    "",
    "1. Sister Nancy – Bam Bam",
    "02) 🔥 Curió Curió - Bem Querer [Mr Bongo]",
    "• 00:12 Officer John — Pass",
    "1:02:33 - DJ Shadow - Why Hip-Hop Sucks In ’96",
    "[00:45:10] Romare – Machines",
    "- Jay-Z - Dirt Off Your Shoulder",
    "Stand By Me by Ben E. King",
    "808 State - Pacific State",
    "01 A Certain Ratio – Funaezekea",
    "Billy Preston–And Dance",
    "Mouth - \"Ooh?\"",
    "Thanks to everyone who tuned in!",
    "#worldwidefm #lukeuna",
    "Big love to @worldwidefm - see you next month",
    "Sister Nancy - Bam Bam",
  ].join("\n");
  assert.deepEqual(parseTracklist(post), [
    { artist: "Sister Nancy", title: "Bam Bam" },
    { artist: "Curió Curió", title: "Bem Querer" }, // the label in brackets left off
    { artist: "Officer John", title: "Pass" },
    { artist: "DJ Shadow", title: "Why Hip-Hop Sucks In ’96" },
    { artist: "Romare", title: "Machines" },
    { artist: "Jay-Z", title: "Dirt Off Your Shoulder" }, // a hyphen without spaces is part of a name
    { artist: "Ben E. King", title: "Stand By Me" },
    { artist: "808 State", title: "Pacific State" }, // a number that's part of the name stays
    { artist: "A Certain Ratio", title: "Funaezekea" },
    { artist: "Billy Preston", title: "And Dance" },
    { artist: "Mouth", title: "Ooh?" },
  ]);
  assert.deepEqual(parseTracklist("Windows line\r\nKerri Chandler - Rain\r\n"), [{ artist: "Kerri Chandler", title: "Rain" }]);
  // An Instagram caption: the record, then who it's thanks to; a line that only names an account isn't a record
  assert.deepEqual(parseTracklist("📀 Underground Solution - Release The Pressure [1999] @djdannyfoster 💪\n@groovechronicles - Don't Need Nobody\nThanks @someone"),
    [{ artist: "Underground Solution", title: "Release The Pressure" }]);
  assert.deepEqual(parseTracklist(""), []);
  assert.deepEqual(parseTracklist(null), []);
});

test("parseTracklist mends a bracket broken across lines, or never closed", () => {
  assert.deepEqual(parseTracklist("Michel De Hey - Tracklights EP — (Crackazat\nRemix)\nMassimo Lippoli - Let It Ride (Dario D'Attis\nKerri Chandler - Rain"), [
    { artist: "Michel De Hey", title: "Tracklights EP — (Crackazat Remix)" },
    { artist: "Massimo Lippoli", title: "Let It Ride" },
    { artist: "Kerri Chandler", title: "Rain" },
  ]);
});

test("a DJ by name, for pasting their tracklists", () => {
  assert.deepEqual(fromName("  Luke   Una "), { source: "pasted", slug: "luke-una", name: "Luke Una" });
  assert.deepEqual(fromName("Bëar Winder"), { source: "pasted", slug: "bear-winder", name: "Bëar Winder" });
  assert.equal(key(fromName("Luke Una")), "dj:pasted:luke-una");
  assert.equal(pageOf(fromName("Luke Una")), "");
  assert.throws(() => fromName("https://www.facebook.com/lukeuna"));
  assert.throws(() => fromName("instagram.com/lukeuna"));
  assert.throws(() => fromName("   "));
});

test("pasted tracks match a shop's records like a show's", () => {
  const dj = fromName("Luke Una");
  const tracks = tracksOf(dj, { shows: [{ id: "pasted:1", date: 1, name: "Pasted tracklist", pasted: true,
    tracks: parseTracklist("1. Officer John – Pass\n2. Curió Curió - Bem Querer") }] });
  const { records } = matchInventory([
    { seller: "s", id: 1, artist: "Officer John", title: "Pass", format: "12\"" },
    { seller: "s", id: 2, artist: "Someone Else", title: "Pass", format: "12\"" },
  ], buildIndex(tracks));
  assert.deepEqual(records.map((m) => m.listing.id), [1]);
  assert.ok(records[0].record.playlists.has("dj:pasted:luke-una"));
});

test("1001Tracklists and MixesDB pages pasted: cue marks, w/ and unknown tracks", () => {
  const page = [
    "01 [12:34] Kerri Chandler - Rain [MADHOUSE]",
    "w/ Joe Smooth - Promised Land",
    "ID - ID",
    "Moodymann - ID",
    "[107] Rufus & Chaka Khan - Body Heat",
    "[1:42:10] Pépé Bradock - Deep Burnt",
    "? - ?",
    "Syreeta - Tiki Tiki Donga,",
  ].join("\n");
  assert.deepEqual(parseTracklist(page), [
    { artist: "Kerri Chandler", title: "Rain" },
    { artist: "Joe Smooth", title: "Promised Land" },
    { artist: "Rufus & Chaka Khan", title: "Body Heat" },
    { artist: "Pépé Bradock", title: "Deep Burnt" },
    { artist: "Syreeta", title: "Tiki Tiki Donga" },
  ]);
});

test("a pasted tracklist's show date, day first", () => {
  const now = Date.UTC(2026, 11, 12, 10);
  assert.equal(tracklistDate("3 hours for your listening pleasure\nWWFM 11.11.26 luke una", now), Date.UTC(2026, 10, 11, 12));
  assert.equal(tracklistDate("Show of 02/12/2026", now), Date.UTC(2026, 11, 2, 12));
  assert.equal(tracklistDate("2026-11-06 - Bear Winder", now), Date.UTC(2026, 10, 6, 12));
  assert.equal(tracklistDate("31.02.26", now), null); // no such day
  assert.equal(tracklistDate("12.12.19", now), null); // years back: something else
  assert.equal(tracklistDate("Kerri Chandler - Rain", now), null);
  assert.equal(tracklistDate("WWFM luke una With love\n9th December 2026 - 3 Hours", now), Date.UTC(2026, 11, 9, 12)); // his December sheet
  assert.equal(tracklistDate("Live on November 11, 2026", now), Date.UTC(2026, 10, 11, 12));
  assert.equal(tracklistDate("1st of Sept 2026", now), Date.UTC(2026, 8, 1, 12));
  assert.equal(tracklistDate("Mayday 3 2026", now), null); // not a month
});

test("MixesDB: a DJ's category, by link or name", () => {
  assert.equal(mixesdbName("https://www.mixesdb.com/w/Category:Bear_Winder"), "Bear Winder");
  assert.equal(mixesdbName("mixesdb.com/w/Category:Charlie_Bones?x=1"), "Charlie Bones");
  assert.equal(mixesdbName("https://www.nts.live/shows/macca"), null);
  assert.deepEqual(mixesdbCategories("Luke Una"), ["Category:Luke_Una"]);
  assert.deepEqual(mixesdbCategories("luke  una"), ["Category:luke_una", "Category:Luke_Una"]);
});

test("MixesDB: the sets worth reading, newest first", () => {
  const now = Date.UTC(2026, 11, 12);
  assert.equal(mixesdbDate("2026-11-06 - Bear Winder - Soul Heaven Radio 024"), Date.UTC(2026, 10, 6, 12));
  assert.ok(Number.isNaN(mixesdbDate("Bear Winder")));
  const members = [
    { pageid: 1, title: "2025-03-01 - Luke Una - Essential Mix" },
    { pageid: 2, title: "2026-11-06 - Bear Winder - Soul Heaven Radio 024" },
    { pageid: 3, title: "2022-02-13 - VA @ You're A Melody, Corsica Studios" }, // a night's sets: who played what?
    { pageid: 4, title: "2026-08-01 - VA @ Dekmantel Festival" },
    { pageid: 5, title: "2018-10-01 - Macca & Loz Contreras - SUNANDBASS Podcast 76" }, // too old
  ];
  assert.deepEqual(mixesdbSets(members, now).map((x) => [x.id, x.name]), [
    ["mixesdb:2", "Bear Winder - Soul Heaven Radio 024"],
    ["mixesdb:1", "Luke Una - Essential Mix"],
  ]);
});

test("MixesDB: a set's tracks from its wiki text", () => {
  const listed = `== File details ==
{{StandardShow1h}}

== Tracklist ==
<list>
[02] Federal Hill - We Got It Goin On
[06] Karess - Love (A Wonderful Thing) [Fresh]
[10] ?
[19] [[Mike Delgado]] - Byrdman's Revenge (Mutiny's Trigger To Love Mix) [Sunflower]
...
</list>

[[Category:2026]]
[[Category:Bear Winder]]`;
  assert.deepEqual(mixesdbTracks(listed), [
    { artist: "Federal Hill", title: "We Got It Goin On" },
    { artist: "Karess", title: "Love (A Wonderful Thing)" },
    { artist: "Mike Delgado", title: "Byrdman's Revenge (Mutiny's Trigger To Love Mix)" },
  ]);
  const numbered = `== Notes ==
Episode #1598 - with a dash

== Tracklist ==
# [00:00] Grupo Serenata - Sodade, Tem Pena D'Mim [Not On Label]
# [66:15] + River Ocean Feat. India - Love & Happiness [Strictly Rhythm]
# [42:54] The Mighty Zaf & Linkwood Pres. - Yokai ['80s - ES-12005]

== Comments ==
# Someone - Not A Track`;
  assert.deepEqual(mixesdbTracks(numbered), [
    { artist: "Grupo Serenata", title: "Sodade, Tem Pena D'Mim" },
    { artist: "River Ocean Feat. India", title: "Love & Happiness" },
    { artist: "The Mighty Zaf & Linkwood Pres.", title: "Yokai" },
  ]);
  assert.deepEqual(mixesdbTracks("No tracklist here"), []);
});

test("a DJ added by name: their own NTS show, not one that shares a word", () => {
  const show = (title, path) => ({ article_type: "show", title, article: { path } });
  const shanti = { results: [show("Shanti Celeste", "/shows/shanticeleste"), show("The Cure Takeover", "/shows/the-cure")] };
  assert.deepEqual(ntsShowNamed(shanti, "shanti celeste"), { source: "nts", slug: "shanticeleste", name: "Shanti Celeste" });
  const macca = { results: [{ article_type: "episode", title: "Macca", article: { path: "/shows/macca/episodes/x" } },
    show("The One Glove Breakfast Show w/ Macca", "/shows/macca")] };
  assert.deepEqual(ntsShowNamed(macca, "Macca"), { source: "nts", slug: "macca", name: "Macca" });
  assert.equal(ntsShowNamed({ results: [show("Panda Bear & Sonic Boom", "/shows/panda-bear-sonic-boom")] }, "Bear Winder"), null);
  assert.equal(ntsShowNamed(null, "Bear Winder"), null);
});

test("a DJ's shows are read with nothing saved yet, in order, and one that fails is tried again later", async () => {
  const { load } = await import("../js/djs.js");
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("mixesdb.com")) return new Response(JSON.stringify({ query: { categorymembers: [] } }));
    if (u.includes("/episodes?")) return new Response(JSON.stringify({ results: ["a", "b", "c"].map((id, i) => ({ episode_alias: id, broadcast: `2026-12-0${5 - i}T13:00:00Z`, name: id })) }));
    if (u.includes("/episodes/b/")) return new Response("{}", { status: 500 });
    return new Response(JSON.stringify({ results: [{ artist: "Larry Heard", title: u.split("/episodes/")[1][0], offset: 60 }] }));
  };
  try {
    const data = await load({ source: "nts", slug: "test", name: "Test" });
    assert.equal(data.error, undefined);
    assert.deepEqual(data.shows.map((s) => [s.id, s.tracks.length, !!s.failed]), [["a", 1, false], ["b", 0, true], ["c", 1, false]]);
    assert.deepEqual(data.shows[0].tracks[0], { artist: "Larry Heard", title: "a", at: 60 });
  } finally {
    globalThis.fetch = real;
  }
});

test("a MixesDB page of one of their shows isn't a second show, even dated a few days off", async () => {
  const { sameShow } = await import("../js/djs.js");
  const tracks = (...titles) => titles.map((title) => ({ artist: "A", title }));
  const show = { date: Date.parse("2026-01-29T13:00:00Z"), tracks: tracks("1", "2", "3", "4", "5", "6") };
  assert.equal(sameShow({ date: Date.parse("2026-01-27T12:00:00Z"), tracks: tracks("1", "2", "3", "x", "y") }, show), true);
  assert.equal(sameShow({ date: Date.parse("2026-01-27T12:00:00Z"), tracks: tracks("1", "2", "v", "w", "x") }, show), false); // a club night that week
  assert.equal(sameShow({ date: Date.parse("2026-01-29T12:00:00Z"), tracks: tracks("x") }, show), true); // the same day
  assert.equal(sameShow({ date: Date.parse("2025-06-01T12:00:00Z"), tracks: show.tracks }, show), false);
});
