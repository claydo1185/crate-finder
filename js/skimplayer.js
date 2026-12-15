// The skim bar: a mix playing in its own site's player above the tabs, a few seconds of every minute, while
// Shazam listens on your phone (see skim.js). It carries on while you use the rest of the app, and stands
// aside (paused) when something else plays, as Shazam would hear that instead. Mixcloud's and SoundCloud's
// players are driven with the messages their own scripts send; a YouTube set plays in the app's YouTube
// player (preview.js). What Shazam found comes back through Spotify, on the playlist Shazam fills, and is
// saved as the mix's tracklist under its DJ, who's added to your DJs if you don't follow them yet.

import * as pv from "./preview.js";
import * as sp from "./spotify.js";
import * as djs from "./djs.js";
import { prefs } from "./store.js";
import { mixLink } from "./mixlink.js";
import {
  EVERY, LISTEN, skimStep, firstStop, afterFind, timeLeft, skimTime, clockTime, aboutMinutes, guessDj, followedIn, isStation, shazamFinds, shazamPlaylist,
} from "./skim.js";

const MC = "https://player-widget.mixcloud.com";
const SC = "https://w.soundcloud.com";
const CHECK_MS = 10e3; // how often Spotify's asked for Shazam's finds while skimming: each one moves the skim on past its song
const AFTER_MS = 20 * 60e3; // and for how long after, as Shazam can be slow to pass them on
const KEEP_MS = 864e5; // a skim's finds are looked for when the app next opens, up to a day later
const SEEK_WAIT_MS = 6000;
const CAPPED_MS = 10 * 60e3; // after Mixcloud won't jump, it's asked again this long after
const CAPPED_LOG = 30; // seconds between the marks kept while it plays straight on, for timing Shazam's finds
const MIXCLOUD_JUMPS = 6; // how many jumps Mixcloud allowed a free listener in a row (tested 2026-12-15)

let hooks = { toast: () => {}, setPlaying: () => {}, stopOthers: () => {}, saved: () => {} };
let skim = null; // the skim on the bar (see start)
let el = null; // the bar
let checkTimer = 0;
let drawTimer = 0;

/** Hand over what the app does: toast(message, ms, link), setPlaying(key, via), stopOthers(), saved(dj, added). */
export function init(h) {
  hooks = { ...hooks, ...h };
  setTimeout(lookAgainLater, 4000); // a skim from before the app was closed
}

/** The site and address a mix plays from, for skimming: {site, key | url | id}, or null when it can't be skimmed. */
export function playable(mix) {
  const link = mixLink(mix?.audio || mix?.url || "");
  if (!link || !["mixcloud", "soundcloud", "youtube"].includes(link.site)) return null;
  return link.site === "mixcloud" ? { site: "mixcloud", key: link.key } : link.site === "youtube" ? { site: "youtube", id: link.id } : { site: "soundcloud", url: link.url };
}

/**
 * How long a mix takes to skim, as words ("about 27 min"), or "" when it isn't known yet. Mixcloud lets free listeners
 * jump ahead only a few times, so most of a show there plays at its own speed.
 */
export function howLong(mix) {
  if (!(mix?.seconds > 0)) return "";
  if (playable(mix)?.site !== "mixcloud") return aboutMinutes(skimTime(mix.seconds, { known: mix.known }));
  const jumps = Math.min(MIXCLOUD_JUMPS, Math.floor(mix.seconds / EVERY));
  return `${aboutMinutes(skimTime(jumps * EVERY) + mix.seconds - jumps * EVERY)}, as Mixcloud caps jumps`;
}

/**
 * Who a mix is by: a DJ you follow whose name's in its title, or the one its link is from (an NTS show, a Mixcloud
 * account that isn't a station's), or a new DJ by the name in its title. {dj, known}. known: you follow them.
 */
