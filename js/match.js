// Matching a shop's Discogs stock against your Spotify playlists.
// Pure functions only (no browser APIs), so they can be tested with Node.

const EDITION_WORDS =
  "remaster(?:ed)?|deluxe|edition|anniversary|expanded|version|bonus|mono|stereo|" +
  "explicit|clean|reissue|special|collector'?s|super|legacy|remix(?:es)?";
const PAREN_EDITION = new RegExp(`\\s*[\\(\\[][^\\)\\]]*\\b(?:${EDITION_WORDS})\\b[^\\)\\]]*[\\)\\]]`, "gi");
const DASH_EDITION = new RegExp(`\\s+-\\s+[^-]*\\b(?:${EDITION_WORDS})\\b.*$`, "i");

// Names that say nothing about taste, so they never count as "an artist you play".
const NON_ARTISTS = new Set(["various", "various artists", "unknown artist", "unknown", "traditional",
  "anonymous", "no artist", "none"]);

export function normalize(text) {
  return (text || "")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^the\s+/, "")
    .replace(/\s+/g, " ");
}

/** "Abbey Road (Remastered 2019)" -> "Abbey Road"; "Rumours - Super Deluxe" -> "Rumours". */
export function cleanTitle(title) {
  const cleaned = (title || "").replace(PAREN_EDITION, "").replace(DASH_EDITION, "").trim();
  return cleaned || (title || "").trim();
}

/** Title for comparing: cleaned, normalized, without a trailing "EP"/"LP". */
export function titleKey(title) {
  return normalize(cleanTitle(title)).replace(/\s+(?:e p|ep|lp)$/, "").trim();
}

/** Title with every bracketed part and " - ..." suffix removed: "A Dream (Ron Trent Refix)" -> "a dream". */
export function looseKey(title) {
  const t = (title || "").replace(/\s*[\(\[][^\)\]]*[\)\]]/g, "").replace(/\s+-\s+.*$/, "");
  return normalize(t).replace(/\s+(?:e p|ep|lp)$/, "").trim();
}

/** Discogs adds "(2)" to tell same-named artists apart and "*" for name variations. */
export function cleanDiscogsArtist(name) {
  return (name || "").replace(/\s*\(\d+\)/g, "").replace(/\*/g, "").trim();
}

/** "A Feat. B", "A & B", "A, B" -> the whole string plus each part. */
export function artistParts(name) {
  const whole = cleanDiscogsArtist(name);
  const parts = whole.split(/\s*(?:,|&|\/|\bfeat\.?|\bft\.?|\bfeaturing\b|\bvs\.?|\bpresents\b|\bwith\b|\band\b)\s*/i);
  const out = [whole, ...parts].map((p) => p.trim()).filter(Boolean);
  return [...new Set(out)];
}

/** Each pair of neighbouring characters in s, as a number, and how many times it's there. */
function bigrams(s) {
  const m = new Map();
  for (let i = 0; i < s.length - 1; i++) {
    const b = s.charCodeAt(i) * 65536 + s.charCodeAt(i + 1);
    m.set(b, (m.get(b) || 0) + 1);
  }
  return m;
}

// Matching a shop compares the same names again and again (every record in the shop with the records
// on your playlists that share a word), so each name's bigrams are worked out once: working them out
// was most of the time a shop took to match. Cleared when full, so it stays a few MB on a phone;
// 10,000 names keep most of the speed-up.
const BIGRAMS = new Map();
const BIGRAMS_MAX = 10_000;
function bigramsOf(s) {
  let m = BIGRAMS.get(s);
  if (!m) {
    if (BIGRAMS.size >= BIGRAMS_MAX) BIGRAMS.clear();
    m = bigrams(s);
    BIGRAMS.set(s, m);
  }
  return m;
}

