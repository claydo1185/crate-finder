// 30-second previews from Deezer, played inside Crate Finder. (Spotify no longer gives new apps
// previews, and its in-browser player doesn't work on phones. Apple's search sends iPhones to the
// Music app instead of answering.) Deezer's search needs no sign-in. When Deezer has none, the
// record's own YouTube videos from its Discogs page play in a small player above the tabs.
import { idb, prefs } from "./store.js";
import { pickPreview, normalize, cleanDiscogsArtist } from "./match.js";
import { releaseVideos, releasesWith } from "./discogs.js";
import { hasKey, searchVideo } from "./ytsearch.js";
import { rankVideos, embedUrl, watchUrl } from "./youtube.js";
import { enterPocket, pocketSong, pocketOver } from "./pocket.js";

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
      listeners.stop(type === "error", audio.ended);
    });
  }
  audio.addEventListener("timeupdate", () => {
    if (ours() && audio.duration) listeners.progress(audio.currentTime / audio.duration);
  });
  return audio;
}

/** onStop(failed, ended) when a preview stops by itself (ended: it played to its end), returning true when another follows; onProgress(0..1, seconds) while it plays (seconds: only a video's). */
export function listen({ onStop, onProgress }) {
  listeners.stop = onStop;
  listeners.progress = onProgress;
}

/** Call straight from the tap, before waiting for anything. Stops any preview that's playing. */
export function unlock() {
  closeVideo();
  allowVideo(); // in case Deezer has none and its video plays instead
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
  closeVideo();
}

// ---------------- YouTube, when Deezer has none ----------------

const YT_ORIGIN = "https://www.youtube-nocookie.com";
const EMBED_KEEP_MS = 7 * 864e5;

/**
 * Whether YouTube will play a video inside another site: false when it's gone, private or its owner
 * turned embedding off (Discogs' links often outlive their videos). Saved for a week. If YouTube
 * can't be asked, it's tried anyway.
 */
