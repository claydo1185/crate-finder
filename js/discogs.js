// Discogs API: shop stock, user lookups, and a rate limiter that keeps under 60 requests a minute.
// Shops' own Common Ground webshops are read here too (see commonground.js), so every screen that
// reads a Discogs seller's stock can read a webshop's the same way: a webshop's id is "cg:<host>".
import { idb, prefs } from "./store.js";
import * as cg from "./commonground.js";
import { cardOf, resultOf } from "./scan.js";
import { releaseVideos as videosOf } from "./youtube.js";

const API = "https://api.discogs.com";
export const PER_PAGE = 100;
export const MAX_PAGES = 100; // Discogs only lets apps page through another seller's newest 10,000 listings
const FRESH_MS = 6 * 3600e3; // reuse a shop's stock for 6 hours, then add what's new
const FULL_REFRESH_MS = 7 * 864e5; // reload everything weekly so sold records drop off
const LISTING_VERSION = 2; // saved stock's fields. 2: wantlist counts, and the price in your Discogs currency

export class DiscogsError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const abortError = () => new DOMException("Stopped", "AbortError");

/** How urgent a request is: 2 ahead of the queue, 1 in turn, 0 in the background. */
function rank(priority) {
  const p = typeof priority === "function" ? priority() : priority;
  return p === "low" ? 0 : p ? 2 : 1;
}

/**
 * Starts at most `max` requests per rolling `windowMs`, `concurrency` at a time, and paces them:
 * a burst of up to `burst`, then one every `intervalMs`. (Discogs cuts off bursts of ~25 quick requests,
 * and its "too many requests" answer can't be read by a browser, so it looks like a network error.)
 */
class Limiter {
  constructor({ max, windowMs, concurrency, burst, intervalMs }) {
    Object.assign(this, { max, windowMs, concurrency, burst, intervalMs });
    this.tokens = burst;
    this.refilledAt = Date.now();
    this.starts = [];
    this.active = 0;
    this.queue = [];
    this.timer = null;
    this.blockedUntil = 0;
  }

  /**
   * priority: true (ahead of the queue), false, or "low" (only when nothing else is waiting, for
   * work in the background), or a function saying which, asked again whenever a request can start.
   */
  run(fn, { signal, priority = false } = {}) {
    return new Promise((resolve, reject) => {
      const job = { fn, resolve, reject, signal, priority };
      if (rank(priority) === 2) this.queue.unshift(job);
      else this.queue.push(job);
      signal?.addEventListener("abort", () => {
        const i = this.queue.indexOf(job);
        if (i >= 0) {
          this.queue.splice(i, 1);
          reject(abortError());
        }
      }, { once: true });
      this.pump();
    });
  }

  /** After a 429: start nothing for a while, then go slowly. */
  backoff(ms) {
    this.blockedUntil = Math.max(this.blockedUntil, Date.now() + ms);
    this.tokens = 0; // and no burst afterwards: refilling starts when the pause ends
    this.refilledAt = this.blockedUntil;
  }

  refill(now) {
    if (now <= this.refilledAt) return;
    this.tokens = Math.min(this.burst, this.tokens + (now - this.refilledAt) / this.intervalMs);
    this.refilledAt = now;
  }

  pump() {
    if (this.timer) return;
    while (this.queue.length && this.active < this.concurrency) {
      const now = Date.now();
      this.starts = this.starts.filter((t) => now - t < this.windowMs);
      this.refill(now);
      let wait = this.blockedUntil - now;
      if (this.starts.length >= this.max) wait = Math.max(wait, this.windowMs - (now - this.starts[0]) + 50);
      if (this.tokens < 1) wait = Math.max(wait, (1 - this.tokens) * this.intervalMs + 5);
      if (wait > 0) {
        this.timer = setTimeout(() => {
          this.timer = null;
          this.pump();
        }, wait);
        return;
      }
      // The first of the most urgent requests waiting.
      let at = 0;
      let best = -1;
      this.queue.forEach((j, i) => {
        const r = rank(j.priority);
        if (r > best) [at, best] = [i, r];
      });
      const [job] = this.queue.splice(at, 1);
      if (job.signal?.aborted) {
        job.reject(abortError());
        continue;
      }
      this.starts.push(now);
      this.tokens -= 1;
      this.active += 1;
      Promise.resolve()
        .then(job.fn)
        .then(job.resolve, job.reject)
        .finally(() => {
          this.active -= 1;
          this.pump();
        });
    }
  }

}

// Discogs allows 60 requests per rolling minute per user, and rejected requests count too.
export const limiter = new Limiter({ max: 56, windowMs: 60_000, concurrency: 2, burst: 10, intervalMs: 1050 });

export function getToken() {
  return prefs.get("discogsToken", "");
}

export function setToken(token) {
  if (token) prefs.set("discogsToken", token.trim());
  else prefs.del("discogsToken");
}

// iPhones pause an app that isn't on screen, and requests that were on their way then fail when you
// come back. That isn't Discogs saying "slow down", so those are retried straight away, without a pause.
let hiddenAt = 0;
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hiddenAt = Date.now();
  });
}
const interrupted = (since) => document.hidden || hiddenAt >= since;