/** 0..1 similarity of two already-normalized strings (bigram overlap, plus containment). */
export function similarityNorm(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  let score = 0;
  if (a.length >= 2 && b.length >= 2) {
    let A = bigramsOf(a), B = bigramsOf(b);
    if (A.size > B.size) [A, B] = [B, A]; // look up the shorter one's in the longer one's
    let inter = 0;
    for (const [k, v] of A) {
      const w = B.get(k);
      if (w) inter += Math.min(v, w);
    }
    score = (2 * inter) / (a.length - 1 + (b.length - 1));
  }
  if (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a))) score = Math.max(score, 0.8);
  return score;
}

export function similarity(a, b) {
  return similarityNorm(normalize(a), normalize(b));
}

function words(normText) {
  return normText.split(" ").filter((w) => w.length >= 3 && !["and", "feat", "the"].includes(w));
}

/** The record a track counts towards in buildIndex: its artists and title, as compared. */
export function recordKey(t) {
  const albumArtists = (t.albumArtists && t.albumArtists.length ? t.albumArtists : t.artists) || [];
  return `${albumArtists.map(normalize).join("|")}|${titleKey(t.album)}`;
}

/**
 * Build a lookup from playlist tracks.
 * tracks: [{name, artists: [..], album, albumArtists: [..], albumType, playlist}]
 */
export function buildIndex(tracks) {
  const artists = new Map(); // normalized name -> {name, songs, playlists:Set}
  const recordsByKey = new Map();
  for (const t of tracks) {
    for (const name of t.artists || []) {
      const key = normalize(name);
      if (!key || NON_ARTISTS.has(key)) continue;
      const a = artists.get(key) || { name, songs: 0, playlists: new Set(), addedAt: 0, lastTrack: null };
      a.songs += 1;
      a.playlists.add(t.playlist);
      a.addedAt = Math.max(a.addedAt, t.addedAt || 0);
      if (t.id && (!a.lastTrack || (t.addedAt || 0) > a.lastTrack.addedAt)) {
        a.lastTrack = { id: t.id, name: t.name, artists: t.artists || [], addedAt: t.addedAt || 0 };
      }
      artists.set(key, a);
    }
    const albumArtists = (t.albumArtists && t.albumArtists.length ? t.albumArtists : t.artists) || [];
    const rkey = recordKey(t);
    let rec = recordsByKey.get(rkey);
    if (!rec) {
      rec = {
        key: rkey, title: t.album || "", artists: albumArtists, type: t.albumType || "album",
        titleKeys: new Map([[titleKey(t.album), cleanTitle(t.album)]]), looseKeys: new Map(), artistKeys: new Set(albumArtists.map(normalize)),
        tracks: [], trackList: [], playlists: new Set(), addedAt: 0,
      };
      recordsByKey.set(rkey, rec);
    }
    rec.tracks.push(t.name);
    if (t.id) rec.trackList.push({ id: t.id, name: t.name, artists: t.artists || [], addedAt: t.addedAt || 0 }); // to play it
    // Singles and EPs are often named after a track. Keys map to the name to show ("You play ...").
    const tk = titleKey(t.name);
    if (!rec.titleKeys.has(tk)) rec.titleKeys.set(tk, cleanTitle(t.name));
    for (const x of [t.album, t.name]) {
      const lk = looseKey(x);
      if (lk.length >= 3 && !rec.looseKeys.has(lk)) rec.looseKeys.set(lk, cleanTitle(x));
    }
    for (const n of t.artists || []) rec.artistKeys.add(normalize(n));
    rec.playlists.add(t.playlist);
    rec.addedAt = Math.max(rec.addedAt, t.addedAt || 0); // the last time you added one of its songs
  }
  const recordsByWord = new Map();
  for (const rec of recordsByKey.values()) {
    for (const ak of rec.artistKeys) {
      if (NON_ARTISTS.has(ak)) continue; // "Unknown Artist - Untitled" would match every white label
      for (const w of words(ak)) {
        if (!recordsByWord.has(w)) recordsByWord.set(w, new Set());
        recordsByWord.get(w).add(rec);
      }
    }
  }
  return { artists, records: [...recordsByKey.values()], recordsByWord };
}

/**
 * Decide what a shop listing is to you.
 * listing: {artist, title, ...}
 * returns {kind: "record", record, score, sure} | {kind: "artist", artistKey} | null
 */
