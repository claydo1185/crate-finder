// Skimming a mix for Shazam: the mix plays in its own site's player, jumping ahead to hear a few seconds of
// every two minutes, while Shazam listens on your phone. Nothing here hears the mix; Shazam does, and when it's
// linked to Spotify it puts what it finds on a playlist (My Shazam Tracks), which the app then reads.
// Pure functions only (no browser APIs), so they can be tested with Node. The player is skimplayer.js.

import { normalize } from "./match.js";

// In a DJ set each track plays for 4 to 6 minutes, and the blends either side, where two play at once and Shazam is lost,
// last 30 seconds to a minute. A stop every two minutes lands at least once in the clear part of almost every track.
export const EVERY = 120; // seconds from one stop to the next
export const LISTEN = 6; // seconds heard at each stop: Shazam names a song from about 5 of clear sound, and the jump takes one to settle
export const FIRST = 30; // the first stop: radio shows open with the station's jingle or talk
const SIGN_OFF = 30; // nor is the last half-minute worth a stop: the sign-off
const JUMP_COST = 1.5; // seconds a jump takes to start playing again, roughly
const SLIP = 4; // seconds the player can be off where it was sent and still be there
const LATE_MS = 45e3; // a song that reached Spotify longer than this after its stop can't be timed
const BLEND = 20; // seconds past the end of a song already named before the next one plays clear

/**
 * Where a stop goes, when stretches of the mix are already named (known: [[start, end]] seconds, as ryser.id gives
 * them): past them, into the clear part of what follows. A stop that would hear the start of one moves past it too. Pure.
 */
export function pastKnown(at, known = [], listen = LISTEN) {
  let t = at;
  for (let moved = true; moved;) {
    moved = false;
    for (const [start, end] of known) {
      if (t > start - listen && t < end) {
        t = end + BLEND;
        moved = true;
      }
    }
  }
  return t;
}

/** A skim's first stop, in seconds: past the jingle, and past what's already named. Pure. */
export function firstStop(seconds, known = []) {
  return pastKnown(seconds > 0 ? Math.min(FIRST, seconds / 4) : FIRST, known);
}

/** How much of a mix nobody's named, in seconds: what a skim has left to find (known as pastKnown). Pure. */
export function unnamed(seconds, known = []) {
  if (!(seconds > 0)) return 0;
  const end = seconds - SIGN_OFF;
  let left = end - FIRST;
  const spans = known.map(([a, b]) => [Math.max(a, FIRST), Math.min(b, end)]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let reach = FIRST;
  for (const [a, b] of spans) {
    if (b > reach) left -= b - Math.max(a, reach);
    reach = Math.max(reach, b);
  }
  return Math.max(0, left);
}

/**
 * Where a skim goes next, from where the player's got to: {from, seek, done}. from: the stop being heard (seconds
 * into the mix); seek: send the player there, or null to let it play on; done: no stop left worth hearing (the last
 * half-minute is the sign-off). When the player is far from the stop (you moved it), that's the stop now. known:
 * stretches already named, which it jumps past (see pastKnown). Pure.
 */
export function skimStep(from, at, seconds, { every = EVERY, listen = LISTEN, known = [] } = {}) {
  if (!(at >= 0)) return { from, seek: null, done: false };
  if (at < from - SLIP || at > from + listen + every / 2) from = at; // you moved it
  if (at < from + listen) return { from, seek: null, done: false };
  const next = pastKnown(from + every, known, listen);
  if (seconds > 0 && next >= seconds - Math.min(SIGN_OFF, every / 2)) return { from, seek: null, done: true }; // too little left to hear
  return { from: next, seek: next, done: false };
}

export const AFTER_FIND = 120; // once Shazam's named a song, the next is likely this far past where it was heard (as a stop is anyway)

/**
 * How far past where a song was heard the next one likely starts, in seconds. It was heard somewhere in the part the DJ
 * played, so about half its length is left, on average: a 7-minute club track lasts longer in a mix than a 3-minute
 * single. Never under 75 seconds or over 3 minutes, as DJs cut songs short and let others run. Pure.
 */
export function skipFor(songSeconds) {
  return songSeconds > 0 ? Math.round(Math.min(180, Math.max(75, songSeconds * 0.45))) : AFTER_FIND;
}

/**
 * Shazam named a song heard at a stop (heardAt, seconds into the mix; songSeconds: its length): where the skim goes on
 * from. The stop it's at now if that's already further on, so a find only ever moves it forward. Pure.
 */
export function afterFind(from, heardAt, songSeconds = 0) {
  return heardAt == null ? from : Math.max(from, heardAt + skipFor(songSeconds));
}

/** About how long a skim has to go from a stop, in seconds (at most: finds make it shorter). Pure. */
export function timeLeft(from, seconds, { every = EVERY, listen = LISTEN, known = [] } = {}) {
  if (!(seconds > 0) || !(every > 0)) return 0;
  const end = seconds - Math.min(SIGN_OFF, every / 2);
  let stops = 0;
  for (let at = from; at < end; at = pastKnown(at + every, known, listen)) stops++;
  return Math.round(stops * (listen + JUMP_COST));
}

/** How long a whole mix takes to skim, in seconds: from its first stop. Pure. */
export const skimTime = (seconds, opts = {}) => timeLeft(firstStop(seconds, opts.known), seconds, opts);

/** "1:58:30", "23:05". Pure. */
export function clockTime(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const [h, m, r] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
  const two = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

/** "about 20 min", "under a minute". Pure. */
export function aboutMinutes(seconds) {
  const m = Math.round(seconds / 60);
  if (m < 1) return "under a minute";
  if (m < 90) return `about ${m} min`;
  return `about ${Math.floor(m / 60)} h ${m % 60} min`;
}

// Accounts that put up many people's shows, whose name isn't the DJ's.
const STATION = /\b(?:nts|radio|fm|boiler ?room|rinse|do!*\s*you!*|cercle|dekmantel|mixmag|resident advisor|hor berlin|hör|lot radio|kiosk|balamii|refuge worldwide|bbc|kexp)\b/i;

/** Whether an account's name is a station's or a series', rather than a DJ's. Pure. */
export const isStation = (name) => STATION.test(name || "");

const DATE = /\b(?:\d{1,2}[-./]\d{1,2}[-./]\d{2,4}|\d{4}[-./]\d{1,2}[-./]\d{1,2}|\d{6}|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+\d{4})?)\b/gi;
const EXTRAS = /\s*(?:\([^)]*\)|\[[^\]]*\])\s*/g;
const TAIL = /\s+(?:dj set|dj mix|mix(?:tape)?|set|live|radio show|show|guest mix|podcast)\s*$/i;