export async function whose(mix) {
  const list = djs.list();
  const link = mixLink(mix.url);
  const own = djs.parseLink(mix.url || "");
  if (own && (link?.site === "nts" || (link?.site === "mixcloud" && !isStation(mix.uploader)))) {
    const followed = list.find((d) => djs.key(d) === djs.key(own));
    if (followed) return { dj: followed, known: true };
    if (link.site === "nts") {
      const found = await djs.lookUp(mix.url).catch(() => null);
      if (found) return { dj: found, known: false };
    } else return { dj: { ...own, name: mix.uploader || own.slug }, known: false };
  }
  const followed = followedIn(list, mix.name, mix.uploader);
  if (followed) return { dj: followed, known: true };
  const name = guessDj(mix.name, mix.uploader) || mix.uploader || mix.name || "Mixes";
  const same = list.find((d) => d.name.toLowerCase() === name.toLowerCase());
  return same ? { dj: same, known: true } : { dj: newDj(name), known: false };
}

/** A DJ you'll get tracklists for by skimming or pasting, by name (one that looks like a web address is made plain). */
function newDj(name) {
  try {
    return djs.fromName(name.replace(/[/:]/g, " "));
  } catch {
    return djs.fromName(name.replace(/[/:.]/g, " ")) ;
  }
}

/** Whether a skim is on the bar (playing, paused or done). */
export const active = () => Boolean(skim);

// ------------------------------------------------------------------ the players

const frameOf = (src, height) => {
  const f = document.createElement("iframe");
  f.src = src;
  f.height = String(height);
  f.allow = "autoplay; encrypted-media";
  f.title = "The mix's player";
  f.referrerPolicy = "strict-origin-when-cross-origin";
  return f;
};

const quiet = () => /^(127\.0\.0\.1|localhost|[\w-]+\.localhost)$/.test(location.hostname) && prefs.get("devQuiet", false); // testing on a Mac, without the noise

/** Mixcloud's player, as its widgetApi.js drives it: a method call is answered by its id; progress comes by itself. */
function mixcloudPlayer(key, on) {
  const frame = frameOf(`${MC}/widget/iframe/?${new URLSearchParams({ hide_cover: "1", mini: "1", hide_artwork: "1", feed: `/${key}` })}`, 60);
  let ready = false;
  let n = 0;
  const answers = new Map();
  const waiting = [];
  const post = (msg) => frame.contentWindow?.postMessage(JSON.stringify(msg), MC);
  const send = (name, args, done) => {
    const id = ++n;
    answers.set(id, done);
    post({ type: "method", data: { methodId: id, methodName: name, args } });
  };
  const call = (name, ...args) => new Promise((done) => (ready ? send(name, args, done) : waiting.push([name, args, done])));
  const onMessage = (e) => {
    if (e.source !== frame.contentWindow || e.origin !== MC) return;
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    if (msg?.mixcloud !== "playerWidget") return;
    if (msg.type === "ready") post({ type: "getApi" });
    else if (msg.type === "api" && !ready) {
      ready = true;
      for (const [name, args, done] of waiting.splice(0)) send(name, args, done);
      on.ready();
    } else if (msg.type === "methodResponse") {
      answers.get(msg.data?.methodId)?.(msg.data?.value);
      answers.delete(msg.data?.methodId);
    } else if (msg.type === "event") {
      const [a, b] = msg.data?.args || [];
      if (msg.data.eventName === "progress") on.time(a, b);
      else if (msg.data.eventName === "ended") on.end();
      else if (msg.data.eventName === "error") on.error();
      else if (msg.data.eventName === "play") on.playing(true);
      else if (msg.data.eventName === "pause") on.playing(false);
    }
  };
  addEventListener("message", onMessage);
  frame.addEventListener("load", () => post({ type: "getApi" }));
  return {
    frame,
    play: () => { if (quiet()) call("setVolume", 0); return call("play"); },
    pause: () => call("pause"),
    seek: (s) => call("seek", s),
    close: () => { removeEventListener("message", onMessage); frame.remove(); },
  };
}

