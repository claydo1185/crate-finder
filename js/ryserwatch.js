// Shows waiting on ryser.id: you've sent one there to be worked out (Analyse on ryser.id), and the app looks it up
// again every few minutes, saving its tracklist under the show's DJ (added if they're new) once ryser.id has it.
// Nothing plays: ryser.id works it out on its own computers.

import * as djs from "./djs.js";
import { prefs } from "./store.js";
import { onRyser, dueWaits } from "./mixlink.js";

const KEY = "ryserWaits";
const MAX = 10;
let hooks = { toast() {}, saved() {} };
let looking = false;

/** The shows waiting on ryser.id, newest first: [{mix: {id, url, name, date}, dj, link, since, last}]. */
export const waiting = () => dueWaits(prefs.get(KEY, []), Date.now()).keep;

/** Wait for ryser.id to work out a show (mix, from readMix) for a DJ (from whose); link: what it was sent. */
export function wait(mix, dj, link) {
  const now = Date.now();
  const rec = { mix: { id: mix.id, url: mix.url, name: mix.name || "", date: mix.date || null }, dj, link, since: now, last: now };
  prefs.set(KEY, [rec, ...waiting().filter((w) => w.mix.id !== mix.id)].slice(0, MAX));
}

/** Stop waiting for one. */
export function forget(id) {
  prefs.set(KEY, waiting().filter((w) => w.mix.id !== id));
}

/** Look up the shows that are due, and save the ones ryser.id now has. */
export async function look() {
  if (looking || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
  looking = true;
  try {
    const { ask, keep } = dueWaits(prefs.get(KEY, []), Date.now());
    prefs.set(KEY, keep);
    for (const w of ask) {
      const named = await onRyser(w.link).catch(() => null);
      if (!named) {
        prefs.set(KEY, prefs.get(KEY, []).map((x) => (x.mix.id === w.mix.id ? { ...x, last: Date.now() } : x)));
        continue;
      }
      const added = !djs.list().some((d) => djs.key(d) === djs.key(w.dj));
      if (added) djs.save([...djs.list(), w.dj]);
      await djs.addPasted(w.dj, named.tracks, Date.now(), w.mix.date || w.since,
        { id: w.mix.id, name: w.mix.name || named.name || undefined, url: w.mix.url, credit: named.credit });
      prefs.set(KEY, prefs.get(KEY, []).filter((x) => x.mix.id !== w.mix.id));
      hooks.saved();
      const n = named.tracks.length;
      hooks.toast(`ryser.id has named ${n} track${n === 1 ? "" : "s"} from “${w.mix.name || named.name || "the show"}”, saved to ${w.dj.name}${
        added ? ", now one of your DJs" : ""}.`, 8000, { href: `#/djs/${encodeURIComponent(djs.key(w.dj))}`, label: "See" });
    }
  } finally {
    looking = false;
  }
}

/** Start looking: soon after the app opens, every minute it's open (each show at most every 5), and when it comes back. */
export function init(h) {
  hooks = { ...hooks, ...h };
  setTimeout(look, 5000);
  setInterval(look, 60e3);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) look(); });
}
