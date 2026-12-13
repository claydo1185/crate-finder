// YouTube videos as previews, when Deezer has none. Discogs keeps YouTube links on each release's
// page, usually one per track and named after it, so the app can play the very track on the record
// without a YouTube key or search. Pure functions only (no browser APIs), so they can be tested with Node.
import { normalize, titleKey, looseKey, similarityNorm, artistParts } from "./match.js";

const ID = /(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/v\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/;

/** The video id in a YouTube link ("https://www.youtube.com/watch?v=PzYrr7K1dvU"), or null. */
export function videoId(uri) {
  return ID.exec(String(uri || ""))?.[1] || null;
}

/** A release's videos as Discogs lists them ({uri, title, duration}) -> [{id, title, duration}], each once. */
export function releaseVideos(videos) {
  const seen = new Set();
  const out = [];
  for (const v of videos || []) {
    const id = videoId(v?.uri);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, title: String(v.title || "").trim(), duration: Number(v.duration) || 0 });
  }
  return out;
}

/** Bigram overlap of two normalized names, 0..1, without match.js's containment bonus: "Rain" isn't "Rain Dance". */
function dice(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const grams = new Map();
  for (let i = 0; i < a.length - 1; i++) grams.set(a.slice(i, i + 2), (grams.get(a.slice(i, i + 2)) || 0) + 1);
  let shared = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2);
    if (grams.get(g) > 0) { shared += 1; grams.set(g, grams.get(g) - 1); }
  }
  return (2 * shared) / (a.length - 1 + b.length - 1);
}

/** A video title's track name: "Burial - Archangel", "BURIAL ARCHANGEL" -> "archangel" (as looseKey). */
function trackKeys(videoTitle, artists) {
  let title = videoTitle;
  const m = /^(.+?)\s+[-–—:]\s+(.+)$/.exec(title);
  if (m && artistParts(m[1]).map(normalize).some((l) => artists.some((a) => similarityNorm(a, l) >= 0.85))) title = m[2];
  let loose = looseKey(title);
  for (const a of artists) if (a && loose.startsWith(`${a} `)) loose = loose.slice(a.length + 1);
  return { loose, key: titleKey(title) };
}

/**
 * How well a video's title fits a track name, 0..1: 1 when they're the same name once the artist and
 * extras like "(Official Video)" or "- 2012 Remaster" are taken off, else how alike they're spelt.
 */
function fit(name, videoTitle, artists) {
  const want = looseKey(name);
  const { loose, key } = trackKeys(videoTitle, artists);
  if (!want || !loose) return 0;
  if (want === loose || titleKey(name) === key) return 1;
  return Math.max(dice(want, loose), dice(titleKey(name), key));
}

/**
 * A release's videos, best first, for a song on it (song) or for the record (title). The song's own
 * video comes first (exact: true); then the title track, then the rest in the release's order, with
 * clips under a minute last. artist: a name or a list of names.
 */
export function rankVideos(videos, { song = "", title = "", artist = "" } = {}) {
  const artists = [].concat(artist).flatMap(artistParts).map(normalize).filter(Boolean);
  const scored = (videos || []).map((v, i) => {
    const exact = Boolean(song) && fit(song, v.title, artists) >= 0.8;
    const titleTrack = Boolean(title) && fit(title, v.title, artists) >= 0.8;
    const short = v.duration > 0 && v.duration < 60;
    const rank = exact ? 0 : titleTrack ? 1 : short ? 3 : 2;
    return { ...v, exact, rank, i };
  });
  scored.sort((a, b) => a.rank - b.rank || a.i - b.i);
  return scored.map(({ rank, i, ...v }) => v);
}

const ENTITIES = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", "#39": "'" };

/** YouTube's search results -> [{id, title, channel}]. Its titles come with HTML's codes in them: "Fresh &amp; Low". */
export function foundVideos(body) {
  const plain = (text) => String(text || "").replace(/&(amp|quot|apos|lt|gt|#39);/g, (_, e) => ENTITIES[e]).trim();
  return (body?.items || []).filter((x) => x?.id?.videoId)
    .map((x) => ({ id: x.id.videoId, title: plain(x.snippet?.title), channel: plain(x.snippet?.channelTitle) }));
}

/** YouTube's length of a video in seconds: "PT1H2M3S" -> 3723. */
function isoSeconds(text) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text || "");
  return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0;
}

/** What YouTube says about videos -> [{id, title, channel, date (ms), description, seconds, art}]. */
export function videoDetails(body) {
  return (body?.items || []).filter((x) => x?.id && x.snippet).map(({ id, snippet: s, contentDetails }) => ({
    id, title: (s.title || "").trim(), channel: s.channelTitle || "", date: Date.parse(s.publishedAt) || 0,
    description: s.description || "", seconds: isoSeconds(contentDetails?.duration), art: s.thumbnails?.medium?.url || "",
  }));
}

const OTHER_TAKES = ["remix", "live", "cover", "karaoke", "reaction", "slowed", "sped up", "instrumental", "tutorial", "edit", "dub"];

/**
 * The song's video among search results, or null: {id, title, duration, exact: true}. Its title has to name the
 * song, and it or its channel ("Fresh And Low - Topic") the artist. Of those, one with the mix wanted comes
 * first, and other takes of it (a remix or a cover nobody asked for) last; else YouTube's order.
 */
export function pickVideo(videos, { song, artist }) {
  const artists = [].concat(artist).flatMap(artistParts).map(normalize).filter(Boolean);
  const [want, whole] = [looseKey(song) || normalize(song), normalize(song)];
  if (!want) return null;
  const has = (text, words) => ` ${text} `.includes(` ${words} `);
  const fits = (videos || []).map((v, i) => {
    const title = normalize(v.title);
    const channel = normalize(v.channel);
    // Off with the artist's name first, so a song called after them isn't found in "Artist - Another Song".
    const rest = artists.reduce((t, a) => (t.startsWith(`${a} `) ? t.slice(a.length + 1) : t), title);
    if (!has(rest, want) || !artists.some((a) => has(title, a) || has(channel, a))) return null;
    const other = OTHER_TAKES.filter((w) => has(title, w) && !has(whole, w)).length;
    return { v, i, score: (has(title, whole) ? 2 : 0) - other };
  }).filter(Boolean).sort((a, b) => b.score - a.score || a.i - b.i);
  return fits.length ? { id: fits[0].v.id, title: fits[0].v.title, duration: 0, exact: true } : null;
}

/** The player's address: YouTube's privacy-enhanced embed, playing straight away where the phone lets it, or waiting (autoplay: false). start: seconds in. */
export function embedUrl(id, origin = "", { autoplay = true, start = 0 } = {}) {
  const q = new URLSearchParams({ autoplay: autoplay ? "1" : "0", playsinline: "1", rel: "0", enablejsapi: "1" });
  if (origin) q.set("origin", origin);
  if (start >= 1) q.set("start", String(Math.floor(start)));
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?${q}`;
}

/** YouTube's own page for a video. */
export const watchUrl = (id) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;

/** A search on YouTube for a song or record, for when Discogs lists no video. */
export function searchUrl(artist, name) {
  const who = [].concat(artist).filter(Boolean)[0] || "";
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${who} ${name}`.trim())}`;
}
