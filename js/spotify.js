// Spotify sign-in (PKCE, no secret needed) and reading your playlists.
import { idb, prefs } from "./store.js";
import { artistParts, cleanDiscogsArtist, cleanTitle, pickSpotifySong } from "./match.js";

export const CLIENT_ID = "9cc402b0f9b44ce9ab4c73498deffad6";
// Reading your playlists, playing a record's song on your Spotify app, and adding a song to a playlist when you tap +.
const SCOPES = "playlist-read-private playlist-read-collaborative user-read-playback-state user-modify-playback-state playlist-modify-private playlist-modify-public";
const API = "https://api.spotify.com/v1";
const TRACKS_VERSION = 3; // bump when saved playlist tracks gain fields (2: addedAt, 3: id, albumId)

export function redirectUri() {
  return location.origin + location.pathname.replace(/index\.html$/, "");
}

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function isSignedIn() {
  const t = prefs.get("spotifyToken");
  return !!(t && (t.refresh || t.expiresAt > Date.now()));
}

export function signOut() {
  prefs.del("spotifyToken");
  prefs.del("spotifyMe");
}

export async function login() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  prefs.set("spotifyPkce", { verifier, state, back: location.hash });
  const url = new URL("https://accounts.spotify.com/authorize");
  url.search = new URLSearchParams({
    client_id: CLIENT_ID, response_type: "code", redirect_uri: redirectUri(),
    code_challenge_method: "S256", code_challenge: challenge, state, scope: SCOPES,
  }).toString();
  location.assign(url.toString());
}

function saveToken(body) {
  const old = prefs.get("spotifyToken") || {};
  prefs.set("spotifyToken", {
    access: body.access_token,
    refresh: body.refresh_token || old.refresh || "", // Spotify may or may not send a new one
    expiresAt: Date.now() + (body.expires_in || 3600) * 1000 - 60_000,
    scope: body.scope ?? old.scope ?? "",
  });
}

const allowed = (scope) => (prefs.get("spotifyToken")?.scope || "").split(" ").includes(scope);

/** Whether you've let Crate Finder play songs on your Spotify app (sign-ins before this feature didn't). */
export const canPlay = () => allowed("user-modify-playback-state");

/** Whether you've let it add songs to your playlists (sign-ins before December 2026 didn't). */
export const canAdd = () => allowed("playlist-modify-private") && allowed("playlist-modify-public");

