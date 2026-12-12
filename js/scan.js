// A record in your hand: what Discogs found for it, whether it's one of yours (your playlists, your DJs,
// your wantlist, what you own), and what to do about it at the price on the sticker. Pure, so it can be
// tested; barcode.js reads the barcode, discogs.js asks Discogs, scanview.js is the screen.

import { artistParts, cleanDiscogsArtist, looseKey, normalize, similarityNorm } from "./match.js";
import { cleanBarcode } from "./barcode.js";

// ------------------------------------------------------------------ what Discogs says

const list = (x) => [].concat(x || []).filter(Boolean);
const nameOf = (artists) => list(artists).map((a, i, all) => `${cleanDiscogsArtist(a.anv || a.name)}${i < all.length - 1 ? (a.join === "," ? ", " : ` ${a.join || "&"} `) : ""}`)
  .join("").replace(/\s+/g, " ").trim();

/** A search result from Discogs. owned, wanted: whether this pressing is in your collection, or on your wantlist. */
export function resultOf(r) {
  const at = (r.title || "").indexOf(" - ");
  return {
    id: r.id, master: r.master_id || 0,
    artist: at > 0 ? cleanDiscogsArtist(r.title.slice(0, at)) : "", title: at > 0 ? r.title.slice(at + 3) : r.title || "",
    year: Number(r.year) || null, country: r.country || "", label: list(r.label)[0] || "", catno: list(r.catno)[0] || "",
    format: [...new Set(list(r.format))].join(", "), thumb: r.thumb || r.cover_image || "",
    want: r.community?.want || 0, have: r.community?.have || 0,
    owned: !!r.user_data?.in_collection, wanted: !!r.user_data?.in_wantlist,
  };
}

/** A release's page on Discogs, as releaseCard() in discogs.js keeps it. */
export function cardOf(r, currency) {
  const label = list(r.labels)[0] || {};
  return {
    at: Date.now(), id: r.id, master: r.master_id || 0, artist: nameOf(r.artists), title: r.title || "",
    year: r.year || null, country: r.country || "", label: cleanDiscogsArtist(label.name || ""), catno: label.catno || "",
    format: [...new Set(list(r.formats).flatMap((f) => [f.name, ...(f.descriptions || [])]))].join(", "),
    thumb: r.thumb || list(r.images)[0]?.uri150 || "",
    tracks: list(r.tracklist).flatMap((t) => (t.type_ === "index" && t.sub_tracks ? t.sub_tracks : [t])).filter((t) => t.title && (t.type_ || "track") === "track")
      .map((t) => ({ pos: t.position || "", title: t.title, artists: list(t.artists).flatMap((a) => [a.name, a.anv]).filter(Boolean).map(cleanDiscogsArtist) })),
    stats: { at: Date.now(), lowest: r.lowest_price != null ? { value: r.lowest_price, currency } : null, forSale: r.num_for_sale || 0 },
    want: r.community?.want || 0, have: r.community?.have || 0,
  };
}

const vinyl = (r) => /vinyl|\blp\b|7"|10"|12"|lathe|shellac|acetate/i.test(r.format);

/**
 * Search results as records, likeliest first: [{best, others}], a record's pressings together. best: the
 * pressing you're likely holding: one on your own lists, else the vinyl one most people have. catno: the
 * number on the one in your hand, when that's how it was found: a pressing with it comes first.
 */
