// Record shops: built-in list, OpenStreetMap search, and links to their Discogs accounts.
import { idb, prefs } from "./store.js";
import * as discogs from "./discogs.js";
import { siteDomain, usernameGuesses } from "./match.js";

const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"];
const AREA_MAX_AGE = 14 * 864e5;

const all = new Map(); // key -> shop {key, name, lat, lon, website, address, discogs: [usernames]}
let knownAreas = [];
let loaded = null;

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
  all.set(shop.key, old ? { ...shop, ...old, discogs: old.discogs?.length ? old.discogs : shop.discogs } : shop);
}

/** Built-in shops, shops seen on earlier map searches, and shops you've linked yourself. */
export function load() {
  loaded ||= (async () => {
    try {
      const res = await fetch("data/known-shops.json");
      const body = await res.json();
      knownAreas = body.areas || [];
      for (const s of body.shops || []) {
        all.set(`osm:${s.osm}`, {
          key: `osm:${s.osm}`, name: s.name, lat: s.lat, lon: s.lon, website: s.website || "",
          address: s.address || "", discogs: s.discogs || [], how: s.how || "",
        });
      }
    } catch (err) {
      console.warn("No built-in shop list", err);
    }
    const seen = (await idb.get("osmShops").catch(() => null)) || {};
    for (const s of Object.values(seen)) add(s);
    for (const link of Object.values(prefs.get("links", {}))) if (link.shop) add({ ...link.shop, discogs: [] });
  })();
  return loaded;
}

export function list() {
  return [...all.values()];
}

export function get(key) {
  return all.get(key) || null;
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
}

export function reject(shop, username) {
  const rejected = prefs.get("rejected", {});
  rejected[shop.key] = [...new Set([...(rejected[shop.key] || []), username.toLowerCase()])];
  prefs.set("rejected", rejected);
}

function covered(s, w, n, e) {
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
 * Look for a shop's Discogs account by likely usernames.
 * Returns {confirmed: [user], candidates: [user]}: confirmed when the account's home page is the shop's website.
 */
export async function findDiscogs(shop, { signal } = {}) {
  const domain = siteDomain(shop.website);
  const rejected = new Set(prefs.get("rejected", {})[shop.key] || []);
  const out = { confirmed: [], candidates: [] };
  const have = new Set();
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

export function distanceM(a, b) {
  const R = 6371e3, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function formatDistance(m) {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
}