/** method: "PUT" or "DELETE" to change your own lists (your wantlist); Discogs says nothing back to a DELETE (null). */
export async function request(path, params = {}, { signal, priority = false, method = "GET" } = {}) {
  const token = getToken();
  if (!token) throw new DiscogsError("Add your Discogs token in Settings first.", 401);
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, v);
  // The token goes in the address, not an Authorization header. A header makes the browser send an
  // extra "preflight" request first, and Discogs counts those against its anonymous limit (25 a minute),
  // which stalls big shops. Discogs documents ?token= for personal tokens; it only ever goes to Discogs.
  url.searchParams.set("token", token);
  for (let attempt = 0; ; attempt += 1) {
    let res;
    let startedAt = Date.now();
    try {
      // Retries jump the queue so a shop's pages finish in order.
      res = await limiter.run(() => {
        startedAt = Date.now();
        return fetch(url, { method, signal, cache: "no-store", referrerPolicy: "no-referrer" });
      }, { signal, priority: attempt > 0 || priority });
    } catch (err) {
      if (err.name === "AbortError") throw err;
      if (attempt >= 5 || !navigator.onLine) throw new DiscogsError("Couldn't reach Discogs. Check your connection.", 0);
      if (!interrupted(startedAt)) limiter.backoff(15_000 * (attempt + 1)); // most likely Discogs saying "slow down"
      continue;
    }
    if (res.status === 429 && attempt < 5) {
      limiter.backoff(15_000 * (attempt + 1));
      continue;
    }
    if (res.status >= 500 && attempt < 2) {
      await sleep(2000);
      continue;
    }
    if (!res.ok) {
      let message = "";
      try {
        message = (await res.json()).message || "";
      } catch {
        /* not JSON */
      }
      if (res.status === 401) message = "Discogs didn't accept your token. Check it in Settings.";
      throw new DiscogsError(message || `Discogs error ${res.status}`, res.status);
    }
    if (res.status === 204) return null;
    return res.json();
  }
}

export function identity() {
  return request("/oauth/identity", {}, { priority: true });
}

/** A Discogs user's public profile, cached for a week (misses too, so guesses stay cheap). Webshops too. */
export async function user(name, { fresh = false, signal } = {}) {
  if (cg.isWebshop(name)) return webshop(name, { fresh, signal });
  const key = `user:${name.toLowerCase()}`;
  const cached = await idb.get(key);
  if (cached && !fresh && Date.now() - cached.at < 7 * 864e5) {
    if (cached.missing) throw new DiscogsError(`No Discogs user called ${name}`, 404);
    return cached.data;
  }
  try {
    const data = await request(`/users/${encodeURIComponent(name)}`, {}, { signal, priority: true });
    const keep = {
      username: data.username, name: data.name || "", location: data.location || "", home_page: data.home_page || "",
      num_for_sale: data.num_for_sale || 0, seller_rating: data.seller_rating, seller_num_ratings: data.seller_num_ratings || 0,
      avatar_url: data.avatar_url || "", uri: data.uri || `https://www.discogs.com/user/${data.username}`,
    };
    await idb.set(key, { at: Date.now(), data: keep });
    return keep;
  } catch (err) {
    if (err.status === 404) await idb.set(key, { at: Date.now(), missing: true });
    throw err;
  }
}

function compact(l, seller) {
  const r = l.release || {};
  const community = r.stats?.community || {};
  const conv = l.original_price?.converted;
  return {
    id: l.id, seller,
    artist: r.artist || "", title: r.title || "", format: r.format || "", year: r.year || null,
    label: r.label || "", catno: r.catalog_number || "", thumb: r.thumbnail || "", releaseId: r.id,
    price: l.price ? { value: l.price.value, currency: l.price.currency } : null,
    // The price in your Discogs currency, which Discogs' price guide is in.
    mine: conv?.value != null && conv.curr_abbr !== l.price?.currency ? { value: conv.value, currency: conv.curr_abbr } : null,
    want: community.in_wantlist ?? null, have: community.in_collection ?? null, // people who want it / have it
    condition: l.condition || "", sleeve: l.sleeve_condition || "", posted: l.posted || "",
    comments: (l.comments || "").slice(0, 160),
    uri: l.uri || `https://www.discogs.com/sell/item/${l.id}`,
  };
}

/**
 * Marks listings the app hasn't seen in a shop before with when it first saw them (`seen`), so My shops
 * can say what's new from your playlists since you last looked at the shop. Listings it already knew
 * keep their mark. old: the stock saved before this read; the first read of a shop marks nothing (it's
 * all new to the app, not new in the shop). Discogs says when a listing went up, so a listing it says
 * is older than the last read was just missed then (Discogs repeats and skips listings that went up in
 * the same second), not new. After a read that missed pages, only those Discogs says are new count.
 * Returns a function that marks a batch of listings.
 */
export function seenMarker(old, now) {
  if (!old?.listings?.length) return (ls) => ls;
  const before = new Map(old.listings.map((l) => [l.id, l.seen || 0]));
  const since = old.at - DAY_MS; // a day's leeway for Discogs' listing times
  return (ls) => ls.map((l) => {
    if (before.has(l.id)) {
      const seen = before.get(l.id);
      return seen && !l.seen ? { ...l, seen } : l;
    }
    const posted = Date.parse(l.posted || ""); // NaN for webshops: they don't say
    const fresh = old.fullAt ? !(posted < since) : posted >= since;
    return fresh ? { ...l, seen: now } : l;
  });
}

function inventoryPage(seller, page, opts, [sort, order] = ["listed", "desc"]) {
  return request(`/users/${encodeURIComponent(seller)}/inventory`,
    { per_page: PER_PAGE, page, sort, sort_order: order }, opts);
}

/**
 * Shops often list thousands of records in the same second, and Discogs orders ties differently on
 * each page, so paging by date repeats some listings and skips others. Item names hardly ever tie,
 * so shops that fit in the 10,000 limit are read in that order. Bigger shops are read newest first.
 */
async function wholeStockSort(seller, signal) {
  try {
    const u = await user(seller, { signal });
    if (u.num_for_sale && u.num_for_sale <= MAX_PAGES * PER_PAGE) return ["item", "asc"];
  } catch (err) {
    if (err.name === "AbortError") throw err;
  }
  return ["listed", "desc"];
}

const loading = new Map(); // seller -> the load in progress

/**
 * A seller's stock, newest first, streamed in batches.
 * onBatch(listings) gets each new batch (cached stock first); onProgress({loaded, total, done, cachedAt}).
 * needWants: stock saved before listings had wantlist counts isn't good enough (Bargain Hunter).
 * background(): true while nobody's looking at this load (a hunt on another screen): its requests then
 * wait for everyone else's.
 * Two screens asking for the same shop at once share one download: the second gets what's been read so
 * far straight away, then the rest as it comes (opening a big shop again while it's still being read
 * carries on from there). It waits for everyone else's requests only while every screen sharing it
 * is in the background. forceFull waits for the download in progress, then reads it all again.
 */