export function matchListing(listing, index) {
  const parts = artistParts(listing.artist).map(normalize).filter(Boolean);
  const isVarious = parts.some((p) => p === "various" || p === "various artists");
  const lTitle = titleKey(listing.title);
  const lLoose = looseKey(listing.title);

  // 1. Is it one of the records on your playlists?
  const candidates = new Set();
  if (isVarious) {
    for (const rec of index.records) if (rec.artistKeys.has("various artists") || rec.artistKeys.has("various")) candidates.add(rec);
  } else {
    for (const p of parts) for (const w of words(p)) for (const rec of index.recordsByWord.get(w) || []) candidates.add(rec);
  }
  let best = null;
  for (const rec of candidates) {
    let artistSim = isVarious ? 1 : 0;
    if (!isVarious) {
      for (const p of parts) for (const ak of rec.artistKeys) artistSim = Math.max(artistSim, similarityNorm(p, ak));
    }
    if (artistSim < 0.8) continue;
    let titleSim = 0;
    let matched = "";
    for (const [tk, name] of rec.titleKeys) {
      const sim = similarityNorm(lTitle, tk);
      if (sim > titleSim) [titleSim, matched] = [sim, name];
    }
    let sure = titleSim >= 0.92;
    if (titleSim < (isVarious ? 0.9 : 0.82)) {
      // Another version of the same song or record (original vs remix/refix): worth showing, but not sure.
      let looseSim = 0;
      if (lLoose.length >= 3) {
        for (const [lk, name] of rec.looseKeys) {
          const sim = similarityNorm(lLoose, lk);
          if (sim > looseSim) [looseSim, matched] = [sim, name];
        }
      }
      if (looseSim < 0.92) continue;
      titleSim = 0.8;
      sure = false;
    }
    const score = titleSim + 0.2 * artistSim;
    if (!best || score > best.score) best = { kind: "record", record: rec, score, sure, matched };
  }
  if (best) return best;

  // 2. Is it by an artist you play?
  if (!isVarious) {
    const whole = parts[0];
    for (const p of parts) {
      // Short names like "Joe" only count when they are the whole credit, not a "feat." guest.
      if (p.length < 4 && p !== whole) continue;
      if (!NON_ARTISTS.has(p) && index.artists.has(p)) return { kind: "artist", artistKey: p };
    }
  }
  return null;
}

/** Match many listings; returns {records: [...], artists: Map(key -> {artist, listings})}. */
export function matchInventory(listings, index, into = null) {
  const out = into || { records: [], artists: new Map(), seen: new Set() };
  for (const l of listings) {
    const id = `${l.seller || ""}:${l.id}`;
    if (out.seen.has(id)) continue;
    out.seen.add(id);
    const m = matchListing(l, index);
    if (!m) continue;
    if (m.kind === "record") {
      out.records.push({ listing: l, record: m.record, score: m.score, sure: m.sure, matched: m.matched });
    } else {
      const a = index.artists.get(m.artistKey);
      if (!out.artists.has(m.artistKey)) out.artists.set(m.artistKey, { key: m.artistKey, artist: a, listings: [] });
      out.artists.get(m.artistKey).listings.push(l);
    }
  }
  return out;
}

/** Sorted results for display. */
export function summarize(result) {
  const records = [...result.records].sort((a, b) => (b.sure - a.sure) || (b.score - a.score)
    || (a.listing.price?.value ?? 0) - (b.listing.price?.value ?? 0));
  const artists = [...result.artists.values()].sort((a, b) => (b.artist.songs - a.artist.songs)
    || (b.listings.length - a.listings.length) || a.artist.name.localeCompare(b.artist.name));
  for (const g of artists) g.listings.sort((a, b) => (a.price?.value ?? 0) - (b.price?.value ?? 0));
  return { records, artists };
}

// ---------------------------------------------------------------------------
// Your Discogs wantlist

