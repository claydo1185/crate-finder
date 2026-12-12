// DJs you follow: the tracks they play on their radio shows, so a shop's records they played can show on
// its page ("Played by your DJs"), as records from your playlists do. NTS and Mixcloud let apps read
// shows and their tracklists straight from the browser. A DJ who doesn't post tracklists (many don't
// on Mixcloud) has nothing to read: Settings says so. Do!! You!!! posts none either, but its track ID
// log (doyoutrackid.com) lists every track the station plays, so a show there is a time slot. For DJs
// who only post tracklists on Facebook or Instagram (Luke Una), you paste them: see parseTracklist.

import { prefs, idb } from "./store.js";
import { artistParts } from "./match.js";

/** Followed until you change the list in Settings. */
export const DEFAULT_DJS = [
  { source: "nts", slug: "macca", name: "Macca" }, // The One Glove Breakfast Show
  { source: "nts", slug: "shanticeleste", name: "Shanti Celeste" },
  { source: "mixcloud", slug: "lukeuna", name: "Luke Una" },
  { source: "trackid", slug: "breakfast", name: "Charlie Bones" }, // Do!! You!!!'s breakfast show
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
const RECHECK_EMPTY_MS = 3 * 864e5; // a show's tracklist can go up a few days after it airs
export const SOURCE_NAMES = { nts: "NTS", mixcloud: "Mixcloud", trackid: "Do!! You!!!", pasted: "Pasted" };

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

/**
 * A DJ you'll paste tracklists for, from their name: {source: "pasted", slug, name}. Throws if it looks
 * like a link (one the app can't read).
 */
export function fromName(text) {
  const name = (text || "").trim().replace(/\s+/g, " ");
  if (!name || /:\/\/|^www\.|\.(com|net|org|live|fm|io|co)\b|\//i.test(name)) {
    throw new Error("Paste a link to an NTS show (nts.live/shows/…) or a Mixcloud page (mixcloud.com/…), or type the DJ's name.");
  }
  const slug = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return { source: "pasted", slug: slug || "dj", name };
}

async function getJson(url, signal) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw Object.assign(new Error(res.status === 404 ? "Not found." : `Couldn't read it (${res.status}).`), { status: res.status });
  return res.json();
}

const nts = (path) => `https://www.nts.live/api/v2/shows/${path}`;
const mixcloud = (path) => `https://api.mixcloud.com/${path}`;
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

/** Shows, newest first: [{id, date (ms), name}]. Pure, for NTS's and Mixcloud's answers. */
export function ntsEpisodes(body) {
  return (body?.results || []).filter((e) => e.episode_alias)
    .map((e) => ({ id: e.episode_alias, date: Date.parse(e.broadcast) || 0, name: e.name || "" }));
}
export function mixcloudEpisodes(body) {
  return (body?.data || []).filter((e) => e.key)
    .map((e) => ({ id: e.key, date: Date.parse(e.created_time) || 0, name: e.name || "" }));
}

