// Record shops' own webshops on Common Ground (common-ground.io): reading their catalogue pages.
//
// Common Ground is a webshop platform for record shops. Its catalogue pages answer any website
// (Access-Control-Allow-Origin: *), so Crate Finder can read them straight from the browser, like
// Discogs. There's no public API: each page is HTML with 80 or so records (shops choose how many),
// newest first. Records come with their Discogs release (on the catalogue page for some, on their
// own page for the rest), so price checks and bargains work as they do for Discogs shops.
//
// A webshop is linked to a map shop like a Discogs seller, by an id "cg:<host>", e.g.
// "cg:altered-states.common-ground.io" or "cg:shop.recordstore.com.au" (shops can use their own domain).
//
// This file is pure (no requests), so it runs in the tests too.

export const PREFIX = "cg:";
export const PER_PAGE = 80; // most shops; each shop chooses

/**
 * Webshops on a shop's own domain that the app may read. The page's security policy (connect-src in
 * index.html) only lets it ask the sites it lists: all of common-ground.io, and these.
 */
export const OWN_DOMAINS = new Set(["store.fanatico.au", "shop.recordstore.com.au"]);

/** Can the app read this webshop (see OWN_DOMAINS)? */
export function readable(id) {
  const host = isWebshop(id) ? id.slice(PREFIX.length) : "";
  return host.endsWith(".common-ground.io") || OWN_DOMAINS.has(host);
}

/** Is this a webshop id (rather than a Discogs username)? */
export function isWebshop(id) {
  return typeof id === "string" && id.startsWith(PREFIX);
}

/** "cg:altered-states.common-ground.io" -> "https://altered-states.common-ground.io" */
export function webshopBase(id) {
  return `https://${id.slice(PREFIX.length)}`;
}

/** The webshop id for an address on it, or "" if it isn't one: any link to a page of the shop works. */
export function webshopId(url) {
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(url || "") ? url : `https://${url}`);
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)) return "";
    return PREFIX + u.hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** The address of a catalogue page: records only, in stock, newest first. */
export function catalogueUrl(id, page = 1) {
  return `${webshopBase(id)}/catalogue/releases?sort=added&order=-1&page=${page}`;
}

/**
 * Likely Common Ground addresses for a shop: its website, a "shop." on its domain, and its name.
 * Only ones the app can read (see readable()).
 */
