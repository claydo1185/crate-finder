// DJs you follow: the tracks they play on their radio shows, so a shop's records they played can show on
// its page ("Played by your DJs"), as records from your playlists do. NTS and Mixcloud let apps read
// shows and their tracklists straight from the browser. A DJ who doesn't post tracklists (many don't
// on Mixcloud) has nothing to read: Settings says so. Do!! You!!! posts none either, but its track ID
// log (doyoutrackid.com) lists every track the station plays, so a show there is a time slot. MixesDB,
// a wiki of DJ sets' tracklists, adds every DJ's sets by their name (club nights, Essential Mixes,
// podcasts): see mixesdbSets. With your own YouTube key, so do the tracklists people post under a DJ's
// sets on YouTube: see videoTracks. For DJs who only post tracklists on Facebook or Instagram (Luke Una), you
// paste them, or read them from photos (ocr.js): see parseTracklist. Fans who keep a Spotify playlist of a
// DJ's show add songs from each one a few days after it, so those dates name a show's songs: see fanlists.js.

import { prefs, idb } from "./store.js";
import { artistParts, normalize } from "./match.js";
import * as yt from "./ytsearch.js";
import { fanShows, trustPicks } from "./fanlists.js";
import { postedShows } from "./postedlists.js";

/** Followed until you change the list in Settings. */
export const DEFAULT_DJS = [
  { source: "nts", slug: "macca", name: "Macca" }, // The One Glove Breakfast Show
  { source: "nts", slug: "shanticeleste", name: "Shanti Celeste" },
  { source: "mixcloud", slug: "lukeuna", name: "Luke Una" },
  { source: "trackid", slug: "breakfast", name: "Charlie Bones" }, // Do!! You!!!'s breakfast show
  { source: "pasted", slug: "bear-winder", name: "Bear Winder" }, // her sets on MixesDB, and the records she posts (postedlists.js)
];

/**
 * Shows on Do!! You!!!'s track ID log, by time slot in London time. Charlie Bones' breakfast show is
 * weekdays 9am to 1pm; guests sometimes cover it, and their tracks count too.
 */
export const TRACKID_SHOWS = {
  breakfast: { name: "Charlie Bones", show: "The Do!! You!!! Breakfast Show", days: [1, 2, 3, 4, 5], from: 9, to: 13 },
};

export const SHOWS = 30; // each DJ's latest shows that are read
const NTS_PAGE = 12; // NTS gives at most 12 episodes a request
const REFRESH_MS = 6 * 3600e3; // look for new shows after 6 hours
const RETRY_MS = 5 * 60e3; // sooner when some couldn't be read
const RECHECK_EMPTY_MS = 3 * 864e5; // a show's tracklist can go up a few days after it airs
export const SOURCE_NAMES = { nts: "NTS", mixcloud: "Mixcloud", trackid: "Do!! You!!!", pasted: "Pasted", mixesdb: "MixesDB", youtube: "YouTube", fans: "Fans' playlists" };
const MIXESDB = "https://www.mixesdb.com/w/api.php";
const DETAILS = 2; // bump when saved shows gain details (2: artwork, genres, when a track was played, its ISRC)
const SETS_YEARS = 2; // what they play now; an older namesake's sets stay out too (there's a drum & bass Macca)

export function key(dj) {
  return `dj:${dj.source}:${dj.slug.toLowerCase()}`;
}

export function list() {
  const saved = prefs.get("djs", null);
  return Array.isArray(saved) ? saved : DEFAULT_DJS;
}

export function save(djs) {
  prefs.set("djs", djs);
}

/** Where a DJ's shows are on the web. */
export function pageOf(dj) {
  if (dj.source === "pasted") return ""; // only what you've pasted
  if (dj.source === "trackid") return "https://doyoutrackid.com/";
  return dj.source === "nts" ? `https://www.nts.live/shows/${encodeURIComponent(dj.slug)}`
    : `https://www.mixcloud.com/${encodeURIComponent(dj.slug)}/`;
}

// Mixcloud pages that aren't someone's shows.
const MIXCLOUD_PAGES = new Set(["discover", "live", "upload", "select", "settings", "dashboard", "search", "categories",
  "tag", "genres", "about", "pro", "creators", "legal", "help", "login", "signup", "favorites", "listens"]);

/**
 * An NTS show or Mixcloud account from a link to it (or to one of its shows): {source, slug}, or null.
 * "nts.live/shows/macca/episodes/…" -> {source: "nts", slug: "macca"}; "mixcloud.com/lukeuna/" -> mixcloud.
 * Any doyoutrackid.com link is Charlie Bones' breakfast show, the one slot the app knows there.
 */
export function parseLink(text) {
  let url;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m)\./, "").toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (host === "doyoutrackid.com") return { source: "trackid", slug: "breakfast" };
  if (host === "nts.live" && parts[0] === "shows" && /^[\w-]+$/.test(parts[1] || "")) return { source: "nts", slug: parts[1] };
  if (host === "mixcloud.com" && /^[\w-]+$/.test(parts[0] || "") && !MIXCLOUD_PAGES.has(parts[0].toLowerCase())) {
    return { source: "mixcloud", slug: parts[0] };
  }
  return null;
}

/** A show's name as a DJ's: "The One Glove Breakfast Show w/ Macca" -> "Macca". */
export function djName(showName) {
  const name = (showName || "").trim();
  const m = /\bw\/\s*(.+)$/i.exec(name);
  return m ? m[1].trim() : name;
}

/** A name for comparing: "Shanti Celeste", "shanti celeste" and "ShantiCeleste" are the same. */
const loose = (text) => (text || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * The show in NTS's search results that's the DJ's own: named after them ("Shanti Celeste", or
 * "The One Glove Breakfast Show w/ Macca"). {source: "nts", slug, name}, or null. NTS's search also
 * gives shows that only share a word ("Panda Bear & Sonic Boom" for Bear Winder), which don't count. Pure.
 */