/** SoundCloud's player, as its api.js drives it: {method, value} both ways. */
function soundcloudPlayer(url, on) {
  const q = new URLSearchParams({ url, auto_play: "false", visual: "false", show_comments: "false", hide_related: "true", show_reposts: "false", show_teaser: "false", color: "#c8f53a" });
  const frame = frameOf(`${SC}/player/?${q}`, 20);
  const post = (method, value) => frame.contentWindow?.postMessage(JSON.stringify(value === undefined ? { method } : { method, value }), SC);
  let ready = false;
  let seconds = 0;
  const onMessage = (e) => {
    if (e.source !== frame.contentWindow || e.origin !== SC) return;
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    if (msg?.method === "ready" && !ready) {
      ready = true;
      for (const ev of ["playProgress", "finish", "error", "play", "pause"]) post("addEventListener", ev);
      post("getDuration");
      on.ready();
    } else if (msg?.method === "getDuration") seconds = (msg.value || 0) / 1000;
    else if (msg?.method === "playProgress") on.time((msg.value?.currentPosition || 0) / 1000, seconds);
    else if (msg?.method === "finish") on.end();
    else if (msg?.method === "error") on.error();
    else if (msg?.method === "play") on.playing(true);
    else if (msg?.method === "pause") on.playing(false);
  };
  addEventListener("message", onMessage);
  return {
    frame,
    play: () => { if (quiet()) post("setVolume", 0); post("play"); },
    pause: () => post("pause"),
    seek: (s) => post("seekTo", Math.round(s * 1000)),
    close: () => { removeEventListener("message", onMessage); frame.remove(); },
  };
}

/** A YouTube set, in the app's YouTube player: its time comes through the app (see videoTime). */
function youtubePlayer(id, name, on) {
  let open = false;
  const begin = (from) => {
    open = true;
    if (quiet()) pv.muteVideo();
    pv.playVideo({ id, title: name, start: from }, { name, artist: "Skimming for Shazam" }).then((started) => {
      if (started === "refused") on.error("YouTube only plays that one on its own site.");
      else if (!started) on.waiting();
    });
  };
  return {
    frame: null,
    started: false,
    play() {
      if (!open || !pv.videoOpen()) begin(skim?.from || 0);
      else pv.resumeVideo();
    },
    pause: () => pv.pauseVideo(),
    seek: (s) => { if (!pv.seekVideo(id, s)) begin(s); },
    close() {
      if (open && pv.videoOpen()) pv.stop();
      open = false;
    },
    ready: () => on.ready(),
  };
}

// ------------------------------------------------------------------ skimming

/**
 * Start skimming a mix (from readMix, with its link), from a tap, for a DJ (from whose). Replaces any skim on the bar.
 */
export function start(mix, dj) {
  const where = playable(mix);
  if (!where) return false;
  stop(false);
  hooks.stopOthers();
  if (where.site === "youtube") pv.allowVideo(); // now, while it's still the tap
  skim = {
    mix: {
      id: mix.id, url: mix.url, name: mix.name || "", date: mix.date || null, seconds: mix.seconds || 0,
      known: mix.known || [], base: mix.base || [], credit: mix.credit || "", // what ryser.id had already named of it
    },
    where, dj, from: firstStop(mix.seconds, mix.known), first: firstStop(mix.seconds, mix.known), at: 0, seconds: mix.seconds || 0, state: "starting", startedAt: Date.now(), endedAt: 0,
    log: [], heard: -1, seekTo: null, seekAt: 0, tries: 0, found: [], note: "", lastCheck: 0, checking: false, list: null, skipped: 0,
  };
  remember();
  draw();
  const me = skim;
  const on = {
    ready: () => {
      if (skim !== me || me.state !== "starting") return;
      me.player.play();
      // Past the jingle (and what's named), on SoundCloud. Mixcloud's few jumps are worth more later on, unless there's
      // more than a stop's worth of named songs to pass.
      if (where.site === "soundcloud" || (where.site === "mixcloud" && me.first > EVERY)) {
        setTimeout(() => { if (skim === me && me.seekTo == null && me.at < me.first - 3) jump(me, me.first); }, 800);
      }
    },
    time: (t, total) => onTime(me, t, total),
    end: () => { if (skim === me) finish(me); },
    error: (why) => {
      if (skim !== me) return;
      me.state = "paused";
      me.note = why || "The player stopped. Try ▶ again.";
      draw();
    },
    playing: (yes) => {
      if (skim !== me || me.state === "done") return;
      if (yes && me.state !== "on") {
        me.state = "on";
        hooks.setPlaying("skim", "skim");
      } else if (!yes && me.state === "on" && me.seekTo == null) me.state = "paused"; // paused in the player
      draw();
    },
    waiting: () => {
      if (skim !== me) return;
      me.note = "Tap the video to start.";
      draw();
    },
  };
  me.player = where.site === "mixcloud" ? mixcloudPlayer(where.key, on)
    : where.site === "soundcloud" ? soundcloudPlayer(where.url, on) : youtubePlayer(where.id, mix.name, on);
  if (me.player.frame) $(".skim-frame").replaceChildren(me.player.frame);
  else me.player.ready();
  hooks.setPlaying("skim", "skim");
  setTimeout(() => { // a phone that won't let it start by itself
    if (skim === me && me.state === "starting") {
      me.note = where.site === "youtube" ? "Tap the video to start." : "Tap ▶ in the player to start.";
      draw();
    }
  }, 5000);
  clearInterval(checkTimer);
  checkTimer = setInterval(() => { if (skim === me && me.state === "on") check(me); }, CHECK_MS);
  hooks.toast(sp.isSignedIn()
    ? "Skimming: 6 seconds every 2 minutes, a stop in each track. Turn on Auto Shazam on your phone, near the speaker. What it finds comes in through Spotify."
    : "Skimming: 6 seconds every 2 minutes, a stop in each track. Turn on Auto Shazam on your phone, near the speaker.", 9000);
  return true;
}

