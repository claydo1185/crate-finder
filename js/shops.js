// Record shops: built-in list, OpenStreetMap search, and links to their Discogs accounts.
import { idb, prefs } from "./store.js";
import * as discogs from "./discogs.js";
import { siteDomain, usernameGuesses, normalize } from "./match.js";
import { webshopGuesses } from "./commonground.js";

const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"];
const AREA_MAX_AGE = 14 * 864e5;
const WORLD_MAX_AGE = 60 * 864e5; // after this, look for newer shops where you are

const all = new Map(); // key -> shop {key, name, lat, lon, website, address, discogs: [usernames]}
let knownAreas = [];
let loaded = null;
const world = new Map(); // key -> shop, like all: every record shop on OpenStreetMap, from data/world-shops.json
let worldAt = 0;
let worldJob = null;
let changes = 0; // counts up when there's a shop the map hasn't seen

function fromOsm(el) {
  const t = el.tags || {};
  const c = el.center || el;
  const street = [t["addr:street"], t["addr:housenumber"]].filter(Boolean).join(" ");
  return {
    key: `osm:${el.type}/${el.id}`, name: t.name, lat: c.lat, lon: c.lon,
    website: t.website || t["contact:website"] || "",
    address: [street, t["addr:city"]].filter(Boolean).join(", "),
    discogs: [],
  };
}

function add(shop) {
  const old = all.get(shop.key);
  changes += 1;
  all.set(shop.key, old ? { ...shop, ...old, discogs: old.discogs?.length ? old.discogs : shop.discogs } : shop);
}

/**
 * My shops: {walkIn, online: whether the app's own linked shops count (those you can walk into, and online ones),
 * shops: key -> the shop, or false when you took it out}. You choose them, but everyone who used the app before
 * that was a choice had every linked shop in it, so they keep theirs. Asked first when the app starts, before
 * somebody new has connected anything.
 */
function mine() {
  const saved = prefs.get("myShops", null);
  if (saved) return saved;
  const links = Object.values(prefs.get("links", {}) || {}).filter((l) => l.users?.length && l.shop);
  const before = !!prefs.get("discogsToken", "") || links.length > 0;
  const made = { walkIn: before, online: before, shops: Object.fromEntries(links.map((l) => [l.shop.key, l.shop])) };
  prefs.set("myShops", made);
  return made;
}
export const settleMine = () => void mine();

/** Whether a shop is in My shops. */
export function isMine(shop) {
  const m = mine();
  return shop.key in m.shops ? !!m.shops[shop.key] : !!shop.discogs?.length && (onMap(shop) ? m.walkIn : m.online);
}

/** Put a shop in My shops, or take it out. */
export function setMine(shop, yes) {
  const m = mine();
  const { key, name, lat, lon, website, address } = shop;
  m.shops[key] = yes ? { key, name, lat, lon, website, address } : false;
  prefs.set("myShops", m);
  if (yes && !all.has(key)) add(shop);
}

/** The app's own list of online shops (Discogs sellers): whether they're in, and putting them all in. */
export const onlineIn = () => mine().online;
export const pickedByOwner = () => mine().walkIn; // their counts of "your wants" are the first user's
export function addOnline() {
  prefs.set("myShops", { ...mine(), online: true });
}

/** Built-in shops, shops seen on earlier map searches, and shops you've linked or added yourself. */
export function load() {
  loaded ||= (async () => {
    try {
      const res = await fetch("data/known-shops.json");
      const body = await res.json();
      knownAreas = body.areas || [];
      for (const s of body.shops || []) {
        // Shops come from OpenStreetMap ("osm"), or by hand ("key") when they aren't on it yet.
        const key = s.key || `osm:${s.osm}`;
        all.set(key, {
          key, name: s.name, lat: s.lat, lon: s.lon, website: s.website || "",
          address: s.address || "", discogs: s.discogs || [], how: s.how || "",
          wants: s.wants || 0, // records from your Discogs wantlist it had for sale when it was added
        });
      }
    } catch (err) {
      console.warn("No built-in shop list", err);
    }
    const seen = (await idb.get("osmShops").catch(() => null)) || {};
    for (const s of Object.values(seen)) add(s);
    for (const link of Object.values(prefs.get("links", {}))) if (link.shop) add({ ...link.shop, discogs: [] });
    for (const s of Object.values(mine().shops)) if (s) add({ ...s, discogs: [] });
  })();
  return loaded;
}