/**
 * Your Discogs wantlist, for looking up a shop's records. wants: [{id, artist, names, title, ...}]: id is
 * the release (pressing) you want, artist as Discogs shows it, names: each artist's name and the name
 * the release credits them by. A shop's copy of that release is a sure match; another pressing of the
 * same record (same artist and title) is worth showing too.
 */
export function buildWantIndex(wants) {
  const byRelease = new Map();
  const byTitle = new Map(); // title key -> [{w, artists: normalized names}]
  for (const w of wants || []) {
    if (w.id) byRelease.set(Number(w.id), w);
    const tk = titleKey(w.title);
    if (!tk) continue;
    const artists = new Set([w.artist, ...(w.names || [])].flatMap(artistParts).map(normalize).filter(Boolean));
    if (!byTitle.has(tk)) byTitle.set(tk, []);
    byTitle.get(tk).push({ w, artists });
  }
  return { byRelease, byTitle, size: (wants || []).length };
}

/**
 * Is this shop listing on your wantlist? {want, exact}: exact when it's the very pressing you want,
 * else another pressing of it (same artist and title). Null when it isn't.
 */
export function matchWant(listing, idx) {
  const exact = listing.releaseId ? idx.byRelease.get(Number(listing.releaseId)) : null;
  if (exact) return { want: exact, exact: true };
  const list = idx.byTitle.get(titleKey(listing.title));
  if (!list) return null;
  const parts = artistParts(listing.artist).map(normalize).filter((p, i) => p && (i === 0 || p.length >= 3));
  // "Unknown Artist - Untitled" says nothing; compilations ("Various") go by their title.
  const whole = parts[0] || "";
  if (!whole || (NON_ARTISTS.has(whole) && whole !== "various" && whole !== "various artists")) return null;
  for (const { w, artists } of list) {
    if (parts.some((p) => artists.has(p))) return { want: w, exact: false };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Sorting results

/** The ways to sort, with their natural direction (newest, cheapest and A–Z first). */
export const SORTS = {
  recent: { label: "Recently added", desc: true },
  price: { label: "Cost", desc: false },
  year: { label: "Year released", desc: true },
  artist: { label: "Artist", desc: false },
  title: { label: "Title", desc: false },
};

/** What a listing sorts on. "recent" isn't about the listing, so it falls back to price. */
export function listingSortValue(l, by) {
  if (by === "year") return l.year > 0 ? l.year : null;
  if (by === "artist") return normalize(cleanDiscogsArtist(l.artist)) || null;
  if (by === "title") return normalize(l.title) || null;
  return l.price?.value ?? null;
}

/**
 * Sort a copy of `items` by valueOf(item). Unknown values (no year, no price) always go last;
 * ties keep their original order. Strings compare like a person would ("Side 2" before "Side 10").
 */
export function sortBy(items, valueOf, { desc = false } = {}) {
  const missing = (v) => v == null || v === "" || (typeof v === "number" && Number.isNaN(v));
  return items
    .map((item, i) => ({ item, v: valueOf(item), i }))
    .sort((a, b) => {
      const am = missing(a.v), bm = missing(b.v);
      if (am || bm) return am === bm ? a.i - b.i : am ? 1 : -1;
      let c = typeof a.v === "string" ? a.v.localeCompare(b.v, undefined, { numeric: true, sensitivity: "base" }) : a.v - b.v;
      if (desc) c = -c;
      return c || a.i - b.i;
    })
    .map((x) => x.item);
}

// ---------------------------------------------------------------------------
// Formats

/** Format filter choices, in menu order. Vinyl sizes are a narrower choice inside Vinyl. */
export const FORMATS = [
  ["all", "All formats"],
  ["vinyl", "Vinyl"],
  ["lp", "Vinyl · LP"],
  ["12", 'Vinyl · 12"'],
  ["10", 'Vinyl · 10"'],
  ["7", 'Vinyl · 7"'],
  ["cd", "CD"],
  ["cassette", "Cassette"],
  ["other", "Other formats"],
];

const VINYL = new Set(["lp", "vinyl", "flexi", "lathe", "acetate"]);
const CD = new Set(["cd", "cdr", "sacd"]);
const CASSETTE = new Set(["cass", "cassette"]);
const OTHER_MEDIA = new Set(["shellac", "dvd", "dvdr", "blu-ray", "blu-ray-r", "vhs", "laserdisc", "minidisc", "md",
  "8-trk", "dat", "dcc", "reel", "file", "cdv", "hybrid", "dualdisc", "betamax", "microcass", "usb", "floppy", "cyl"]);

/**
 * What kind of record a Discogs listing format is: {kind: vinyl|cd|cassette|other, size: lp|12|10|7|null}.
 * Discogs writes formats like 'LP, Album', '2x12", Promo', '7", Single', 'CD, Album', 'Cass' or
 * 'Box + 3xLP'. The first medium named wins (a CD single's '3"' comes after "CD").
 */
export function formatKind(format) {
  const tokens = String(format || "").toLowerCase().split(/[,+]/).map((t) => t.trim().replace(/^\d+\s*x\s*/, ""));
  const sizeOf = (t) => (t === "lp" ? "lp" : /^(12|10|7)"$/.test(t) ? t.slice(0, -1) : null);
  for (const t of tokens) {
    if (VINYL.has(t) || /^\d+(\.\d+)?"$/.test(t)) {
      const size = tokens.map(sizeOf).find(Boolean) || null;
      return { kind: "vinyl", size: tokens.includes("lp") ? "lp" : size };
    }
    if (CD.has(t)) return { kind: "cd", size: null };
    if (CASSETTE.has(t)) return { kind: "cassette", size: null };
    if (OTHER_MEDIA.has(t)) return { kind: "other", size: null };
  }
  return { kind: "other", size: null };
}

/** Does a format string fit a FORMATS choice? */
export function inFormat(format, choice) {
  if (!choice || choice === "all") return true;
  const { kind, size } = formatKind(format);
  if (["lp", "12", "10", "7"].includes(choice)) return kind === "vinyl" && size === choice;
  return kind === choice;
}

// ---------------------------------------------------------------------------
// Linking map shops to Discogs accounts

export function siteDomain(url) {
  if (!url) return "";
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(url) ? url : `http://${url}`);
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Likely Discogs usernames for a shop, best guesses first. */
export function usernameGuesses(name, website) {
  const ascii = (s) => (s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const compact = ascii(name).replace(/[^A-Za-z0-9]/g, "");
  const domain = siteDomain(website);
  const stem = domain.split(".")[0] || "";
  const noRecords = compact.replace(/records?$/i, "");
  const list = [domain, compact, stem, `${stem}records`, `${compact}Records`, noRecords, `${noRecords}-records`];
  const seen = new Set();
  return list.filter((g) => g && g.length >= 3 && !seen.has(g.toLowerCase()) && seen.add(g.toLowerCase()));
}

/** Pull a Discogs username out of a pasted link or name. */
export function parseDiscogsShop(text) {
  const t = (text || "").trim();
  const m = t.match(/discogs\.com\/(?:[a-z]{2}\/)?(?:seller|user|shop|sell\/list\?seller=)\/?([^/?#\s]+)/i)
    || t.match(/[?&]seller=([^&#\s]+)/i);
  if (m) return decodeURIComponent(m[1]);
  if (/^[A-Za-z0-9._-]{2,}$/.test(t)) return t;
  return null;
}

/**
 * The best search result to play as a preview: the song (when song is given), or a track from the
 * record (title): one from the album of that name, or one named like it, as singles are. artist: a
 * name or a list of names. results: songs {trackId, trackName, artistName, collectionName,
 * previewUrl, trackViewUrl} (preview.js puts Deezer's in this shape). Ties go to the search's order.
 * Returns {id, url, name, artist, link} or null when nothing fits.
 */
export function pickPreview(results, { song = "", title = "", artist = "" }) {
  const wanted = [].concat(artist).flatMap(artistParts).map(normalize).filter(Boolean);
  // Whole names (or one of the names in "A & B"), so a tribute band isn't the artist.
  const artistFits = (name) => artistParts(name).map(normalize).some((n) => wanted.some((a) => similarityNorm(a, n) >= 0.85));
  const fit = (a, b) => Math.max(similarityNorm(titleKey(a), titleKey(b)), similarityNorm(looseKey(a), looseKey(b)));
  let best = null;
  let bestScore = 0;
  for (const r of results || []) {
    if (!r?.previewUrl || !artistFits(r.artistName)) continue;
    const score = song ? fit(song, r.trackName) : Math.max(fit(title, r.collectionName), fit(title, r.trackName) - 0.05);
    if (score > bestScore + 1e-9) [best, bestScore] = [r, score];
  }
  if (!best || bestScore < 0.8) return null;
  return { id: best.trackId ?? null, url: best.previewUrl, name: best.trackName, artist: best.artistName, link: best.trackViewUrl || "" };
}

/**
 * The song to play on Spotify, from its search results (tracks), by the same rules as pickPreview; of
 * several versions, the one named most like the song wanted. Returns {id, name, album: its uri, image: a
 * small cover} or null.
 */
export function pickSpotifySong(tracks, want) {
  const rows = (tracks || []).filter((t) => t?.id && t.name && !t.is_local).map((t) => ({
    t, trackId: t.id, trackName: t.name, artistName: (t.artists || []).map((a) => a.name).join(", "),
    collectionName: t.album?.name || "", previewUrl: t.id,
  }));
  if (want.song) {
    const near = new Map(rows.map((r) => [r, similarity(want.song, r.trackName)]));
    rows.sort((a, b) => near.get(b) - near.get(a));
  }
  const id = pickPreview(rows, want)?.id;
  const hit = id && rows.find((r) => r.trackId === id).t;
  return hit ? { id: hit.id, name: hit.name, album: hit.album?.uri || "", image: hit.album?.images?.slice(-1)[0]?.url || "" } : null;
}

/**
 * What you typed in My shops' record search, as words: "The Burial – Untrue" -> ["burial", "untrue"].
 * "the" is left out, since Discogs names it in some artists and not others.
 */
export function searchTerms(query) {
  return normalize(query).split(" ").filter((t) => t && t !== "the");
}

/**
 * A listing's text to search: its artist, title, label and catalogue number, and the catalogue number
 * again without spaces, so "hdb001" finds "HDB 001". Worked out once per listing (see searchMatches).
 */
export function searchText(l) {
  const catno = l.catno && l.catno.toLowerCase() !== "none" ? l.catno : "";
  return ` ${normalize(`${l.artist} ${l.title} ${l.label} ${catno}`)} ${normalize(catno).replace(/ /g, "")}`;
}

/**
 * Whether a listing (its searchText) has every word you typed, each at the start of one of its words:
 * "unt" finds "Untrue", but "rue" doesn't. A word with a digit in it can be anywhere in the catalogue
 * number, so "001" finds "HDBLP001".
 */
export function searchMatches(text, terms) {
  if (!terms.length) return false;
  return terms.every((t) => text.includes(` ${t}`) || (/\d/.test(t) && text.slice(text.lastIndexOf(" ")).includes(t)));
}

/**
 * What to search My shops for to find the copies of a DJ's track in your shops (listings: the copies it
 * matched). A tracklist can spell a name differently from the shop ("Eagles Pray" for Discogs' "Eagles
 * Prey"): matching forgives that, but the search wants every word, so the shop's own spelling is used
 * when the DJ's doesn't find every copy. The first wording that finds them all, else the one that finds most.
 */
export function stockQuery(song, listings) {
  const own = listings.map((l) => `${cleanDiscogsArtist(l.artist)} ${cleanTitle(l.title)}`.trim());
  const tries = [...new Set([`${song.artist} ${cleanTitle(song.title)}`.trim(), ...own])];
  let best = tries[0];
  let most = -1;
  for (const q of tries) {
    const terms = searchTerms(q);
    const found = listings.filter((l) => searchMatches(searchText(l), terms)).length;
    if (found === listings.length) return q;
    if (found > most) [best, most] = [q, found];
  }
  return best;
}