/** Where the player's got to: hear this stop, or move to the next. */
function onTime(me, t, total) {
  if (skim !== me || !(t >= 0)) return;
  if (total > 0) me.seconds = total;
  me.at = t;
  if (me.state === "starting" || (me.state === "paused" && Date.now() - me.pausedAt > 2500)) { // started, or played in the player itself
    me.state = "on";
    me.note = "";
    hooks.setPlaying("skim", "skim");
  }
  if (me.state !== "on") return;
  if (me.capped && Date.now() - me.capped < CAPPED_MS) { // Mixcloud won't jump for now: it plays on, Shazam listening
    if (me.heard < 0 || t - me.heard >= CAPPED_LOG || t < me.heard) {
      me.heard = t;
      me.log.push({ wall: Date.now(), at: Math.round(t) });
      remember();
    }
    me.from = t;
    if (me.seconds > 0 && t >= me.seconds - 1) finish(me);
    drawSoon();
    return;
  }
  if (me.capped) { // time to ask it again: from here
    me.capped = 0;
    me.from = t;
    me.heard = -1;
  }
  if (me.seekTo != null) { // on its way to the next stop
    if (Math.abs(t - me.seekTo) <= 3) me.seekTo = null;
    else if (Date.now() - me.seekAt < SEEK_WAIT_MS) return;
    else if (++me.tries < 3) {
      jump(me, me.seekTo);
      return;
    } else me.seekTo = null; // it won't go there: carry on from where it is
  }
  if (me.heard !== me.from && t >= me.from - 3 && t < me.from + LISTEN) { // a stop starts: when, for timing Shazam's finds
    me.heard = me.from;
    me.log.push({ wall: Math.round(Date.now() - (t - me.from) * 1000), at: Math.round(me.from) });
    remember();
  }
  const step = skimStep(me.from, t, me.seconds, { known: me.mix.known });
  me.from = step.from;
  if (step.done) finish(me);
  else if (step.seek != null) {
    me.tries = 0;
    jump(me, step.seek);
  }
  drawSoon();
}

/** Send the player to a stop. Mixcloud says when it won't, as it caps how often free listeners jump ahead. */
function jump(me, to) {
  me.from = to;
  me.seekTo = to;
  me.seekAt = Date.now();
  Promise.resolve(me.player.seek(to)).then((ok) => { if (ok === false && skim === me && me.seekTo === to) capped(me); });
}

/** Mixcloud won't jump: play on from where it is, Shazam still listening, and ask again in a while. Asking more often wouldn't help. */
function capped(me) {
  const first = !me.capped && !me.wasCapped;
  me.capped = Date.now();
  me.wasCapped = true;
  me.seekTo = null;
  me.from = me.at;
  me.heard = -1;
  if (first) {
    hooks.toast("Mixcloud only lets free listeners jump ahead a few times, so the show plays on from here, with Shazam still listening. "
      + "It tries jumping again every 10 minutes.", 9000);
  }
  draw();
}