const OSM_TYPES = { n: "node", w: "way", r: "relation" };

/** Every record shop in the world, for the map. Resolves to whether they're there. */
export function loadWorld() {
  worldJob ||= (async () => {
    const res = await fetch("data/world-shops.json");
    if (!res.ok) throw new Error(`world-shops.json ${res.status}`);
    const body = await res.json();
    await load();
    const byHand = list().filter((s) => !s.key.startsWith("osm:") && onMap(s)).map((s) => ({ ...s, name: normalize(s.name) }));
    for (const [id, name, lat, lon, website = "", address = ""] of body.shops) {
      const key = `osm:${OSM_TYPES[id[0]]}/${id.slice(1)}`;
      // Added by hand before it was on OpenStreetMap, or with more than it knows: the same shop twice.
      if (byHand.some((s) => Math.abs(s.lat - lat) < 0.003 && s.name === normalize(name) && distanceM(s, { lat, lon }) < 250)) continue;
      world.set(key, { key, name, lat, lon, website, address, discogs: [] });
    }
    worldAt = Date.parse(body.updated);
    changes += 1;
    return true;
  })().catch((err) => {
    console.warn("No worldwide shop list", err);
    worldJob = null; // try again next time
    return false;
  });
  return worldJob;
}

export const hasWorld = () => world.size > 0;

/** The shops the app knows: built in, found on the map, or linked by you (not the whole world's: see everywhere). */
export function list() {
  return [...all.values()];
}

/** Every shop with a place on the map. stamp(): changes when they do. */
export function everywhere() {
  return [...[...all.values()].filter(onMap), ...[...world.values()].filter((s) => !all.has(s.key))];
}
export const stamp = () => changes;

export function get(key) {
  return all.get(key) || world.get(key) || null;
}

/** Discogs usernames for a shop: yours first, then the built-in list. */
export function linksFor(shop) {
  const mine = prefs.get("links", {})[shop.key];
  if (mine) return mine.users;
  return shop.discogs || [];
}

export function isLinked(shop) {
  return linksFor(shop).length > 0;
}

export function setLinks(shop, users) {
  const links = prefs.get("links", {});
  const { key, name, lat, lon, website, address } = shop;
  links[shop.key] = { users, at: Date.now(), shop: { key, name, lat, lon, website, address } };
  prefs.set("links", links);
  if (!all.has(key)) add(shop);
}

export function reject(shop, username) {
  const rejected = prefs.get("rejected", {});
  rejected[shop.key] = [...new Set([...(rejected[shop.key] || []), username.toLowerCase()])];
  prefs.set("rejected", rejected);
}

function covered(s, w, n, e) {
  if (Date.now() - worldAt < WORLD_MAX_AGE) return true;
  const fresh = (prefs.get("osmAreas", []) || []).filter((a) => Date.now() - a.at < AREA_MAX_AGE);
  return [...knownAreas.map(([as, aw, an, ae]) => ({ s: as, w: aw, n: an, e: ae })), ...fresh]
    .some((a) => a.s <= s && a.w <= w && a.n >= n && a.e >= e);
}

async function overpass(query, signal) {
  // Public servers are sometimes busy: ask the main one, and a mirror too if it's slow.
  const ctrls = OVERPASS.map(() => new AbortController());
  signal?.addEventListener("abort", () => ctrls.forEach((c) => c.abort()), { once: true });
  const attempt = (url, i, delay) => new Promise((resolve, reject) => {
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(url, { method: "POST", body: new URLSearchParams({ data: query }), signal: ctrls[i].signal });
        if (!res.ok) throw new Error(`OpenStreetMap ${res.status}`);
        resolve(await res.json());
      } catch (err) {
        reject(err);
      }
    }, delay);
    ctrls[i].signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  });
  try {
    const body = await Promise.any(OVERPASS.map((url, i) => attempt(url, i, i * 4000)));
    return body;
  } catch {
    signal?.throwIfAborted(); // you moved the map on
    throw new Error("The record shop map is busy right now. Try again in a minute.");
  } finally {
    ctrls.forEach((c) => c.abort());
  }
}