async function tokenRequest(form) {
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.error_description || body.error || `Spotify sign-in failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return body;
}

/** Finish sign-in when Spotify sends us back with ?code=. Returns true if it did. */
export async function handleRedirect() {
  const q = new URLSearchParams(location.search);
  if (!q.has("code") && !q.has("error")) return false;
  const saved = prefs.get("spotifyPkce");
  prefs.del("spotifyPkce");
  history.replaceState(null, "", redirectUri() + (saved?.back || ""));
  if (q.get("error")) {
    throw new Error(q.get("error") === "access_denied" ? "Spotify sign-in was cancelled." : `Spotify said: ${q.get("error")}`);
  }
  if (!saved) {
    // Sign-in started somewhere else, e.g. in the Home Screen app but finished in Safari (they keep
    // separate sign-ins).
    throw new Error("Spotify sign-in finished in a different window. Open Crate Finder where you started (on iPhone, from your Home Screen) and tap Connect Spotify again.");
  }
  if (saved.state !== q.get("state")) throw new Error("That Spotify sign-in didn't match. Please try again.");
  saveToken(await tokenRequest({
    grant_type: "authorization_code", code: q.get("code"), redirect_uri: redirectUri(),
    client_id: CLIENT_ID, code_verifier: saved.verifier,
  }));
  return true;
}

let refreshing = null;
async function accessToken(forceRefresh = false) {
  const t = prefs.get("spotifyToken");
  if (!t) throw Object.assign(new Error("Connect Spotify first."), { needsLogin: true });
  if (!forceRefresh && t.expiresAt > Date.now()) return t.access;
  if (!t.refresh) throw Object.assign(new Error("Your Spotify sign-in has expired."), { needsLogin: true });
  refreshing ||= tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh, client_id: CLIENT_ID })
    .then(saveToken)
    .catch((err) => {
      // Only Spotify turning the refresh token down means you're signed out. No connection, or a
      // Spotify server error, is a passing failure: keep the sign-in and try again later.
      if (err.status === 400 || err.status === 401) {
        signOut(); // refresh token revoked or rotated away
        throw Object.assign(err, { needsLogin: true });
      }
      throw err;
    })
    .finally(() => { refreshing = null; });
  await refreshing;
  return prefs.get("spotifyToken").access;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The last searches and what Spotify said, for Settings: to see why a song wasn't found.
const searchLog = [];
function logSearch(entry) {
  searchLog.unshift({ at: Date.now(), ...entry });
  searchLog.length = Math.min(searchLog.length, 30);
}
export const recentSearches = () => searchLog.slice();

/**
 * Throws on a refusal (err.status 429, err.retryAfter: seconds to wait); patient is no longer used.
 * background: nobody tapped for it, so it isn't asked at all while a rest Spotify wanted lasts.
 */
export async function api(pathOrUrl, { method = "GET", body, patient = true, background = false } = {}) {
  if (background) notResting();
  const url = pathOrUrl.startsWith("http") ? pathOrUrl : API + pathOrUrl;
  let renew = false; // a new access token, after Spotify said the last one had run out (401)
  for (let attempt = 0; ; attempt += 1) {
    const headers = { Authorization: `Bearer ${await accessToken(renew)}` };
    renew = false;
    if (body) headers["Content-Type"] = "application/json";
    let res;
    try {
      res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch (err) {
      if (url.includes("/search?")) logSearch({ q: new URL(url).searchParams.get("q"), status: 0, said: `couldn't connect (${err.message})` });
      throw err;
    }
    if (res.status === 401 && attempt === 0) {
      renew = true;
      continue;
    }
    let restFor = 0;
    if (res.status === 429) {
      // Spotify says how long to wait in Retry-After, but a web page can't read it (it isn't shared
      // across sites). So each refusal in a row waits longer: 30 s, 1 min, 2, 4… up to an hour, kept
      // even after the app is closed. Asking again sooner only makes Spotify's own wait longer.
      const said = Number(res.headers.get("Retry-After")) || 0;
      const strikes = (prefs.get("spotifyStrikes") || 0) + 1;
      prefs.set("spotifyStrikes", strikes);
      restFor = said || Math.min(30 * 2 ** (strikes - 1), 3600);
      prefs.set("spotifyRestUntil", Math.max(prefs.get("spotifyRestUntil") || 0, Date.now() + restFor * 1000));
    } else if (res.ok && prefs.get("spotifyStrikes")) prefs.del("spotifyStrikes");
    if (res.status >= 500 && attempt < 2) {
      await sleep(1500);
      continue;
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      if (url.includes("/search?")) {
        logSearch({ q: new URL(url).searchParams.get("q"), status: res.status, said: body.error?.message || "", wait: restFor });
      }
      const err = new Error(body.error?.message || `Spotify error ${res.status}`);
      err.status = res.status;
      err.reason = body.error?.reason || "";
      err.retryAfter = restFor;
      throw err;
    }
    if (res.status === 204 || res.status === 202) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }
}

/**
 * Play a song on your Spotify app (needs Premium), then the rest of its album when that's given
 * (uris). Returns false when there's no Spotify app open to play on.
 */
export function play(uri, albumUri = "") {
  return start(albumUri ? { context_uri: albumUri, offset: { uri } } : { uris: [uri] });
}

/** Play several songs, one after another (Spotify takes up to 100). Returns as play does. */
export function playAll(uris) {
  return start({ uris: uris.slice(0, 100) });
}

async function start(body) {
  try {
    await api("/me/player/play", { method: "PUT", body });
    return true;
  } catch (err) {
    if (err.status !== 404) throw err; // 404: no Spotify app is playing right now
  }
  const { devices = [] } = (await api("/me/player/devices")) || {};
  const device = devices.find((d) => !d.is_restricted);
  if (!device) return false;
  await api(`/me/player/play?device_id=${encodeURIComponent(device.id)}`, { method: "PUT", body });
  return true;
}

export async function pause() {
  await api("/me/player/pause", { method: "PUT" });
}

