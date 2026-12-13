// A mix's tracks from its link. Nothing listens to the mix: this finds the tracklist people have posted
// for it, on its own page (NTS's tracklist, Mixcloud's, or a SoundCloud or Mixcloud description) and on
// MixesDB, which can be searched by a mix's link. YouTube only lets apps read descriptions and comments
// with a key, so without yours (ytsearch.js) its mixes are only looked up on MixesDB.

import {
  getJson, nts, mixcloud, mixesdbUrl, ntsTracks, mixcloudTracks, parseTracklist, mixesdbTracks, mixesdbDate, tracklistDate, isNamed,
  youtubeSet,
} from "./djs.js";
import { hasKey } from "./ytsearch.js";

const MIN_IN_TEXT = 3; // fewer "Artist – Title" lines than this in a description aren't a tracklist

const YT_ID = /^[\w-]{11}$/;

/**
 * The mix a text links to: {site, url, …}, or null when it isn't a link to one. site: "mixcloud" (key),
 * "soundcloud" (short: a phone's share link), "youtube" (id), "nts" (show, episode), "mixesdb" (title) or
 * "other". A link inside shared text ("Listen to … https://…") counts. Pure.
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

/** What the mix's own page says: {tracks, date, name, from, seconds, readAt}. */
async function onItsPage(link, signal) {
  if (link.site === "nts") {
    const ep = await getJson(nts(`${encodeURIComponent(link.show)}/episodes/${encodeURIComponent(link.episode)}`), signal);
    return { tracks: ntsTracks(ep.embeds?.tracklist).filter(isNamed), date: Date.parse(ep.broadcast) || null, name: ep.name || "", from: "NTS" };
  }
  if (link.site === "youtube" && hasKey()) {
    const set = await youtubeSet(link.id, signal);
    if (!set) throw Object.assign(new Error("Not found."), { status: 404 });
    return { ...set, from: set.by === "comment" ? "YouTube, in a comment" : "YouTube", readAt: Date.now() };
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
      name: show.name || "", from: "Mixcloud", seconds: show.audio_length || 0,
    };
  }
  const track = await getJson(`https://soundcloud.com/oembed?${new URLSearchParams({ format: "json", url: link.url })}`, signal);
  return {
    tracks: inText(track.description), date: tracklistDate(`${track.title}\n${track.description}`), name: track.title || "", from: "SoundCloud",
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
 * readAt}. readAt: when YouTube was read, if that's where it's from. tracks is empty when nobody has posted one (from is then ""). Throws when there's none and a site couldn't be read.
 */
export async function readMix(link, { signal } = {}) {
  const [page, wiki] = await Promise.allSettled([onItsPage(link, signal), onMixesdb(link, signal)]);
  if (page.status === "rejected" && page.reason?.status === 404) throw new Error("That link doesn't lead to a mix.");
  const [a, b] = [page.value || nothing, wiki.value || nothing];
  const best = b.tracks.length > a.tracks.length ? b : a;
  if (!best.tracks.length && (page.reason || wiki.reason)) throw page.reason || wiki.reason; // it may be on the one that failed
  return {
    id: `mix:${linkKey(link.url)}`, url: link.url, tracks: best.tracks, date: a.from === "NTS" ? a.date : b.date || a.date, name: a.name || b.name,
    from: best.tracks.length ? best.from : "", seconds: a.seconds || 0, readAt: best.readAt,
  };
}