/**
 * Whose mix it is, from its title, as stations name their shows: "Breakfast Club Coco: Coco Maria // 15-12-26" ->
 * "Coco Maria", "DJ Sotofett presents Resonance of Dub" -> "DJ Sotofett", "Ebbed Tide by Byzantia Harlow" -> "Byzantia
 * Harlow", "Gilles Peterson w/ Munir Hossn" -> "Gilles Peterson", "Bear Winder | Planet Wax" -> "Bear Winder". by: who
 * put it up; theirs when they aren't a station and the title doesn't name anyone. "" when there's nothing to go on. Pure.
 */
export function guessDj(title, by = "") {
  by = String(by || "").replace(/\s+-\s+Topic$/i, ""); // YouTube's channel for an artist's records
  let t = String(title || "").replace(EXTRAS, " ").replace(DATE, " ").replace(/\s+/g, " ").trim();
  const named = /\bpresents\b|\sby\s|\/\/|:|\s(?:w\/|with|feat\.?|ft\.?)\s|\s[|@–—-]\s|\sat\s/i.test(t);
  if (!named && by && !isStation(by)) return by.trim();
  const presents = /^(.+?)\s+presents\b/i.exec(t);
  if (presents) t = presents[1];
  else {
    const byWho = /\sby\s+(.+)$/i.exec(t);
    if (byWho) t = byWho[1];
    else {
      t = t.split("//")[0];
      const colon = t.indexOf(":");
      if (colon >= 0 && t.slice(colon + 1).trim()) t = t.slice(colon + 1);
    }
  }
  t = t.split(/\s(?:w\/|with|feat\.?|ft\.?)\s/i)[0];
  t = t.split(/\s[|@–—-]\s|\sat\s/i)[0];
  t = t.replace(TAIL, "").replace(/^[\s\-–—:|/.,]+|[\s\-–—:|/.,]+$/g, "").trim();
  return t || (by && !isStation(by) ? by.trim() : "");
}

/** The DJ you follow whose name is in a mix's title (or who put it up), longest name first; or null. Pure. */
export function followedIn(list, title, by = "") {
  const words = ` ${normalize(title)} `;
  const who = normalize(by);
  let best = null;
  for (const dj of list || []) {
    const name = normalize(dj.name);
    if (!name || name.length < 3) continue;
    if ((words.includes(` ${name} `) || name === who) && (!best || name.length > normalize(best.name).length)) best = dj;
  }
  return best;
}

/**
 * Where a skim was at a moment: the stop that was playing then (seconds into the mix), or null when it wasn't
 * playing one. log: [{wall (ms), at (seconds)}], when each stop started playing, in order. Pure.
 */
export function stopAt(log, wall) {
  let hit = null;
  for (const s of log || []) {
    if (s.wall > wall) break;
    hit = s;
  }
  return hit && wall - hit.wall <= LATE_MS ? hit.at : null;
}

/**
 * What Shazam found during a skim, from the songs on your Shazam playlist ({name, artists, addedAt, seconds}): the ones
 * it put there from the skim's start to a while after its end, oldest first, as tracks {artist, title, at?, seconds?}.
 * at: the stop it was heard at, when it reached Spotify while that stop was playing; seconds: the song's length. Pure.
 */
export function shazamFinds(songs, { startedAt, endedAt, log = [], lateMs = 20 * 60e3 }) {
  const until = (endedAt || Date.now()) + lateMs;
  const seen = new Set();
  const out = [];
  for (const s of [...(songs || [])].sort((a, b) => a.addedAt - b.addedAt)) {
    if (!(s.addedAt >= startedAt - 30e3 && s.addedAt <= until)) continue;
    const artist = (s.artists || []).join(", ");
    const k = `${normalize(artist)}|${normalize(s.name)}`;
    if (!s.name || !artist || seen.has(k)) continue;
    seen.add(k);
    const at = stopAt(log, s.addedAt);
    out.push({ artist, title: s.name, ...(at != null ? { at } : {}), ...(s.seconds > 0 ? { seconds: s.seconds } : {}) });
  }
  return out;
}

/** Your playlist that Shazam fills, among yours (as spotify.js lists them): "My Shazam Tracks", or null. Pure. */
export function shazamPlaylist(playlists) {
  const mine = (playlists || []).filter((p) => p.readable && /shazam/i.test(p.name));
  return mine.find((p) => /^my shazam tracks$/i.test(p.name.trim())) || mine[0] || null;
}