export function ntsShowNamed(body, name) {
  const want = loose(name);
  for (const r of body?.results || []) {
    const slug = /^\/shows\/([\w-]+)\/?$/.exec(r?.article?.path || "")?.[1];
    if (r.article_type === "show" && slug && want && loose(djName(r.title)) === want) return { source: "nts", slug, name: djName(r.title) };
  }
  return null;
}

/** Look a DJ up on NTS by name: their show, or null. */
export async function findOnNts(name, { signal } = {}) {
  const q = new URLSearchParams({ q: name, version: "2", offset: "0", limit: "12" });
  q.append("types[]", "show");
  return ntsShowNamed(await getJson(`https://www.nts.live/api/v2/search?${q}`, signal), name);
}

/**
 * A DJ you'll paste tracklists for, from their name: {source: "pasted", slug, name}. Throws if it looks
 * like a link (one the app can't read).
 */
export function fromName(text) {
  const name = (text || "").trim().replace(/\s+/g, " ");
  if (!name || /:\/\/|^www\.|\.(com|net|org|live|fm|io|co)\b|\//i.test(name)) {
    throw new Error("Paste a link to an NTS show (nts.live/shows/…), a Mixcloud page (mixcloud.com/…) or a MixesDB DJ (mixesdb.com/w/Category:…), or type the DJ's name. For one mix, add its DJ first, then paste the link under their name.");
  }
  const slug = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return { source: "pasted", slug: slug || "dj", name };
}

export async function getJson(url, signal) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw Object.assign(new Error(res.status === 404 ? "Not found." : `Couldn't read it (${res.status}).`), { status: res.status });
  return res.json();
}

export const nts = (path) => `https://www.nts.live/api/v2/shows/${path}`;
export const mixcloud = (path) => `https://api.mixcloud.com/${path}`;
const trackid = (day) => { // "2026-12-11" -> that day's log
  const [y, m, d] = day.split("-");
  return `https://3rqvxp6o77.execute-api.eu-central-1.amazonaws.com/api/archive/${d}/${m}/${y}`;
};

/** Check a DJ's link works, and find their name: {source, slug, name}. */
export async function lookUp(link, { signal } = {}) {
  const dj = parseLink(link);
  if (!dj) throw new Error("Paste a link to an NTS show (nts.live/shows/…) or a Mixcloud account (mixcloud.com/…).");
  if (dj.source === "trackid") return { ...dj, name: TRACKID_SHOWS[dj.slug].name };
  try {
    if (dj.source === "nts") {
      const show = await getJson(nts(encodeURIComponent(dj.slug)), signal);
      return { ...dj, name: djName(show.name) || dj.slug };
    }
    const user = await getJson(mixcloud(`${encodeURIComponent(dj.slug)}/`), signal);
    return { ...dj, slug: user.username || dj.slug, name: user.name || dj.slug };
  } catch (err) {
    if (err.status === 404) throw new Error(`${SOURCE_NAMES[dj.source]} doesn't have that ${dj.source === "nts" ? "show" : "account"}.`);
    throw err;
  }
}

/** An object without its empty values, so what isn't known takes no room on the phone. */
const known = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== "" && !(Array.isArray(v) && !v.length)));
const GENRES = 3; // a show's first few say enough

/** Shows, newest first: [{id, date (ms), name, art, genres}]. Pure, for NTS's and Mixcloud's answers. */
export function ntsEpisodes(body) {
  return (body?.results || []).filter((e) => e.episode_alias).map((e) => ({
    id: e.episode_alias, date: Date.parse(e.broadcast) || 0, name: (e.name || "").trim(),
    ...known({ art: e.media?.picture_medium_large || e.media?.picture_medium, genres: (e.genres || []).map((g) => g.value).filter(Boolean).slice(0, GENRES) }),
  }));
}
export function mixcloudEpisodes(body) {
  return (body?.data || []).filter((e) => e.key).map((e) => ({
    id: e.key, date: Date.parse(e.created_time) || 0, name: (e.name || "").trim(),
    ...known({ art: e.pictures?.["640wx640h"] || e.pictures?.large, genres: (e.tags || []).map((t) => t.name).filter(Boolean).slice(0, GENRES) }),
  }));
}

/** A show's tracklist: [{artist, title}], with how many seconds in it came (at) and its recording's code (isrc) when known. Pure. */
export function ntsTracks(body) {
  return (body?.results || []).map((t) => ({
    artist: (t.artist || "").trim(), title: (t.title || "").trim(), ...known({ at: t.offset ?? t.offset_estimate, isrc: t.isrc_id }),
  })).filter((t) => t.artist && t.title);
}
export function mixcloudTracks(body) {
  return (body?.sections || []).map((s) => ({ artist: (s.track?.artist?.name || "").trim(), title: (s.track?.name || "").trim() }))
    .filter((t) => t.artist && t.title);
}

/** "2026-12-11 09:37:12+0000" -> ms. Safari won't read that as it is. NaN if it isn't a time. */
export function parseStamp(text) {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/.exec((text || "").trim());
  if (!m) return NaN;
  const zone = !m[3] || m[3] === "Z" ? "Z" : `${m[3].slice(0, 3)}:${m[3].slice(-2)}`;
  return Date.parse(`${m[1]}T${m[2]}${zone}`);
}

const LONDON = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});

/** A moment in London time: {day: "2026-12-11", hour: 9}. Summer time included. */
export function londonTime(ms) {
  const p = Object.fromEntries(LONDON.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 };
}

