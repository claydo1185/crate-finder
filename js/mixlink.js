// A mix's tracks from its link. Nothing listens to the mix: this finds the tracklist people have posted
// for it, on its own page (NTS's tracklist, Mixcloud's, or a SoundCloud or Mixcloud description) and on
// MixesDB, which can be searched by a mix's link. YouTube only lets apps read descriptions and comments
// with a key, so without yours (ytsearch.js) its mixes are only looked up on MixesDB.

import {
  getJson, nts, mixcloud, mixesdbUrl, ntsTracks, mixcloudTracks, parseTracklist, mixesdbTracks, mixesdbDate, tracklistDate, isNamed,
  youtubeSet,
} from "./djs.js";
import { hasKey } from "./ytsearch.js";
import { normalize } from "./match.js";

const MIN_IN_TEXT = 3; // fewer "Artist – Title" lines than this in a description aren't a tracklist

const YT_ID = /^[\w-]{11}$/;

/**
 * The mix a text links to: {site, url, …}, or null when it isn't a link to one. site: "mixcloud" (key),
 * "soundcloud" (short: a phone's share link), "youtube" (id), "nts" (show, episode), "worldwidefm" (slug: an episode on
 * its own site, which plays from its Mixcloud), "mixesdb" (title) or "other". A link inside shared text ("Listen to …
 * https://…") counts. Pure.
 */