/** Throws, as a 429 does, while a rest Spotify asked for lasts: asking before then only makes it longer. */
function notResting() {
  const rest = (prefs.get("spotifyRestUntil") || 0) - Date.now();
  if (rest <= 0) return;
  const at = new Date(Date.now() + rest).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  throw Object.assign(new Error(`Spotify has asked Crate Finder to slow down until ${at}.`), { status: 429, retryAfter: Math.ceil(rest / 1000) });
}

/**
 * A song on Spotify: the song given, or else one from the record (title), as {id, name, album} (album:
 * the record's uri, when it was found by its title). null when Spotify hasn't got it. artist: a name
 * or a list of names.
 */
export async function findSong({ song = "", title = "", artist = "" }, opts = {}) {
  notResting();
  const plain = (text) => text.replace(/[":]/g, " ").trim();
  const by = plain(cleanDiscogsArtist([].concat(artist).filter(Boolean)[0]));
  const look = async (q, want) => {
    const body = await api(`/search?type=track&limit=10&q=${encodeURIComponent(q)}`, opts);
    const hit = pickSpotifySong(body?.tracks?.items, { ...want, artist });
    const items = (body?.tracks?.items || []).filter(Boolean);
    logSearch({ q, status: 200, count: items.length, hit: hit?.name || "",
      top: items.slice(0, 3).map((t) => `${(t.artists || []).map((a) => a.name).join(", ")} – ${t.name}`) });
    return hit;
  };
  // "FOLD & Cu.Rve", "Run DMC vs Jason Nevins": each name, without the words and signs between them, which
  // can throw Spotify's search; then only the first name, should that find nothing.
  const names = artistParts(by).slice(1);
  const everyone = names.join(" ") || by;
  const named = async (name) => {
    let hit = await look(`${plain(name)} ${everyone}`, { song: name });
    if (!hit && names.length > 1) hit = await look(`${plain(name)} ${names[0]}`, { song: name });
    return hit && { ...hit, album: "" };
  };
  if (song) {
    const hit = await named(song);
    if (hit) return hit;
  }
  if (!title || /^various\b/i.test(by)) return null; // compilations: no artist to tell them apart by
  const record = plain(cleanTitle(title));
  const sides = title.split(/\s+\/\s+/); // a 12" named after both sides: the first one will do
  return await look(`album:"${record}" artist:"${by}"`, { title })
    || await look(`${record} ${by}`, { title })
    || (sides.length > 1 ? named(sides[0]) : null);
}

/**
 * A track a DJ played, on Spotify: {id, name, album, image} or null. isrc is its recording's own code, when
 * the tracklist gives one: that finds exactly it, however Spotify spells the artist. Throws, without
 * waiting, when Spotify asks for a pause (err.status 429).
 */
export async function findTrack({ isrc = "", song, artist }) {
  const quick = { patient: false };
  notResting();
  if (isrc) {
    const body = await api(`/search?type=track&limit=10&q=${encodeURIComponent(`isrc:${isrc}`)}`, quick);
    const items = (body?.tracks?.items || []).filter(Boolean);
    const hit = pickSpotifySong(items, { song, artist: items.flatMap((t) => (t.artists || []).map((a) => a.name)) });
    if (hit) return { ...hit, album: "" };
  }
  return findSong({ song, artist }, quick);
}

export async function me() {
  const cached = prefs.get("spotifyMe");
  if (cached) return cached;
  const m = await api("/me");
  const keep = { id: m.id, name: m.display_name || m.id };
  prefs.set("spotifyMe", keep);
  return keep;
}

function trackTotal(p) {
  for (const k of ["items", "tracks"]) if (p[k] && typeof p[k].total === "number") return p[k].total;
  return 0;
}

/** Your playlists. Spotify only lets apps read the songs in ones you own or collaborate on. */
export async function playlists() {
  const who = await me();
  const out = [];
  let next = "/me/playlists?limit=50";
  while (next) {
    const body = await api(next);
    out.push(...(body.items || []).filter(Boolean));
    next = body.next;
  }
  const list = out.map((p) => ({
    id: p.id, name: p.name || "Untitled", total: trackTotal(p), snapshot: p.snapshot_id,
    readable: p.owner?.id === who.id || !!p.collaborative,
    image: (p.images || []).slice(-1)[0]?.url || "",
  }));
  prefs.set("playlists", { at: Date.now(), list });
  return list;
}

/** A playlist changed: keep what's saved in step, and have the list read again next time, so its songs are too. */
function changed(id, by) {
  const saved = prefs.get("playlists");
  if (!saved) return;
  prefs.set("playlists", { at: 0, list: saved.list.map((p) => (p.id === id ? { ...p, total: Math.max(0, p.total + by) } : p)) });
}

const trackUri = (id) => `spotify:track:${id}`;

/** Put a song at the end of one of your playlists. */
export async function addToPlaylist(id, trackId) {
  await api(`/playlists/${encodeURIComponent(id)}/items`, { method: "POST", body: { uris: [trackUri(trackId)] } });
  changed(id, 1);
}

export async function removeFromPlaylist(id, trackId) {
  await api(`/playlists/${encodeURIComponent(id)}/items`, { method: "DELETE", body: { items: [{ uri: trackUri(trackId) }] } });
  changed(id, -1);
}

/** A new private playlist of yours, as playlists() lists them. */
export async function createPlaylist(name) {
  const p = await api("/me/playlists", { method: "POST", body: { name, public: false, description: "Found with Crate Finder" } });
  const list = { id: p.id, name: p.name || name, total: 0, snapshot: p.snapshot_id, readable: true, image: "" };
  prefs.set("playlists", { at: 0, list: [list, ...(cachedPlaylists() || [])] });
  return list;
}

export function cachedPlaylists() {
  return prefs.get("playlists")?.list || null;
}

async function pool(items, size, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(size, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift());
  }));
}