export function webshopGuesses(name, website) {
  const ascii = (s) => (s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const slug = ascii(name).replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const out = [];
  let host = "";
  try {
    host = website ? new URL(/^[a-z]+:\/\//i.test(website) ? website : `https://${website}`).hostname.toLowerCase() : "";
  } catch {
    host = "";
  }
  if (host) {
    out.push(`https://${host}`);
    const bare = host.replace(/^www\./, "");
    if (!bare.startsWith("shop.")) out.push(`https://shop.${bare}`);
  }
  if (slug.length >= 3) {
    out.push(`https://${slug}.common-ground.io`);
    const short = slug.replace(/-?records?$/, "");
    if (short.length >= 3 && short !== slug) out.push(`https://${short}.common-ground.io`);
  }
  return [...new Set(out)].filter((url) => readable(webshopId(url)));
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decode(text) {
  return String(text || "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const textOf = (html) => decode(String(html || "").replace(/<!--.*?-->/gs, "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

/** The data the page streams in its scripts (React's "flight" payload), as one string. */
function payloadOf(html) {
  let out = "";
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) {
    try {
      out += JSON.parse(`"${m[1]}"`);
    } catch {
      /* a piece we can't read: skip it */
    }
  }
  return out;
}

/**
 * Parts of the page arrive later in the HTML (hidden <div id="S:x">) and are meant to replace a
 * placeholder (<template id="P:x">). Prices come that way. Put them in place.
 */
function streamedParts(html) {
  const parts = new Map();
  for (const m of html.matchAll(/<div hidden id="S:([0-9a-f]+)">([\s\S]*?)<\/div><script>/g)) parts.set(m[1], m[2]);
  const fill = (text, depth = 0) => (depth > 5 ? text
    : text.replace(/<template id="P:([0-9a-f]+)"><\/template>/g, (m, id) => (parts.has(id) ? fill(parts.get(id), depth + 1) : "")));
  return fill;
}

/** "A$1,234.50" or "1 234,50 kr" -> 1234.5 */
export function parsePrice(text) {
  const m = /\d[\d.,\s  ]*/.exec(text || "");
  if (!m) return null;
  let s = m[0].replace(/[\s  ]/g, "").replace(/[.,]$/, "");
  const dot = s.lastIndexOf("."), comma = s.lastIndexOf(",");
  const dec = Math.max(dot, comma);
  if (dec >= 0 && s.length - dec - 1 !== 3) s = `${s.slice(0, dec).replace(/[.,]/g, "")}.${s.slice(dec + 1)}`;
  else s = s.replace(/[.,]/g, "");
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

/** "Carl Craig - A Wonderful Life | Planet E (PLE 65270-1)" -> {label: "Planet E", catno: "PLE 65270-1"} */
export function labelOf(description) {
  const i = (description || "").lastIndexOf(" | ");
  if (i < 0) return { label: "", catno: "" };
  const rest = description.slice(i + 3).trim();
  const m = /^(.*?)\s*\(([^()]*)\)$/.exec(rest);
  return m ? { label: m[1], catno: m[2] } : { label: rest, catno: "" };
}

/** A record's Discogs release, from its own page on the webshop (the catalogue only says it for some). */
export function parseRelease(html, itemId) {
  const data = payloadOf(html);
  const id = String(itemId).replace(/\D/g, "");
  const m = new RegExp(`"id":"${id}","path":"[^"]*","descriptions":\\{"main":"(?:[^"\\\\]|\\\\.)*"\\},"data":\\{"discogsId":(\\d+)`).exec(data);
  return m ? Number(m[1]) : null;
}

/**
 * Read one catalogue page. id: the webshop's id. Returns
 * {listings, page, pages, name, currency}: listings in the same shape as Discogs stock (see
 * compact() in discogs.js), pages: how many pages the catalogue has (0 if the page doesn't say).
 * Throws if it isn't a Common Ground catalogue page.
 */
export function parseCatalogue(html, id) {
  const data = payloadOf(html);
  const name = /"shopName":"((?:[^"\\]|\\.)*)"/.exec(data);
  if (!name && !/data-testid="item-tile"/.test(html)) throw new Error("Not a Common Ground webshop");
  const currency = /"currency":"([A-Z]{3})"/.exec(data)?.[1] || "";
  const counted = /"Page"," ",(\d+)," of (\d+)"/.exec(data) || /Page(?:<!-- -->|\s)*(\d+)(?:<!-- -->|\s)*of(?:<!-- -->|\s)*(\d+)/.exec(html);
  const page = counted ? Number(counted[1]) : 1;
  const pages = counted ? Number(counted[2]) : 0;

  // Each record's Discogs release.
  const releases = new Map();
  for (const m of data.matchAll(/"id":"(\d+)","path":"[^"]*","descriptions":\{"main":"(?:[^"\\]|\\.)*"\},"data":\{"discogsId":(\d+)/g)) {
    releases.set(m[1], Number(m[2]));
  }

  const fill = streamedParts(html);
  const base = webshopBase(id);
  const listings = [];
  const tiles = html.split(/<div data-testid="item-tile"/).slice(1);
  for (const raw of tiles) {
    const tile = fill(raw.split(/<div data-testid="item-tile"|<\/div><script>/)[0]);
    const href = /href="(\/release\/(\d+)\/[^"]*)"/.exec(tile);
    if (!href) continue;
    const attr = (n) => decode(new RegExp(`${n}="([^"]*)"`).exec(tile)?.[1] || "");
    const cls = attr("class");
    const img = /<img\b[^>]*>/.exec(tile)?.[0] || "";
    const alt = decode(/\balt="([^"]*)"/.exec(img)?.[1] || "");
    const thumb = decode(/\bsrc="([^"]*)"/.exec(img)?.[1] || "");
    const value = parsePrice(textOf(/<span class="price[^"]*">([\s\S]*?)<\/span>/.exec(tile)?.[1] || ""));
    const artist = textOf(/<p class="artists">([\s\S]*?)<\/p>/.exec(tile)?.[1] || "");
    const title = textOf(/<p class="title">([\s\S]*?)<\/p>/.exec(tile)?.[1] || "");
    const kind = attr("data-format");
    const details = attr("data-format-descriptions");
    const secondHand = /\bsecondHand\b/.test(cls);
    listings.push({
      id: href[2], seller: id,
      artist, title, format: [kind, details].filter(Boolean).join(", "), year: null,
      ...labelOf(alt), thumb: /^https:\/\//.test(thumb) ? thumb : "", releaseId: releases.get(href[2]) || null,
      price: value != null && currency ? { value, currency } : null, mine: null,
      want: null, have: null, // Discogs' wantlist counts: not on the webshop
      offDiscogs: true, // so Discogs' cheapest copy is someone else's, not this one
      // New records are sealed: Discogs sellers grade them Mint. The webshop doesn't grade second-hand ones.
      condition: secondHand ? "Second hand" : "New (M)", sleeve: "", posted: "", comments: "",
      uri: base + href[1],
    });
  }
  return { listings, page, pages, name: name ? JSON.parse(`"${name[1]}"`) : "", currency };
}