export function mixLink(text) {
  const t = (text || "").trim();
  const found = /https?:\/\/[^\s<>"']+/i.exec(t)?.[0] || (/^(?:[\w-]+\.)+[a-z]{2,}\/\S+$/i.test(t) ? `https://${t}` : "");
  let u;
  try {
    u = new URL(found.replace(/[).,;!]+$/, ""));
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(?:www|m|music)\./, "");
  let parts;
  try {
    parts = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
  if (!parts.length) return null;
  const url = `https://${u.hostname.toLowerCase()}${u.pathname}`;
  if (host === "mixcloud.com") return parts.length === 2 ? { site: "mixcloud", url, key: `${parts[0]}/${parts[1]}/` } : null;
  if (host === "on.soundcloud.com") return { site: "soundcloud", url, short: true };
  if (host === "soundcloud.com") return parts.length >= 2 ? { site: "soundcloud", url: `https://soundcloud.com${u.pathname}` } : null;
  if (host === "youtube.com" || host === "youtu.be") {
    const id = host === "youtu.be" ? parts[0] : u.searchParams.get("v") || (/^(?:live|embed|shorts)$/.test(parts[0]) ? parts[1] : "");
    return YT_ID.test(id || "") ? { site: "youtube", url: `https://www.youtube.com/watch?v=${id}`, id } : null;
  }
  if (host === "nts.live") {
    return parts[0] === "shows" && parts[2] === "episodes" && parts[3] ? { site: "nts", url, show: parts[1], episode: parts[3] } : null;
  }
  if (host === "worldwidefm.net") return parts[0] === "episode" && parts[1] ? { site: "worldwidefm", url, slug: parts[1] } : null;
  if (host === "mixesdb.com") {
    const title = /^(?:w|db)$/.test(parts[0]) ? parts.slice(1).join("/").replace(/_/g, " ") : "";
    return title && !/^(?:Category|Special|Help|File|Template|User|MixesDB):/i.test(title) ? { site: "mixesdb", url, title } : null;
  }
  if (host === "mixmachina.com") { // its sets are YouTube videos: "/set/<name>-<the video's id>/"
    const id = parts[0] === "set" ? /-([\w-]{11})$/.exec(parts[1] || "")?.[1] : "";
    if (id) return { site: "youtube", url: `https://www.youtube.com/watch?v=${id}`, id };
  }
  return { site: "other", url };
}

const dmy = (d, m, y) => `${+d}-${+m}-${+y % 100}`;

/**
 * What to look for on Mixcloud for a Worldwide FM episode, from its link's last part: "breakfast-club-coco-15-12-2026" ->
 * {words: "breakfast club coco", date: "15-12-26"}. date: "" when the link has none. Pure.
 */
export function episodeSearch(slug) {
  const m = /^(.*?)-?(\d{1,2})-(\d{1,2})-(\d{4}|\d{2})$/.exec(slug || "");
  const words = (m ? m[1] : slug || "").replace(/-+/g, " ").trim();
  return { words, date: m ? `${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}-${m[4].slice(-2)}` : "" };
}

/**
 * Of Mixcloud's search results, the station's own upload of an episode (episodeSearch's {words, date}): its key
 * ("worldwidefm/breakfast-club-coco-coco-maria-15-12-26/"), or "". Its name has the episode's date (however it's
 * written) and every word of its name. Pure.
 */
export function stationUpload(results, user, { words, date }) {
  const want = normalize(words).split(" ").filter(Boolean);
  const day = date ? dmy(...date.split("-")) : "";
  for (const r of results || []) {
    if (r?.user?.username?.toLowerCase() !== user || !r.key) continue;
    const name = r.name || "";
    const dates = [...name.matchAll(/(\d{1,2})[-./](\d{1,2})[-./](\d{2,4})/g)].map((x) => dmy(x[1], x[2], x[3]));
    const named = ` ${normalize(name)} `;
    if ((!day || dates.includes(day)) && want.every((w) => named.includes(` ${w} `))) return r.key.replace(/^\/+/, "");
  }
  return "";
}

/** A Worldwide FM episode's upload on Mixcloud, from its link: its link there, or throws when it can't be found. */
async function onStationMixcloud(link, signal) {
  const search = episodeSearch(link.slug);
  const q = new URLSearchParams({ q: `${search.words} ${search.date}`.trim(), type: "cloudcast", limit: "20" });
  const found = await getJson(`https://api.mixcloud.com/search/?${q}`, signal);
  const key = stationUpload(found?.data, "worldwidefm", search);
  if (!key) throw new Error("Couldn't find that show on Worldwide FM's Mixcloud, where it plays. Paste its Mixcloud link instead.");
  return `https://www.mixcloud.com/${key}`;
}

/** A link for comparing: the same mix's links are the same, however they're written. Pure. */
export function linkKey(url) {
  const link = mixLink(url);
  if (!link) return "";
  if (link.site === "youtube") return `youtube:${link.id}`;
  return link.url.toLowerCase().replace(/^https:\/\/(?:www\.|m\.)?/, "").replace(/\/+$/, "");
}

/**
 * The set a pasted tracklist is of, when its YouTube link is pasted with it, so its times can play it: {id, url, name}
 * as readMix names them, or null. name: the video's, when YouTube says.
 */
export async function pastedSet(text) {
  const link = mixLink(text);
  if (link?.site !== "youtube") return null;
  const about = await getJson(`https://www.youtube.com/oembed?${new URLSearchParams({ format: "json", url: link.url })}`).catch(() => null);
  return { id: `mix:${linkKey(link.url)}`, url: link.url, name: about?.title || undefined };
}

/** How MixesDB may have written a mix's link: it finds links by how they start. Pure. */
export function mixesdbForms(link) {
  if (link.site === "youtube") return [`www.youtube.com/watch?v=${link.id}`, `youtu.be/${link.id}`];
  if (link.short) return [];
  const path = link.url.replace(/^https:\/\/(?:www\.|m\.)?/, "").replace(/\/+$/, "");
  if (link.site === "mixcloud") return [`www.${path}`];
  if (link.site === "soundcloud") return [path];
  return [path, `www.${path}`];
}

const nothing = { tracks: [], date: null, name: "" };

// ryser.id works out tracklists from the sound of DJ sets: every day for the big channels' sets, and for sets people
// run there. Its public lookup (by a set's link) is free, needs no key and answers any site, 60 times a minute. Its
// rules: link back to the set's page there, and don't pass what it found off as the app's own.
const RYSER = "https://ryser.id/api/public";
const RYSER_WAIT_MS = 8000;

/**
 * The tracks in ryser.id's answer for a set: {name, credit, seconds, tracks, known}. credit: the set's page there;
 * tracks: [{artist, title, at}], at in seconds; known: the stretches they cover, [[start, end]] seconds. Pure.
 */
export function ryserTracks(set) {
  const rows = (Array.isArray(set?.tracks) ? set.tracks : [])
    .filter((t) => t?.status === "matched" && String(t.artist || "").trim() && String(t.title || "").trim())
    .map((t) => ({ artist: String(t.artist).trim(), title: String(t.title).trim(), start: Number(t.start_seconds), end: Number(t.end_seconds) }))
    .filter(isNamed);
  return {
    name: set?.title || "", credit: /^https:\/\/ryser\.id\//.test(set?.url || "") ? set.url : "", seconds: Number(set?.duration_seconds) || 0,
    tracks: rows.map(({ artist, title, start }) => ({ artist, title, ...(Number.isFinite(start) ? { at: Math.round(start) } : {}) })),
    known: rows.filter((t) => Number.isFinite(t.start) && t.end > t.start).map((t) => [t.start, t.end]),
  };
}

/**
 * ryser.id's tracklist for a set, by its link (Mixcloud, SoundCloud or YouTube), as ryserTracks gives it; null when it
 * hasn't got one, or can't be asked just now. Two requests when it has.
 */
export async function onRyser(url, { signal } = {}) {
  if (!url) return null;
  const ask = new AbortController();
  const timer = setTimeout(() => ask.abort(), RYSER_WAIT_MS);
  const stopAsking = () => ask.abort();
  signal?.addEventListener("abort", stopAsking, { once: true });
  const read = async (address) => {
    const res = await fetch(address, { signal: ask.signal, credentials: "omit" });
    return res.ok ? res.json() : null; // 404: it hasn't got it; 429: asked too often
  };
  try {
    const found = await read(`${RYSER}/search?url=${encodeURIComponent(url)}`);
    if (!found?.found || !found.set?.id || !(found.set.identified_tracks > 0)) return null;
    const body = await read(`${RYSER}/sets/${encodeURIComponent(found.set.id)}`);
    const got = ryserTracks(body?.tracks ? body : body?.set);
    if (!got.credit) got.credit = /^https:\/\/ryser\.id\//.test(found.set.url || "") ? found.set.url : "https://ryser.id/";
    return got.tracks.length ? got : null;
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stopAsking);
  }
}