export async function loadInventory(seller, opts = {}) {
  const key = seller.toLowerCase();
  const other = loading.get(key);
  if (other && !opts.forceFull && (!opts.needWants || other.needWants)) return joinLoad(other, seller, opts);
  while (loading.has(key)) {
    await loading.get(key).job.catch(() => {});
    if (opts.signal?.aborted) throw abortError();
  }
  const entry = { job: null, subs: new Set(), batches: [], progress: null, needWants: !!opts.needWants };
  const sub = subscriber(opts);
  entry.subs.add(sub);
  entry.job = loadInventoryNow(seller, {
    ...opts,
    onBatch: (batch) => {
      entry.batches.push(batch);
      for (const s of entry.subs) s.onBatch(batch);
    },
    onProgress: (p) => {
      entry.progress = p;
      for (const s of entry.subs) s.onProgress(p);
    },
    low: () => [...entry.subs].every((s) => s.background()),
  });
  loading.set(key, entry);
  try {
    return await entry.job;
  } finally {
    entry.subs.delete(sub);
    if (loading.get(key) === entry) loading.delete(key);
  }
}

const subscriber = ({ onBatch = () => {}, onProgress = () => {}, background = () => false }) => ({ onBatch, onProgress, background });

const whenAborted = (signal) => new Promise((_, fail) => {
  if (signal.aborted) fail(abortError());
  else signal.addEventListener("abort", () => fail(abortError()), { once: true });
});

/** Share a download in progress (see loadInventory). */
async function joinLoad(entry, seller, opts) {
  const sub = subscriber(opts);
  for (const batch of entry.batches) sub.onBatch(batch);
  if (entry.progress) sub.onProgress(entry.progress);
  entry.subs.add(sub);
  try {
    return await (opts.signal ? Promise.race([entry.job, whenAborted(opts.signal)]) : entry.job);
  } catch (err) {
    // Stopped by the screen that started it, not this one: start again, from what's saved.
    if (err.name === "AbortError" && !opts.signal?.aborted) return loadInventory(seller, opts);
    throw err;
  } finally {
    entry.subs.delete(sub);
  }
}

async function loadInventoryNow(seller, opts = {}) {
  if (cg.isWebshop(seller)) return loadWebshopNow(seller, opts);
  const {
    onBatch = () => {}, onProgress = () => {}, signal, forceFull = false, needWants = false, low = () => false,
  } = opts;
  const pri = (p) => () => (low() ? "low" : p);
  const key = `inv:${seller.toLowerCase()}`;
  const old = await idb.get(key);
  const mark = seenMarker(old, Date.now()); // even when it's all read again, what's new is new
  let cached = forceFull ? null : old;
  // Stock saved by an older version: fine for a few hours, then read again in full to get the new fields.
  if (cached && (cached.v || 1) < LISTING_VERSION && (needWants || Date.now() - cached.at >= FRESH_MS)) cached = null;
  let unsaved = false; // the phone wouldn't keep it (storage full): read again next time
  const save = async (value) => {
    try {
      await idb.set(key, value);
      noteSaved(seller, value.at);
      unsaved = false;
      stockSaved(seller);
    } catch (err) {
      unsaved = true;
      console.warn("Couldn't cache stock", err); // storage full: still works, just not cached
    }
  };

  if (cached && Date.now() - (cached.fullAt || 0) < FULL_REFRESH_MS) {
    onBatch(cached.listings);
    onProgress({ loaded: cached.listings.length, total: cached.total, done: false, cachedAt: cached.at });
    if (Date.now() - cached.at < FRESH_MS) {
      onProgress({ loaded: cached.listings.length, total: cached.total, done: true, cachedAt: cached.at });
      return cached;
    }
    // Only fetch what's been listed since last time.
    const known = new Set(cached.listings.map((l) => l.id));
    const fresh = [];
    let total = cached.total;
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const body = await inventoryPage(seller, page, { signal, priority: pri(true) });
      total = body.pagination.items;
      const batch = body.listings.map((l) => compact(l, seller));
      const added = mark(batch.filter((l) => !known.has(l.id)));
      fresh.push(...added);
      onBatch(added);
      onProgress({ loaded: cached.listings.length + fresh.length, total, done: false, cachedAt: cached.at });
      if (added.length < batch.length || page >= body.pagination.pages) break;
    }
    const out = { ...cached, at: Date.now(), total, listings: [...fresh, ...cached.listings].slice(0, MAX_PAGES * PER_PAGE) };
    await save(out);
    onProgress({ loaded: out.listings.length, total, done: true, cachedAt: out.at, unsaved });
    return out;
  }

  // Whole stock (up to 10,000): page 1 first, then the rest in parallel within the rate limit.
  const sort = await wholeStockSort(seller, signal);
  const first = await inventoryPage(seller, 1, { signal, priority: pri(true) }, sort);
  const total = first.pagination.items;
  const pages = Math.min(first.pagination.pages, MAX_PAGES);
  const byPage = [mark(first.listings.map((l) => compact(l, seller)))];
  let loaded = byPage[0].length;
  onBatch(byPage[0]);
  onProgress({ loaded, total, done: pages <= 1, cachedAt: null });
  const rest = [];
  for (let page = 2; page <= pages; page += 1) {
    rest.push(inventoryPage(seller, page, { signal, priority: pri(false) }, sort).then((body) => {
      const batch = mark(body.listings.map((l) => compact(l, seller)));
      byPage[page - 1] = batch;
      loaded += batch.length;
      onBatch(batch);
      onProgress({ loaded, total, done: false, cachedAt: null });
    }));
  }
  const results = await Promise.allSettled(rest);
  if (signal?.aborted) throw abortError();
  const failed = results.filter((r) => r.status === "rejected");
  const seen = new Set();
  const listings = byPage.flat().filter((l) => l && !seen.has(l.id) && seen.add(l.id));
  const out = { v: LISTING_VERSION, at: Date.now(), fullAt: failed.length ? 0 : Date.now(), total, listings };
  await save(out);
  onProgress({ loaded: listings.length, total, done: true, cachedAt: out.at, partial: failed.length > 0, unsaved });
  if (failed.length && failed.length === rest.length && rest.length) throw failed[0].reason;
  return out;
}

