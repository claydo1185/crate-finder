// Fans' Spotify playlists of a DJ's radio show. Some listeners keep a playlist named after the DJ and add the
// songs they liked a few days after each show ("Luke Una WWFM", updated every fortnight). Spotify keeps when
// each song went in, so a bunch of songs added just after a show are songs from that show. They're only the
// songs fans liked and could find on Spotify: a part of each show, never all of it, and a guess by date.
// Spotify's search finds the playlists; Mixcloud's finds the shows, on the station that uploads most of them.
// Checked against Luke Una's own typed lists (Dec 2026): picks added within days of a show were mostly right,
// ones added weeks later, or songs fans already had before the show, mostly weren't. Where the DJ's real
// tracklist is known for some shows, a playlist whose picks keep missing it is left out of the others too.

import { normalize, looseKey, similarityNorm, artistParts } from "./match.js";
import { idb } from "./store.js";

const DAY = 864e5;
export const WITHIN = 14 * DAY; // songs added later than this after a show were mostly other things he played
export const DUMP = 45; // more songs than this added in one day is a copy of another list, not one show's picks
const SAME_ALBUM = 3; // songs from one record before a batch looks like an album copied in (his É Soul Cultura comps)
const CACHE = 2; // bump when saved playlist songs gain fields (2: album)
const RULES = 2; // bump when fanPicks changes, so saved picks are worked out again (2: two weeks, known songs, from)
const OLD_SHARE = 4; // a batch with a quarter (and 3) of its songs known before the show is a fan catching up
const MIN_JUDGED = 2; // a playlist's picks on shows with a real tracklist before it's judged on them
const SEARCH_PAGES = 5; // of Spotify's 10 playlists a search for the name; a year's playlists come first with the year
const MIXCLOUD_PAGES = 2; // of Mixcloud's 50 uploads a search
export const YEARS = 2; // what they play now: fans caught up on older shows in bulk, so those dates say less
const MIN_STATION = 3; // uploads with the DJ's name before an account counts as their show's home
const REFRESH_MS = DAY; // look again once a day
const RETRY_MS = 3600e3; // sooner when it couldn't be read

/** Whether a playlist is named after the DJ: "Luke Una WWFM" and "Luke Unabomber Worldwide" are Luke Una's. Pure. */
export function isFanList(playlist, djName) {
  const want = normalize(djName);
  return !!want && want.includes(" ") && ` ${normalize(playlist?.name)}`.includes(` ${want}`);
}

/** The day a show went out, from its name ("Luke Una // 09-12-26" -> 9 Dec 2026, midday UTC), or NaN. Pure. */
export function nameDate(name) {
  const m = /(?:^|\D)(\d{1,2})[-./](\d{1,2})[-./](\d{4}|\d{2})(?!\d)/.exec(name || "");
  if (!m) return NaN;
  const [d, mo, y] = [+m[1], +m[2], +m[3] < 100 ? 2000 + +m[3] : +m[3]];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return NaN;
  return Date.UTC(y, mo - 1, d, 12);
}

/**
 * A DJ's radio shows, from Mixcloud's search for their name: the uploads with their name in it, from the
 * account that has most of them (the station: worldwidefm for Luke Una), newest first, as
 * [{id, date, name, url, art, genres}]. Their club sets others upload are left out. Pure.
 */
export function stationShows(results, djName) {
  const want = ` ${normalize(djName)} `;
  const theirs = (results || []).filter((r) => r?.key && r.user?.username && ` ${normalize(r.name)} `.includes(want));
  const counts = new Map();
  for (const r of theirs) counts.set(r.user.username, (counts.get(r.user.username) || 0) + 1);
  const [home, n] = [...counts].sort((a, b) => b[1] - a[1])[0] || [];
  if (!home || n < MIN_STATION) return [];
  const seen = new Set();
  return theirs.filter((r) => r.user.username === home && !seen.has(r.key) && seen.add(r.key)).map((r) => {
    const named = nameDate(r.name);
    return {
      id: `fans:${r.key}`, date: Number.isFinite(named) ? named : Date.parse(r.created_time) || 0, name: (r.name || "").trim(),
      url: `https://www.mixcloud.com${r.key}`,
      ...(r.pictures?.["640wx640h"] || r.pictures?.large ? { art: r.pictures["640wx640h"] || r.pictures.large } : {}),
      genres: (r.tags || []).map((t) => t.name).filter(Boolean).slice(0, 3),
    };
  }).sort((a, b) => b.date - a.date);
}

