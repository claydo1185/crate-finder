// 30-second previews from Deezer, played inside Crate Finder. (Spotify no longer gives new apps
// previews, and its in-browser player doesn't work on phones. Apple's search sends iPhones to the
// Music app instead of answering.) Deezer's search needs no sign-in.
import { idb } from "./store.js";
import { pickPreview, normalize, cleanDiscogsArtist } from "./match.js";

const KEEP_MS = 7 * 864e5; // what Deezer has for a song hardly changes: remember it for a week
const WAIT_MS = 15e3;
const UNREACHABLE = "Couldn't reach Deezer for a preview. Check your connection.";

// Deezer answers browsers only with JSONP, a script from api.deezer.com. That runs in deezer.html,
// sandboxed: a blank origin of its own, so Deezer's script can't reach Crate Finder's tokens.
let frame = null; // Promise of the frame's window
const waiting = new Map(); // question id → answer(message)
let asked = 0;

function deezerFrame() {
  if (frame) return frame;
  frame = new Promise((resolve, reject) => {
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-scripts");
    f.hidden = true;
    f.title = "Preview search";
    const timer = setTimeout(() => { f.remove(); reject(new Error(UNREACHABLE)); }, WAIT_MS);
    addEventListener("message", (e) => {
      if (!f.contentWindow || e.source !== f.contentWindow) return;
      if (e.data?.ready) {
        clearTimeout(timer);
        resolve(f.contentWindow);
      } else waiting.get(e.data?.id)?.(e.data);
    });
    f.src = new URL("../deezer.html", import.meta.url).href;
    document.body.append(f);
  });
  frame.catch(() => { frame = null; }); // try again next time
  return frame;
}

/** Ask Deezer's API (path "search" or "track/<id>"): its answer, or an Error. */
async function deezer(path, params, signal) {
  const win = await deezerFrame();
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const id = ++asked;
    const settle = (err, data) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      waiting.delete(id);
      if (err) reject(err);
      else resolve(data);
    };
    const abort = () => settle(signal.reason ?? new DOMException("Stopped", "AbortError"));
    const timer = setTimeout(() => settle(new Error(UNREACHABLE)), WAIT_MS);
    signal?.addEventListener("abort", abort, { once: true });
    waiting.set(id, (msg) => {
      const err = msg.error ? UNREACHABLE
        : msg.data?.error ? (msg.data.error.code === 4 ? "Deezer asked for a pause. Try again in a minute." : "Deezer couldn't search just now.")
          : "";
      settle(err ? new Error(err) : null, msg.data);
    });
    win.postMessage({ id, path, params }, "*"); // "*": the frame's origin is blank, by design
  });
}

/** Deezer's tracks, as pickPreview takes them. */
const asSongs = (tracks) => (tracks || []).map((t) => ({
  trackId: t.id, trackName: t.title, artistName: t.artist?.name || "", collectionName: t.album?.title || "",
  previewUrl: t.preview || "", trackViewUrl: t.link || "",
}));

// Deezer's preview addresses stop working after about 15 minutes ("exp=" in them says when).
function playable(url) {
  const exp = Number(/[?&~]hdnea=exp=(\d+)/.exec(url || "")?.[1]);
  return Boolean(url) && (!exp || exp * 1000 - Date.now() > 90e3);
}

/** A saved find with a new preview address, or null if Deezer no longer has the track. */
async function renewed(found, signal) {
  if (!Number.isInteger(found.id)) return null;
  const track = await deezer(`track/${found.id}`, {}, signal).catch((err) => {
    if (err.name === "AbortError") throw err;
    return null;
  });
  return track?.preview ? { ...found, url: track.preview } : null;
}

/**
 * A preview of the song (song) or of a track from the record (title), by artist (a name or list):
 * {id, url, name, artist, link} or null. Each search is saved for a week, misses too.
 */
export async function findPreview({ song = "", title = "", artist = "" }, { signal } = {}) {
  const names = [].concat(artist).map(cleanDiscogsArtist).filter(Boolean);
  const term = `${names[0] || ""} ${song || title}`.trim();
  if (!term) return null;
  const key = `preview:deezer:${song ? "s" : "r"}:${normalize(term)}`;
  const hit = await idb.get(key).catch(() => null);
  let found = null;
  let at = 0;
  if (hit && Date.now() - hit.at < KEEP_MS) {
    ({ found, at } = hit);
    if (found && !playable(found.url)) {
      found = await renewed(found, signal);
      if (!found) at = 0; // gone from Deezer: search afresh
    }
  }
  if (!at) {
    at = Date.now();
    const res = await deezer("search", { q: term, limit: "25" }, signal);
    found = pickPreview(asSongs(res?.data), { song, title, artist: names });
  }
  await idb.set(key, { at, found }).catch(() => {});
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
  deezerFrame().catch(() => {}); // open the search frame meanwhile, the first time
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