/**
 * Shazam named songs heard at stops (finds with at and seconds): the skim goes on past them, from the furthest on, as
 * each one plays for minutes yet. Only ever forward.
 */
function skipPast(me, finds) {
  if (skim !== me || me.state !== "on" || me.capped) return; // Mixcloud won't jump for now
  const to = finds.reduce((far, f) => afterFind(far, f.at, f.seconds), me.from);
  if (to <= me.from + 2 || (me.seconds > 0 && to >= me.seconds - LISTEN / 2)) return;
  me.skipped += to - me.from;
  me.heard = -1;
  me.tries = 0;
  jump(me, to);
  drawSoon();
}

/** The YouTube player's time, from the app (preview.js passes it on). Returns whether it was the skim's. */
export function videoTime(seconds, share) {
  if (skim?.where.site !== "youtube" || skim.state === "done") return false;
  onTime(skim, seconds, share > 0 ? seconds / share : 0);
  return true;
}

/** The YouTube player stopped: at the set's end, or closed. Returns whether it was the skim's. */
export function videoStopped(ended) {
  if (skim?.where.site !== "youtube" || skim.state === "done") return false;
  if (ended) finish(skim);
  else pause();
  return true;
}

/** Something else is playing: stand aside, ready to carry on. */
export function pause() {
  if (!skim || skim.state === "done" || skim.state === "paused") return;
  skim.state = "paused";
  skim.pausedAt = Date.now(); // its last word on where it was may still be on its way
  skim.seekTo = null;
  skim.player.pause();
  draw();
}

function resume() {
  if (!skim || skim.state === "done") return;
  hooks.stopOthers();
  skim.note = "";
  skim.state = "starting";
  if (skim.where.site === "youtube") pv.allowVideo();
  skim.player.play(); // a video starts again at the stop it was at
  if (skim.where.site !== "youtube") skim.player.seek(skim.from);
  hooks.setPlaying("skim", "skim");
  draw();
}

function finish(me) {
  if (me.state === "done") return;
  me.state = "done";
  me.endedAt = Date.now();
  me.player.close();
  $(".skim-frame")?.replaceChildren();
  hooks.setPlaying("", "");
  remember();
  draw();
  check(me);
  clearInterval(checkTimer);
  checkTimer = setInterval(() => {
    if (skim !== me || Date.now() - me.endedAt > AFTER_MS) clearInterval(checkTimer);
    else check(me);
  }, 2 * 60e3);
}

/** Off the bar. stopping: you stopped it before the end, so what Shazam found so far is still looked for. */
export function stop(stopping = true) {
  if (!skim) return;
  const me = skim;
  if (stopping && me.state !== "done") {
    me.endedAt = Date.now();
    remember();
    check(me);
  }
  if (me.state !== "done") {
    me.player?.close();
    hooks.setPlaying("", "");
  }
  skim = null;
  clearInterval(checkTimer);
  if (el) {
    el.hidden = true;
    document.body.classList.remove("skim-open");
    $(".skim-frame").replaceChildren();
  }
}

// ------------------------------------------------------------------ what Shazam found

/** Skims whose finds are still being looked for, kept across the app closing: [{mix, dj, startedAt, endedAt, log, saved}]. */
const kept = () => prefs.get("skims", []).filter((s) => Date.now() - s.startedAt < KEEP_MS);

function remember(me = skim) {
  if (!me) return;
  const rec = { mix: me.mix, dj: me.dj, startedAt: me.startedAt, endedAt: me.endedAt, log: me.log, saved: me.found.length };
  prefs.set("skims", [rec, ...kept().filter((s) => s.mix.id !== me.mix.id || s.startedAt !== me.startedAt)].slice(0, 5));
}