/** A playlist's songs as [{at (ms added), artist, title, album, isrc}], from Spotify's pages of its items. Pure. */
export function playlistSongs(pages) {
  const out = [];
  for (const page of pages || []) {
    for (const entry of page?.items || []) {
      const t = entry?.item || entry?.track;
      if (!t || entry.is_local || t.is_local || (t.type && t.type !== "track")) continue;
      const artist = (t.artists || []).map((a) => a?.name).filter(Boolean).join(" & ");
      const at = Date.parse(entry.added_at);
      if (!artist || !t.name || !Number.isFinite(at)) continue;
      out.push({ at, artist, title: t.name, album: t.album?.name || "", ...(t.external_ids?.isrc ? { isrc: t.external_ids.isrc } : {}) });
    }
  }
  return out;
}

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayStart = (ms) => Date.parse(`${dayOf(ms)}T00:00:00Z`); // songs added while it was on count too
const songKey = (s) => `${normalize(s.artist)}|${normalize(s.title)}`;

/** Whether most of a batch of songs come from records it has SAME_ALBUM or more songs from: an album copied in. Pure. */
export function albumCopy(songs) {
  const n = new Map();
  for (const s of songs) if (s.album) n.set(normalize(s.album), (n.get(normalize(s.album)) || 0) + 1);
  const copied = songs.filter((s) => s.album && n.get(normalize(s.album)) >= SAME_ALBUM).length;
  return copied * 2 >= songs.length && copied > 0;
}

/**
 * Fans' songs shared out among the shows: each goes to the last show that went out on or before the day it was
 * added, if that was within WITHIN. A day with more than DUMP songs added is a copy of some other list and
 * counts for nothing, as does a playlist (or its batch for a show) that's mostly whole albums (albumCopy). A
 * song any of the playlists had before the show went out isn't one it brought (he plays a favourite again, or
 * a fan's catching up), and a batch with many of those (OLD_SHARE) is a fan catching up: it all counts for
 * nothing. lists: [{name, owner, url, songs}] (songs as playlistSongs gives them). Shows with songs come back
 * with tracks (in the order they were added, each once, with from: the playlists' urls) and fans: [{name,
 * owner, url, songs}], the playlists they're from, most songs first. Pure.
 */
export function fanPicks(shows, lists) {
  const byDate = [...(shows || [])].sort((a, b) => a.date - b.date);
  const picked = new Map(); // show id -> {tracks: Map(key -> track), fans: Map(url -> {…, songs})}
  const first = new Map(); // song -> when any of the playlists first had it
  for (const list of lists || []) for (const s of list.songs || []) first.set(songKey(s), Math.min(s.at, first.get(songKey(s)) ?? Infinity));
  for (const list of lists || []) {
    if (albumCopy(list.songs || [])) continue; // a compilation's tracks in a playlist ("É Soul Cultura Vol. 3, 2 & 1")
    const perDay = new Map();
    for (const s of list.songs || []) perDay.set(dayOf(s.at), (perDay.get(dayOf(s.at)) || 0) + 1);
    const batches = new Map(); // show -> this playlist's songs for it
    for (const s of list.songs || []) {
      if (perDay.get(dayOf(s.at)) > DUMP) continue;
      let show = null;
      for (const x of byDate) if (dayStart(x.date) <= s.at) show = x;
      if (!show || s.at - dayStart(show.date) > WITHIN) continue;
      if (!batches.has(show)) batches.set(show, []);
      batches.get(show).push(s);
    }
    for (const [show, batch] of batches) {
      if (albumCopy(batch)) continue;
      const known = batch.filter((s) => first.get(songKey(s)) < dayStart(show.date));
      if (known.length >= 3 && known.length * OLD_SHARE >= batch.length) continue; // catching up, not this show
      const songs = batch.filter((s) => !known.includes(s));
      if (!songs.length) continue;
      let p = picked.get(show.id);
      if (!p) picked.set(show.id, p = { tracks: new Map(), fans: new Map() });
      for (const s of songs) {
        const k = songKey(s);
        const had = p.tracks.get(k);
        p.tracks.set(k, { ...(had && had.at <= s.at ? had : s), from: [...new Set([...(had?.from || []), list.url])] });
      }
      p.fans.set(list.url, { name: list.name, owner: list.owner, url: list.url, songs: songs.length });
    }
  }
  return byDate.filter((x) => picked.has(x.id)).reverse().map((x) => {
    const p = picked.get(x.id);
    const tracks = [...p.tracks.values()].sort((a, b) => a.at - b.at)
      .map(({ artist, title, album, isrc, from }) => ({ artist, title, ...(album ? { album } : {}), ...(isrc ? { isrc } : {}), from }));
    return { ...x, tracks, fans: [...p.fans.values()].sort((a, b) => b.songs - a.songs) };
  });
}

