// Adding a song to one of your Spotify playlists with one tap: "+" puts it in the playlist you used last,
// and the message that says so has "Change" to put it in another. A song that's already in one shows a
// tick. The first time, you pick a playlist (and Spotify asks you to let the app add songs).

import * as sp from "./spotify.js";
import { prefs, idb } from "./store.js";
import { looseKey, normalize } from "./match.js";

const RECENT = 6; // playlists kept at the top of the list
const REMEMBER = 600; // songs the app added that it remembers adding
const RESUME_MS = 15 * 60e3; // how long after being sent to Spotify a song still gets added

const VERSION = /\b(remix|mix|edit|dub|version|rework|refix|instrumental|live|acoustic|demo|vip|a cappella|acapella|bootleg|remake)\b/i;
const PLAIN = /\b(original|album|single|radio|lp|full length|stereo|mono)\b.*\b(mix|version|edit)\b/i;

/**
 * The same song, whichever release of it: its title and first artist. Another version of it ("(Four Tet
 * Remix)", "- Live") is another song; a remaster or the original mix isn't. "" when it can't be told.
 */
export function sameSong(name, artists) {
  const by = normalize([].concat(artists || []).filter(Boolean)[0] || "");
  const title = looseKey(name) || normalize(name);
  if (!by || !title) return "";
  const extras = [...(name.match(/[([][^)\]]*[)\]]/g) || []), ...name.split(/\s[-–—]\s/).slice(1)];
  const version = extras.filter((x) => VERSION.test(x) && !PLAIN.test(x)).map(normalize);
  return `${by}|${title}${[...new Set(version)].map((v) => `|${v}`).join("")}`;
}

/**
 * Which playlists each song is in: a Map from its Spotify id, and from sameSong(), to a Set of playlist ids.
 * lists: [{id, at: when its songs were read, tracks: [{id, name, artists}]}].
 * added: what the app put in since, {song id: {key, in: {playlist id: when}}}; a playlist read after that knows better.
 */
export function whereSongsAre(lists, added = {}) {
  const where = new Map();
  const put = (k, list) => {
    if (!k) return;
    if (!where.has(k)) where.set(k, new Set());
    where.get(k).add(list);
  };
  const readAt = new Map();
  for (const { id, at, tracks } of lists) {
    readAt.set(id, at || 0);
    for (const t of tracks || []) {
      put(t.id, id);
      put(sameSong(t.name, t.artists), id);
    }
  }
  for (const [id, a] of Object.entries(added)) {
    for (const [list, at] of Object.entries(a.in || {})) {
      if (at <= (readAt.get(list) || 0)) continue;
      put(id, list);
      put(a.key, list);
    }
  }
  return where;
}

/** Your playlists for the list to pick from: the ones you used last first, then as Spotify has them. */
export function inOrder(lists, recent = []) {
  const rank = (p) => (recent.includes(p.id) ? recent.indexOf(p.id) : RECENT);
  return lists.filter((p) => p.readable).map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map((x) => x.p);
}

const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.5l5 5 10-11"/></svg>';
const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.5v15M4.5 12h15"/></svg>';

/**
 * app: {html, render, raw, safeUrl, plural, toast, modal, refresh: reads your playlists again if they've changed}.
 * A song here is {id, name, artists, title, artist}: Spotify's id and name for it, and what the page calls it.
 */
