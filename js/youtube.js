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

/** The player's address: YouTube's privacy-enhanced embed, playing straight away where the phone lets it. */
export function embedUrl(id, origin = "") {
  const q = new URLSearchParams({ autoplay: "1", playsinline: "1", rel: "0", enablejsapi: "1" });
  if (origin) q.set("origin", origin);
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?${q}`;
}

/** YouTube's own page for a video. */
export const watchUrl = (id) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;

/** A search on YouTube for a song or record, for when Discogs lists no video. */
export function searchUrl(artist, name) {
  const who = [].concat(artist).filter(Boolean)[0] || "";
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${who} ${name}`.trim())}`;
}