async function embeddable(id, signal) {
  const key = `yt:ok:${id}`;
  const hit = await idb.get(key).catch(() => null);
  if (hit && Date.now() - hit.at < EMBED_KEEP_MS) return hit.ok;
  const ask = new AbortController();
  const timer = setTimeout(() => ask.abort(), 6000);
  const stopAsking = () => ask.abort();
  signal?.addEventListener("abort", stopAsking, { once: true });
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl(id))}`,
      { signal: ask.signal, credentials: "omit" });
    const ok = res.ok;
    if (res.ok || [400, 401, 403, 404].includes(res.status)) await idb.set(key, { at: Date.now(), ok }).catch(() => {});
    return ok || ![400, 401, 403, 404].includes(res.status);
  } catch {
    signal?.throwIfAborted();
    return true;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stopAsking);
  }
}

/** YouTube refused to play a video here, whatever oEmbed said (some owners allow only certain sites): don't pick it again for a week. */
export const refuseVideo = (id) => idb.set(`yt:ok:${id}`, { at: Date.now(), ok: false }).catch(() => {});

async function refused(id) {
  const hit = await idb.get(`yt:ok:${id}`).catch(() => null);
  return hit?.ok === false && Date.now() - hit.at < EMBED_KEEP_MS;
}

/**
 * A YouTube video of the song (song) or the record (title), from the record's Discogs page
 * (releaseId): {id, title, duration, exact} (exact: it's the song itself), or null when the
 * release lists none that YouTube will play here. One Discogs request the first time, then saved.
 */
export async function findVideo({ releaseId, song = "", title = "", artist = "" }, { signal } = {}) {
  if (!releaseId) return null;
  const names = [].concat(artist).map(cleanDiscogsArtist).filter(Boolean);
  const videos = await releaseVideos(releaseId, { signal, priority: true });
  for (const v of rankVideos(videos, { song, title, artist: names }).slice(0, 4)) {
    signal?.throwIfAborted();
    if (await embeddable(v.id, signal)) return v;
  }
  return null;
}

const VIDEO_KEEP_MS = 60 * 864e5;
const NO_VIDEO_KEEP_MS = 7 * 864e5; // someone may add one
const RELEASES_READ = 3; // a song's on many pressings, which mostly list the same videos

/**
 * A YouTube video of a song known only by its name (a track a DJ played), or null: {id, title, duration,
 * exact: true}. From YouTube's search, with a key (see ytsearch.js), else from the releases on Discogs it's
 * on: releaseId, when one's known, first. What's found is saved; what isn't, until a key could find more.
 */
export async function findSongVideo({ song, artist, releaseId = null }, { signal } = {}) {
  const names = [].concat(artist).map(cleanDiscogsArtist).filter(Boolean);
  const key = `yt:song:${normalize(`${names[0] || ""} ${song}`)}`;
  let hit = await idb.get(key).catch(() => null);
  if (hit?.video && await refused(hit.video.id)) hit = null;
  if (hit && Date.now() - hit.at < (hit.video ? VIDEO_KEEP_MS : NO_VIDEO_KEEP_MS) && (hit.video || hit.searched || !hasKey())) return hit.video;
  let video = null;
  let searched = false;
  if (hasKey()) {
    try {
      video = await searchVideo({ song, artist: names }, { signal });
      if (video && await refused(video.id)) video = null;
      searched = true;
    } catch (err) {
      if (err.name === "AbortError") throw err; // otherwise Discogs may still have it
    }
  }
  if (!video) {
    const ids = [releaseId, ...await releasesWith({ song, artist: names.at(-1) || "" }, { signal, priority: true })].filter(Boolean);
    for (const id of [...new Set(ids)].slice(0, RELEASES_READ)) {
      const v = await findVideo({ releaseId: id, song, artist: names }, { signal });
      if (v?.exact) {
        video = v;
        break;
      }
    }
  }
  await idb.set(key, { at: Date.now(), video, searched }).catch(() => {});
  return video;
}

// One player for every video, kept loaded (out of sight when it's closed). iPhones only let a tap start
// sound, and only in a player that's already there: one made by the tap never starts by itself. So the DJs
// tab loads it ahead (readyPlayer), the tap gives it leave to play (allowVideo), and the song's video can
// then follow a few seconds later, once it's been found.
const PARKED_VIDEO = "PzYrr7K1dvU"; // what the player has loaded, silent, until you've played something
const START_MS = 5000;
let dock = null; // {el, bar, frame, ready, allowed, open, id, began, state, onStart}

const tell = (func, ...args) => dock.frame.contentWindow?.postMessage(
  JSON.stringify({ event: "command", func, args, id: 1, channel: "widget" }), YT_ORIGIN);

/** Put a video's player in the frame, then ask it to say what it's doing (its state, and how far it's got), as YouTube's own script does. */
function loadPlayer(id, options) {
  const me = dock;
  me.ready = false;
  me.loaded = false;
  me.allowed = false;
  me.frame.src = embedUrl(id, location.origin, options);
  clearInterval(me.asking);
  let asks = 0;
  me.asking = setInterval(() => {
    if (me.ready || ++asks > 80) clearInterval(me.asking);
    else if (me.loaded) me.frame.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), YT_ORIGIN);
  }, 250);
}

/** The video ended: the next one takes its place, or the player closes. */
function over() {
  dock.began = false;
  if (!listeners.stop(false, true)) closeVideo();
}

function onPlayerMessage(e) {
  if (e.origin !== YT_ORIGIN || e.source !== dock?.frame.contentWindow) return;
  let msg;
  try { msg = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch { return; }
  if (!msg?.event) return;
  if (!dock.ready) {
    dock.ready = true; // it's answering, so it takes commands
    tell("addEventListener", "onError");
  }
  if (!dock.open) return;
  const info = msg.info;
  const about = info?.videoData;
  if (msg.event === "onError" ? [100, 101, 150].includes(info) : about?.errorCode === "auth" && about.video_id === dock.id) {
    if (dock.began) over(); // the last song's final messages made it look as if this one had started
    else dock.onStart("refused");
    return;
  }
  const state = msg.event === "onStateChange" ? info : info?.playerState;
  if (typeof state === "number") dock.state = state;
  if (state === 1) { // playing
    dock.began = true;
    dock.allowed = true;
    dock.onStart(true);
  }
  if (state === 0 && dock.began) {
    over();
    return;
  }
  if (info?.duration > 0) dock.duration = info.duration; // YouTube says it once, then only what's changed
  if (dock.began && dock.duration > 0 && info?.currentTime >= 0) listeners.progress(Math.min(1, info.currentTime / dock.duration), info.currentTime);
}

function makeDock() {
  const el = document.createElement("div");
  el.className = "yt-dock parked";
  el.inert = true;
  el.setAttribute("role", "region");
  el.setAttribute("aria-label", "YouTube player");
  const bar = document.createElement("div");
  bar.className = "yt-bar";
  const box = document.createElement("div");
  box.className = "yt-frame";
  const frame = document.createElement("iframe");
  frame.title = "YouTube";
  frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
  frame.allowFullscreen = true;
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  box.append(frame);
  el.append(bar, box);
  dock = { el, bar, frame, ready: false, loaded: false, allowed: false, open: false, began: false, state: -1, onStart: () => {}, asking: 0 };
  frame.addEventListener("load", () => { dock.loaded = true; });
  addEventListener("message", onPlayerMessage);
}

/** Load the player ahead of a tap, so the first video starts with it. Cheap to call again. */
export function readyPlayer() {
  if (dock || navigator.onLine === false) return;
  makeDock();
  loadPlayer(prefs.get("ytLast") || PARKED_VIDEO, { autoplay: false });
  document.body.append(dock.el);
}

/** Call straight from a tap that may play a video: a play and a pause, too quick to hear, after which it may start by itself. */
export function allowVideo() {
  if (!dock?.ready || dock.allowed || dock.open) return;
  tell("playVideo");
  tell("pauseVideo");
  dock.allowed = true;
}

/** Close the YouTube player, if it's open. byYou: closed from the player itself, so the app is told. */
function closeVideo(byYou = false) {
  if (!dock?.open) return;
  pocketOver();
  dock.open = false;
  dock.el.classList.add("parked");
  dock.el.inert = true;
  document.body.classList.remove("yt-open");
  if (dock.ready) tell("stopVideo");
  else loadPlayer(prefs.get("ytLast") || PARKED_VIDEO, { autoplay: false }); // it hadn't loaded: don't let it start later
  dock.onStart(false);
  if (byYou) listeners.stop(false);
}

/** The player's bar: what's playing, and its buttons. */
function drawBar(video, what) {
  const src = document.createElement("span");
  src.className = "yt-src";
  src.textContent = what.run ? `${what.run.at}/${what.run.of}` : "YouTube";
  const label = document.createElement("span");
  label.className = "yt-what";
  const b = document.createElement("b");
  b.textContent = (what.run && what.name) || video.title || what.name || "";
  const by = document.createElement("span");
  by.textContent = what.artist || "";
  label.append(b, by);
  const skip = document.createElement("button");
  skip.type = "button";
  skip.className = "yt-skip";
  skip.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 4.5v15L16 12zM17 4.5h2.6v15H17z"/></svg>';
  skip.setAttribute("aria-label", "Next song");
  skip.addEventListener("click", () => {
    skip.disabled = true; // this song plays on until the next one's found
    what.run.skip();
  });
  const open = document.createElement("a");
  open.className = "yt-ext";
  open.href = watchUrl(video.id);
  open.target = "_blank";
  open.rel = "noopener";
  open.textContent = "↗";
  open.setAttribute("aria-label", "Open on YouTube");
  const pocket = document.createElement("button");
  pocket.type = "button";
  pocket.className = "yt-pocket";
  pocket.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.6 14.6A8.9 8.9 0 0 1 9.4 3.4a8.9 8.9 0 1 0 11.2 11.2z"/></svg>';
  pocket.setAttribute("aria-label", "Pocket mode: keeps playing with the screen dark");
  pocket.addEventListener("click", () => enterPocket({ title: b.textContent, artist: by.textContent }));
  const close = document.createElement("button");
  close.type = "button";
  close.className = "yt-close";
  close.textContent = "×";
  close.setAttribute("aria-label", "Close the video");
  close.addEventListener("click", () => closeVideo(true));
  const keep = [];
  if (what.onSpotify) {
    const sp = document.createElement("button");
    sp.type = "button";
    sp.className = "yt-spotify";
    sp.textContent = "Spotify";
    sp.setAttribute("aria-label", "Play the full song on Spotify, which keeps playing when your phone locks");
    sp.addEventListener("click", what.onSpotify);
    keep.push(sp);
  }
  dock.bar.replaceChildren(src, label, ...keep, ...(what.run ? [skip, pocket] : [pocket, open]), close);
  pocketSong({ title: b.textContent, artist: by.textContent });
  dock.frame.title = `${video.title || what.name || "Video"} on YouTube`;
}

/**
 * Play a YouTube video (from findVideo; start: seconds in) in the player above the tabs; what: {name, artist} to show
 * on it; run: {at, of, skip} when it's one of a show's songs playing one after another, in a player that
 * stays open between them; and onSpotify: a tap on the bar's Spotify button (YouTube stops when the phone locks; the
 * Spotify app doesn't). Resolves true once it's playing, or false if it won't start by itself: then a tap
 * on the video starts it (iPhones, when the player wasn't loaded yet at the tap). "refused" when YouTube
 * won't play it on other sites.
 */
export function playVideo(video, what = {}) {
  if (dock?.open && what.run) dock.onStart(false);
  else stop();
  if (!dock) makeDock();
  const me = dock;
  drawBar(video, what);
  me.open = true;
  me.id = video.id;
  me.began = false;
  me.state = -1;
  me.duration = 0;
  me.el.classList.remove("parked");
  me.el.inert = false;
  const started = new Promise((r) => { me.onStart = r; });
  if (me.ready) tell("loadVideoById", video.id, video.start || 0);
  else loadPlayer(video.id, { start: video.start });
  if (!me.el.isConnected) document.body.append(me.el);
  document.body.classList.add("yt-open");
  const { onStart } = me;
  started.then((how) => { if (how === true) prefs.set("ytLast", video.id); });
  setTimeout(() => onStart(me.state === 3), START_MS); // 3: still loading, so it will start
  return started;
}

/** Move the video that's playing to a time in it. Returns false when it isn't that one, or it hasn't started. */
export function seekVideo(id, seconds) {
  if (!dock?.open || dock.id !== id || !dock.began) return false;
  tell("seekTo", seconds, true);
  tell("playVideo"); // if you'd paused it
  return true;
}

/** Silence the YouTube player (it stays so for the next videos): for trying the app out on a computer without the noise. */
export function muteVideo() {
  if (dock?.ready) tell("mute");
}

/** Pause the video that's playing, if one is; resumeVideo plays it on. */
export function pauseVideo() {
  if (dock?.open && dock.ready) tell("pauseVideo");
}

export function resumeVideo() {
  if (dock?.open && dock.ready) tell("playVideo");
}

/** Whether the YouTube player is open. */
export const videoOpen = () => Boolean(dock?.open);
