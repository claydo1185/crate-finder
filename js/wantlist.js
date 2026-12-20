// Putting a DJ's track on your Discogs wantlist with one tap: the heart finds the record on Discogs and
// puts the likeliest pressing on (vinyl, by that artist), and the message that says so has "Change" to
// pick another. When it can't tell which record it is, you pick. A song whose record is on your
// wantlist already shows a full heart.

import * as dg from "./discogs.js";
import { prefs } from "./store.js";
import { artistParts, buildWantIndex, cleanDiscogsArtist, matchWant, normalize } from "./match.js";

const REMEMBER = 600; // songs whose record the app put on (or found on) your wantlist

const names = (artist) => new Set(artistParts(cleanDiscogsArtist(artist)).map(normalize).filter((n) => n && n !== "various" && n !== "various artists"));

/** Is a record (its artist as Discogs has it) by the song's artist? Compilations ("Various") aren't. */
export function byArtist(songArtist, recordArtist) {
  const theirs = names(recordArtist);
  return [...names(songArtist)].some((n) => theirs.has(n));
}

const isFile = (r) => /^file\b/i.test(r.format || "");
const isVinyl = (r) => /\bvinyl\b|\blp\b|\d+"/i.test(r.format || "");
const isOdd = (r) => /\b(test pressing|unofficial release)\b/i.test(r.format || "");

/**
 * The records a song's on that you could buy, likeliest first: by its artist before compilations, vinyl
 * before CDs, proper releases before test pressings, then as Discogs has them. Downloads are left out.
 */
export function pressingOrder(results, songArtist) {
  const rank = (r) => (byArtist(songArtist, r.artist) ? 0 : 4) + (isVinyl(r) ? 0 : 2) + (isOdd(r) ? 1 : 0);
  return results.filter((r) => !isFile(r)).map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r);
}

/** The one a tap puts on: the first in pressingOrder, if it's vinyl by the song's artist; else null (you pick). */
export function likeliest(ordered, songArtist) {
  const r = ordered[0];
  return r && isVinyl(r) && !isOdd(r) && byArtist(songArtist, r.artist) ? r : null;
}