// ---------------------------------------------------------------------------
// Webshops (Common Ground). They aren't Discogs: their pages come at their own, gentler pace, so
// reading a webshop doesn't wait for Discogs or use up its allowance.

const webLimiter = new Limiter({ max: 120, windowMs: 60_000, concurrency: 2, burst: 4, intervalMs: 400 });

/**
 * A webshop page: {html, url} (url: where it ended up, after redirects). Tries again when the
 * connection drops or the server is busy, up to `tries` times (once, for guesses).
 */
async function webPage(url, { signal, priority = false, tries = 4 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    let res;
    try {
      res = await webLimiter.run(() => fetch(url, { signal, referrerPolicy: "no-referrer" }),
        { signal, priority: attempt > 1 || priority });
    } catch (err) {
      if (err.name === "AbortError") throw err;
      // Also what a website that isn't a Common Ground webshop looks like: it won't answer other sites.
      if (attempt >= tries || !navigator.onLine) throw new DiscogsError("Couldn't reach the shop's webshop. Check your connection.", 0);
      await sleep(2000 * attempt);
      continue;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < tries) {
      await sleep(3000 * attempt);
      continue;
    }
    if (!res.ok) throw new DiscogsError(`The shop's webshop answered ${res.status}.`, res.status === 404 ? 404 : res.status);
    return { html: await res.text(), url: res.url || url };
  }
}

/**
 * A webshop, like a Discogs user: {username: its id, name, num_for_sale, uri, webshop: true, ...},
 * cached for a week. Its address may redirect (a shop's own domain to its common-ground.io one):
 * username is then the id where it ended up. quick: a guess, so don't wait to try again.
 */
async function webshop(id, { fresh = false, signal, quick = false } = {}) {
  const key = `user:${id}`;
  const cached = await idb.get(key).catch(() => null);
  if (cached && !fresh && Date.now() - cached.at < 7 * 864e5) {
    if (cached.missing) throw new DiscogsError(`No webshop at ${cg.webshopBase(id)}`, 404);
    return cached.data;
  }
  let page;
  let final = id;
  try {
    const got = await webPage(cg.catalogueUrl(id, 1), { signal, priority: true, tries: quick ? 1 : 4 });
    final = cg.webshopId(got.url) || id;
    page = cg.parseCatalogue(got.html, final);
  } catch (err) {
    if (err.name === "AbortError") throw err;
    // Not there, or not a Common Ground page. A guess that can't be reached most likely isn't one
    // either (other websites don't answer other sites); a linked webshop is just unreachable now.
    const missing = err.status === 404 || !(err instanceof DiscogsError) || (quick && navigator.onLine);
    if (!missing) throw err;
    await idb.set(key, { at: Date.now(), missing: true }).catch(() => {});
    throw new DiscogsError(`No webshop at ${cg.webshopBase(id)}`, 404);
  }
  const pages = page.pages || 1;
  const data = {
    username: final, name: page.name, location: "", home_page: cg.webshopBase(final),
    num_for_sale: pages * page.listings.length, approx: pages > 1, // each page as full as the first (shops choose how full)
    seller_rating: null, seller_num_ratings: 0, avatar_url: "", uri: cg.webshopBase(final), webshop: true,
  };
  await idb.set(key, { at: Date.now(), data }).catch(() => {});
  if (final !== id) await idb.set(`user:${final}`, { at: Date.now(), data }).catch(() => {});
  return data;
}

/** Is this a webshop's id (rather than a Discogs username)? */
export const isWebshop = cg.isWebshop;

/** Can the app read the webshop at this address? (Only common-ground.io, and the shops' own domains it lists.) */
export const canReadWebshop = (url) => cg.readable(cg.webshopId(url));

/** Look for a webshop at an address. Resolves to it, or null. quick: don't try again if it fails. */
export async function findWebshop(url, { signal, quick = true } = {}) {
  const id = cg.webshopId(url);
  if (!id || !cg.readable(id)) return null;
  try {
    return await webshop(id, { signal, quick, fresh: !quick });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    return null;
  }
}

/** How much of a seller's stock the app can see: Discogs shows apps a seller's newest 10,000 listings. */
export function visibleTotal(seller, total) {
  return cg.isWebshop(seller) ? total || 0 : Math.min(total || 0, MAX_PAGES * PER_PAGE);
}

/** The Discogs releases of a webshop's records that its catalogue didn't say: {item id: release id, or 0 for none}. */
async function knownReleases(id) {
  return (await idb.get(`cgrel:${id}`).catch(() => null)) || {};
}

async function saveReleases(id, found) {
  const all = { ...(await knownReleases(id)), ...found };
  await idb.set(`cgrel:${id}`, all).catch(() => {});
}

/**
 * A webshop's stock, like loadInventory for a Discogs seller. Its catalogue is read newest first,
 * 80 or so records a page. needWants (a bargain hunt): also look up the Discogs release of records that
 * could be bargains (new ones) when the catalogue doesn't say it, on each record's own page. That's
 * saved, so it happens once per record; onBatch gets those records again, with their release.
 */
