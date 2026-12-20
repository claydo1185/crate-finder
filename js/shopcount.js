// Counting a shop's records for My shops: how many of them are on your playlists, your Discogs
// wantlist and your DJs' tracklists. Pure (no browser APIs), so it can be tested with Node.
import { matchInventory, summarize, matchWant, inFormat } from "./match.js";

/** A short fingerprint of a string (FNV-1a), to keep saved signatures small. */
export function fingerprint(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/**
 * Your wantlist as a short key that changes when what's on it does, not each time it's read again
 * (every hour): My shops counts every shop again when it changes.
 */
export function wantsKey(wants) {
  return fingerprint((wants || []).map((w) => `${w.id}|${w.artist}|${(w.names || []).join("/")}|${w.title}`).sort().join("\n"));
}

/**
 * Songs as buildIndex (match.js) takes them, as a short key: the same songs, the same key. For your
 * DJs' tracks, which are read again every few hours, mostly to find the same shows.
 */
export function tracksKey(tracks) {
  return fingerprint((tracks || []).map((t) => [t.playlist, t.addedAt || 0, t.id || "", t.name, (t.artists || []).join("/"),
    t.album, (t.albumArtists || []).join("/"), t.albumType].join("|")).join("\n"));
}

/** Copies of the same release in one row: [[cheapest, ...others], ...], keeping the given order. */
export function groupCopies(listings, keyOf = (l) => l) {
  const groups = new Map();
  for (const item of listings) {
    const l = keyOf(item);
    const k = l.releaseId ? `r${l.releaseId}` : `${l.artist}|${l.title}|${l.format}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(item);
  }
  return [...groups.values()];
}

/**
 * For a long job on the page: breathe() waits for pause() once budgetMs of work has gone by since the
 * last pause, and otherwise returns straight away. Call it often; the screen keeps answering taps.
 */
export function breather(budgetMs, pause, now = () => performance.now()) {
  let since = now();
  return async () => {
    if (now() - since < budgetMs) return;
    await pause();
    since = now();
  };
}

const SLICE = 200; // listings matched between looks at the clock

/**
 * A shop's records that are yours, counted like the shop's "All": your playlists, wantlist and DJs,
 * a record on more than one counted once, in the format you picked. stock: its listings. index: your
 * playlists (buildIndex), djIndex (buildIndex) and wantIndex (buildWantIndex): any can be null. breathe:
 * awaited between slices of the work (see breather), so a big shop doesn't hold up the screen.
 * Returns {records, artists: copies by artists you play, djs: records your DJs played, seen: when the
 * app first saw each record's newest copy, for those it saw after its first read of the shop}.
 */
export async function countStock(stock, { index, djIndex = null, wantIndex = null, format = "all", breathe = null }) {
  const fits = (l) => inFormat(l.format, format);
  const inSlices = async (fn) => {
    for (let i = 0; i < stock.length; i += SLICE) {
      fn(stock.slice(i, i + SLICE));
      if (breathe) await breathe();
    }
  };
  const found = { records: [], artists: new Map(), seen: new Set() };
  if (index) await inSlices((part) => matchInventory(part, index, found));
  const { records, artists } = summarize(found);
  const mine = records.filter((m) => fits(m.listing));
  const djFound = { records: [], artists: new Map(), seen: new Set() };
  if (djIndex) await inSlices((part) => matchInventory(part, djIndex, djFound));
  const djRecords = djFound.records.filter((m) => fits(m.listing));
  const wantRecords = [];
  if (wantIndex) {
    await inSlices((part) => {
      for (const l of part) {
        const m = fits(l) && matchWant(l, wantIndex);
        if (m) wantRecords.push({ listing: l, ...m });
      }
    });
  }
  const groups = groupCopies([...mine, ...wantRecords, ...djRecords], (m) => m.listing);
  return {
    records: groups.length,
    artists: artists.reduce((n, g) => n + g.listings.filter(fits).length, 0),
    djs: groupCopies(djRecords, (m) => m.listing).length,
    seen: groups.map((g) => Math.max(...g.map((m) => m.listing.seen || 0))).filter(Boolean),
  };
}
