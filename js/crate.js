// What your DJs played, laid out for the DJs tab: their shows as a crate of records to flick through, and
// every song across them once, with the shows it's from. Pure functions only, so they can be tested.

import { normalize } from "./match.js";
import { key as djKey, isNamed, SOURCE_NAMES } from "./djs.js";

/** Where a show is on the web: {href, label}, or null for a tracklist you typed or read from a photo. */
export function showLink(dj, show) {
  if (show.credit) return { href: show.credit, label: "ryser.id" }; // its tracks are ryser.id's: its rules ask for the link
  if (show.id.startsWith("mix:")) { // added by its link
    const href = show.url || (show.id.startsWith("mix:youtube:") ? `https://www.youtube.com/watch?v=${show.id.slice(12)}` : `https://${show.id.slice(4)}`);
    const site = /(mixcloud|soundcloud|youtube|nts|mixesdb)\.(?:com|live)/.exec(href)?.[1];
    return { href, label: { mixcloud: "Mixcloud", soundcloud: "SoundCloud", youtube: "YouTube", nts: "NTS", mixesdb: "MixesDB" }[site] || "The mix" };
  }
  if (show.posted) return { href: show.url, label: show.posted }; // the post they typed it up in
  if (show.pasted) return null;
  if (show.mixesdb) return { href: `https://www.mixesdb.com/w/index.php?curid=${show.id.replace("mixesdb:", "")}`, label: "MixesDB" };
  if (show.youtube) return { href: `https://www.youtube.com/watch?v=${show.id.replace("youtube:", "")}`, label: "YouTube" };
  if (show.fans) return show.url ? { href: show.url, label: "Mixcloud" } : null; // the show itself; the fans are credited by name
  const label = SOURCE_NAMES[dj.source];
  if (dj.source === "nts") return { href: `https://www.nts.live/shows/${encodeURIComponent(dj.slug)}/episodes/${encodeURIComponent(show.id)}`, label };
  if (dj.source === "mixcloud") return { href: `https://www.mixcloud.com${show.id}`, label };
  return dj.source === "trackid" ? { href: "https://doyoutrackid.com/", label: "Do You" } : null;
}

/**
 * Your DJs' shows that have tracklists, newest first: [{key, dj, djName, name, date, art, genres, link, source,
 * video, fans, tracks, running?}]. running: records the DJ posts one by one, not a show (see postedlists.js).
 * video: the set's own on YouTube (its id), when that's where it is. fans: the Spotify
 * playlists its songs came from, when fans picked them out ([{name, owner, url, songs}]), else null. pairs:
 * [{dj, data}], data as djs.load gives it. Tracks nobody named ("ID - ID") are left out.
 */
export function showsOf(pairs) {
  const out = [];
  for (const { dj, data } of pairs) {
    for (const show of data?.shows || []) {
      const tracks = show.tracks.filter(isNamed);
      if (!tracks.length) continue;
      out.push({
        key: `${djKey(dj)}/${show.id}`, dj: djKey(dj), djName: dj.name, name: show.name || "Untitled show", date: show.date,
        art: show.art || "", genres: show.genres || [], link: showLink(dj, show),
        source: show.mixesdb ? "mixesdb" : show.youtube ? "youtube" : show.fans ? "fans" : show.posted ? "posted" : show.pasted ? "pasted" : dj.source,
        video: /^(?:mix:)?youtube:([\w-]{11})$/.exec(show.id)?.[1] || "", fans: show.fans || null, tracks,
        ...(show.running ? { running: true } : {}),
      });
    }
  }
  return out.sort((a, b) => b.date - a.date || a.djName.localeCompare(b.djName));
}

/** One song, however its name was capitalised or punctuated. Different mixes of it are different songs. */
export const songKey = (t) => `${normalize(t.artist)}|${normalize(t.title)}`;

/**
 * Every song in those shows, once: [{key, artist, title, album, isrc, plays: [{show, at, added?, post?}], djs}], in
 * the order the shows come in (newest first) and then as played. plays: each show it was in (for a running list,
 * when the DJ posted it, and the post); djs: who played it.
 */
export function songsOf(shows) {
  const songs = new Map();
  for (const show of shows) {
    for (const t of show.tracks) {
      const k = songKey(t);
      let s = songs.get(k);
      if (!s) songs.set(k, s = { key: k, artist: t.artist, title: t.title, album: "", isrc: "", plays: [], djs: [] });
      s.isrc ||= t.isrc || "";
      s.album ||= t.album || "";
      if (!s.plays.some((p) => p.show === show)) s.plays.push({ show, at: t.at ?? null, ...(t.added ? { added: t.added, post: t.post } : {}) });
      if (!s.djs.includes(show.djName)) s.djs.push(show.djName);
    }
  }
  return [...songs.values()];
}

/** Songs sorted: "latest" (as songsOf gives them), "most" (in the most shows, by the most DJs) or "az" (by artist). */
export function sortSongs(songs, how) {
  if (how === "most") return [...songs].sort((a, b) => b.plays.length - a.plays.length || b.djs.length - a.djs.length || b.plays[0].show.date - a.plays[0].show.date);
  if (how === "az") return [...songs].sort((a, b) => a.artist.localeCompare(b.artist, undefined, { sensitivity: "base" }) || a.title.localeCompare(b.title));
  return songs;
}

/** A song's words for searching (see searchMatches in match.js): its names, its shows and who played it. */
export const songText = (s) => ` ${normalize([s.artist, s.title, ...s.djs, ...s.plays.map((p) => p.show.name)].join(" "))} `;

/** An artist as credited, and the other way round when it's filed by surname: "Cabana, Sasha" is also "Sasha Cabana". */
export function credits(artist) {
  const m = /^([^,&]+),\s*([^,&]+)$/.exec(artist || "");
  return m ? [artist, `${m[2].trim()} ${m[1].trim()}`] : [artist];
}

/** How far into a show: 170 -> "2:50", 3754 -> "1:02:34". "" when it isn't known. */
export function clock(seconds) {
  if (seconds == null || !Number.isFinite(+seconds)) return "";
  const s = Math.max(0, Math.round(seconds));
  const [h, m, sec] = [Math.floor(s / 3600), Math.floor(s / 60) % 60, String(s % 60).padStart(2, "0")];
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