async function loadWebshopNow(id, {
  onBatch = () => {}, onProgress = () => {}, signal, forceFull = false, needWants = false, low = () => false,
} = {}) {
  const pri = (p) => () => (low() ? "low" : p);
  const key = `inv:${id.toLowerCase()}`;
  const known = await knownReleases(id);
  const old = await idb.get(key);
  const mark = seenMarker(old, Date.now());
  const withRelease = (ls) => ls.map((l) => (l.releaseId || !known[l.id] ? l : { ...l, releaseId: known[l.id] }));
  const read = async (n, p) => {
    const { html } = await webPage(cg.catalogueUrl(id, n), { signal, priority: pri(p) });
    const page = cg.parseCatalogue(html, id);
    return { ...page, listings: mark(withRelease(page.listings)) };
  };
  let unsaved = false;
  const save = async (value) => {
    try {
      await idb.set(key, value);
      noteSaved(id, value.at);
      unsaved = false;
      stockSaved(id);
    } catch (err) {
      unsaved = true;
      console.warn("Couldn't cache stock", err);
    }
  };
  let out;
  let partial = false;
  const cached = forceFull ? null : old;
  if (cached && Date.now() - (cached.fullAt || 0) < FULL_REFRESH_MS) {
    out = { ...cached, listings: withRelease(cached.listings) };
    onBatch(out.listings);
    onProgress({ loaded: out.listings.length, total: out.total, done: false, cachedAt: out.at });
    if (Date.now() - out.at >= FRESH_MS) {
      // What's been added since last time: newest first, until a page has records already known.
      const have = new Set(out.listings.map((l) => l.id));
      const added = [];
      for (let n = 1; ; n += 1) {
        const page = await read(n, true);
        const fresh = page.listings.filter((l) => !have.has(l.id));
        added.push(...fresh);
        onBatch(fresh);
        onProgress({ loaded: out.listings.length + added.length, total: out.total + added.length, done: false, cachedAt: out.at });
        if (fresh.length < page.listings.length || !page.listings.length || n >= (page.pages || 1)) break;
      }
      const listings = [...added, ...out.listings];
      out = { ...out, at: Date.now(), total: listings.length, listings };
      await save(out);
    }
  } else {
    // The whole stock: page 1 says how many pages there are, then the rest, a few at a time.
    const first = await read(1, true);
    const pages = Math.max(1, first.pages || 1);
    const estimate = pages * first.listings.length; // each page as full as the first
    const byPage = [first.listings];
    let loaded = first.listings.length;
    onBatch(first.listings);
    onProgress({ loaded, total: estimate, done: pages <= 1, cachedAt: null });
    const rest = [];
    for (let n = 2; n <= pages; n += 1) {
      rest.push(read(n, false).then((page) => {
        byPage[n - 1] = page.listings;
        loaded += page.listings.length;
        onBatch(page.listings);
        onProgress({ loaded, total: Math.max(estimate, loaded), done: false, cachedAt: null });
      }));
    }
    const results = await Promise.allSettled(rest);
    if (signal?.aborted) throw abortError();
    const failed = results.filter((r) => r.status === "rejected");
    if (failed.length && failed.length === rest.length && rest.length) throw failed[0].reason;
    partial = failed.length > 0;
    const seen = new Set();
    const listings = byPage.flat().filter((l) => l && !seen.has(l.id) && seen.add(l.id));
    out = { v: LISTING_VERSION, at: Date.now(), fullAt: partial ? 0 : Date.now(), total: listings.length, listings };
    await save(out);
    // Now the exact number for sale is known (the catalogue only says how many pages).
    const info = await idb.get(`user:${id}`).catch(() => null);
    if (info?.data && !partial) await idb.set(`user:${id}`, { ...info, data: { ...info.data, num_for_sale: listings.length, approx: false } }).catch(() => {});
  }
  if (needWants) out = await lookUpReleases(id, out, known, { signal, onBatch, priority: pri(false), save });
  onProgress({ loaded: out.listings.length, total: out.total, done: true, cachedAt: out.at, partial, unsaved });
  return out;
}

/**
 * Records that could be bargains, priced, with no Discogs release known yet: new ones (graded Mint),
 * or with secondHand, the second-hand ones too (webshops don't grade those).
 */
const worthLookingUp = (l, known, secondHand = false) => !l.releaseId && !(l.id in known) && l.price?.value > 0
  && (secondHand || /\((M|NM or M-|VG\+)\)/.test(l.condition));

async function lookUpReleases(id, inv, known, { signal, onBatch, onProgress = () => {}, priority, save, secondHand = false }) {
  const todo = inv.listings.filter((l) => worthLookingUp(l, known, secondHand));
  for (let i = 0; i < todo.length; i += 20) {
    onProgress(i, todo.length);
    const found = {};
    await Promise.all(todo.slice(i, i + 20).map(async (l) => {
      try {
        const { html } = await webPage(l.uri, { signal, priority });
        found[l.id] = cg.parseRelease(html, l.id) || 0;
      } catch (err) {
        if (err.name === "AbortError") throw err; // otherwise: try again next time
      }
    }));
    Object.assign(known, found);
    await saveReleases(id, found);
    onBatch(todo.slice(i, i + 20).filter((l) => known[l.id]).map((l) => ({ ...l, releaseId: known[l.id] })));
  }
  onProgress(todo.length, todo.length);
  if (!todo.length) return inv;
  const out = { ...inv, listings: inv.listings.map((l) => (l.releaseId || !known[l.id] ? l : { ...l, releaseId: known[l.id] })) };
  await save(out);
  return out;
}

/**
 * Look up the Discogs releases of a webshop's second-hand records, from the saved stock. Each is on
 * the record's own page (about 30 KB): hundreds for a big shop, so a hunt does this last, once every
 * shop's stock is in, and only once per record. onBatch: records that gained a release.
 * onProgress(done, total).
 */
export async function lookUpSecondHand(id, { signal, onBatch = () => {}, onProgress = () => {}, low = () => false } = {}) {
  const key = `inv:${id.toLowerCase()}`;
  const inv = await idb.get(key).catch(() => null);
  if (!inv?.listings) return;
  const known = await knownReleases(id);
  // The stock may have been read again meanwhile: add the releases to what's saved now.
  const save = async () => {
    const now = (await idb.get(key).catch(() => null)) || inv;
    const listings = now.listings.map((l) => (l.releaseId || !known[l.id] ? l : { ...l, releaseId: known[l.id] }));
    await idb.set(key, { ...now, listings }).catch((err) => console.warn("Couldn't cache stock", err));
  };
  await lookUpReleases(id, inv, known, { signal, onBatch, onProgress, save, secondHand: true, priority: () => (low() ? "low" : false) });
}

/**
 * A listing's Discogs release. Webshop catalogues only say it for some records; for the rest it's
 * on the record's own page (looked up once, then saved). Null when there's none.
 */