/** Where ryser.id works a set out from its link, on its own computers (free for 60 minutes of sets a month there). Pure. */
export const ryserAnalyse = (url) => `https://ryser.id/?url=${encodeURIComponent(url)}`;

export const RYSER_AGAIN_MS = 5 * 60e3; // a show waiting on ryser.id is looked up again this often (it caches answers 5 minutes)
export const RYSER_KEEP_MS = 14 * 864e5; // and not after this long

/**
 * Shows waiting on ryser.id ([{since, last}], when it was sent there and last looked up): {ask, keep}. ask: the ones to
 * look up again now; keep: all but those waited on too long. Pure.
 */
export function dueWaits(waits, now, { again = RYSER_AGAIN_MS, keepFor = RYSER_KEEP_MS } = {}) {
  const keep = (Array.isArray(waits) ? waits : []).filter((w) => w?.mix?.id && now - w.since < keepFor);
  return { ask: keep.filter((w) => now - (w.last || 0) >= again), keep };
}

/** Of the places a show's sound is, the best to skim: SoundCloud before Mixcloud, which caps how often free listeners jump ahead. */
function playsFrom(urls) {
  const on = (site) => urls.find((u) => mixLink(u)?.site === site);
  return on("soundcloud") || on("mixcloud") || "";
}

/** A YouTube video's title and channel, which YouTube gives without a key: {name, uploader}. */
async function aboutVideo(link, signal) {
  const about = await getJson(`https://www.youtube.com/oembed?${new URLSearchParams({ format: "json", url: link.url })}`, signal)
    .catch((err) => { if (err.name === "AbortError") throw err; return null; }); // only a name: not worth failing over
  return { ...nothing, name: about?.title || "", uploader: about?.author_name || "" };
}

/**
 * What the mix's own page says: {tracks, date, name, from, seconds, readAt, uploader, audio}. uploader: who put it up;
 * audio: for an NTS show, its link on Mixcloud or SoundCloud, where it plays.
 */