/** A track ID slot's last n days on air up to now, newest first: [{id: "2026-12-11", date, name}]. Pure. */
export function trackidEpisodes(slot, now, n = SHOWS) {
  const today = londonTime(now);
  const [y, m, d] = today.day.split("-").map(Number);
  const out = [];
  for (let back = 0; out.length < n && back < n * 3; back += 1) {
    const noon = new Date(Date.UTC(y, m - 1, d - back, 12)); // that day's date, whatever the clocks did
    if (!slot.days.includes(noon.getUTCDay())) continue;
    if (back === 0 && today.hour < slot.from) continue; // today's show hasn't started
    out.push({ id: noon.toISOString().slice(0, 10), date: noon.getTime(), name: slot.show });
  }
  return out;
}

/** What a slot played on a day, from that day's log, in the order played, each track once: [{artist, title, album}]. Pure. */
export function trackidTracks(body, slot, day) {
  const seen = new Set();
  return (body?.tracks || [])
    .map((t) => ({ t, at: parseStamp(t.played_datetime) }))
    .filter(({ at }) => Number.isFinite(at))
    .map(({ t, at }) => ({ t, at, london: londonTime(at) }))
    .filter(({ london }) => london.day === day && london.hour >= slot.from && london.hour < slot.to)
    .sort((a, b) => a.at - b.at)
    .map(({ t }) => ({ artist: (t.artist || "").trim(), title: (t.title || "").trim(), album: (t.album || "").trim() }))
    .filter((t) => {
      const k = `${t.artist}|${t.title}`.toLowerCase();
      if (!t.artist || !t.title || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

// What's around a track on a tracklist line: bullets, numbers, times, emoji.
const BULLETS = /^[\s•·*▪►▶◦●○■□➤→>|~+]+/u;
const DASH_BULLET = /^[-–—]\s+/;
const TIME = /^[[(]?\d{1,3}(?::\d{2}){1,2}[\])]?\s*[-–—:.]?\s*/; // "12:34", "[1:02:33]", MixesDB's "[105:12]"
const CUE = /^\[\d{1,3}\]\s*/; // MixesDB's minute marks: "[02]", "[107]"
const PLAYED_WITH = /^w\/\s*/i; // 1001Tracklists: "w/ Artist - Title", played over the track before
const UNKNOWN = /^(?:\?+|id|unknown(?: (?:artist|track|title))?|n\/a)$/i; // "? - ?", "ID - ID": a track nobody named
const NUMBER = /^(?:#?\d{1,3}\s*[.)\]:]|0\d(?=\s))\s*/; // "1." "01)" "#3:" or a padded "01 "
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D\u20E3]/gu;
const PLAYED_ON = /(?:\s*[·•|]\s*(?:Spotify|Deezer|YouTube|Apple Music|Tidal|Beatport|Bandcamp|SoundCloud|Discogs)\b)+.*$/i; // TrackID.ninja's links after a track
const NOT_TRACKS = /^(?:track ?list(?:ing)?|playlist|mixed|presented|hosted|produced|recorded|artwork|photo)\b/i;

/** Whether a track has a name: not "ID - ID" or NTS's "Unknown Artist - Unknown Track". */
export const isNamed = (t) => !UNKNOWN.test(t.artist) && !UNKNOWN.test(t.title);

const opened = (line) => (line.match(/[([]/g) || []).length - (line.match(/[)\]]/g) || []).length;

/**
 * Lines put back together where a bracket was broken across them, as posts often wrap:
 * "Massimo Lippoli - Let It Ride (Dario D'Attis" + "Remix)".
 */
function joinBroken(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    while (opened(line) > 0 && i + 1 < lines.length && lines[i + 1].trim() && opened(lines[i + 1]) < 0) line += ` ${lines[++i].trim()}`;
    out.push(line);
  }
  return out;
}

/** "Tracklights EP — (Crackazat": a bracket that's never closed, and the dash before it, left off. */
function unbroken(title) {
  let t = title;
  while (opened(t) > 0) {
    const at = Math.max(t.lastIndexOf("("), t.lastIndexOf("["));
    if (at < 0) break;
    t = t.slice(0, at);
  }
  return t.replace(/[\s\-–—,;:]+$/, "").trim() || title;
}

/** One line of a pasted tracklist as {artist, title}, or null when it isn't a track. */
function trackLine(raw) {
  let line = raw.replace(EMOJI, " ").replace(/\s+/g, " ").replace(PLAYED_ON, "").replace(/(\s+@[\w.]+)+\s*$/, "").trim(); // a credit at the end: "… [1999] @djdannyfoster"
  if (!line || /https?:\/\/|www\.|^#|@\w|:$/i.test(line) || line.length > 150) return null;
  for (let before = ""; before !== line;) { // strip bullets, numbers and times, in any order
    before = line;
    line = line.replace(BULLETS, "").replace(DASH_BULLET, "").replace(TIME, "").replace(CUE, "").replace(NUMBER, "")
      .replace(PLAYED_WITH, "").trim();
  }
  if (NOT_TRACKS.test(line)) return null;
  let artist;
  let title;
  const spaced = /\s+[-–—]\s+/.exec(line) || /[–—]/.exec(line); // a plain "-" only with spaces: "Jay-Z" is a name
  if (spaced) {
    artist = line.slice(0, spaced.index);
    title = line.slice(spaced.index + spaced[0].length);
  } else {
    const by = line.toLowerCase().lastIndexOf(" by "); // "Title by Artist": the last " by ", for "Stand By Me by Ben E. King"
    if (by < 0) return null;
    title = line.slice(0, by);
    artist = line.slice(by + 4);
  }
  artist = artist.replace(/^["“”'‘’]+|["“”'‘’]+$/g, "").trim();
  title = unbroken(title).replace(/\s*\[[^\]]*\]\s*$/, "") // a label at the end: "[Rush Hour]"
    .replace(/[\s,;:]+$/, "") // "Tiki Tiki Donga, respect to Rick" read as far as the comma
    .replace(/^["“”'‘’]+|["“”'‘’]+$/g, "").trim();
  // A sentence with a dash in it isn't a track: "My latest show is up on Worldwide FM - listen back…"
  if (!artist || !title || artist.length > 60 || artist.split(" ").length > 7 || title.length > 100) return null;
  return isNamed({ artist, title }) ? { artist, title } : null;
}

/**
 * The tracks in a pasted Facebook or Instagram post, or a show's description: lines like "Artist – Title"
 * (any dash) or "Title by Artist", with numbers, times, bullets and emoji around them left out. Lines
 * without one, links and hashtags are skipped, and a track listed twice is kept once. Pure.
 */
export function parseTracklist(text) {
  const seen = new Set();
  const out = [];
  for (const raw of joinBroken((text || "").split(/\r?\n/))) {
    const t = trackLine(raw);
    const k = t && `${t.artist}|${t.title}`.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * The show's date in a pasted tracklist, if it gives one: "WWFM 11.11.26", "11/11/2026", "2026-11-11"
 * (day first, as in the UK), "9th December 2026" or "December 9, 2026". Noon that day (UTC) in ms, or null; a
 * date more than a year back or in the future doesn't count. Pure.
 */
export function tracklistDate(text, now = Date.now()) {
  const s = String(text || "");
  const iso = /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/.exec(s);
  const uk = /\b(\d{1,2})[./](\d{1,2})[./](20\d{2}|\d{2})\b/.exec(s);
  const month = (w) => MONTHS.indexOf(w.slice(0, 3).toLowerCase()) + 1;
  const MON = "(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\.?";
  const dayFirst = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON},?\\s+(20\\d{2})\\b`, "i").exec(s);
  const monthFirst = new RegExp(`\\b${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d{2})\\b`, "i").exec(s);
  const [y, m, d] = iso ? [+iso[1], +iso[2], +iso[3]] : uk ? [+uk[3] < 100 ? 2000 + +uk[3] : +uk[3], +uk[2], +uk[1]]
    : dayFirst ? [+dayFirst[3], month(dayFirst[2]), +dayFirst[1]] : monthFirst ? [+monthFirst[3], month(monthFirst[1]), +monthFirst[2]] : [];
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const at = Date.UTC(y, m - 1, d, 12);
  if (new Date(at).getUTCDate() !== d || at > now + 864e5 || at < now - 366 * 864e5) return null;
  return at;
}

// ---------------------------------------------------------------------------
// MixesDB: its wiki API lets other sites read it. A DJ's sets are the pages in their category
// ("Category:Luke_Una"), titled "2026-11-06 - Bear Winder - Soul Heaven Radio 024".

export const mixesdbUrl = (params) => `${MIXESDB}?${new URLSearchParams({ ...params, format: "json", formatversion: "2", origin: "*" })}`;

/** A DJ's name from a link to their MixesDB category: "mixesdb.com/w/Category:Luke_Una" -> "Luke Una". */
export function mixesdbName(text) {
  const m = /mixesdb\.com\/w\/Category:([^?#/]+)/i.exec(text || "");
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]).replace(/_/g, " ").replace(/\s+/g, " ").trim() || null;
  } catch {
    return null;
  }
}

/** The categories a DJ's sets could be in: their name as written, then in title case ("luke una"). */
export function mixesdbCategories(name) {
  const plain = (name || "").trim().replace(/\s+/g, " ");
  const titled = plain.replace(/(^|[\s-])(\p{Ll})/gu, (_, before, letter) => before + letter.toUpperCase());
  return [...new Set([plain, titled])].filter(Boolean).map((n) => `Category:${n.replace(/ /g, "_")}`);
}

/** A set's date from its title, "2026-11-06 - …": noon that day (UTC) in ms, or NaN. */
export function mixesdbDate(title) {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?\s/.exec(title || "");
  return m ? Date.UTC(+m[1], (+m[2] || 1) - 1, +m[3] || 1, 12) : NaN;
}

/**
 * The sets worth reading from a category's pages, newest first: [{id, pageid, date, name}]. "VA" pages
 * (a night's or a station's sets together) are left out, as they don't say who played what, and so are
 * sets more than two years old. Pure.
 */
export function mixesdbSets(members, now, n = SHOWS) {
  const since = now - SETS_YEARS * 365.25 * 864e5;
  return (members || [])
    .map((p) => ({
      id: `mixesdb:${p.pageid}`, pageid: p.pageid, date: mixesdbDate(p.title),
      name: (p.title || "").replace(/^\d{4}(?:-\d{2}){0,2}\s+-\s+/, ""),
    }))
    .filter((x) => Number.isFinite(x.date) && x.date >= since && x.date <= now + 864e5 && !/^VA\b/.test(x.name))
    .sort((a, b) => b.date - a.date)
    .slice(0, n);
}

/** Wiki markup out of a line: links ("[[Kerri Chandler]]"), bold and italics, tags, comments, templates. */
function wikiPlain(line) {
  return line.replace(/<!--.*?-->/g, "").replace(/<\/?[a-z][^>]*>/gi, "").replace(/\{\{[^}]*\}\}/g, "")
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, "$1").replace(/'{2,}/g, "").trim();
}

/**
 * A set's tracks from its page's wiki text: the lines under "== Tracklist ==", like
 * "# [00:00] Grupo Serenata - Sodade [Not On Label]" or "[02] Federal Hill - We Got It Goin On". Pure.
 */
export function mixesdbTracks(wikitext) {
  const lines = String(wikitext || "").split(/\r?\n/);
  const start = lines.findIndex((l) => /^==\s*Tracklist\s*==\s*$/i.test(l.trim()));
  if (start < 0) return [];
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (/^==[^=]/.test(line) || /^\[\[Category:/i.test(line)) break; // the next section
    out.push(wikiPlain(line).replace(/^[#*:;]+\s*/, ""));
  }
  return parseTracklist(out.join("\n"));
}

/** A DJ's latest sets on MixesDB, found by their name: {at, category, shows}. Two requests. */
async function mixesdbRead(dj, saved, signal) {
  let category = null;
  let members = [];
  for (const cat of saved?.category ? [saved.category] : mixesdbCategories(dj.name)) {
    const body = await getJson(mixesdbUrl({
      action: "query", list: "categorymembers", cmtitle: cat, cmnamespace: "0", cmtype: "page", cmlimit: "50", cmdir: "desc",
    }), signal);
    members = body?.query?.categorymembers || [];
    if (members.length) {
      category = cat;
      break;
    }
  }
  const sets = mixesdbSets(members, Date.now());
  const shows = [];
  if (sets.length) {
    const body = await getJson(mixesdbUrl({
      action: "query", prop: "revisions", rvprop: "content", rvslots: "main", pageids: sets.map((x) => x.pageid).join("|"),
    }), signal);
    const text = new Map((body?.query?.pages || []).map((p) => [p.pageid, p.revisions?.[0]?.slots?.main?.content || ""]));
    for (const x of sets) shows.push({ id: x.id, date: x.date, name: x.name, tracks: mixesdbTracks(text.get(x.pageid)), mixesdb: true });
  }
  return { at: Date.now(), category, shows };
}

/** A DJ's MixesDB sets, saved on the phone and read again after 6 hours like their shows. */
async function mixesdbShows(dj, { signal, fresh = false } = {}) {
  const k = `${key(dj)}:mixesdb`;
  const saved = await idb.get(k).catch(() => null);
  if (saved && !fresh && Date.now() - saved.at < REFRESH_MS) return saved;
  try {
    const out = await mixesdbRead(dj, saved, signal);
    await idb.set(k, out).catch(() => {});
    return out;
  } catch (err) {
    if (err.name === "AbortError") throw err;
    const kept = { category: null, shows: [], ...saved, at: Date.now() - REFRESH_MS + 3600e3 }; // try again in an hour
    await idb.set(k, kept).catch(() => {});
    return kept;
  }
}

// ---------------------------------------------------------------------------
// YouTube: people post what a set played, with its times, in the video's description or a comment, and with
// your own key (ytsearch.js) the app can read both. It can't listen to the set or read YouTube's own music
// credits: YouTube's rules don't let apps have a video's sound, and it doesn't give them the credits.

const YT_SETS = 12; // a DJ's videos that are read
const YT_REFRESH_MS = 864e5; // once a day: it takes one of the day's 100 searches
const YT_KEEP_MS = 30 * 864e5; // YouTube's rules: what it says is read again or deleted within 30 days
const MIN_ON_YOUTUBE = 3; // fewer tracks than this are chat
const CLOCK = String.raw`((?:\d{1,2}:)?\d{1,3}:\d{2})`;
const STARTS_TIMED = new RegExp(String.raw`^[^\p{L}\d]*(?:\d{1,3}[\s.)\]-]+[^\p{L}\d]*)?${CLOCK}(?![\d:])`, "u"); // "0:00 A – B", "3. [1:02:33] A – B"
const ENDS_TIMED = new RegExp(String.raw`[\s\-–—@|([]+${CLOCK}[\s)\].]*$`); // "A – B (12:34)"
const AFTER_TIME = new RegExp(String.raw`^(?:\s*[-–—]\s*${CLOCK})?[\s)\].:|\-–—]+`); // the rest of "[0:00 - 4:20] A – B"
const LIST_HEADING = /^[^\p{L}\d]*(?:full\s+)?(?:track|set)[\s-]?list(?:ing)?[^\p{L}\d]*$/iu;

/**
 * The tracks in a video's description or a comment that have a time, which is how people post a set's:
 * [{artist, title, at (seconds)}], or [] when there are too few to be a tracklist. Lines without a time
 * don't count, as they're mostly chat and credits ("Camera – Jo Smith"). Pure.
 */
export function timedTracks(text) {
  const seen = new Set();
  const out = [];
  for (const raw of joinBroken(String(text || "").split(/\r?\n/))) {
    const first = STARTS_TIMED.exec(raw);
    const m = first || ENDS_TIMED.exec(raw);
    const t = m && trackLine(first ? raw.slice(m[0].length).replace(AFTER_TIME, "") : raw.slice(0, m.index));
    const k = t && `${t.artist}|${t.title}`.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k);
    out.push({ ...t, at: m[1].split(":").reduce((s, n) => s * 60 + Number(n), 0) });
  }
  if (out.length < MIN_ON_YOUTUBE) return [];
  if (out.every((t, i) => !i || t.at >= out[i - 1].at)) return out;
  return out.map(({ at, ...t }) => t); // those are the songs' lengths, or muddled
}

/** The tracks in a tracklist pasted by hand (see parseTracklist), each with its time when the list gives them. Pure. */
export function pastedTracks(text) {
  const at = new Map(timedTracks(text).map((t) => [`${t.artist}|${t.title}`, t.at]));
  return parseTracklist(text).map((t) => ({ ...t, ...known({ at: at.get(`${t.artist}|${t.title}`) }) }));
}

/** The tracks under a "Tracklist" heading, times or not, up to the next section. Pure. */
function headedTracks(text) {
  const lines = joinBroken(String(text || "").split(/\r?\n/));
  const start = lines.findIndex((l) => LIST_HEADING.test(l));
  if (start < 0) return [];
  const list = [];
  let gap = false;
  for (const line of lines.slice(start + 1)) {
    if (!line.trim()) gap = true;
    else if (trackLine(line)) {
      list.push(line);
      gap = false;
    } else if (gap && list.length) break;
  }
  const tracks = parseTracklist(list.join("\n"));
  return tracks.length < MIN_ON_YOUTUBE ? [] : tracks;
}

/** A set's tracks from what's written under its video: {tracks, by}. by: "description", "comment" or "" for none. Pure. */
export function videoTracks(description, comments = []) {
  const [timed, headed] = [timedTracks(description), headedTracks(description)];
  const own = timed.length >= headed.length ? timed : headed;
  if (own.length) return { tracks: own, by: "description" };
  const best = comments.map(timedTracks).reduce((a, b) => (b.length > a.length ? b : a), []);
  return { tracks: best, by: best.length ? "comment" : "" };
}

/** Whether a DJ's name is enough to search YouTube with. One word isn't: "Macca" is mostly Paul McCartney. Pure. */
export const searchable = (dj) => normalize(dj.name).includes(" ");

/**
 * Whether a video is a DJ's own set, going by its title or channel: not a mix of their records by somebody
 * else ("House Mix ft. Shanti Celeste", "… (Shanti Celeste Remix)"), nor a line-up that doesn't say who
 * played what. Pure.
 */
export function isTheirSet({ title, channel }, name) {
  const want = ` ${normalize(name)} `;
  if (` ${normalize(channel)} `.includes(want)) return true;
  const words = ` ${normalize(title)} `;
  const at = words.indexOf(want);
  if (at < 0 || (title || "").split(",").length > 2) return false;
  return !/ (?:ft|feat|featuring) /.test(words.slice(0, at + 1)) && !/^(?:remix|edit|rework|dub)\b/.test(words.slice(at + want.length));
}

/** A video (see ytsearch.js) with its tracks: {tracks, by}. Comments are only read when its description has none. */
async function readVideo(v, signal) {
  const own = videoTracks(v.description);
  return own.tracks.length ? own : videoTracks("", await yt.comments(v.id, { signal }));
}

/** A video by its id, with its tracks: {name, channel, date, seconds, tracks, by}, or null when it's gone. Needs your key. */
export async function youtubeSet(id, signal) {
  const [v] = await yt.videos([id], { signal });
  return v ? { name: v.title, channel: v.channel, date: tracklistDate(v.title) || v.date, seconds: v.seconds, ...await readVideo(v, signal) } : null;
}

/** A DJ's sets on YouTube, newest first, as shows. One search, then up to a request a video. */
async function youtubeRead(dj, signal) {
  if (!searchable(dj)) return [];
  const found = await yt.searchSets(dj.name, Date.now() - SETS_YEARS * 365.25 * 864e5, { signal });
  const ids = found.filter((v) => isTheirSet(v, dj.name)).slice(0, YT_SETS).map((v) => v.id);
  const sets = ids.length ? await yt.videos(ids, { signal }) : [];
  const shows = await Promise.all(sets.map(async (v) => ({
    id: `youtube:${v.id}`, date: tracklistDate(v.title) || v.date, name: v.title, youtube: true, ...known({ art: v.art }),
    tracks: (await readVideo(v, signal)).tracks,
  })));
  return shows.filter((x) => x.tracks.length).sort((a, b) => b.date - a.date);
}

/** Tracklists you saved from a YouTube link: read again before they're 30 days old, and dropped if they've gone. */
async function refreshFromYoutube(dj, signal) {
  const due = (await pastedShows(dj)).filter((x) => x.readAt && Date.now() - x.readAt > YT_KEEP_MS - 5 * 864e5);
  if (!due.length) return;
  const now = new Map();
  for (const x of due) now.set(x.id, await youtubeSet(x.id.replace("mix:youtube:", ""), signal));
  const shows = (await pastedShows(dj)).filter((x) => !now.has(x.id) || now.get(x.id)?.tracks.length)
    .map((x) => (now.has(x.id) ? { ...x, tracks: now.get(x.id).tracks, readAt: Date.now() } : x));
  await idb.set(`${key(dj)}:pasted`, shows);
}

/** What's saved of a DJ's YouTube sets: {at, readAt, shows, error}, or null with none, no key, or when it's too old to keep. */
async function youtubeSaved(dj) {
  const k = `${key(dj)}:youtube`;
  const saved = await idb.get(k).catch(() => null);
  if (saved && yt.hasKey() && Date.now() - saved.readAt < YT_KEEP_MS) return saved;
  if (saved) await idb.del(k).catch(() => {});
  return null;
}

/** A DJ's YouTube sets, read once a day (fresh: again after an hour), or null without a key. */
async function youtubeShows(dj, { signal, fresh = false } = {}) {
  const saved = await youtubeSaved(dj);
  if (!yt.hasKey()) return null;
  if (saved && Date.now() - saved.at < (fresh ? 3600e3 : YT_REFRESH_MS)) return saved;
  const now = Date.now();
  let out;
  try {
    await refreshFromYoutube(dj, signal);
    out = { at: now, readAt: now, shows: await youtubeRead(dj, signal) };
  } catch (err) {
    if (err.name === "AbortError") throw err;
    out = { readAt: now, shows: [], ...saved, at: now - YT_REFRESH_MS + 3600e3, error: err.message }; // try again in an hour
  }
  await idb.set(`${key(dj)}:youtube`, out).catch(() => {});
  return out;
}

async function episodesOf(dj, signal) {
  if (dj.source === "pasted") return [];
  if (dj.source === "trackid") return TRACKID_SHOWS[dj.slug] ? trackidEpisodes(TRACKID_SHOWS[dj.slug], Date.now()) : [];
  const slug = encodeURIComponent(dj.slug);
  if (dj.source === "mixcloud") return mixcloudEpisodes(await getJson(mixcloud(`${slug}/cloudcasts/?limit=${SHOWS}`), signal));
  const out = [];
  for (let offset = 0; out.length < SHOWS; offset += NTS_PAGE) {
    const page = ntsEpisodes(await getJson(nts(`${slug}/episodes?offset=${offset}&limit=${NTS_PAGE}`), signal));
    out.push(...page);
    if (page.length < NTS_PAGE) break;
  }
  return out.slice(0, SHOWS);
}

async function tracklistOf(dj, ep, signal) {
  if (dj.source === "trackid") return trackidTracks(await getJson(trackid(ep.id), signal), TRACKID_SHOWS[dj.slug], ep.id);
  if (dj.source === "mixcloud") return mixcloudTracks(await getJson(mixcloud(ep.id.replace(/^\//, "")), signal));
  return ntsTracks(await getJson(nts(`${encodeURIComponent(dj.slug)}/episodes/${encodeURIComponent(ep.id)}/tracklist`), signal));
}

/**
 * A DJ's latest shows and what they played: {at, shows: [{id, date, name, tracks}], error}. Saved on the
 * phone and read again after 6 hours (fresh: now). Only new shows' tracklists are read, recent ones that
 * had none yet, and ones that couldn't be read. If it can't be read, what was saved comes back with an error.
 */
/** Whether a show's saved tracklist is final, so it needn't be read again. */
function settled(dj, ep, old, details) {
  if (!old || old.failed) return false;
  if (dj.source === "nts" && details !== DETAILS && old.tracks.length) return false; // saved before NTS's details were kept
  if (dj.source === "trackid") return Date.now() - ep.date > 2 * 864e5; // today's and yesterday's logs can still grow
  return old.tracks.length > 0 || Date.now() - ep.date > RECHECK_EMPTY_MS;
}

const loading = new Map(); // DJ key -> the read under way, so two screens asking at once read it once

/** Tracklists you've pasted for a DJ: shows like the others, marked pasted. */
function pastedShows(dj) {
  // Titles cut off mid-bracket, pasted before those were mended (see unbroken), read as mended.
  const mend = (t) => (t.title && opened(t.title) > 0 ? { ...t, title: unbroken(t.title) } : t);
  return idb.get(`${key(dj)}:pasted`).then((shows) => (shows || []).map((x) => ({ ...x, tracks: (x.tracks || []).map(mend) })))
    .catch(() => []);
}

/** Whether two tracklists share at least half their tracks (and three). */
function sameTracks(a, b) {
  const names = (x) => new Set(x.tracks.map((t) => `${normalize(t.artist)}|${normalize(t.title)}`));
  const [mine, theirs] = [names(a), names(b)];
  const shared = [...mine].filter((k) => theirs.has(k)).length;
  return shared >= 3 && shared * 2 >= Math.min(mine.size, theirs.size);
}

/**
 * Whether two tracklists are of the same show: on the same day (in London), or within a week and with half
 * their tracks the same, as MixesDB sometimes dates a show when it was recorded. Pure.
 */
export function sameShow(a, b) {
  if (londonTime(a.date).day === londonTime(b.date).day) return true;
  return Math.abs(a.date - b.date) <= 7 * 864e5 && sameTracks(a, b);
}

/**
 * A DJ's shows with their MixesDB and YouTube sets, the tracklists they posted (postedlists.js) and what you
 * pasted added. A set that's one of their shows
 * (or a mix you added by its link) is left out: MixesDB lists NTS shows too. A video's date is when it was
 * put up, so only its tracks say whether it's one of the others. mixesdb says what MixesDB had: their
 * category's name, "" when it has none, missing when it hasn't been checked yet. youtube says whether YouTube
 * was read: "read", why it couldn't be, or missing when it hasn't been (or there's no key). Fans' picks from
 * Spotify (fanlists.js) fill in shows nobody's posted a tracklist for; fans says what was read: {lists, error},
 * missing when it wasn't (not signed in to Spotify, or a one-word name).
 */
async function withExtras(dj, data, mx, tube, fans) {
  const pasted = await pastedShows(dj);
  const named = [...(data?.shows || []), ...pasted].filter((x) => x.tracks.length);
  const own = postedShows(dj);
  const running = own.filter((x) => x.running); // records they post one by one: not a show, so never the same as one
  const posted = own.filter((x) => !x.running && !named.some((show) => sameShow(x, show))); // what you pasted, or their station's own, comes first
  const theirs = [...(data?.shows || []), ...posted, ...pasted.filter((x) => x.id.startsWith("mix:"))];
  const sets = (mx?.shows || []).filter((x) => !theirs.some((show) => sameShow(x, show)));
  const videos = [];
  for (const x of tube?.shows || []) {
    if (![...theirs, ...sets, ...videos].some((show) => show.id === `mix:${x.id}` || sameTracks(x, show))) videos.push(x);
  }
  const listed = [...theirs, ...sets, ...videos, ...pasted].filter((show) => show.tracks.length);
  const trusted = trustPicks(fans?.shows || [], listed, sameShow); // playlists that miss the real ones are left out
  const picks = ownTracklists(data) ? [] // their station posts tracklists (NTS): fans' picks would only be a guess at less
    : trusted.shows.filter((x) => !listed.some((show) => sameShow(x, show))); // a real tracklist beats fans' picks
  if (!pasted.length && !posted.length && !running.length && !mx && !tube && !fans) return data;
  return {
    at: 0, ...data, shows: [...(data?.shows || []), ...posted, ...running, ...sets, ...videos, ...picks, ...pasted],
    mixesdb: mx ? mx.category || "" : undefined, youtube: tube ? tube.error || "read" : undefined,
    fans: fans ? { lists: fans.lists || [], ...(trusted.left.length ? { left: trusted.left } : {}), ...(fans.error ? { error: fans.error } : {}) } : undefined,
  };
}

/**
 * Save a pasted tracklist for a DJ, as a show on the date it gives, or the day you pasted it. One read from
 * a mix's link has the mix's name and an id, so saving the same mix again replaces it. readAt: when it was
 * read, for one from YouTube (see refreshFromYoutube). credit: the page of the site that named its tracks (ryser.id), linked
 * from the show.
 */
export async function addPasted(dj, tracks, now = Date.now(), date = now, { id = `pasted:${now}`, name = "Pasted tracklist", url, readAt, credit } = {}) {
  const shows = (await pastedShows(dj)).filter((x) => x.id !== id);
  shows.push({ id, date, name, tracks, pasted: true, ...known({ url, readAt, credit }) });
  await idb.set(`${key(dj)}:pasted`, shows);
}

/** Take one mix you added by its link (or skimmed) off a DJ's pasted tracklists. */
export async function dropPasted(dj, id) {
  const shows = await pastedShows(dj);
  if (shows.some((x) => x.id === id)) await idb.set(`${key(dj)}:pasted`, shows.filter((x) => x.id !== id));
}

export function forgetPasted(dj) {
  return idb.del(`${key(dj)}:pasted`).catch(() => {});
}

/** Whether a DJ's own shows come with tracklists (NTS, Do!! You!!!'s log), so fans' playlists aren't needed. */
const ownTracklists = (data) => (data?.shows || []).some((show) => show.tracks.length);

export async function load(dj, opts = {}) {
  const k = key(dj);
  if (!loading.has(k)) {
    const main = loadNow(dj, opts);
    const fans = main.catch(() => null).then((data) => (ownTracklists(data) ? null : fanShows(dj, `${k}:fans`, opts)));
    loading.set(k, Promise.allSettled([main, mixesdbShows(dj, opts), youtubeShows(dj, opts), fans]).finally(() => loading.delete(k)));
  }
  const [main, mx, tube, fans] = await loading.get(k);
  let data;
  if (main.status === "fulfilled") data = main.value;
  else if (main.reason?.name === "AbortError") throw main.reason;
  else data = { at: 0, shows: [], error: main.reason?.message || "Couldn't read it." }; // the others and what you pasted still count
  return withExtras(dj, data, mx.value || null, tube.value || null, fans.value || null);
}

async function loadNow(dj, { signal, fresh = false } = {}) {
  const k = key(dj);
  const saved = await idb.get(k).catch(() => null);
  if (saved && !fresh && saved.v === DETAILS && Date.now() - saved.at < REFRESH_MS) return saved;
  try {
    const before = new Map((saved?.shows || []).map((s) => [s.id, s]));
    const eps = await episodesOf(dj, signal);
    const shows = new Array(eps.length);
    const read = async (ep) => {
      const old = before.get(ep.id);
      if (settled(dj, ep, old, saved?.v)) return { ...ep, tracks: old.tracks };
      try {
        return { ...ep, tracks: await tracklistOf(dj, ep, signal) };
      } catch (err) {
        if (err.name === "AbortError") throw err;
        return { ...ep, tracks: old?.tracks || [], failed: true }; // tried again next time
      }
    };
    let next = 0;
    await Promise.all(Array.from({ length: 4 }, async () => { // a few at a time
      while (next < eps.length) {
        const i = next++;
        shows[i] = await read(eps[i]);
      }
    }));
    const failed = shows.some((s) => s.failed);
    const out = { v: DETAILS, at: Date.now() - (failed ? REFRESH_MS - RETRY_MS : 0), shows }; // some couldn't be read: again soon
    await idb.set(k, out).catch(() => {});
    return out;
  } catch (err) {
    if (err.name === "AbortError" || !saved) throw err;
    return { ...saved, error: err.message };
  }
}

/** What's saved, without reading anything. */
export async function saved(dj) {
  const [data, mx, tube, fans] = await Promise.all([
    idb.get(key(dj)).catch(() => null), idb.get(`${key(dj)}:mixesdb`).catch(() => null), youtubeSaved(dj),
    idb.get(`${key(dj)}:fans`).catch(() => null),
  ]);
  return withExtras(dj, data, mx, tube, fans);
}

export function forget(dj) {
  const saved = [key(dj), `${key(dj)}:mixesdb`, `${key(dj)}:youtube`, `${key(dj)}:fans`];
  return Promise.all([...saved.map((k) => idb.del(k).catch(() => {})), forgetPasted(dj)]);
}

/**
 * A DJ's tracks in the shape of songs on a playlist, for buildIndex (match.js): the DJ is the "playlist",
 * and when it was played is when it was "added". NTS's and Mixcloud's tracklists don't name the record,
 * so each track counts as a single named after it (dance records often are). The track ID log names
 * the album, so a record of that name counts too. Pure.
 */
export function tracksOf(dj, data) {
  return (data?.shows || []).flatMap((show) => show.tracks.map((t) => ({
    ...asRecord(t), playlist: key(dj), addedAt: show.date, show: show.name,
  })));
}

/** The record a track a DJ played counts as (see tracksOf). */
export function asRecord(t) {
  const artists = artistParts(t.artist);
  return { id: null, name: t.title, artists, album: t.album || t.title, albumArtists: artists, albumType: t.album ? "album" : "single" };
}
