// Finding a record shop on the map by its name. Pure, so it can be tested with Node.
import { normalize, searchTerms } from "./match.js";

/**
 * What to search in a shop: its name, also run together so "roughtrade" finds "Rough Trade", and its
 * address, so "rough trade bristol" finds the one in Bristol. Worked out once per shop (see findShops).
 */
export function shopText(shop) {
  const name = normalize(shop.name);
  return { name: ` ${name} ${name.replace(/ /g, "")}`, address: ` ${normalize(shop.address)}` };
}

/**
 * The shops called what you typed, best first: {found: [shop], total}. Every word you type starts a word
 * of the shop's name or its address, and one at least is in its name: "trade" finds Rough Trade, "rade"
 * doesn't, and "bristol" alone isn't a shop. Shops with every word in their name come first, nearest first.
 * items: [{shop, text}] with text from shopText; distance(shop): metres to it; limit: how many to give.
 */
export function findShops(query, items, distance, limit = 8) {
  const terms = searchTerms(query);
  if (!terms.length) return { found: [], total: 0 };
  const hits = [];
  for (const { shop, text } of items) {
    let inName = 0;
    let fits = true;
    for (const t of terms) {
      if (text.name.includes(` ${t}`)) inName += 1;
      else if (!text.address.includes(` ${t}`)) {
        fits = false;
        break;
      }
    }
    if (fits && inName) hits.push({ shop, rank: inName === terms.length ? 0 : 1, d: distance(shop) });
  }
  hits.sort((a, b) => a.rank - b.rank || a.d - b.d || a.shop.name.localeCompare(b.shop.name));
  return { found: hits.slice(0, limit).map((h) => h.shop), total: hits.length };
}