export async function releaseOf(l, { signal } = {}) {
  if (l.releaseId || !cg.isWebshop(l.seller)) return l.releaseId || null;
  const known = await knownReleases(l.seller);
  if (l.id in known) return known[l.id] || null;
  const { html } = await webPage(l.uri, { signal, priority: true });
  const release = cg.parseRelease(html, l.id) || 0;
  await saveReleases(l.seller, { [l.id]: release });
  return release || null;
}

/** A release's genres hardly ever change: keep them for months. */
const GENRES_KEEP_MS = 180 * 864e5;

/** A release's YouTube links can die or be added: look again after a month. */
const VIDEOS_KEEP_MS = 30 * 864e5;

/**
 * Read a release's page on Discogs, and save what's on it that the app uses: how many people want it
 * and have it ({at, want, have}, under counts:), its genres and styles ({at, genres, styles}, under
 * genre:) and its YouTube videos ({at, videos: [{id, title, duration}]}, under videos:). One request
 * for all three.
 */
async function readRelease(releaseId, { signal, priority = false } = {}) {
  let body;
  try {
    body = await request(`/releases/${encodeURIComponent(releaseId)}`, {}, { signal, priority });
  } catch (err) {
    if (err.status !== 404) throw err;
    body = {}; // a release Discogs removed: nothing to know
  }
  return keepRelease(releaseId, body);
}

async function keepRelease(releaseId, body) {
  const c = body.community || {};
  const counts = { at: Date.now(), want: c.want ?? 0, have: c.have ?? 0 };
  const genres = { at: Date.now(), genres: body.genres || [], styles: body.styles || [] };
  const videos = { at: Date.now(), videos: videosOf(body.videos) };
  await idb.set(`counts:${releaseId}`, counts).catch(() => {});
  await idb.set(`genre:${releaseId}`, genres).catch(() => {});
  await idb.set(`videos:${releaseId}`, videos).catch(() => {});
  return { counts, genres, videos };
}

/**
 * A release's YouTube videos as its Discogs page lists them, usually one per track and named after
 * it: [{id, title, duration}], saved for a month (previews, when Deezer has none).
 */
export async function releaseVideos(releaseId, opts = {}) {
  const hit = fresh(await idb.get(`videos:${releaseId}`).catch(() => null), VIDEOS_KEEP_MS);
  return (hit || (await readRelease(releaseId, opts)).videos).videos;
}

/**
 * Releases with a song on them, likeliest first: their ids, at most 10. One request, or two when Discogs
 * has none by that artist with a track of that name. Versions ("(Remix)") are left out of what's asked.
 */
export async function releasesWith({ song, artist }, opts = {}) {
  const track = song.replace(/\s*[([][^)\]]*[)\]]/g, "").trim() || song;
  const look = async (params) => (await request("/database/search", { type: "release", per_page: 10, ...params }, opts)).results || [];
  let found = await look({ artist, track });
  if (!found.length) found = await look({ q: `${artist} ${track}` });
  return found.map((r) => r.id).filter(Boolean);
}

/**
 * How many people want a release on Discogs, and how many have it: {at, want, have}, saved for a
 * week. Discogs' stock says this for its own listings; webshop records need asking (bargains only).
 */
export async function releaseCounts(releaseId, opts = {}) {
  const hit = fresh(await idb.get(`counts:${releaseId}`).catch(() => null), 7 * DAY_MS);
  return hit || (await readRelease(releaseId, opts)).counts;
}

/**
 * A release's genres and styles: {at, genres: ["Jazz", ...], styles: ["Hard Bop", ...]}, saved for
 * months. Shops' stock doesn't say them, so this asks Discogs, one release at a time (bargains only).
 */
export async function releaseGenres(releaseId, opts = {}) {
  const hit = fresh(await idb.get(`genre:${releaseId}`).catch(() => null), GENRES_KEEP_MS);
  return hit || (await readRelease(releaseId, opts)).genres;
}

/** Saved genres for many releases at once (no requests): {genres, styles} or null for each, in order. */
export async function cachedGenres(releaseIds) {
  const saved = await idb.getMany(releaseIds.map((id) => `genre:${id}`)).catch(() => []);
  return releaseIds.map((_, i) => fresh(saved[i], GENRES_KEEP_MS) || null);
}

// ---------------------------------------------------------------------------
// A record in your hand (see scan.js): found by its barcode, its catalogue number or its name.

/**
 * Releases on Discogs: by: {barcode} (digits), {catno} or {q} (any words), with what your own lists say
 * about each (see resultOf). One request.
 */
export async function findReleases(by, opts = {}) {
  const body = await request("/database/search", { type: "release", per_page: 50, ...by }, { priority: true, ...opts });
  return (body.results || []).map(resultOf);
}

/**
 * Everything the app says about one release: {id, master, artist, title, year, country, label, catno, format,
 * thumb, tracks: [{pos, title, artists}], stats: the cheapest copy as priceStats() has it, want, have}.
 * One request, kept for a day.
 */
export async function releaseCard(releaseId, currency, { signal } = {}) {
  const key = `card:${releaseId}:${currency}`;
  const hit = fresh(await idb.get(key).catch(() => null), DAY_MS);
  if (hit) return hit;
  const body = await request(`/releases/${encodeURIComponent(releaseId)}`, { curr_abbr: currency }, { signal, priority: true });
  const card = cardOf(body, currency);
  await keepRelease(releaseId, body);
  await idb.set(`stats:${releaseId}:${currency}`, card.stats).catch(() => {});
  await idb.set(key, card).catch(() => {});
  return card;
}

// ---------------------------------------------------------------------------
// Your wantlist and collection on Discogs.

const WANTS_FRESH_MS = 3600e3; // read it again after an hour: a few requests (100 records each)

/** "3×Vinyl", "CD" */
function formatName(formats) {
  const f = (formats || [])[0];
  if (!f?.name) return "";
  const qty = Number(f.qty) || 1;
  return `${qty > 1 ? `${qty}×` : ""}${f.name}`;
}

