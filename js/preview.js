// 30-second previews from Apple Music, played inside Crate Finder. (Spotify no longer gives new
// apps previews, and its in-browser player doesn't work on phones.) Apple's search needs no sign-in.
import { idb } from "./store.js";
import { pickPreview, normalize, cleanDiscogsArtist } from "./match.js";

const SEARCH = "https://itunes.apple.com/search";
const KEEP_MS = 7 * 864e5; // what Apple has for a song hardly changes: remember it for a week

/**
 * A preview of the song (song) or of a track from the record (title), by artist (a name or list):
 * {url, name, artist, link} or null. Each search is saved for a week, misses too.
 */
export async function findPreview({ song = "", title = "", artist = "" }, { signal } = {}) {
  const names = [].concat(artist).map(cleanDiscogsArtist).filter(Boolean);
  const term = `${names[0] || ""} ${song || title}`.trim();
  if (!term) return null;
  const key = `preview:${song ? "s" : "r"}:${normalize(term)}`;
  const hit = await idb.get(key).catch(() => null);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.found;
  const url = new URL(SEARCH);
  url.search = new URLSearchParams({ term, media: "music", entity: "song", limit: "25" });
  let res;
  try {
    res = await fetch(url, { signal, referrerPolicy: "no-referrer" });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new Error("Couldn't reach Apple Music. Check your connection.");
  }
  if (!res.ok) throw new Error(res.status === 403 || res.status === 429 ? "Apple Music asked for a pause. Try again in a minute." : "Couldn't reach Apple Music.");
  const found = pickPreview((await res.json()).results, { song, title, artist: names });
  await idb.set(key, { at: Date.now(), found }).catch(() => {});
  return found;
}

// One audio element for every preview. Phones only let a tap start sound, and the search takes a
// moment, so the tap first plays a split second of silence on it: after that, the element may play
// the preview when it arrives.
let audio = null;
let current = ""; // the preview URL playing (or loading)
const listeners = { stop: () => {}, progress: () => {} };

let silent = "";
function silence() {
  if (silent) return silent;
  const n = 800; // 0.1 s of 8 kHz, 8-bit mono
  const b = new Uint8Array(44 + n).fill(128, 44);
  const v = new DataView(b.buffer);
  const tag = (at, s) => [...s].forEach((c, i) => { b[at + i] = c.charCodeAt(0); });
  tag(0, "RIFF"); v.setUint32(4, 36 + n, true); tag(8, "WAVE"); tag(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  tag(36, "data"); v.setUint32(40, n, true);
  silent = `data:audio/wav;base64,${btoa(String.fromCharCode(...b))}`;
  return silent;
}

function element() {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = "auto";
  const ours = () => current && audio.src === current;
  for (const type of ["ended", "pause", "error"]) {
    audio.addEventListener(type, () => {
      if (!ours() || (type === "pause" && audio.currentTime === 0)) return; // not this preview, or it hadn't started
      current = "";
      listeners.stop(type === "error");
    });
  }
  audio.addEventListener("timeupdate", () => {
    if (ours() && audio.duration) listeners.progress(audio.currentTime / audio.duration);
  });
  return audio;
}

/** onStop(failed) when a preview ends or stops by itself; onProgress(0..1) while it plays. */
export function listen({ onStop, onProgress }) {
  listeners.stop = onStop;
  listeners.progress = onProgress;
}

/** Call straight from the tap, before waiting for anything. Stops any preview that's playing. */
export function unlock() {
  const a = element();
  current = "";
  a.src = silence();
  a.play().catch(() => {});
}

/** Play a preview URL (after unlock()). Rejects with NotAllowedError if the phone won't allow it. */
export function play(url) {
  const a = element();
  a.src = url;
  current = a.src;
  return a.play();
}

export function stop() {
  current = "";
  audio?.pause();
}