/** Find music shops in a map area (south, west, north, east). Returns true if it asked OpenStreetMap. */
export async function searchArea(south, west, north, east, { signal } = {}) {
  await load();
  const step = 0.02; // round outwards so small pans reuse the same search
  const s = Math.floor(south / step) * step, w = Math.floor(west / step) * step;
  const n = Math.ceil(north / step) * step, e = Math.ceil(east / step) * step;
  if (covered(s, w, n, e)) return false;
  const q = `[out:json][timeout:25];nwr["shop"="music"](${s.toFixed(3)},${w.toFixed(3)},${n.toFixed(3)},${e.toFixed(3)});out center tags;`;
  const body = await overpass(q, signal);
  const seen = (await idb.get("osmShops").catch(() => null)) || {};
  for (const el of body.elements || []) {
    if (!el.tags?.name) continue;
    const shop = fromOsm(el);
    add(shop);
    seen[shop.key] = shop;
  }
  await idb.set("osmShops", seen).catch(() => {});
  const areas = (prefs.get("osmAreas", []) || []).filter((a) => Date.now() - a.at < AREA_MAX_AGE).slice(-40);
  areas.push({ s, w, n, e, at: Date.now() });
  prefs.set("osmAreas", areas);
  return true;
}

/**
 * Look for a shop's stock online: its own Common Ground webshop, or its Discogs account by likely
 * usernames. Returns {confirmed: [user], candidates: [user]}: confirmed when the shop's website is
 * the webshop (or leads to it), or the Discogs account's home page is the shop's website. A webshop
 * found by the shop's name is only a candidate. Webshops are users too (see discogs.user()).
 */
export async function findDiscogs(shop, { signal } = {}) {
  const domain = siteDomain(shop.website);
  const rejected = new Set(prefs.get("rejected", {})[shop.key] || []);
  const out = { confirmed: [], candidates: [] };
  const have = new Set();

  // A webshop has the shop's whole stock (it sends Discogs some of it, if any), so it comes first.
  const sites = webshopGuesses(shop.name, shop.website);
  for (const url of sites) {
    const u = await discogs.findWebshop(url, { signal });
    if (!u || have.has(u.username) || rejected.has(u.username.toLowerCase()) || !u.num_for_sale) continue;
    have.add(u.username);
    const own = domain && siteDomain(url) && (siteDomain(url) === domain || siteDomain(url).endsWith(`.${domain}`));
    (own ? out.confirmed : out.candidates).push(u);
  }
  if (out.confirmed.length) return out;

  for (const guess of usernameGuesses(shop.name, shop.website)) {
    if (rejected.has(guess.toLowerCase())) continue;
    let u;
    try {
      u = await discogs.user(guess, { signal });
    } catch (err) {
      if (err.status === 404) continue;
      throw err;
    }
    if (!u.num_for_sale || have.has(u.username.toLowerCase()) || rejected.has(u.username.toLowerCase())) continue;
    have.add(u.username.toLowerCase());
    const home = siteDomain(u.home_page);
    if (domain && home && (home === domain || home.endsWith(`.${domain}`))) out.confirmed.push(u);
    else if (domain && home) continue; // its own website is a different shop's
    else out.candidates.push(u);
  }
  return out;
}

/**
 * Has a place on the map. Online shops don't: Discogs sellers added for what they sell (records from
 * your wantlist), which you can't walk into. They're never "near you".
 */
export const onMap = (s) => s?.lat != null && s?.lon != null;

/** Metres between two places; Infinity when either has no place on the map. */
export function distanceM(a, b) {
  if (!onMap(a) || !onMap(b)) return Infinity;
  const R = 6371e3, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function formatDistance(m) {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
}