function compactWant(w) {
  const b = w.basic_information || {};
  const artists = b.artists || [];
  const joined = artists.map((a, i) => `${a.anv || a.name}${i < artists.length - 1 ? (a.join === "," ? ", " : ` ${a.join || "&"} `) : ""}`).join("");
  return {
    id: b.id || w.id, master: b.master_id || null,
    artist: joined.replace(/\s+/g, " ").trim(), names: artists.flatMap((a) => [a.name, a.anv]).filter(Boolean),
    title: b.title || "", year: b.year || null, format: formatName(b.formats),
    added: Date.parse(w.date_added || "") || 0,
  };
}

/**
 * Your Discogs wantlist: {at, wants: [{id (the release), master, artist, names, title, year, format,
 * added}]}. Saved, and read again when it's over an hour old (or fresh: now). If Discogs can't be
 * reached, the last one saved will do.
 */
export function wantlist(username, opts) {
  return readList(username, "wants", "wants", "wants", opts);
}

/** The records you own, if you keep them on Discogs: {at, wants: [...]}, each as in your wantlist. Saved like it. */
export function collection(username, opts) {
  return readList(username, "owned", "collection/folders/0/releases", "releases", opts);
}

async function readList(username, name, path, field, { signal, fresh: now = false } = {}) {
  const key = `${name}:${username.toLowerCase()}`;
  const cached = await idb.get(key).catch(() => null);
  if (cached && !now && Date.now() - cached.at < WANTS_FRESH_MS) return cached;
  try {
    const wants = [];
    for (let page = 1; ; page += 1) {
      const body = await request(`/users/${encodeURIComponent(username)}/${path}`, { per_page: PER_PAGE, page }, { signal, priority: true });
      wants.push(...(body[field] || []).map(compactWant));
      if (page >= (body.pagination?.pages || 1)) break;
    }
    const out = { at: Date.now(), wants };
    await idb.set(key, out).catch(() => {});
    return out;
  } catch (err) {
    if (cached && err.name !== "AbortError" && err.status !== 401) return cached;
    throw err;
  }
}

/** The currency your Discogs account shows prices in, e.g. "GBP", or "". */
export async function homeCurrency(username, opts) {
  return (await request(`/users/${encodeURIComponent(username)}`, {}, { priority: true, ...opts })).curr_abbr || "";
}

/** Your wantlist as it was last read (or changed here), however old, without asking Discogs; null if it never was. */
export async function savedWantlist(username) {
  return username ? idb.get(`wants:${username.toLowerCase()}`).catch(() => null) : null;
}

/** Change the saved wantlist the way Discogs' has just changed, so it needn't be read again (its "at" stays). */
async function changeSaved(username, change) {
  const key = `wants:${username.toLowerCase()}`;
  const saved = await idb.get(key).catch(() => null);
  if (saved) await idb.set(key, { ...saved, wants: change(saved.wants || []) }).catch(() => {});
}

/** Put a release on your wantlist. Returns it as wantlist() has it. One request. */
export async function addWant(username, releaseId) {
  const body = await request(`/users/${encodeURIComponent(username)}/wants/${encodeURIComponent(releaseId)}`, {}, { method: "PUT", priority: true });
  const want = compactWant({ ...body, date_added: body?.date_added || new Date().toISOString() });
  await changeSaved(username, (wants) => [...wants.filter((w) => Number(w.id) !== Number(releaseId)), want]);
  return want;
}

/** Take a release off your wantlist. One request. */
export async function removeWant(username, releaseId) {
  await request(`/users/${encodeURIComponent(username)}/wants/${encodeURIComponent(releaseId)}`, {}, { method: "DELETE", priority: true });
  await changeSaved(username, (wants) => wants.filter((w) => Number(w.id) !== Number(releaseId)));
}

/**
 * Releases with a song on them, as search results (resultOf: with whether each is on your wantlist), in
 * Discogs' order, at most 20. One request, or two when Discogs has none by that artist with a track of
 * that name. Versions ("(Remix)") are left out of what's asked.
 */
export async function pressingsWith({ song, artist }, opts = {}) {
  const track = song.replace(/\s*[([][^)\]]*[)\]]/g, "").trim() || song;
  const look = async (params) => (await request("/database/search", { type: "release", per_page: 20, ...params }, { priority: true, ...opts })).results || [];
  let found = await look({ artist, track });
  if (!found.length) found = await look({ q: `${artist} ${track}` });
  return found.map(resultOf);
}

/** Read the wantlist and collection again next time they're asked for. */
export async function forgetWantlist(username) {
  if (!username) return;
  await idb.del(`wants:${username.toLowerCase()}`).catch(() => {});
  await idb.del(`owned:${username.toLowerCase()}`).catch(() => {});
}

/** Saved counts for many releases at once (no requests): {want, have} or null for each, in order. */
export async function cachedCounts(releaseIds) {
  const saved = await idb.getMany(releaseIds.map((id) => `counts:${id}`)).catch(() => []);
  return releaseIds.map((_, i) => fresh(saved[i], 7 * DAY_MS) || null);
}

/** Prices change slowly, but a bargain is only shown on prices checked in the last day. */
export const DAY_MS = 864e5;
const fresh = (x, maxAge) => (x && Date.now() - x.at < maxAge ? x : undefined);

/**
 * The cheapest copy of a release for sale on Discogs right now, in the given currency (any
 * condition, before postage): {at, lowest: {value, currency} | null, forSale}. A saved one is used
 * if it's under maxAge old.
 */
export async function priceStats(releaseId, currency, { signal, priority = false, maxAge = DAY_MS } = {}) {
  const key = `stats:${releaseId}:${currency}`;
  const hit = fresh(await idb.get(key).catch(() => null), maxAge);
  if (hit) return hit;
  const body = await request(`/marketplace/stats/${encodeURIComponent(releaseId)}`, { curr_abbr: currency }, { signal, priority });
  const low = body.lowest_price;
  const out = { at: Date.now(), lowest: low?.value != null ? { value: low.value, currency: low.currency } : null, forSale: body.num_for_sale ?? 0 };
  await idb.set(key, out).catch(() => {});
  return out;
}