/** "12\" reissue · 2003 · Netherlands · Djax-Up-Beats" */
export function pressingLine(r) {
  const parts = (r.format || "").split(/\s*,\s*/).filter(Boolean);
  const size = parts.find((p) => /^(lp|\d+")$/i.test(p)) || parts[0] || "";
  const again = parts.some((p) => /^(reissue|repress)$/i.test(p)) ? " reissue" : "";
  return [size && size + again, r.year, r.country, r.label].filter(Boolean).join(" · ");
}

const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.2l-1.3-1.2C6 14.8 3.4 12.4 3.4 9.3 3.4 6.8 5.3 4.9 7.8 4.9c1.6 0 3.1.8 4.2 2 1.1-1.2 2.6-2 4.2-2 2.5 0 4.4 1.9 4.4 4.4 0 3.1-2.6 5.5-7.3 9.7L12 20.2z"/></svg>';
const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.5l5 5 10-11"/></svg>';

/**
 * app: {html, render, raw, safeUrl, toast, modal, hush, discogsUser: your Discogs name (asks Discogs once)}.
 * A song here is {key, title, artist, album}: what the DJs tab calls it.
 */
export function createWanter(app) {
  const { html, render, raw, safeUrl, modal } = app;
  let onChange = () => {};
  let saved = null; // your wantlist as last read: {at, idx}
  let loading = null;
  const busy = new Set(); // songs being looked up
  const pressings = new Map(); // song key -> its records on Discogs, in pressingOrder
  let open = null; // the list on screen: {song, from: the release just put on (Change), busy, error}

  const mine = () => prefs.get("dgWanted", {}) || {};

  /** Read what's on your wantlist from the phone (Discogs only if it never was), for the full hearts. */
  function load() {
    if (!dg.getToken() || loading) return loading;
    loading = (async () => {
      const user = await app.discogsUser();
      const list = (await dg.savedWantlist(user)) || (await dg.wantlist(user));
      saved = { at: list.at, idx: buildWantIndex(list.wants) };
      onChange();
    })().catch(() => {}).finally(() => { loading = null; });
    return loading;
  }

  /** The release the app put on (or found on) your wantlist for a song, while it's still there. */
  function noted(song) {
    const m = mine()[song.key];
    if (!m) return null;
    if (saved && saved.at > m.at && !saved.idx.byRelease.has(Number(m.id))) return null; // taken off on Discogs since
    return m;
  }

  const onList = (song) => !!noted(song) || !!(saved && [song.title, song.album].filter(Boolean)
    .some((title) => matchWant({ artist: song.artist, title, releaseId: null }, saved.idx)));

  function note(song, r, by) {
    const all = mine();
    delete all[song.key]; // the newest last
    if (r) all[song.key] = { id: r.id, title: r.title, line: pressingLine(r), by, at: Date.now() };
    prefs.set("dgWanted", Object.fromEntries(Object.entries(all).slice(-REMEMBER)));
    if (r && saved) saved.idx.byRelease.set(Number(r.id), { id: r.id });
    onChange();
  }

  const failed = (err) => {
    if (err?.name === "AbortError") return;
    if (err?.status === 401) return app.toast("Discogs didn't accept your key. Check it in Settings.", 6000, { href: "#/settings", label: "Settings", here: true });
    app.toast(err?.status ? err.message || "Discogs couldn't do that just now." : "Couldn't reach Discogs. Check your connection.", 6000);
  };

  async function find(song) {
    if (!pressings.has(song.key)) pressings.set(song.key, pressingOrder(await dg.pressingsWith({ song: song.title, artist: song.artist }), song.artist));
    return pressings.get(song.key);
  }

  /** Put a record on your wantlist (and take off the one it replaces, if the app put that on). */
  async function put(song, r, instead = null) {
    const user = await app.discogsUser();
    await dg.addWant(user, r.id);
    r.wanted = true;
    if (instead && instead.id !== r.id) {
      await dg.removeWant(user, instead.id).catch(() => {});
      if (saved) saved.idx.byRelease.delete(Number(instead.id));
      for (const x of pressings.get(song.key) || []) if (x.id === instead.id) x.wanted = false;
    }
    note(song, r, "app");
  }

  const said = (song, r, already = false) => app.toast(html`${already ? "Already on your wantlist" : "On your wantlist"}: <b>${r.title}</b>${
    pressingLine(r) ? ` · ${pressingLine(r)}` : ""}`, 6000, { label: "Change", act: () => show(song, r.id) });

  /** The heart was tapped: put the likeliest record on your wantlist, or pick one. A full heart opens the list. */
  async function tap(song) {
    if (!dg.getToken()) return app.toast("Add your Discogs key in Settings to use your wantlist.", 6000, { href: "#/settings", label: "Settings", here: true });
    if (onList(song)) return void show(song);
    if (busy.has(song.key)) return;
    busy.add(song.key);
    onChange();
    try {
      const found = await find(song);
      const there = found.find((r) => r.wanted);
      const pick = likeliest(found, song.artist);
      const other = pick?.master && saved ? [...saved.idx.byRelease.values()].find((w) => w.master === pick.master) : null;
      if (there) {
        note(song, there, "there");
        said(song, there, true);
      } else if (other) { // another pressing of it
        note(song, { ...other, title: other.title || pick.title }, "there");
        app.toast(html`Your wantlist has <b>${other.title || pick.title}</b> already${other.year ? ` (${other.year})` : ""}`, 6000, { label: "Change", act: () => show(song, other.id) });
      } else if (pick) {
        await put(song, pick);
        said(song, pick);
      } else show(song);
    } catch (err) {
      failed(err);
    } finally {
      busy.delete(song.key);
      onChange();
    }
  }

  // ------------------------------------------------------------------ the list

  function show(song, from = null) {
    open = { song, from, busy: 0, error: "" };
    app.hush();
    modal.hidden = false;
    draw(true);
    if (!pressings.has(song.key)) {
      const here = open;
      find(song).catch((err) => { here.error = err?.status === 401 ? "Discogs didn't accept your key. Check it in Settings." : err?.status ? err.message : "Couldn't reach Discogs. Check your connection."; })
        .finally(() => { if (open === here) draw(); });
    }
  }

  function hide() {
    open = null;
    modal.hidden = true;
  }

  function draw(first = false) {
    if (!open) return;
    if (!first && (modal.hidden || !modal.querySelector(".wants"))) return void (open = null); // closed, or something else is showing
    const { song, from, busy: doing, error } = open;
    const found = pressings.get(song.key);
    const m = noted(song);
    const search = `https://www.discogs.com/search/?${new URLSearchParams({ q: `${song.artist} ${song.title}`, type: "release" })}`;
    const rows = (found || []).map((r) => {
      const on = r.wanted || (saved?.idx.byRelease.has(Number(r.id)) ?? false);
      const ours = on && m?.by === "app" && Number(m.id) === Number(r.id); // the app only takes off what it put on
      const under = doing === r.id ? "…" : on ? (ours ? "On your wantlist. Tap to take it off" : "On your wantlist") : pressingLine(r);
      return html`<li><button type="button" data-rel="${r.id}" class="${on ? "in" : ""}" ${on && !ours || doing ? raw("disabled") : ""}
          aria-label="${on ? (ours ? `Take ${r.title} off your wantlist` : `${r.title} is on your wantlist`) : `Put ${r.title}, ${pressingLine(r)}, on your wantlist`}">
        ${safeUrl(r.thumb) ? html`<img src="${safeUrl(r.thumb)}" alt="" loading="lazy">` : html`<span class="ph"></span>`}
        <span class="info"><b>${r.title}</b><small>${on && doing !== r.id ? html`${pressingLine(r)}<br>${under}` : under}</small></span>
        <span class="mark">${raw(on ? TICK : HEART)}</span></button></li>`;
    });
    const tag = from ? "Put another pressing on" : "Add to your Discogs wantlist";
    render(modal, html`<div class="dialog pick wants" role="dialog" aria-modal="true" aria-label="${tag}">
      <button class="close" data-act="close" type="button" aria-label="Close">×</button>
      <p class="muted small">${tag}</p><h2>${song.title}</h2><p class="artist">${song.artist}</p>
      <ul class="pl-list">${error ? html`<li class="muted small">${error}</li>`
        : !found ? html`<li class="muted small">Looking on Discogs…</li>`
        : rows.length ? rows : html`<li class="muted small">Discogs hasn't got a record with this on it, by that name.</li>`}</ul>
      <p class="muted small hint"><a href="${search}" target="_blank" rel="noopener">Not here? Search Discogs ↗</a></p>
    </div>`);
  }

  async function pick(id) {
    const { song, from } = open;
    const r = (pressings.get(song.key) || []).find((x) => String(x.id) === String(id));
    if (!r || open.busy) return;
    const here = open;
    open.busy = r.id;
    draw();
    const m = noted(song);
    try {
      if (r.wanted || saved?.idx.byRelease.has(Number(r.id))) { // the app's own: take it off
        await dg.removeWant(await app.discogsUser(), r.id);
        r.wanted = false;
        if (saved) saved.idx.byRelease.delete(Number(r.id));
        note(song, null);
        app.toast(html`Taken off your wantlist: <b>${r.title}</b>`);
      } else {
        // From "Change", the one just put on makes way for this one, if the app put it there.
        const instead = from && m?.by === "app" && Number(m.id) === Number(from) ? { id: m.id } : null;
        await put(song, r, instead);
        said(song, r);
      }
    } catch (err) {
      failed(err);
    }
    if (open === here) hide();
  }

  modal.addEventListener("click", (e) => {
    if (!open || !e.target.closest(".wants")) {
      if (e.target === modal) open = null;
      return;
    }
    if (e.target.closest("[data-act=close]")) open = null; // app.js hides the card
    const row = e.target.closest("[data-rel]");
    if (row) pick(row.dataset.rel);
  });

  return {
    load,
    tap,
    /** Whether the heart shows at all: you've added your Discogs key. */
    ready: () => !!dg.getToken(),
    /** What a song's heart shows: "in" (on your wantlist), "busy" (looking it up) or "add". */
    state: (song) => (busy.has(song.key) ? "busy" : onList(song) ? "in" : "add"),
    icon: () => HEART,
    onChange(fn) { onChange = fn; },
  };
}