/** Whether a fan's song is one on a real tracklist: the title (without mixes) and one of the artists alike. Pure. */
export function sameSong(a, b) {
  if (similarityNorm(looseKey(a.title), looseKey(b.title)) < 0.8) return false;
  return artistParts(a.artist).some((x) => artistParts(b.artist).some((y) => similarityNorm(normalize(x), normalize(y)) >= 0.75));
}

/**
 * Fans' picks with the playlists that keep getting it wrong left out. Where a show's real tracklist is known
 * (real: shows with tracks, same(a, b): whether two are one show), each playlist's picks for it are checked
 * against it; one with MIN_JUDGED or more checked and fewer than half right is left out of every show. Shows
 * that end up with no songs go. Returns {shows, left: [{name, owner, url, right, judged}]}. Pure.
 */
export function trustPicks(shows, real, same) {
  const score = new Map(); // url -> {right, judged}
  for (const x of shows || []) {
    const r = (real || []).find((y) => y.tracks?.length && same(x, y));
    if (!r) continue;
    for (const t of x.tracks) {
      for (const url of t.from || []) {
        const s = score.get(url) || { right: 0, judged: 0 };
        s.judged += 1;
        if (r.tracks.some((y) => sameSong(t, y))) s.right += 1;
        score.set(url, s);
      }
    }
  }
  const bad = new Set([...score].filter(([, s]) => s.judged >= MIN_JUDGED && s.right * 2 < s.judged).map(([url]) => url));
  if (!bad.size) return { shows: shows || [], left: [] };
  const named = new Map();
  for (const x of shows) for (const f of x.fans || []) named.set(f.url, f);
  const kept = shows.map((x) => {
    const tracks = x.tracks.filter((t) => !t.from || t.from.some((url) => !bad.has(url)));
    const fans = (x.fans || []).filter((f) => !bad.has(f.url))
      .map((f) => ({ ...f, songs: tracks.filter((t) => !t.from || t.from.includes(f.url)).length }))
      .filter((f) => f.songs).sort((a, b) => b.songs - a.songs);
    return { ...x, tracks, fans };
  }).filter((x) => x.tracks.length);
  const left = [...bad].map((url) => ({ name: named.get(url)?.name || "", owner: named.get(url)?.owner || "", url, ...score.get(url) }));
  return { shows: kept, left };
}

// ---------------------------------------------------------------------------
// Reading them. Spotify needs you signed in; a playlist's songs are read again only when it's changed.

const searchName = (djName) => normalize(djName).includes(" ");

async function mixcloudSearch(djName, signal) {
  const out = [];
  for (let page = 0; page < MIXCLOUD_PAGES; page += 1) {
    const q = new URLSearchParams({ q: djName, type: "cloudcast", limit: "50", offset: String(page * 50) });
    const res = await fetch(`https://api.mixcloud.com/search/?${q}`, { signal });
    if (!res.ok) throw Object.assign(new Error(`Mixcloud said ${res.status}`), { status: res.status });
    const body = await res.json();
    out.push(...(body.data || []));
    if (!body.paging?.next) break;
  }
  return out;
}