async function onItsPage(link, signal) {
  if (link.site === "nts") {
    const ep = await getJson(nts(`${encodeURIComponent(link.show)}/episodes/${encodeURIComponent(link.episode)}`), signal);
    return {
      tracks: ntsTracks(ep.embeds?.tracklist).filter(isNamed), date: Date.parse(ep.broadcast) || null, name: ep.name || "", from: "NTS",
      uploader: "NTS", audio: playsFrom((ep.audio_sources || []).map((a) => a?.url)),
    };
  }
  if (link.site === "youtube") {
    if (!hasKey()) return aboutVideo(link, signal);
    const set = await youtubeSet(link.id, signal);
    if (!set) throw Object.assign(new Error("Not found."), { status: 404 });
    return { ...set, from: set.by === "comment" ? "YouTube, in a comment" : "YouTube", readAt: Date.now(), uploader: set.channel || "" };
  }
  if (link.site !== "mixcloud" && link.site !== "soundcloud") return nothing;
  const inText = (text) => {
    const tracks = parseTracklist(text);
    return tracks.length >= MIN_IN_TEXT ? tracks : [];
  };
  if (link.site === "mixcloud") {
    const show = await getJson(mixcloud(link.key.split("/").map(encodeURIComponent).join("/")), signal);
    const listed = mixcloudTracks(show).filter(isNamed);
    return {
      tracks: listed.length ? listed : inText(show.description), date: Date.parse(show.created_time) || null,
      name: show.name || "", from: "Mixcloud", seconds: show.audio_length || 0, uploader: show.user?.name || "",
    };
  }
  const track = await getJson(`https://soundcloud.com/oembed?${new URLSearchParams({ format: "json", url: link.url })}`, signal);
  return {
    tracks: inText(track.description), date: tracklistDate(`${track.title}\n${track.description}`), name: track.title || "", from: "SoundCloud",
    uploader: track.author_name || "",
  };
}

/** The mix's page on MixesDB, found by its link (or the page linked to): {tracks, date, name, from}. */
async function onMixesdb(link, signal) {
  let which = link.site === "mixesdb" ? { titles: link.title, redirects: "1" } : null;
  const want = linkKey(link.url);
  for (const form of which ? [] : mixesdbForms(link)) {
    const body = await getJson(mixesdbUrl({ action: "query", list: "exturlusage", euquery: form, eunamespace: "0", eulimit: "20" }), signal);
    const hit = (body?.query?.exturlusage || []).find((x) => linkKey(x.url) === want); // not "…/mix-2" for "…/mix"
    if (hit) {
      which = { pageids: hit.pageid };
      break;
    }
  }
  if (!which) return nothing;
  const body = await getJson(mixesdbUrl({ action: "query", prop: "revisions", rvprop: "content", rvslots: "main", ...which }), signal);
  const page = body?.query?.pages?.[0];
  if (!page || page.missing) return nothing;
  return {
    tracks: mixesdbTracks(page.revisions?.[0]?.slots?.main?.content), date: mixesdbDate(page.title) || null,
    name: page.title.replace(/^\d{4}(?:-\d{2}){0,2}\s+-\s+/, ""), from: "MixesDB",
  };
}

/**
 * A mix's posted tracklist, from whichever has more of it: {id, url, tracks, date, name, from, seconds,
 * readAt, uploader, audio}. readAt: when YouTube was read, if that's where it's from. tracks is empty when nobody has
 * posted one (from is then ""). uploader and audio as onItsPage says. Throws when there's none and a site couldn't be read.
 */
export async function readMix(link, { signal } = {}) {
  if (link.site === "worldwidefm") return { ...await readMix(mixLink(await onStationMixcloud(link, signal)), { signal }), shared: link.url };
  const [page, wiki] = await Promise.allSettled([onItsPage(link, signal), onMixesdb(link, signal)]);
  if (page.status === "rejected" && page.reason?.status === 404) throw new Error("That link doesn't lead to a mix.");
  const [a, b] = [page.value || nothing, wiki.value || nothing];
  const best = b.tracks.length > a.tracks.length ? b : a;
  if (!best.tracks.length && (page.reason || wiki.reason)) throw page.reason || wiki.reason; // it may be on the one that failed
  return {
    id: `mix:${linkKey(link.url)}`, url: link.url, tracks: best.tracks, date: a.from === "NTS" ? a.date : b.date || a.date, name: a.name || b.name,
    from: best.tracks.length ? best.from : "", seconds: a.seconds || 0, readAt: best.readAt, uploader: a.uploader || "", audio: a.audio || "",
  };
}
