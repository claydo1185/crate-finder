// YouTube's own search, to find a song's video to play here, and a DJ's sets with what's written under them
// (see djs.js). It needs a key: each person's own, free from Google for 100 searches a day, pasted in Settings
// and kept on their phone. Without one, the app still has the videos Discogs lists (see preview.js), which is fewer.

import { prefs } from "./store.js";
import { foundVideos, pickVideo, videoDetails } from "./youtube.js";

const API = "https://www.googleapis.com/youtube/v3/";
const REST_MS = 3600e3; // after the day's searches are used up, try again in an hour
let restUntil = 0;

export const hasKey = () => Boolean(prefs.get("youtubeKey"));
export const forgetKey = () => prefs.del("youtubeKey");

async function ask(path, params, key, signal) {
  let res;
  try {
    res = await fetch(`${API}${path}?${new URLSearchParams({ ...params, key })}`, { signal, credentials: "omit" });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new Error("Couldn't reach YouTube. Check your connection.");
  }
  if (res.ok) return res.json();
  const { error = {} } = await res.json().catch(() => ({}));
  const why = [...(error.errors || []), ...(error.details || [])].map((x) => x.reason || "").join(" ");
  throw Object.assign(new Error(
    /API_KEY_INVALID|keyInvalid/.test(why) ? "YouTube didn't accept that key. Copy it again and paste the whole thing."
      : /accessNotConfigured|SERVICE_DISABLED|API_KEY_SERVICE_BLOCKED/.test(why) ? "That key can't use YouTube yet. Do step 1 (Enable), wait a minute, then try again."
        : /REFERRER_BLOCKED/.test(why) ? `That key is set for other websites. Add ${location.origin}/* to it.`
          : `YouTube couldn't answer just now (${res.status}).`), { status: res.status, why, spent: res.status === 429 || /quota|rateLimit/i.test(why) });
}

/** Save a key once YouTube accepts it. Throws, saying why, when it doesn't. Doesn't use up a search. */
export async function saveKey(key) {
  await ask("videos", { part: "id", id: "dQw4w9WgXcQ" }, key);
  prefs.set("youtubeKey", key);
  restUntil = 0;
}

/** One of the day's searches. Throws when it can't be asked: no key, or they're used up. */
async function search(params, signal) {
  if (!hasKey() || Date.now() < restUntil) throw new Error("YouTube can't be searched just now.");
  try {
    return foundVideos(await ask("search", {
      part: "snippet", type: "video", fields: "items(id/videoId,snippet(title,channelTitle))", ...params,
    }, prefs.get("youtubeKey"), signal));
  } catch (err) {
    if (err.spent) restUntil = Date.now() + REST_MS;
    throw err;
  }
}

/**
 * A song's video: {id, title, duration, exact}, or null when YouTube has none that plays in other apps.
 * Throws when it can't be asked: no key, or the day's searches are used up.
 */
export async function searchVideo({ song, artist }, { signal } = {}) {
  const names = [].concat(artist).filter(Boolean);
  const found = await search({ videoEmbeddable: "true", maxResults: "10", q: `${names.at(-1) || ""} ${song}`.trim() }, signal);
  return pickVideo(found, { song, artist: names });
}

/** Videos over 20 minutes put up since a date (ms) that may be a DJ's sets: [{id, title, channel}]. Uses one search. */
export function searchSets(name, since, { signal } = {}) {
  return search({ videoDuration: "long", maxResults: "50", publishedAfter: new Date(since).toISOString(), q: `${name} dj set` }, signal);
}

/** Videos by their ids, up to 50, without ones that are gone: see videoDetails. Doesn't use up a search. */
export async function videos(ids, { signal } = {}) {
  return videoDetails(await ask("videos", {
    part: "snippet,contentDetails", id: ids.join(","),
    fields: "items(id,snippet(title,channelTitle,publishedAt,description,thumbnails/medium/url),contentDetails/duration)",
  }, prefs.get("youtubeKey"), signal));
}

/** A video's top 100 comments, as text; none when they're turned off. Doesn't use up a search. */
export async function comments(id, { signal } = {}) {
  try {
    const body = await ask("commentThreads", {
      part: "snippet", videoId: id, order: "relevance", maxResults: "100", textFormat: "plainText",
      fields: "items/snippet/topLevelComment/snippet/textDisplay",
    }, prefs.get("youtubeKey"), signal);
    return (body.items || []).map((x) => x.snippet?.topLevelComment?.snippet?.textDisplay || "");
  } catch (err) {
    if (/commentsDisabled/.test(err.why)) return [];
    throw err;
  }
}