/** A show's tracklist: [{artist, title}]. Pure. */
export function ntsTracks(body) {
  return (body?.results || []).map((t) => ({ artist: (t.artist || "").trim(), title: (t.title || "").trim() }))
    .filter((t) => t.artist && t.title);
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
const TIME = /^[[(]?\d{1,2}(?::\d{2}){1,2}[\])]?\s*[-–—:.]?\s*/;
const NUMBER = /^(?:#?\d{1,3}\s*[.)\]:]|0\d(?=\s))\s*/; // "1." "01)" "#3:" or a padded "01 "
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D\u20E3]/gu;
const NOT_TRACKS = /^(?:track ?list(?:ing)?|playlist|mixed|presented|hosted|produced|recorded|artwork|photo)\b/i;

/** One line of a pasted tracklist as {artist, title}, or null when it isn't a track. */
function trackLine(raw) {
  let line = raw.replace(EMOJI, " ").replace(/\s+/g, " ").trim();
  if (!line || /https?:\/\/|www\.|^#|@\w|:$/i.test(line) || line.length > 150) return null;
  for (let before = ""; before !== line;) { // strip bullets, numbers and times, in any order
    before = line;
    line = line.replace(BULLETS, "").replace(DASH_BULLET, "").replace(TIME, "").replace(NUMBER, "").trim();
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
  title = title.replace(/\s*\[[^\]]*\]\s*$/, "") // a label at the end: "[Rush Hour]"
    .replace(/^["“”'‘’]+|["“”'‘’]+$/g, "").trim();
  // A sentence with a dash in it isn't a track: "My latest show is up on Worldwide FM - listen back…"
  if (!artist || !title || artist.length > 60 || artist.split(" ").length > 7 || title.length > 100) return null;
  return { artist, title };
}

/**
 * The tracks in a pasted Facebook or Instagram post, or a show's description: lines like "Artist – Title"
 * (any dash) or "Title by Artist", with numbers, times, bullets and emoji around them left out. Lines
 * without one, links and hashtags are skipped, and a track listed twice is kept once. Pure.
 */
export function parseTracklist(text) {
  const seen = new Set();
  const out = [];
  for (const raw of (text || "").split(/\r?\n/)) {
    const t = trackLine(raw);
    const k = t && `${t.artist}|${t.title}`.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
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
function settled(dj, ep, old) {
  if (!old || old.failed) return false;
  if (dj.source === "trackid") return Date.now() - ep.date > 2 * 864e5; // today's and yesterday's logs can still grow
  return old.tracks.length > 0 || Date.now() - ep.date > RECHECK_EMPTY_MS;
}

const loading = new Map(); // DJ key -> the read under way, so two screens asking at once read it once

/** Tracklists you've pasted for a DJ: shows like the others, marked pasted. */
function pastedShows(dj) {
  return idb.get(`${key(dj)}:pasted`).then((shows) => shows || []).catch(() => []);
}

async function withPasted(dj, data) {
  const shows = await pastedShows(dj);
  return shows.length ? { at: 0, ...data, shows: [...(data?.shows || []), ...shows] } : data;
}

/** Save a pasted tracklist for a DJ, as a show on the day you pasted it. */
export async function addPasted(dj, tracks, now = Date.now()) {
  const shows = await pastedShows(dj);
  shows.push({ id: `pasted:${now}`, date: now, name: "Pasted tracklist", tracks, pasted: true });
  await idb.set(`${key(dj)}:pasted`, shows);
}

export function forgetPasted(dj) {
  return idb.del(`${key(dj)}:pasted`).catch(() => {});
}

export async function load(dj, opts = {}) {
  const k = key(dj);
  if (!loading.has(k)) loading.set(k, loadNow(dj, opts).finally(() => loading.delete(k)));
  let data;
  try {
    data = await loading.get(k);
  } catch (err) {
    if (err.name === "AbortError") throw err;
    data = { at: 0, shows: [], error: err.message }; // what you pasted still counts
  }
  return withPasted(dj, data);
}

async function loadNow(dj, { signal, fresh = false } = {}) {
  const k = key(dj);
  const saved = await idb.get(k).catch(() => null);
  if (saved && !fresh && Date.now() - saved.at < REFRESH_MS) return saved;
  try {
    const known = new Map((saved?.shows || []).map((s) => [s.id, s]));
    const shows = [];
    for (const ep of await episodesOf(dj, signal)) {
      const old = known.get(ep.id);
      if (settled(dj, ep, old)) {
        shows.push({ ...ep, tracks: old.tracks });
        continue;
      }
      try {
        shows.push({ ...ep, tracks: await tracklistOf(dj, ep, signal) });
      } catch (err) {
        if (err.name === "AbortError") throw err;
        shows.push({ ...ep, tracks: old?.tracks || [], failed: true }); // tried again next time
      }
    }
    const out = { at: Date.now(), shows };
    await idb.set(k, out).catch(() => {});
    return out;
  } catch (err) {
    if (err.name === "AbortError" || !saved) throw err;
    return { ...saved, error: err.message };
  }
}

/** What's saved, without reading anything. */
export async function saved(dj) {
  return withPasted(dj, await idb.get(key(dj)).catch(() => null));
}

export function forget(dj) {
  return Promise.all([idb.del(key(dj)).catch(() => {}), forgetPasted(dj)]);
}

/**
 * A DJ's tracks in the shape of songs on a playlist, for buildIndex (match.js): the DJ is the "playlist",
 * and when it was played is when it was "added". NTS's and Mixcloud's tracklists don't name the record,
 * so each track counts as a single named after it (dance records often are). The track ID log names
 * the album, so a record of that name counts too. Pure.
 */
export function tracksOf(dj, data) {
  const out = [];
  for (const show of data?.shows || []) {
    for (const t of show.tracks) {
      const artists = artistParts(t.artist);
      out.push({
        id: null, name: t.title, artists, album: t.album || t.title, albumArtists: artists, albumType: t.album ? "album" : "single",
        playlist: key(dj), addedAt: show.date, show: show.name,
      });
    }
  }
  return out;
}