export function records(results, catno = "") {
  const plain = (c) => c.toLowerCase().replace(/[^a-z0-9]/g, "");
  const same = (r) => !!catno && plain(r.catno) === plain(catno);
  const groups = new Map();
  for (const r of results) {
    const k = r.master ? `m${r.master}` : `${normalize(r.artist)}|${normalize(r.title)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const rank = (a, b) => same(b) - same(a) || b.owned - a.owned || b.wanted - a.wanted || vinyl(b) - vinyl(a) || b.have - a.have;
  return [...groups.values()].map((g) => {
    const [best, ...others] = g.sort(rank);
    return { best, others };
  }).sort((a, b) => same(b.best) - same(a.best) || vinyl(b.best) - vinyl(a.best) || b.best.have - a.best.have);
}

// ------------------------------------------------------------------ what you typed, or the app read

/** What to ask Discogs for something typed: {barcode}, {catno} or {q}; null for nothing. */
export function askFor(text) {
  const t = (text || "").trim().replace(/\s+/g, " ");
  if (!t) return null;
  const code = cleanBarcode(t);
  if (code) return { barcode: code.replace(/^0/, "") };
  // "BLP 4195", "WARPLP92", "88883716861": a catalogue number. "Burial Untrue", "808 State": words.
  const parts = t.split(" ");
  if (/\d/.test(t) && parts.length <= 3 && !parts.some((p) => /^[a-z]{5,}$/i.test(p) && parts.length > 1)) return { catno: t };
  return { q: t };
}

const NOT_CATNO = /^(?:(?:side|lc|rpm|stereo|mono|no|vol|part|disc|disk|tel|fax|lp|ep|cd|of|in|the|and|by|at|to|on|for|from|feat|mix|track|p|c|made|uk|usa|eu|post|box|unit|suite|floor|street|st|road|rd|ave|bpm|min|approx|side [ab12])\b)/i;

/**
 * Catalogue numbers in the words read off a label or sleeve, likeliest first (at most 4).
 * lines: [{text, conf}], conf how sure the reader was of it (0 to 100).
 */
export function catnosIn(lines) {
  const found = new Map();
  for (const { text, conf = 80 } of lines || []) {
    for (const m of text.matchAll(/(?:^|[^\p{L}\p{N}])([A-Z][A-Z.]{0,9}[ .-]{0,2}\d{1,7}(?:[ .-]\d{1,4})?[A-Z]{0,3})(?![\p{L}\p{N}])/gu)) {
      const got = m[1].replace(/\s+/g, " ").trim();
      const letters = got.replace(/[^A-Z]/g, "");
      const digits = got.replace(/\D/g, "");
      if (NOT_CATNO.test(got)) continue;
      if (letters.length === 1 && digits.length < 3) continue; // "A1", "B2"
      if (/^(?:19|20)\d\d$/.test(digits) && letters.length < 2) continue; // "P 1978"
      // Two to six letters and two to five digits is what most labels use.
      const score = conf / 100 + (letters.length >= 2 && letters.length <= 6 ? 0.5 : 0) + (digits.length >= 2 && digits.length <= 6 ? 0.4 : 0);
      found.set(got, Math.max(found.get(got) || 0, score));
    }
  }
  return [...found].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c]) => c);
}

/** How much of a result's artist and title is in the words read off the record: 0 to 1. Says whether a look-up found the right one. */
export function seenOn(result, lines) {
  const read = new Set((lines || []).flatMap((l) => normalize(l.text).split(" ")).filter((w) => w.length > 2));
  const share = (text) => {
    const want = normalize(text).split(" ").filter((w) => w.length > 2);
    return want.length ? want.filter((w) => read.has(w) || [...read].some((x) => w.length > 4 && Math.abs(x.length - w.length) < 2 && similarityNorm(x, w) > 0.75)).length / want.length : 0;
  };
  return Math.max(share(result.artist), share(result.title)) * 0.7 + (share(result.artist) && share(result.title) ? 0.3 : 0);
}

/** Words to look a record up by when no catalogue number was read: the biggest lines on it. lines: [{text, conf, size}]. */
export function wordsIn(lines) {
  const said = (lines || []).filter((l) => l.conf >= 70 && (l.text.match(/\p{L}/gu) || []).length >= 3);
  const biggest = [...said].sort((a, b) => b.size - a.size).slice(0, 3);
  return said.filter((l) => biggest.includes(l)).map((l) => normalize(l.text)).join(" ").split(" ").slice(0, 8).join(" ");
}

// ------------------------------------------------------------------ is it one of yours?

/**
 * The songs on a release that are in an index (buildIndex() in match.js: your playlists, or what your DJs
 * played), whatever version: [{pos, title, name: as it is in your playlist, playlists: [ids]}].
 */
export function songsOn(card, index) {
  if (!card || !index) return [];
  const whole = artistParts(card.artist);
  const out = [];
  for (const t of card.tracks || []) {
    const key = looseKey(t.title);
    if (!key) continue;
    const by = new Set((t.artists.length ? t.artists.flatMap(artistParts) : whole).map(normalize).filter(Boolean));
    let name = "";
    const playlists = new Set();
    for (const a of by) {
      for (const w of a.split(" ")) {
        for (const rec of index.recordsByWord.get(w) || []) {
          if (!rec.artistKeys.has(a)) continue;
          const hit = rec.tracks.find((x) => looseKey(x) === key);
          if (!hit) continue;
          name ||= hit;
          for (const p of rec.playlists) playlists.add(p);
        }
      }
    }
    if (name) out.push({ pos: t.pos, title: t.title, name, playlists: [...playlists] });
  }
  return out;
}

/** A price as typed: "£12.50", "12,5", "12" -> 12.5; 0 when there isn't one. */
export function priceOf(text) {
  const m = /\d+(?:[.,]\d{1,2})?/.exec((text || "").replace(/(\d)[ ,.](?=\d{3}\b)/g, "$1"));
  return m ? Number(m[0].replace(",", ".")) : 0;
}

/**
 * What to do with the record: {word, tone, why}. tone: "go", "listen", "stop" or "no".
 * own, want: "this" (this very pressing), "other" (another of the same record) or "". songs: how many of its
 * songs are on your playlists. record: you play something off it. artist: its artist's name, when you play
 * them. djs: who played it. price: priceVerdict()'s level, or "". profit: it would make your target if resold.
 * unread: which of "playlists", "wants", "owned" and "djs" couldn't be checked (or not yet), so it says so
 * rather than claim the record isn't on them.
 */
export function verdictOf({ own = "", want = "", songs = 0, record = false, artist = "", djs = [], price = "", profit = false, unread = [] }) {
  const read = (k) => !unread.includes(k);
  const still = (keys) => {
    const names = keys.filter((k) => !read(k)).map((k) => ({ playlists: "your playlists", wants: "your wantlist", owned: "your collection", djs: "your DJs' shows" })[k]);
    return names.length ? ` Not checked yet: ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ` : ""}${names.at(-1)}.` : "";
  };
  const dear = price === "high";
  const fair = price === "good" || price === "fair";
  const yours = want ? "It's on your wantlist" : songs > 1 ? `${songs} of your songs are on it` : songs || record ? "It's on your playlists" : "";
  const who = djs.length > 1 ? `${djs[0]} and ${djs.length > 2 ? `${djs.length - 1} more of your DJs` : djs[1]}` : djs[0];
  if (own === "this") return { word: "You've got it", tone: "stop", why: profit ? "But it's cheap enough to buy and sell on." : "This one's already in your collection." };
  if (own === "other" && want !== "this") return { word: "You've got it", tone: "stop", why: "Another pressing of it is in your collection." };
  if (yours) {
    if (dear) return { word: "Too dear", tone: "no", why: `${yours}, but it's cheaper on Discogs.` };
    return { word: fair ? "Buy it" : want ? "You want this" : "One of yours", tone: "go", why: (fair ? `${yours}, at a ${price} price.` : `${yours}.`) + still(["owned"]) };
  }
  const sure = read("playlists") && read("wants");
  if (profit) return { word: "Buy to sell", tone: "go", why: (sure ? "Not one of yours, but well" : "Well") + " under its price on Discogs." };
  if (who) {
    if (dear) return { word: "Too dear", tone: "no", why: `${who} played it, but it's cheaper on Discogs.` };
    return { word: "Have a listen", tone: "listen", why: `${who} played it.` };
  }
  if (artist) return { word: "Have a listen", tone: "listen", why: `You play ${artist}, but not this one.` };
  const lists = [read("playlists") && "playlists", read("wants") && "wantlist"].filter(Boolean).join(" or ");
  const why = lists && read("djs") ? `It isn't on your ${lists}, and your DJs haven't played it.`
    : lists ? `It isn't on your ${lists}.` : read("djs") ? "Your DJs haven't played it." : "";
  return { word: sure ? "Not one of yours" : "Not sure yet", tone: "no", why: (why + still(["playlists", "wants", "djs"])).trim() };
}