/** A playlist's songs as {name, artists, album, albumArtists, albumType, playlist: id}; cached until it changes. */
export async function playlistTracks(p, onProgress = () => {}) {
  const key = `pl:${p.id}`;
  const cached = await idb.get(key);
  if (cached && cached.snapshot === p.snapshot && cached.v === TRACKS_VERSION) return cached.tracks;
  try {
    return await readPlaylistTracks(p, key, onProgress);
  } catch (err) {
    // Spotify refusing (or busy, or no connection): the songs saved last time, though the playlist
    // has changed since, beat no songs at all. They're read again the next time Spotify answers.
    if (err.needsLogin || err.name === "AbortError" || !cached?.tracks) throw err;
    return cached.tracks;
  }
}

async function readPlaylistTracks(p, key, onProgress) {
  const path = (offset) => `/playlists/${p.id}/items?limit=50&offset=${offset}&additional_types=track`;
  const first = await api(path(0), { background: true });
  const pages = [first];
  const offsets = [];
  for (let o = 50; o < (first.total || 0); o += 50) offsets.push(o);
  let done = 1;
  onProgress(done, offsets.length + 1);
  await pool(offsets, 4, async (o) => {
    pages.push(await api(path(o), { background: true }));
    done += 1;
    onProgress(done, offsets.length + 1);
  });
  const tracks = [];
  for (const page of pages) {
    for (const entry of page.items || []) {
      const t = entry?.item || entry?.track;
      if (!t || entry.is_local || t.is_local || (t.type && t.type !== "track")) continue;
      const album = t.album || {};
      tracks.push({
        id: t.id || "", albumId: album.id || "",
        name: t.name || "", artists: (t.artists || []).map((a) => a.name).filter(Boolean),
        album: album.name || "", albumArtists: (album.artists || []).map((a) => a.name).filter(Boolean),
        albumType: album.album_type || "album", playlist: p.id,
        addedAt: entry.added_at ? Date.parse(entry.added_at) || 0 : 0, // when you added it to this playlist
      });
    }
  }
  try {
    await idb.set(key, { v: TRACKS_VERSION, snapshot: p.snapshot, tracks, at: Date.now() });
  } catch (err) {
    console.warn("Couldn't cache playlist", err);
  }
  return tracks;
}

/** For local testing only: use a token the developer put in dev-config.json. */
export function useDevToken(access, expiresAt) {
  prefs.set("spotifyToken", { access, refresh: "", expiresAt });
}