export function createAdder(app) {
  const { html, render, raw, safeUrl, modal } = app;
  let where = new Map();
  let onChange = () => {};
  let open = null; // the list on screen: {song, from: the playlist it was just put in (Change), busy, naming}
  let readAgainAt = 0;
  let to = ""; // the name of the playlist a tap adds to

  const recent = () => prefs.get("addTo", []) || [];
  const added = () => prefs.get("spAdded", {}) || {};
  const lists = () => inOrder(sp.cachedPlaylists() || [], recent());
  const listOf = (id) => lists().find((p) => p.id === id);
  const usual = () => recent().map(listOf).find(Boolean) || null;
  const keyOf = (song) => sameSong(song.name || song.title, song.artists?.length ? song.artists : song.artist);
  const isIn = (song) => new Set([...(where.get(song.id) || []), ...(where.get(keyOf(song)) || [])]);

  async function readWhere() {
    const mine = sp.cachedPlaylists() || [];
    const saved = await idb.getMany(mine.map((p) => `pl:${p.id}`)).catch(() => []);
    where = whereSongsAre(mine.map((p, i) => ({ id: p.id, at: saved[i]?.at, tracks: saved[i]?.tracks })), added());
    to = usual()?.name || "";
    onChange();
  }

  /** Know what's in your playlists: what's saved on the phone at once, then anything new on Spotify. */
  async function load() {
    if (!sp.isSignedIn()) return;
    await readWhere();
    if (Date.now() < readAgainAt) return;
    readAgainAt = Date.now() + 10 * 60e3;
    await app.refresh().catch(() => { readAgainAt = 0; });
    await readWhere();
  }

  /** Note a song as in a playlist (or not any more), here and for next time. */
  function note(song, list, on) {
    for (const k of [song.id, keyOf(song)].filter(Boolean)) {
      if (!where.has(k)) where.set(k, new Set());
      if (on) where.get(k).add(list);
      else where.get(k).delete(list);
    }
    const all = added();
    const mine = all[song.id] || { key: keyOf(song), in: {} };
    if (on) mine.in[list] = Date.now();
    else delete mine.in[list];
    delete all[song.id]; // the newest last
    if (Object.keys(mine.in).length) all[song.id] = mine;
    prefs.set("spAdded", Object.fromEntries(Object.entries(all).slice(-REMEMBER)));
    onChange();
  }

  const failed = (err, list) => {
    if (err.needsLogin) return app.toast("Connect Spotify again in Settings to add songs.", 6000);
    if (err.status === 403) return app.toast(`Spotify wouldn't let the app change ${list ? `“${list.name}”` : "your playlists"}.`, 6000);
    return app.toast(err.status ? err.message || "Spotify couldn't do that just now." : "Couldn't reach Spotify. Check your connection.", 6000);
  };

  /** Put a song in a playlist. It shows as done at once, and goes back if Spotify says no. */
  async function put(song, list) {
    note(song, list.id, true);
    try {
      await sp.addToPlaylist(list.id, song.id);
      prefs.set("addTo", [list.id, ...recent().filter((x) => x !== list.id)].slice(0, RECENT));
      to = list.name;
      onChange();
      return true;
    } catch (err) {
      note(song, list.id, false);
      failed(err, list);
      return false;
    }
  }

  async function takeOut(song, list) {
    note(song, list.id, false);
    try {
      await sp.removeFromPlaylist(list.id, song.id);
      return true;
    } catch (err) {
      note(song, list.id, true);
      failed(err, list);
      return false;
    }
  }

  const said = (song, list) => app.toast(html`Added to <b>${list.name}</b>`, 6000, { label: "Change", act: () => show(song, list.id) });

  /** The "+" was tapped: straight into the playlist you used last, or pick one. A tick opens the list too. */
  async function tap(song) {
    const list = usual();
    if (!sp.canAdd() || !list || isIn(song).size) return void show(song);
    if (await put(song, list)) said(song, list);
  }

  // ------------------------------------------------------------------ the list

  function show(song, from = "") {
    open = { song, from, busy: "", naming: false };
    app.hush(); // a message about another song
    draw();
    modal.hidden = false;
    if (sp.canAdd() && !sp.cachedPlaylists()) app.refresh().then(draw, (err) => { hide(); failed(err); });
  }

  function hide() {
    open = null;
    modal.hidden = true;
  }

  function draw() {
    if (!open) return;
    const { song, from, busy, naming } = open;
    const head = (tag) => html`<button class="close" data-act="close" type="button" aria-label="Close">×</button>
      <p class="muted small">${tag}</p><h2>${song.title}</h2><p class="artist">${song.artist}</p>`;
    const frame = (body, label) => render(modal, html`<div class="dialog pick" role="dialog" aria-modal="true" aria-label="${label}">${body}</div>`);
    if (!sp.canAdd()) {
      frame(html`${head("Add to a playlist")}
        <p>Spotify needs your OK before Crate Finder can add songs to your playlists. It asks once, then brings you back to this song.</p>
        <button type="button" class="primary wide" data-act="allow">Allow in Spotify</button>`, "Let Crate Finder add songs");
      return;
    }
    const mine = lists();
    const inside = isIn(song);
    const ours = added()[song.id]?.in || {};
    const rows = mine.map((p) => {
      const on = inside.has(p.id);
      const out = on && ours[p.id]; // the app only takes out what it put in
      const under = busy === p.id ? "…" : on ? (out ? "In here. Tap to take it out" : "Already in here") : app.plural(p.total, "song");
      return html`<li><button type="button" data-pl="${p.id}" class="${on ? "in" : ""}" ${on && !out || busy ? raw("disabled") : ""}
          aria-label="${on ? (out ? `Take it out of ${p.name}` : `Already in ${p.name}`) : `Add to ${p.name}`}">
        ${safeUrl(p.image) ? html`<img src="${safeUrl(p.image)}" alt="" loading="lazy">` : html`<span class="ph"></span>`}
        <span class="info"><b>${p.name}</b><small>${under}</small></span>
        <span class="mark">${raw(on ? TICK : PLUS)}</span></button></li>`;
    });
    const tag = from ? "Put it somewhere else" : inside.size ? "In your playlists" : "Add to a playlist";
    frame(html`${head(tag)}
      ${naming ? html`<form class="new-pl"><input name="name" maxlength="100" value="Crate Finder" aria-label="Name of the new playlist" autocomplete="off" enterkeyhint="done">
          <button class="primary" ${busy ? raw("disabled") : ""}>${busy === "new" ? "…" : "Create"}</button></form>`
        : html`<button type="button" class="secondary wide" data-act="new-pl">${raw(PLUS)} New playlist</button>`}
      <ul class="pl-list">${mine.length || sp.cachedPlaylists() ? rows : html`<li class="muted small">Reading your playlists…</li>`}</ul>
      ${usual() || !mine.length ? "" : html`<p class="muted small hint">After this, <b>+</b> adds straight to the one you pick.</p>`}`, tag);
  }

  async function pick(id) {
    const { song, from } = open;
    const list = listOf(id);
    if (!list || open.busy) return;
    const here = open;
    open.busy = id;
    draw();
    if (isIn(song).has(id)) {
      if (await takeOut(song, list)) app.toast(html`Taken out of <b>${list.name}</b>`);
    } else if (await put(song, list)) {
      const was = from && from !== id ? listOf(from) : null;
      if (was && added()[song.id]?.in[from]) await takeOut(song, was); // moved, not copied
      said(song, list);
    }
    if (open === here) hide();
  }

  async function create(name) {
    if (!name.trim() || open.busy) return;
    const here = open;
    open.busy = "new";
    draw();
    try {
      const list = await sp.createPlaylist(name.trim());
      here.busy = "";
      if (open === here) await pick(list.id);
      else if (await put(here.song, list)) said(here.song, list);
    } catch (err) {
      here.busy = "";
      failed(err);
      draw();
    }
  }

  modal.addEventListener("click", (e) => {
    if (!open || !e.target.closest(".pick")) {
      if (e.target === modal) open = null;
      return;
    }
    const act = e.target.closest("[data-act]")?.dataset.act;
    const row = e.target.closest("[data-pl]");
    if (act === "close") open = null; // app.js hides the card
    else if (act === "allow") {
      prefs.set("addAfter", { at: Date.now(), song: open.song });
      sp.login();
    } else if (act === "new-pl") {
      open.naming = true;
      draw();
      modal.querySelector(".new-pl input")?.select();
    } else if (row) pick(row.dataset.pl);
  });
  modal.addEventListener("submit", (e) => {
    if (!open || !e.target.matches(".new-pl")) return;
    e.preventDefault();
    create(e.target.elements.name.value);
  });

  return {
    load,
    tap,
    /** What a song's button shows: {has: it's in one of your playlists, to: where a tap puts it ("" when you'd pick)}. */
    state: (song) => ({ has: isIn(song).size > 0, to }),
    icon: (has) => (has ? TICK : PLUS),
    onChange(fn) { onChange = fn; },
    /** Back from Spotify: carry on with the song you wanted to add, if it let you. */
    resume() {
      const was = prefs.get("addAfter", null);
      prefs.del("addAfter");
      if (!was || Date.now() - was.at > RESUME_MS || !sp.canAdd()) return false;
      tap(was.song);
      return true;
    },
  };
}