// Discogs' price guide ("price suggestions"): what a copy of a release in each condition goes for,
// from past sales, always in your Discogs currency. Discogs only gives it to accounts whose seller
// settings are filled in; without them it answers 404 "You must fill out your seller settings first."
//
// It doesn't decide bargains: tested on 30 records in a Stockholm shop, the cheapest copy for sale was
// a median 29% of the guide's value for its condition (2% to 59%), so the guide called 25 of them
// bargains when only 3 were the cheapest copy anywhere. Its values are one number per release, scaled
// by a fixed ladder for condition. Bargains' "Biggest discount" uses it to order bargains found.
const GUIDE_KEEP_MS = 7 * DAY_MS;

// When your account last had no price guide. (Not "guideOffAt": phones may have that from before you
// filled in your seller settings, from an earlier version that used the guide.)
const GUIDES_OFF = "guidesOffAt";

/** True when your account had no price guide in the last hour, so don't ask for it. */
export function guidesOff() {
  return Date.now() - prefs.get(GUIDES_OFF, 0) < 3600e3;
}

/** Ask for price guides again now (e.g. you've just filled in your seller settings). */
export function retryGuides() {
  prefs.del(GUIDES_OFF);
}

/**
 * {at, byGrade: {"Mint (M)": {value, currency}, ...}} (empty when Discogs has no guide for it), or
 * null without seller settings. Saved for a week.
 */
export async function priceGuide(releaseId, { signal, priority = false } = {}) {
  const key = `guide:${releaseId}`;
  const hit = fresh(await idb.get(key).catch(() => null), GUIDE_KEEP_MS);
  if (hit) return hit;
  if (guidesOff()) return null;
  let body;
  try {
    body = await request(`/marketplace/price_suggestions/${encodeURIComponent(releaseId)}`, {}, { signal, priority });
  } catch (err) {
    if (err.status === 404 && /seller settings/i.test(err.message)) {
      prefs.set(GUIDES_OFF, Date.now());
      return null;
    }
    if (err.status === 404) return { at: Date.now(), byGrade: {} }; // e.g. a release Discogs removed
    throw err;
  }
  const byGrade = {};
  for (const [condition, v] of Object.entries(body || {})) {
    if (v?.value > 0 && v.currency) byGrade[condition] = { value: v.value, currency: v.currency };
  }
  const out = { at: Date.now(), byGrade };
  await idb.set(key, out).catch(() => {});
  return out;
}

/** The saved price guides of these releases (no requests): a guide or null for each. */
export async function cachedGuides(releaseIds) {
  const saved = await idb.getMany(releaseIds.map((id) => `guide:${id}`)).catch(() => []);
  return releaseIds.map((_, i) => fresh(saved[i], GUIDE_KEEP_MS) || null);
}

/**
 * How many `to` one `from` is worth, as Discogs converts prices: from a release's cheapest copy, asked
 * for in both currencies (it's the same copy either way). Saved for a day. Null when the release has
 * no copy for sale.
 */
export async function exchangeRate(from, to, releaseId, { signal, priority = false } = {}) {
  if (from === to) return 1;
  const key = `rate:${from}:${to}`;
  const hit = fresh(await idb.get(key).catch(() => null), DAY_MS);
  if (hit) return hit.rate;
  // Both asked now, so they're the same copy (a saved price could be another copy, since sold).
  const a = await priceStats(releaseId, from, { signal, priority, maxAge: 0 });
  const b = await priceStats(releaseId, to, { signal, priority, maxAge: 0 });
  if (!(a.lowest?.value > 0) || !(b.lowest?.value > 0)) return null;
  const rate = b.lowest.value / a.lowest.value;
  await idb.set(key, { at: Date.now(), rate }).catch(() => {});
  return rate;
}

// A release's market, for bargains: the cheapest copy for sale on Discogs.

/**
 * What's known about releases' markets without asking Discogs. records: [[releaseId, currency], ...].
 * For each, in the same order: {stats} with the cheapest copy, or null when it hasn't been checked
 * in maxAge. Reads them all at once, so it's quick for thousands of records.
 */
export async function cachedMarkets(records, maxAge = DAY_MS) {
  const saved = await idb.getMany(records.map(([id, currency]) => `stats:${id}:${currency}`)).catch(() => []);
  return records.map((_, i) => {
    const stats = fresh(saved[i], maxAge);
    return stats ? { stats } : null;
  });
}

/** A release's market: {stats}, the cheapest copy. opts.maxAge: how old a saved price may be (a day unless you say). */
export async function market(releaseId, currency, opts = {}) {
  return { stats: await priceStats(releaseId, currency, opts) };
}

/**
 * When each seller's stock was last saved, kept small and apart from the stock itself, so a screen
 * can tell whether a shop's stock changed without reading all of it.
 */
export function savedAt(seller) {
  return prefs.get("invAt", {})?.[seller.toLowerCase()] || 0;
}

export function noteSaved(seller, at) {
  const all = prefs.get("invAt", {}) || {};
  if (at) all[seller.toLowerCase()] = at;
  else delete all[seller.toLowerCase()];
  prefs.set("invAt", all);
}

const stockListeners = new Set();

/** fn(seller): called each time a shop's stock has just been saved on this phone, by any screen. */
export function onStockSaved(fn) {
  stockListeners.add(fn);
}

function stockSaved(seller) {
  for (const fn of stockListeners) {
    try {
      fn(seller);
    } catch (err) {
      console.warn(err);
    }
  }
}

export function forgetSavedTimes() {
  prefs.del("invAt");
}

export async function forgetInventory(seller) {
  noteSaved(seller, 0);
  await idb.del(`inv:${seller.toLowerCase()}`);
}

/** Roughly how long the rest of a full load will take. */
export function estimateSeconds(pagesLeft) {
  if (pagesLeft <= 0) return 0;
  limiter.refill(Date.now());
  const quick = Math.min(pagesLeft, Math.floor(limiter.tokens));
  const blocked = Math.max(0, limiter.blockedUntil - Date.now()) / 1000;
  return Math.ceil(blocked + quick * 0.3 + (pagesLeft - quick) * (limiter.intervalMs / 1000));
}