/** The newest songs on a playlist, from both ends, as we can't know which end Shazam adds to. */
async function newest(p) {
  const path = (offset) => `/playlists/${encodeURIComponent(p.id)}/items?limit=50&offset=${offset}&additional_types=track`;
  const first = await sp.api(path(0));
  const total = first.total || 0;
  const pages = [first];
  for (const o of [total - 100, total - 50].filter((o) => o >= 50)) pages.push(await sp.api(path(o)));
  return pages.flatMap((page) => page.items || []).map((entry) => ({ t: entry?.item || entry?.track, entry }))
    .filter(({ t, entry }) => t && !entry.is_local && (!t.type || t.type === "track"))
    .map(({ t, entry }) => ({
      name: t.name || "", artists: (t.artists || []).map((a) => a.name).filter(Boolean), addedAt: Date.parse(entry.added_at) || 0,
      seconds: (t.duration_ms || 0) / 1000,
    }));
}

/** Ask Spotify what Shazam's found for a skim, and save any new ones under its DJ. rec: a skim, or one kept from before. */
async function check(rec) {
  if (rec.checking || !sp.isSignedIn()) {
    if (!sp.isSignedIn() && rec === skim) {
      rec.note = "Connect Spotify in Settings, and Shazam's finds come in by themselves.";
      draw();
    }
    return;
  }
  rec.checking = true;
  rec.lastCheck = Date.now();
  try {
    if (!rec.list && Date.now() - (rec.noList || 0) < 3 * 60e3) return; // none a moment ago
    const list = rec.list || shazamPlaylist(await sp.playlists()); // looked for once a skim
    rec.list = list;
    if (!list) {
      rec.noList = Date.now();
      if (rec === skim) {
        rec.note = "No Shazam playlist on your Spotify yet. In the Shazam app, connect Spotify.";
        draw();
      }
      return;
    }
    const found = shazamFinds(await newest(list), { startedAt: rec.startedAt, endedAt: rec.endedAt || Date.now(), log: rec.log });
    const before = rec === skim ? rec.found.length : rec.saved || 0;
    if (found.length > before) await save(rec, found, !before || rec.state === "done" || rec !== skim);
    if (rec === skim) {
      skipPast(rec, found.slice(rec.found.length));
      rec.found = found;
      rec.note = "";
      remember();
      draw();
    } else {
      prefs.set("skims", kept().map((s) => (s.mix.id === rec.mix.id && s.startedAt === rec.startedAt ? { ...s, saved: found.length } : s)));
    }
  } catch (err) {
    if (rec === skim) {
      rec.note = err.status === 401 || err.status === 403 ? "Spotify wouldn't say. Sign in again in Settings." : "Couldn't ask Spotify just now. It'll try again.";
      draw();
    }
  } finally {
    rec.checking = false;
    if (rec === skim) draw();
  }
}

/** Save what Shazam found as the mix's tracklist under its DJ, adding them to your DJs if they're new. tell: say so. */
async function save(rec, tracks, tell) {
  const dj = rec.dj;
  const added = !djs.list().some((d) => djs.key(d) === djs.key(dj));
  if (added) djs.save([...djs.list(), dj]);
  await keepFinds(dj, rec.mix, tracks, rec.mix.date || rec.startedAt);
  hooks.saved(dj, added);
  const n = tracks.length;
  if (tell || added) hooks.toast(`${n} track${n === 1 ? "" : "s"} from Shazam saved to ${dj.name}${added ? ", now one of your DJs" : ""}.`, 6000,
    { href: `#/djs/${encodeURIComponent(djs.key(dj))}`, label: "See" });
}

/**
 * Save a skim's finds under its DJ, with the songs ryser.id had already named of the mix (credited to it), when the skim
 * was for the stretches it hadn't. One show, in the order they play.
 */
function keepFinds(dj, mix, found, date) {
  const all = new Map([...(mix.base || []), ...found].map((t) => [`${t.artist} – ${t.title}`.toLowerCase(), t]));
  const tracks = [...all.values()].sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
  return djs.addPasted(dj, tracks, Date.now(), date, { id: mix.id, name: mix.name || "Skimmed mix", url: mix.url, credit: mix.credit || undefined });
}

/** Skims from before the app was closed (some cut short by it), whose finds may not all have come: look once more. */
function lookAgainLater() {
  for (const rec of kept()) {
    if (skim && rec.mix.id === skim.mix.id && rec.startedAt === skim.startedAt) continue;
    const endedAt = rec.endedAt || (rec.log.at(-1)?.wall || rec.startedAt) + 60e3;
    if (Date.now() - endedAt < KEEP_MS) check({ ...rec, endedAt, checking: false });
  }
}