/** Spotify's searches for a DJ's fans' playlists: their name, and with this year and last ("Luke Una October 2026"). Pure. */
export function playlistSearches(djName, now = Date.now()) {
  const year = new Date(now).getUTCFullYear();
  return [{ q: djName, pages: SEARCH_PAGES }, { q: `${djName} ${year}`, pages: 1 }, { q: `${djName} ${year - 1}`, pages: 1 }];
}

async function fanLists(sp, djName) {
  const found = new Map();
  for (const { q, pages } of playlistSearches(djName)) {
    for (let page = 0; page < pages; page += 1) {
      const body = await sp.api(`/search?type=playlist&limit=10&offset=${page * 10}&q=${encodeURIComponent(q)}`, { background: true });
      for (const p of (body.playlists?.items || []).filter(Boolean)) if (isFanList(p, djName) && !found.has(p.id)) found.set(p.id, p);
      if (!body.playlists?.next) break;
    }
  }
  return [...found.values()];
}

/** A playlist's songs, saved with its snapshot so they're only read again when it changes. */
async function songsIn(sp, p) {
  const k = `fanlist:${p.id}`;
  const saved = await idb.get(k).catch(() => null);
  if (saved && saved.v === CACHE && saved.snapshot === p.snapshot_id) return saved.songs;
  const path = (offset) => `/playlists/${encodeURIComponent(p.id)}/items?limit=50&offset=${offset}&additional_types=track`;
  const pages = [await sp.api(path(0), { background: true })];
  // One page at a time: this runs on its own, for every DJ, and Spotify refuses an app that asks in bursts.
  for (let o = 50; o < (pages[0].total || 0); o += 50) pages.push(await sp.api(path(o), { background: true }));
  const songs = playlistSongs(pages);
  await idb.set(k, { v: CACHE, snapshot: p.snapshot_id, songs }).catch(() => {});
  return songs;
}

/**
 * A DJ's shows with songs from fans' Spotify playlists, saved on the phone and read again once a day (fresh:
 * now): {at, shows, lists}, or null when it can't apply (the name's one word, too common to search for). Without
 * Spotify (signed out) or when it can't be read, what was saved comes back.
 */
export async function fanShows(dj, k, opts = {}) {
  if (!searchName(dj.name)) return null;
  const turn = fanTurn.then(() => readFanShows(dj, k, opts));
  fanTurn = turn.catch(() => {});
  return turn;
}

// One DJ's fans' playlists read at a time: all of them at once (on every shop you open) was hundreds of
// Spotify requests in a burst, enough for Spotify to refuse the app for hours.
let fanTurn = Promise.resolve();

async function readFanShows(dj, k, { signal, fresh = false } = {}) {
  const sp = await import("./spotify.js");
  const saved = await idb.get(k).catch(() => null);
  if (!sp.isSignedIn()) return saved; // what was found before you signed out still counts
  if (saved && saved.v === RULES && !fresh && Date.now() - saved.at < REFRESH_MS) return saved;
  try {
    const [results, found] = await Promise.all([mixcloudSearch(dj.name, signal), fanLists(sp, dj.name)]);
    const shows = stationShows(results, dj.name).filter((x) => x.date >= Date.now() - YEARS * 365 * DAY);
    const lists = [];
    for (const p of found) {
      if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
      lists.push({ name: p.name, owner: p.owner?.display_name || p.owner?.id || "", url: p.external_urls?.spotify || `https://open.spotify.com/playlist/${p.id}`, songs: await songsIn(sp, p) });
    }
    const out = { v: RULES, at: Date.now(), shows: fanPicks(shows, lists), lists: lists.map(({ songs, ...l }) => ({ ...l, songs: songs.length })) };
    await idb.set(k, out).catch(() => {});
    return out;
  } catch (err) {
    if (err.name === "AbortError") throw err;
    // Asked again in an hour, or once the rest Spotify wanted is over if that's later.
    const retryAt = Math.max(Date.now() + RETRY_MS, err.status === 429 ? Date.now() + (err.retryAfter || 0) * 1000 : 0);
    const kept = { shows: [], lists: [], ...saved, at: retryAt - REFRESH_MS, error: err.message };
    await idb.set(k, kept).catch(() => {});
    return kept;
  }
}
