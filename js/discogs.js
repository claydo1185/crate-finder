// Discogs API: shop stock, user lookups, and a rate limiter that keeps under 60 requests a minute.
import { idb, prefs } from "./store.js";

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

export async function request(path, params = {}, { signal, priority = false } = {}) {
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
        return fetch(url, { signal, cache: "no-store", referrerPolicy: "no-referrer" });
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
    return res.json();
  }
}

export function identity() {
  return request("/oauth/identity", {}, { priority: true });
}

/** A Discogs user's public profile, cached for a week (misses too, so guesses stay cheap). */
export async function user(name, { fresh = false, signal } = {}) {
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
 * Two screens asking for the same shop at once share one download: the second waits for the first,
 * which no longer counts as background.
 */
export async function loadInventory(seller, opts = {}) {
  const key = seller.toLowerCase();
  while (loading.has(key)) {
    const other = loading.get(key);
    other.wanted = true;
    await other.job.catch(() => {});
    if (opts.signal?.aborted) throw abortError();
  }
  const entry = { job: null, wanted: false };
  const background = opts.background || (() => false);
  entry.job = loadInventoryNow(seller, { ...opts, low: () => !entry.wanted && background() });
  loading.set(key, entry);
  try {
    return await entry.job;
  } finally {
    if (loading.get(key) === entry) loading.delete(key);
  }
}

async function loadInventoryNow(seller, {
  onBatch = () => {}, onProgress = () => {}, signal, forceFull = false, needWants = false, low = () => false,
} = {}) {
  const pri = (p) => () => (low() ? "low" : p);
  const key = `inv:${seller.toLowerCase()}`;
  let cached = forceFull ? null : await idb.get(key);
  // Stock saved by an older version: fine for a few hours, then read again in full to get the new fields.
  if (cached && (cached.v || 1) < LISTING_VERSION && (needWants || Date.now() - cached.at >= FRESH_MS)) cached = null;
  const save = async (value) => {
    try {
      await idb.set(key, value);
      noteSaved(seller, value.at);
    } catch (err) {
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
      const added = batch.filter((l) => !known.has(l.id));
      fresh.push(...added);
      onBatch(added);
      onProgress({ loaded: cached.listings.length + fresh.length, total, done: false, cachedAt: cached.at });
      if (added.length < batch.length || page >= body.pagination.pages) break;
    }
    const out = { ...cached, at: Date.now(), total, listings: [...fresh, ...cached.listings].slice(0, MAX_PAGES * PER_PAGE) };
    await save(out);
    onProgress({ loaded: out.listings.length, total, done: true, cachedAt: out.at });
    return out;
  }

  // Whole stock (up to 10,000): page 1 first, then the rest in parallel within the rate limit.
  const sort = await wholeStockSort(seller, signal);
  const first = await inventoryPage(seller, 1, { signal, priority: pri(true) }, sort);
  const total = first.pagination.items;
  const pages = Math.min(first.pagination.pages, MAX_PAGES);
  const byPage = [first.listings.map((l) => compact(l, seller))];
  let loaded = byPage[0].length;
  onBatch(byPage[0]);
  onProgress({ loaded, total, done: pages <= 1, cachedAt: null });
  const rest = [];
  for (let page = 2; page <= pages; page += 1) {
    rest.push(inventoryPage(seller, page, { signal, priority: pri(false) }, sort).then((body) => {
      const batch = body.listings.map((l) => compact(l, seller));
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
  onProgress({ loaded: listings.length, total, done: true, cachedAt: out.at, partial: failed.length > 0 });
  if (failed.length && failed.length === rest.length && rest.length) throw failed[0].reason;
  return out;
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
// from past sales, in your Discogs currency. Discogs only gives it to accounts whose seller settings
// are filled in; without them it answers 404 "You must fill out your seller settings first."
const GUIDE_RETRY_MS = 864e5;

/** True when your account had no price guide in the last day, so don't ask for it. */
export function guidesOff() {
  return Date.now() - prefs.get("guideOffAt", 0) < GUIDE_RETRY_MS;
}

/**
 * {at, byGrade: {"Mint (M)": {value, currency}, ...}} (empty when Discogs has no guide), or null
 * without seller settings. A saved one is used if it's under maxAge old.
 */
export async function priceGuide(releaseId, { signal, priority = false, maxAge = DAY_MS } = {}) {
  const key = `guide:${releaseId}`;
  const hit = fresh(await idb.get(key).catch(() => null), maxAge);
  if (hit) return hit;
  if (guidesOff()) return null;
  let body;
  try {
    body = await request(`/marketplace/price_suggestions/${encodeURIComponent(releaseId)}`, {}, { signal, priority });
  } catch (err) {
    if (err.status === 404 && /seller settings/i.test(err.message)) {
      prefs.set("guideOffAt", Date.now());
      return null;
    }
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

/** A market from a saved guide and cheapest copy (either may be missing), or null if that's not enough. */
function savedMarket(guide, stats) {
  if (guide && Object.keys(guide.byGrade).length) return { guide };
  if (!guide && !guidesOff()) return null; // the guide may be there now: ask for it
  return stats ? { guide, stats } : null;
}

/**
 * What's known about releases' markets without asking Discogs. records: [[releaseId, currency], ...].
 * For each, in the same order: {guide} when there's a price guide, else {guide, stats} with the
 * cheapest copy; null when it hasn't been checked in maxAge. Reads them all at once, so it's quick
 * for thousands of records.
 */
export async function cachedMarkets(records, maxAge = DAY_MS) {
  const keys = records.flatMap(([id, currency]) => [`guide:${id}`, `stats:${id}:${currency}`]);
  const saved = await idb.getMany(keys).catch(() => []);
  return records.map((_, i) => savedMarket(fresh(saved[2 * i], maxAge), fresh(saved[2 * i + 1], maxAge)));
}

/**
 * A release's market: the price guide if your account gets one, else (or when it's empty) the
 * cheapest copy. opts.maxAge: how old a saved price may be (a day unless you say).
 */
export async function market(releaseId, currency, opts = {}) {
  const guide = await priceGuide(releaseId, opts);
  if (guide && Object.keys(guide.byGrade).length) return { guide };
  return { guide, stats: await priceStats(releaseId, currency, opts) };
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