// ------------------------------------------------------------------ the bar

const $ = (sel) => el?.querySelector(sel);

function makeBar() {
  el = document.createElement("div");
  el.className = "skim-dock";
  el.setAttribute("role", "region");
  el.setAttribute("aria-label", "Skimming a mix for Shazam");
  el.innerHTML = `<div class="skim-bar">
      <span class="skim-tag">Skim</span>
      <div class="skim-what"><b></b><span><button class="skim-who" type="button"></button> <span class="skim-time"></span></span></div>
      <button class="skim-go" type="button"></button>
      <button class="skim-x" type="button" aria-label="Stop skimming">×</button>
    </div>
    <i class="skim-line" aria-hidden="true"><i></i></i>
    <div class="skim-frame"></div>`;
  $(".skim-go").addEventListener("click", () => {
    if (!skim) return;
    if (skim.state === "done") check(skim);
    else if (skim.state === "on") pause();
    else resume();
  });
  $(".skim-x").addEventListener("click", () => stop(true));
  $(".skim-who").addEventListener("click", rename);
  document.body.insertBefore(el, document.getElementById("tabs"));
}

/** Whose mix it is, when the app guessed wrong. */
async function rename() {
  if (!skim) return;
  const name = prompt("Whose mix is it?", skim.dj.name)?.trim();
  if (!name || name === skim.dj.name) return;
  const list = djs.list();
  const dj = list.find((d) => d.name.toLowerCase() === name.toLowerCase()) || newDj(name);
  const was = skim.dj;
  skim.dj = dj;
  remember();
  draw();
  if (skim.found.length) { // already saved under the other name: move them
    const { found, mix, startedAt } = skim;
    if (!list.some((d) => djs.key(d) === djs.key(dj))) djs.save([...djs.list(), dj]);
    await keepFinds(dj, mix, found, mix.date || startedAt);
    await djs.dropPasted(was, mix.id);
    hooks.saved(dj, true);
  }
}

function drawSoon() {
  if (drawTimer) return;
  drawTimer = setTimeout(() => { drawTimer = 0; draw(); }, 500);
}

function draw() {
  if (!skim) return;
  if (!el) makeBar();
  el.hidden = false;
  document.body.classList.add("skim-open");
  const s = skim;
  el.dataset.site = s.where.site;
  el.dataset.state = s.state;
  $(".skim-what b").textContent = s.mix.name || "The mix";
  const who = $(".skim-who");
  who.textContent = `${s.dj.name} ✎`;
  who.setAttribute("aria-label", `For ${s.dj.name}. Change whose mix it is`);
  const last = s.found.at(-1);
  const found = last ? ` · ${s.found.length} found, latest ${last.artist} – ${last.title}` : ""; // as they come in
  const where = s.seconds > 0 ? `${clockTime(s.from)} of ${clockTime(s.seconds)}` : clockTime(s.from);
  $(".skim-time").textContent = s.note && s.state !== "on" ? s.note
    : s.state === "done" ? (s.found.length ? `Done · ${s.found.length} found and saved` : "Done · waiting for Shazam's finds on Spotify")
      : s.state === "paused" ? `Paused at ${where}${found}`
        : s.capped ? `Playing on (Mixcloud's jump limit) · ${where}${s.seconds > 0 ? ` · ${aboutMinutes(s.seconds - s.from)} left` : ""}${found}`
          : `${where}${s.seconds > 0 ? ` · ${aboutMinutes(timeLeft(s.from, s.seconds, { known: s.mix.known }))} left` : ""}${found}`;
  $(".skim-line i").style.width = `${s.seconds > 0 ? Math.min(100, (s.from / s.seconds) * 100).toFixed(1) : 0}%`;
  const go = $(".skim-go");
  go.textContent = s.state === "done" ? "↻" : s.state === "on" ? "❚❚" : "▶";
  go.setAttribute("aria-label", s.state === "done" ? "Look for Shazam's finds again" : s.state === "on" ? "Pause skimming"
    : s.state === "starting" ? "Start skimming" : "Carry on skimming");
  go.disabled = s.state === "done" && s.checking;
}
