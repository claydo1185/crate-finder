// The DJs tab: tune between the DJs you follow on a radio dial, flick through their shows like records in a
// crate, and see what each show played, with every track's song on Spotify. "All tracks" is the same
// songs as one list to search and sort, each with the shows it's from.
//
// app.js hands over what the tabs share (app: the page's element, templates, the player, your shops' stock).
// Songs are looked up on Spotify only as their rows come into view, and kept on the phone.

import * as sp from "./spotify.js";
import * as pv from "./preview.js";
import * as djs from "./djs.js";
import { prefs, idb } from "./store.js";
import { recordKey, searchTerms, searchMatches } from "./match.js";
import { showsOf, songsOf, songKey, sortSongs, songText, credits, clock } from "./crate.js";
import { searchUrl as youtubeSearchUrl, watchUrl } from "./youtube.js";

const ALL = "all";
const DAY = 864e5;
const KEEP_FOUND = 180 * DAY; // a song on Spotify hardly ever goes
const KEEP_MISSING = 14 * DAY; // one that isn't there may turn up
const CHUNK = 40; // rows of "All tracks" drawn at a time
const NEAR = 4; // sleeves drawn either side of the one in front
const SORTS = [["latest", "Latest"], ["most", "Most played"], ["az", "A–Z"]];
const SPOTIFY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"/></svg>';

// YouTube's own: red, with its play triangle in white.
const YOUTUBE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M8.6 7.4h8.2v9.2H8.6z"/><path fill="#f00" d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>';

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const glide = () => (calm.matches ? "auto" : "smooth");
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const playKey = (song) => `dj:${song.key}`;

export function createDjView(app) {
  const { el, html, render, raw, safeUrl, plural } = app;
  const $ = (sel) => el.querySelector(sel);

  let pairs = []; // [{dj, data, loaded}] in your order
  let shows = []; // every DJ's, newest first
  let songs = new Map(); // song key -> song, across every DJ
  let stations = []; // [{key, name, shows, songs}]: All DJs first
  let station = null;
  let builtFrom = "";
  let view = prefs.get("djView", "shows") === "songs" ? "songs" : "shows";
  let sort = "latest";
  let query = "";
  let finds = new Map(); // record key -> [{shop, listing}]: the songs whose record one of your shops has
  let findsJob = null;
  const front = new Map(); // station key -> the key of the show at the front of its crate

  const day = (ms, long = false) => {
    const d = new Date(ms);
    const year = d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" };
    return d.toLocaleDateString(undefined, { ...(long ? { weekday: "short" } : {}), day: "numeric", month: "short", ...year });
  };
  const inShops = (song) => finds.get(recordKey(djs.asRecord(song))) || [];
  const frontShow = () => station?.shows.find((s) => s.key === front.get(station.key)) || station?.shows[0] || null;

  // ------------------------------------------------------------------ what there is to show

  /** Lay out what's been read. Returns whether anything changed. */
  function build() {
    const next = showsOf(pairs);
    const from = JSON.stringify([pairs.map((p) => [djs.key(p.dj), p.dj.name, !!p.loaded]), next.map((s) => [s.key, s.tracks.length, !!s.art, s.tracks[0].at])]);
    if (from === builtFrom) return false;
    builtFrom = from;
    shows = next;
    const every = songsOf(shows);
    songs = new Map(every.map((s) => [s.key, s]));
    stations = pairs.map(({ dj }) => {
      const theirs = shows.filter((s) => s.dj === djs.key(dj));
      // The songs themselves are shared, so a row knows every show a song's been in, whoever's it was.
      return { key: djs.key(dj), name: dj.name, shows: theirs, songs: songsOf(theirs).map((s) => ({ ...s, all: songs.get(s.key) })) };
    });
    if (pairs.length > 1) stations.unshift({ key: ALL, name: "All DJs", shows, songs: every.map((s) => ({ ...s, all: s })) });
    station = stations.find((s) => s.key === station?.key) || stations.find((s) => s.key === prefs.get("djStation")) || stations[0] || null;
    return true;
  }

  /** Come to the tab. arg: a DJ's key, to go straight to them. */
  async function open(arg = "") {
    const list = djs.list();
    const saved = await Promise.all(list.map((dj) => djs.saved(dj).catch(() => null)));
    const was = new Map(pairs.map((p) => [djs.key(p.dj), p]));
    pairs = list.map((dj, i) => ({ dj, data: saved[i], loaded: was.get(djs.key(dj))?.loaded || false }));
    const changed = build();
    if (arg && stations.some((s) => s.key === arg) && station.key !== arg) {
      station = stations.find((s) => s.key === arg);
      draw();
    } else if (changed || !$(".dial")) draw();
    else {
      settleDial();
      fan();
    }
    readShows();
    lookInShops();
    app.adder.load();
    app.wanter.load();
  }

  /** Read what's new from every DJ, drawing it as it comes. */
  function readShows(opts) {
    for (const p of pairs) {
      djs.load(p.dj, opts).catch(() => null).then((data) => {
        if (data) p.data = data;
        p.loaded = true;
        redrawSoon();
      });
    }
  }

  /** "Try again", when their shows couldn't be read. */
  function readAgain() {
    for (const p of pairs) p.loaded = false;
    if (build()) draw();
    readShows({ fresh: true });
  }

  let redrawTimer = 0;
  /** Something new came in: draw it, once your finger's off the screen. */
  function redrawSoon() {
    clearTimeout(redrawTimer);
    redrawTimer = setTimeout(() => {
      if (el.hidden) return; // drawn when you come back
      if (app.busy() || sampling || document.activeElement?.matches?.("#dj-search")) redrawSoon();
      else if (build()) draw();
    }, 250);
  }

  /** Which of these songs' records your shops have in stock, from their saved stock. */
  function lookInShops() {
    findsJob ||= app.finds().then((found) => {
      if (found === finds) return;
      finds = found;
      for (const row of el.querySelectorAll("[data-song]")) decorate(row);
      const shown = $(".show-facts");
      if (shown && frontShow()) render(shown, facts(frontShow()));
      if (view === "songs") drawSorts();
    }).catch(() => {}).finally(() => { findsJob = null; });
  }

  // ------------------------------------------------------------------ the page

  function draw() {
    if (!stations.length) {
      render(el, html`<div class="dj-pad"><header class="page-head"><h1>Your DJs</h1></header>
        <p class="empty">Follow a DJ and everything they play turns up here, show by show.</p>
        <a class="primary wide" href="#/settings">Add a DJ in Settings</a></div>`);
      return;
    }
    render(el, html`
      <h1 class="sr-only">Your DJs</h1>
      <div class="dial">
        <div class="dial-strip" role="tablist" aria-label="Your DJs">
          <div class="dial-scale">${stations.map((s) => html`<button class="station" type="button" role="tab" data-station="${s.key}"
            aria-selected="${s === station}" tabindex="${s === station ? 0 : -1}">${s.name}<small>${s.songs.length ? s.songs.length.toLocaleString() : ""}</small></button>`)}</div>
        </div>
        <i class="needle" aria-hidden="true"></i>
      </div>
      <div class="dj-bar">
        <p class="readout" aria-live="polite"></p>
        <div class="switch" role="group" aria-label="See">
          <button type="button" data-view="shows">Shows</button><button type="button" data-view="songs">All tracks</button>
        </div>
      </div>
      <div class="stage"><div id="dj-body"></div><i class="static" aria-hidden="true"></i></div>`);
    const strip = $(".dial-strip");
    strip.addEventListener("scroll", onDial, { passive: true });
    $(".static").style.backgroundImage = `url(${noise()})`;
    sizes.disconnect();
    sizes.observe(strip);
    settleDial();
    drawStation();
  }

  function drawStation() {
    for (const b of el.querySelectorAll("[data-station]")) {
      const on = b.dataset.station === station.key;
      b.setAttribute("aria-selected", on);
      b.tabIndex = on ? 0 : -1;
    }
    for (const b of el.querySelectorAll("[data-view]")) b.setAttribute("aria-pressed", b.dataset.view === view);
    const s = station;
    const reading = pairs.some((p) => !p.loaded && (s.key === ALL || djs.key(p.dj) === s.key));
    $(".readout").textContent = s.shows.length
      ? `${plural(s.songs.length, "track")} · ${plural(s.shows.length, "show")}` : reading ? "Tuning in…" : "Nothing on air";
    watch.disconnect();
    wanted.clear();
    const body = $("#dj-body");
    $(".stage").classList.toggle("tuning", !s.shows.length && reading);
    if (!s.shows.length) {
      const lost = pairs.some((p) => (s.key === ALL || djs.key(p.dj) === s.key)
        && (!p.data || p.data.error || (p.data.shows || []).some((x) => x.failed))); // couldn't be read, rather than nothing there
      render(body, reading ? html`<p class="empty">Reading their latest shows…</p>` : lost ? html`<div class="dj-pad empty">
        <p>Couldn't load ${s.key === ALL ? "your DJs' shows" : `${s.name}'s shows`}. Check your connection.</p>
        <button class="primary" data-act="again" type="button">Try again</button></div>` : html`<div class="dj-pad empty">
        <p>Nobody's posted tracklists for ${s.key === ALL ? "your DJs" : s.name} where the app can read them.</p>
        <p>Paste a link to one of their mixes, or a tracklist, and it turns up here.</p>
        <a class="primary" href="#/settings">Add one in Settings</a></div>`);
      return;
    }
    if (view === "songs") drawSongs(body);
    else drawCrate(body);
  }

  // ------------------------------------------------------------------ the dial

  let noiseUrl = "";
  /** Radio static, for the moment between two stations. */
  function noise() {
    if (noiseUrl) return noiseUrl;
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    const px = g.createImageData(128, 128);
    for (let i = 0; i < px.data.length; i += 4) {
      px.data[i] = px.data[i + 1] = px.data[i + 2] = Math.random() * 255;
      px.data[i + 3] = 255;
    }
    g.putImageData(px, 0, 0);
    return (noiseUrl = c.toDataURL());
  }

  const middle = (b) => b.offsetLeft + b.offsetWidth / 2;

  /** Put the needle on the station that's on, without moving there. */
  function settleDial() {
    const strip = $(".dial-strip");
    const b = strip?.querySelector("[aria-selected=true]");
    if (b) strip.scrollTo({ left: middle(b) - strip.clientWidth / 2, behavior: "instant" });
  }
  const sizes = new ResizeObserver(() => {
    if (el.hidden) return;
    settleDial();
    toFront(frontShow(), "instant");
  });

  let dialFrame = 0;
  /** The dial moved: static rises between stations, and halfway across the next one comes in under it. */
  function onDial() {
    dialFrame ||= requestAnimationFrame(() => {
      dialFrame = 0;
      const strip = $(".dial-strip");
      if (!strip || el.hidden) return;
      const at = strip.scrollLeft + strip.clientWidth / 2;
      const tabs = [...strip.querySelectorAll("[data-station]")];
      const mids = tabs.map(middle);
      let i = 0;
      mids.forEach((m, j) => { if (Math.abs(m - at) < Math.abs(mids[i] - at)) i = j; });
      const beside = mids[i + (at > mids[i] ? 1 : -1)];
      const off = beside === undefined ? 0 : Math.min(1, Math.abs(at - mids[i]) / (Math.abs(beside - mids[i]) / 2));
      $(".stage").style.setProperty("--static", off < 0.08 ? 0 : off.toFixed(2));
      if (tabs[i].dataset.station !== station.key) {
        station = stations.find((s) => s.key === tabs[i].dataset.station);
        prefs.set("djStation", station.key);
        drawStation();
      }
    });
  }

  function tuneTo(key) {
    const strip = $(".dial-strip");
    const b = strip?.querySelector(`[data-station="${CSS.escape(key)}"]`);
    if (b) strip.scrollTo({ left: middle(b) - strip.clientWidth / 2, behavior: glide() });
  }

  // ------------------------------------------------------------------ the crate

  /** A show without artwork gets a sleeve set in type: its date, big. */
  function sleeveFace(s) {
    const d = new Date(s.date);
    const tag = html`<span class="tag">${station.key === ALL ? html`<b>${s.djName}</b>` : ""}${day(s.date)}</span>`;
    if (safeUrl(s.art)) return html`<span class="face"><img src="${safeUrl(s.art)}" alt="" loading="lazy" draggable="false">${tag}</span>`;
    return html`<span class="face type ${s.source}"><b>${d.getDate()}</b><span>${d.toLocaleDateString(undefined, { month: "long" })}</span>${tag}</span>`;
  }

  function drawCrate(body) {
    render(body, html`
      <div class="crate" aria-label="Shows, newest first"><ol>${station.shows.map((s) => html`<li class="slot" data-slot="${s.key}">
        <button class="sleeve" type="button" aria-label="${s.name}, ${day(s.date)}, ${plural(s.tracks.length, "track")}">
          <i class="disc" aria-hidden="true"></i>${sleeveFace(s)}</button></li>`)}</ol></div>
      <div class="show dj-pad"></div>`);
    $(".crate").addEventListener("scroll", onCrate, { passive: true });
    toFront(frontShow(), "instant");
    fan();
    drawShow(frontShow());
  }

  function toFront(show, behavior = glide()) {
    const crate = $(".crate");
    const slot = show && crate?.querySelector(`[data-slot="${CSS.escape(show.key)}"]`);
    if (slot) crate.scrollTo({ left: middle(slot) - crate.clientWidth / 2, behavior });
  }

  /** Stand the sleeves: the middle one faces you with its record slid out, those beside it lean away. */
  function fan() {
    const crate = $(".crate");
    const slots = crate ? [...crate.querySelectorAll(".slot")] : [];
    if (!slots.length) return -1;
    const at = crate.scrollLeft + crate.clientWidth / 2;
    const [first, step] = [middle(slots[0]), slots[0].offsetWidth];
    const i = clamp(Math.round((at - first) / step), 0, slots.length - 1);
    slots.forEach((slot, j) => {
      const near = Math.abs(j - i) <= NEAR;
      slot.classList.toggle("near", near);
      slot.classList.toggle("front", j === i);
      if (!near) return;
      const off = (first + j * step - at) / step;
      const lean = clamp(off, -1, 1);
      slot.style.cssText = `--lean:${lean.toFixed(3)};--away:${Math.abs(lean).toFixed(3)};--out:${clamp(1 - Math.abs(off) * 1.8, 0, 1).toFixed(3)};z-index:${100 - Math.round(Math.abs(off) * 10)}`;
    });
    return i;
  }

  let crateFrame = 0;
  let landed = 0;
  function onCrate() {
    crateFrame ||= requestAnimationFrame(() => {
      crateFrame = 0;
      const i = fan();
      const show = station.shows[i];
      if (!show) return;
      front.set(station.key, show.key);
      clearTimeout(landed); // its tracks once the crate stops, not for every sleeve that flies past
      landed = setTimeout(() => {
        if ($(".show")?.dataset.show !== show.key && frontShow() === show) drawShow(show);
      }, 110);
    });
  }

  // ------------------------------------------------------------------ a show

  function facts(s) {
    const here = new Set(s.tracks.map(songKey).filter((k) => inShops(songs.get(k)).length)).size;
    if (s.running) { // records they post one at a time
      return html`${station.key === ALL ? html`<b>${s.djName}</b> · ` : ""}Latest ${day(s.date)} · ${plural(new Set(s.tracks.map(songKey)).size, "record")}${
        here ? html` · <b class="lit">${here} in your shops</b>` : ""}<br><span class="fan-note">The records they've posted on ${s.link?.label || "their page"}, newest first.</span>`;
    }
    return html`${station.key === ALL ? html`<b>${s.djName}</b> · ` : ""}${day(s.date, true)} · ${plural(new Set(s.tracks.map(songKey)).size, "track")}${
      here ? html` · <b class="lit">${here} in your shops</b>` : ""}${s.genres.length ? html`<br>${s.genres.join(" / ")}` : ""}${
      s.fans ? html`<br><span class="fan-note">Songs fans added to their Spotify playlists after it, so only some of the show: ${
        s.fans.map((f, i) => html`${i ? ", " : ""}<a href="${safeUrl(f.url)}" target="_blank" rel="noopener" title="${f.owner ? `By ${f.owner}` : ""}">${f.name.trim() || f.owner}</a>`)}</span>` : ""}`;
  }

  const songsIn = (s) => [...new Set(s.tracks.map(songKey))].map((k) => songs.get(k));

  function drawShow(s) {
    const box = $(".show");
    if (!box || !s) return;
    box.dataset.show = s.key;
    watch.disconnect();
    wanted.clear();
    render(box, html`
      <header class="show-head">
        <h2>${s.name}</h2>
        <p class="show-facts">${facts(s)}</p>
        <div class="show-acts">
          ${canPlayShows() ? html`<button class="primary" type="button" data-act="play-show"></button>` : ""}
          <button class="nonstop" type="button" data-act="${s.video ? "set" : "nonstop"}"></button>
          <button class="secondary" type="button" data-act="sample"></button>
          ${s.link ? html`<a class="secondary" href="${safeUrl(s.link.href)}" target="_blank" rel="noopener">${s.link.label} ↗</a>` : ""}
        </div>
      </header>
      <ol class="tracks">${songsIn(s).map((song) => row(song, s))}</ol>`);
    watchRows(box);
    playing();
    setTimeout(() => { if (!el.hidden) pv.readyPlayer(); }, 800); // so videos start on the tap, once the page itself has loaded
  }

  /**
   * The shows a song's in, as links to them: "3 Dec", with whose it was when that isn't already clear.
   * named: each on its own line with the show's name.
   */
  function from(song, plays, skipDj = "", named = false) {
    const shown = plays.slice(0, 3);
    return html`${shown.map((p) => {
      const who = p.show.djName !== skipDj && !(named && p.show.name.toLowerCase().includes(p.show.djName.toLowerCase())) ? p.show.djName : "";
      return html`<button class="from ${named ? "named" : ""}" type="button" data-goto="${p.show.key}" data-track="${song.key}"
        aria-label="Go to ${p.show.name}, ${day(p.show.date)}">${named ? html`<b>${day(p.show.date)}</b> ${who ? `${who}, ` : ""}${p.show.name}` : `${who} ${day(p.show.date)}`}</button>`;
    })}${plays.length > shown.length ? html`<span>+${plays.length - shown.length} more</span>` : ""}`;
  }

  /** A track. inShow: the show it's listed under, if it is; its other shows are then "also". */
  function row(song, inShow = null) {
    const whole = song.all || song;
    const here = inShow && whole.plays.find((p) => p.show === inShow);
    const into = here?.at;
    const at = clock(into);
    const others = whole.plays.filter((p) => p.show !== inShow);
    const only = inShow?.djName || (station.key === ALL ? "" : station.name);
    return html`<li class="trk" data-song="${song.key}">
      <button class="cover" type="button" data-play="${playKey(song)}" aria-label="Play a preview of ${song.title}">
        <span class="ph"></span><span class="pi" aria-hidden="true">▶</span></button>
      <div class="what"><b class="t">${song.title}</b><span class="a">${song.artist}</span>
        <div class="m">${here?.added ? html`<a href="${safeUrl(here.post)}" target="_blank" rel="noopener" aria-label="Their post of it, ${day(here.added)}">Posted ${day(here.added)} ↗</a>`
          : !at ? "" : !inShow.video ? html`<span>${at}</span>`
          : html`<button class="when" type="button" data-set="${inShow.key}" data-into="${into}" aria-label="Play the set from ${song.title}, ${at} in">▶ ${at}</button>`}${others.length ? html`${inShow ? html`<span>Also</span>` : ""}${
          !inShow && others.length > 1 ? html`<b class="times">Played ${others.length} times</b>` : ""}${from(song, others, only, !inShow)}` : ""}</div></div>
      <div class="ways"><button class="want" type="button" data-act="want" hidden></button><button class="add" type="button" data-act="add" hidden></button>
        <a class="sp" target="_blank" rel="noopener" data-sp></a></div>
    </li>`;
  }

  /** Fill in what's found out about a track after it's drawn: its cover, its song on Spotify, the shops that have it. */
  function decorate(rowEl) {
    const song = songs.get(rowEl.dataset.song);
    if (!song) return;
    const hit = found.get(song.key);
    const img = safeUrl(hit?.image);
    if (img && !rowEl.querySelector("img")) {
      const pic = document.createElement("img");
      pic.alt = "";
      pic.onload = () => rowEl.querySelector(".ph")?.replaceWith(pic);
      pic.src = img;
    }
    const a = rowEl.querySelector("[data-sp]");
    // On Spotify; else a video to play here, or a search on YouTube once that's found none; "ask": not looked up yet.
    const state = hit ? "yes" : hit !== null ? "ask" : noVideo.has(song.key) ? "search" : "video";
    if (state === "video") pv.readyPlayer(); // so it starts on the tap
    if (a.dataset.sp !== state) {
      a.dataset.sp = state;
      const youtube = state === "video" || state === "search";
      a.href = youtube ? youtubeSearchUrl(song.artist, song.title) : app.spotifyLink(target(song), hit || null).href;
      a.setAttribute("aria-label", { yes: `Play ${song.title} on Spotify`, ask: `Search Spotify for ${song.title}`,
        video: `Play ${song.title}'s YouTube video here`, search: `Search YouTube for ${song.title}` }[state]);
      render(a, raw(youtube ? YOUTUBE_ICON : SPOTIFY_ICON));
    }
    const plus = rowEl.querySelector(".add");
    plus.hidden = !hit || !sp.isSignedIn();
    if (!plus.hidden) {
      const { has, to } = app.adder.state(addable(song));
      const now = has ? "in" : "add";
      if (plus.dataset.add !== now) {
        if (plus.dataset.add === "add") plus.classList.add("done"); // it's just gone in
        plus.dataset.add = now;
        render(plus, raw(app.adder.icon(has)));
      }
      plus.setAttribute("aria-label", has ? `${song.title} is in your playlists` : `Add ${song.title} to ${to || "a playlist"}`);
    }
    const heart = rowEl.querySelector(".want");
    heart.hidden = !app.wanter.ready();
    if (!heart.hidden) {
      const now = app.wanter.state(wantable(song));
      if (heart.dataset.want !== now) {
        if (heart.dataset.want === "busy" && now === "in") heart.classList.add("done"); // it's just gone on
        heart.dataset.want = now;
        if (!heart.firstChild) render(heart, raw(app.wanter.icon()));
      }
      heart.setAttribute("aria-label", now === "in" ? `${song.title} is on your Discogs wantlist` : now === "busy" ? `Looking for ${song.title} on Discogs`
        : `Add ${song.title} to your Discogs wantlist`);
    }
    const here = inShops(song);
    let tag = rowEl.querySelector(".stock");
    if (!here.length) tag?.remove();
    else if (!tag) {
      const names = new Set(here.map((x) => x.shop.name));
      tag = document.createElement("button");
      tag.type = "button";
      tag.className = "stock";
      tag.dataset.act = "stock";
      tag.textContent = names.size > 1 ? `In ${names.size} of your shops` : `${app.price(here[0].listing.price)} at ${here[0].shop.name}`;
      rowEl.querySelector(".what").append(tag);
    }
  }

  // ------------------------------------------------------------------ all tracks

  let listed = []; // what "All tracks" is showing, and how much of it is drawn
  let drawn = 0;

  function drawSongs(body) {
    render(body, html`
      <div class="dig"><div class="dj-pad">
        <input type="search" id="dj-search" value="${query}" placeholder="Find a track, artist or show" aria-label="Find a track, artist or show"
          enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false">
        <div class="chips" role="group" aria-label="Order"></div></div></div>
      <div class="dj-pad"><p class="muted small dig-note" role="status"></p><ol class="tracks long"></ol><p class="more-rows"></p></div>`);
    drawSorts();
    drawList();
  }

  function drawSorts() {
    const box = $(".dig .chips");
    if (!box) return;
    const here = station.songs.filter((s) => inShops(s).length).length;
    if (!here && sort === "shops") sort = "latest";
    const chip = (k, label, n = 0) => html`<button class="chip ${sort === k ? "on" : ""}" type="button" data-sort="${k}"
      aria-pressed="${sort === k}">${label}${n ? html` <small>${n}</small>` : ""}</button>`;
    const [latest, ...rest] = SORTS.map(([k, label]) => chip(k, label));
    render(box, html`${latest}${here ? chip("shops", "In your shops", here) : ""}${rest}`);
  }

  function drawList() {
    const list = $(".tracks.long");
    if (!list) return;
    watch.disconnect();
    wanted.clear();
    const terms = searchTerms(query);
    const some = station.songs.filter((s) => (!terms.length || searchMatches(songText(s), terms)) && (sort !== "shops" || inShops(s).length));
    listed = sortSongs(some, sort);
    drawn = 0;
    const often = listed.filter((s) => s.plays.length > 1).length;
    $(".dig-note").textContent = query && !listed.length ? `Nothing by that name in ${station.key === ALL ? "your DJs'" : `${station.name}'s`} shows.`
      : query ? `${plural(listed.length, "track")} found`
        : sort === "most" ? (often ? `${plural(often, "track")} played more than once` : "Nothing played twice yet") : "";
    list.textContent = "";
    moreRows();
  }

  function moreRows() {
    const list = $(".tracks.long");
    if (!list || drawn >= listed.length) return;
    const part = listed.slice(drawn, drawn + CHUNK);
    let last = drawn ? listed[drawn - 1].plays[0].show : null;
    const box = document.createElement("ol");
    render(box, part.map((s) => {
      const show = s.plays[0].show;
      const head = sort === "latest" && show !== last ? html`<li class="under"><button type="button" data-goto="${show.key}">
        <b>${day(show.date)}</b> <span>${show.name}</span><i aria-hidden="true">→</i></button></li>` : "";
      last = show;
      return html`${head}${row(s, sort === "latest" ? show : null)}`;
    }));
    const rows = [...box.children];
    list.append(...rows);
    drawn += part.length;
    for (const r of rows) if (r.dataset.song) watchRow(r);
    playing();
    if (drawn < listed.length) watch.observe($(".more-rows"));
    else watch.unobserve($(".more-rows"));
  }

  // ------------------------------------------------------------------ songs on Spotify, as their rows come into view

  const found = new Map(); // song key -> {id, name, image}, or null when Spotify hasn't got it
  const noVideo = new Set(); // songs that turned out to have no video to play here
  const wanted = new Set(); // songs in view that haven't been looked up
  const failures = new Map(); // song key -> times asking Spotify failed in a row
  let looking = 0;
  let pausedUntil = 0;

  const watch = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.target.matches(".more-rows")) {
        if (e.isIntersecting) {
          watch.unobserve(e.target); // asked for again once there's more below
          moreRows();
        }
        continue;
      }
      const k = e.target.dataset.song;
      if (!e.isIntersecting) wanted.delete(k); // scrolled past before its turn
      else if (found.has(k)) watch.unobserve(e.target);
      else wanted.add(k);
    }
    clearTimeout(lookTimer);
    lookTimer = setTimeout(lookForWanted, 120);
  }, { root: el, rootMargin: "250px 0px" });
  let lookTimer = 0;

  function watchRow(r) {
    decorate(r);
    if (!found.has(r.dataset.song) && sp.isSignedIn()) watch.observe(r);
  }
  const watchRows = (box) => box.querySelectorAll("[data-song]").forEach(watchRow);

  /** What's kept on the phone about a song: its hit, or undefined when it's not known or too old to trust. */
  async function saved(song) {
    const kept = await idb.get(`song:${song.key}`).catch(() => null);
    if (!kept || Date.now() - kept.at > (kept.hit ? KEEP_FOUND : KEEP_MISSING)) return undefined;
    return kept.hit ?? null;
  }

  function learnt(song, hit) {
    found.set(song.key, hit);
    for (const r of el.querySelectorAll(`[data-song="${CSS.escape(song.key)}"]`)) decorate(r);
    return hit;
  }

  /** A song on Spotify: {id, name, image}, or null when it isn't there. Kept on the phone. */
  async function lookUp(song) {
    if (found.has(song.key)) return found.get(song.key);
    const kept = await saved(song);
    if (kept !== undefined) return learnt(song, kept);
    const track = await sp.findTrack({ isrc: song.isrc, song: song.title, artist: credits(song.artist) });
    const hit = track && { id: track.id, name: track.name, image: track.image };
    await idb.set(`song:${song.key}`, { at: Date.now(), hit }).catch(() => {});
    return learnt(song, hit);
  }

  // When Spotify asks for a rest it's kept to, even after the app is closed: asking again before then
  // only makes the rest longer.
  const restUntil = () => Math.max(pausedUntil, prefs.get("spotifyRestUntil") || 0);
  let restTimer = 0;
  let restSaid = 0;

  /** Say once why songs aren't being found, when the rest is long enough to notice. */
  function sayResting() {
    const until = restUntil();
    if (!Number.isFinite(until) || until - Date.now() < 60e3 || restSaid === until || el.hidden) return;
    restSaid = until;
    const at = new Date(until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    app.toast(`Spotify has asked Crate Finder to slow down, so songs will be looked for again from ${at}. Tapping a song still searches Spotify for it.`, 9000);
  }

  async function lookForWanted() {
    if (el.hidden || !wanted.size) return;
    if (Date.now() < restUntil()) {
      // Resting: what's kept on the phone still shows; the rest waits.
      for (const k of [...wanted]) {
        const song = songs.get(k);
        const kept = song && !found.has(k) ? await saved(song) : undefined;
        if (kept !== undefined) {
          wanted.delete(k);
          learnt(song, kept);
        }
      }
      sayResting();
      clearTimeout(restTimer);
      if (restUntil() !== Infinity) restTimer = setTimeout(lookForWanted, restUntil() - Date.now() + 50);
      return;
    }
    // One at a time, a moment apart: Spotify refuses an app that asks too often, for everyone using it.
    while (looking < 1 && wanted.size && Date.now() >= restUntil() && !el.hidden) {
      const [k] = wanted;
      wanted.delete(k);
      looking += 1;
      lookUp(songs.get(k)).then(() => failures.delete(k), (err) => {
        if (err.needsLogin && !sp.isSignedIn()) { // signed out: nothing to ask until you connect again
          pausedUntil = Infinity;
          return;
        }
        // Spotify wants a rest, or couldn't be reached (a weak signal, a sign-in still being renewed):
        // the buttons search for the song until it's asked again.
        const tries = (failures.get(k) || 0) + 1;
        failures.set(k, tries);
        const rest = err.status === 429 ? Math.max(err.retryAfter || 0, 5) * 1000 : Math.min(5000 * 2 ** tries, 120e3);
        if (err.status === 429) prefs.set("spotifyRestUntil", Math.max(prefs.get("spotifyRestUntil") || 0, Date.now() + rest));
        else if (err.needsLogin) pausedUntil = Date.now() + rest;
        if (tries > 6 && err.status !== 429) return; // it keeps failing: leave it to the button
        if (err.status === 429) wanted.add(k); // asked again once the rest is over
        else setTimeout(() => {
          if (!found.has(k)) wanted.add(k);
          lookForWanted();
        }, rest + 50);
      }).finally(() => setTimeout(() => {
        looking -= 1;
        lookForWanted();
      }, 350));
    }
  }

  // ------------------------------------------------------------------ playing

  /** What to play for a song, as app.js's player takes it. */
  function target(song) {
    const hit = found.get(song.key);
    return { song: song.title, songArtists: credits(song.artist), title: "", artist: song.artist, listing: inShops(song)[0]?.listing,
      byName: true, notOnSpotify: hit === null, ...(hit ? { id: hit.id, name: hit.name } : {}) };
  }

  /** A song found on Spotify, as the "+" button takes it. */
  function addable(song) {
    const hit = found.get(song.key);
    return { id: hit.id, name: hit.name, artists: credits(song.artist), title: song.title, artist: song.artist };
  }
  app.adder.onChange(() => { for (const r of el.querySelectorAll("[data-song]")) decorate(r); });

  /** A song as the heart (your Discogs wantlist) takes it. */
  const wantable = (song) => ({ key: song.key, title: song.title, artist: song.artist, album: song.album || "" });
  app.wanter.onChange(() => { for (const r of el.querySelectorAll("[data-song]")) decorate(r); });

  const canPlayShows = () => sp.isSignedIn() && sp.canPlay() && !prefs.get("spotifyNoPremium");

  let sampling = null; // {show, songs, i, heard}: playing a show's previews one after another
  let gathering = null; // the show whose songs are being found, to play on Spotify

  /** Hear a show quickly: 30 seconds of each track Deezer has, one after another. Call from the tap. */
  function sample(show) {
    pv.unlock();
    if (app.nowPlaying().via === "spotify") sp.pause().catch(() => {});
    sampling = { show, songs: songsIn(show), i: -1, heard: 0 };
    nextSample();
  }

  const previewOf = (song) => pv.findPreview({ song: song.title, artist: credits(song.artist) });

  async function nextSample() {
    const me = sampling;
    if (!me) return;
    while (++me.i < me.songs.length) {
      const song = me.songs[me.i];
      me.key = playKey(song);
      app.setPlaying(me.key, "loading");
      try {
        const hit = await previewOf(song);
        if (sampling !== me) return; // you stopped it, or tapped something else
        if (!hit) continue;
        await pv.play(hit.url);
        if (sampling !== me) return;
        me.heard += 1;
        app.setPlaying(me.key, "preview");
        const r = $(`.trk[data-song="${CSS.escape(song.key)}"]`);
        if (r && !app.busy()) r.scrollIntoView({ block: "nearest", behavior: glide() });
        if (me.songs[me.i + 1]) previewOf(me.songs[me.i + 1]).catch(() => {}); // ready for when this one ends
        return;
      } catch (err) {
        if (sampling !== me) return;
        sampling = null;
        app.setPlaying("", "");
        app.toast(err.name === "NotAllowedError" ? "Tap Sample again to play it." : err.message || "Couldn't play the previews.");
        return;
      }
    }
    sampling = null;
    app.setPlaying("", "");
    app.toast(me.heard ? "That's the whole show." : "Deezer has no previews of this show's tracks.");
  }

  // Non-stop: a show's songs in full, one after another, from YouTube. (Not mixed together, and not with
  // Spotify's: neither allows it.) The next song's video is found while this one plays, so it follows at once.
  let run = null; // {show, songs, key, i, heard, unasked, ahead, moving}

  /** Play a show non-stop. Call from the tap. */
  function playNonstop(show) {
    if (app.nowPlaying().via === "spotify") sp.pause().catch(() => {});
    else pv.stop();
    pv.allowVideo(); // now, while it's still the tap: phones only let a tap start sound
    sampling = null;
    run = { show, songs: songsIn(show), key: `run:${show.key}`, i: -1, heard: 0, unasked: 0, ahead: null, moving: false };
    app.setPlaying(run.key, "loading");
    nextInRun();
  }

  /** The first song with a video, from the i-th on: {i, video}, or null when there are none (or nobody can be asked). */
  async function findInRun(me, i) {
    for (; i < me.songs.length; i++) {
      const song = me.songs[i];
      const video = await app.videoFor(target(song)).catch(() => undefined);
      if (run !== me) return null;
      if (video) {
        me.unasked = 0;
        return { i, video };
      }
      if (video === undefined) {
        if (++me.unasked >= 3) return null; // no connection, or Discogs needs a rest
        continue;
      }
      noVideo.add(song.key);
      for (const r of el.querySelectorAll(`[data-song="${CSS.escape(song.key)}"]`)) decorate(r);
    }
    return null;
  }

  async function nextInRun() {
    const me = run;
    if (!me || me.moving) return;
    me.moving = true;
    for (;;) {
      const hit = await (me.ahead || findInRun(me, me.i + 1));
      me.ahead = null;
      if (run !== me) return;
      if (!hit) return void endRun(me);
      const song = me.songs[hit.i];
      me.i = hit.i;
      me.key = playKey(song);
      app.setPlaying(me.key, "preview");
      const r = $(`.show .trk[data-song="${CSS.escape(song.key)}"]`);
      const started = await pv.playVideo(hit.video, { name: song.title, artist: credits(song.artist)[0], run: { at: hit.i + 1, of: me.songs.length, skip: nextInRun } });
      if (run !== me) return;
      if (started === "refused") { // the song's next best video, or the next song
        await pv.refuseVideo(hit.video.id);
        me.ahead = findInRun(me, hit.i);
        continue;
      }
      if (r && !el.hidden && !app.busy()) r.scrollIntoView({ block: "nearest", behavior: glide() });
      if (!started) app.toast("Tap the video to start. The rest follow by themselves.", 6000);
      else if (!me.heard) app.pocketTip();
      me.heard += 1;
      me.ahead = findInRun(me, hit.i + 1);
      break;
    }
    me.moving = false;
  }

  let set = null; // {show, key, now}: playing a set's own video, as the DJ mixed it; now: the song it's got to

  /** Play a set's video from some seconds in, or move to there if it's playing. Call from the tap. */
  async function playSet(show, from = 0, rowEl = null) {
    if (set?.show.key === show.key && pv.seekVideo(show.video, from)) return;
    if (app.nowPlaying().via === "spotify") sp.pause().catch(() => {});
    else pv.stop();
    pv.allowVideo(); // now, while it's still the tap: phones only let a tap start sound
    sampling = null;
    run = null;
    const me = { show, key: `set:${show.key}`, now: "" };
    set = me;
    app.setPlaying(me.key, "preview");
    const started = await pv.playVideo({ id: show.video, title: show.name, start: from }, { artist: show.djName });
    if (set !== me) return;
    if (pv.videoOpen()) rowEl?.scrollIntoView({ block: "nearest", behavior: glide() }); // the player may have covered it
    if (started === "refused") {
      pv.stop();
      app.setPlaying("", "");
      app.toast("YouTube only plays that one on its own site.", 7000, { href: `${watchUrl(show.video)}&t=${Math.floor(from)}`, label: "Open YouTube" });
    } else if (!started) app.toast("Tap the video to start the set.", 5000);
    else app.pocketTip();
  }

  /** How far the video's got: marks the song the set is on. */
  function progress(seconds) {
    if (!set || el.hidden) return;
    const on = set.show.tracks.findLast((t) => t.at != null && t.at <= seconds + 0.5);
    const now = on ? songKey(on) : "";
    if (now === set.now) return;
    set.now = now;
    markSong();
  }

  function markSong() {
    const here = frontShow();
    for (const r of el.querySelectorAll(".trk")) {
      const on = !!set?.now && r.dataset.song === set.now && (view === "songs" || here?.key === set.show.key);
      r.classList.toggle("now", on);
      if (on) r.setAttribute("aria-current", "true");
      else r.removeAttribute("aria-current");
    }
  }

  function endRun(me) {
    run = null;
    pv.stop();
    app.setPlaying("", "");
    if (me.unasked >= 3) app.toast(me.heard ? "Couldn't look for the next song's video. Tap Non-stop to try again." : "Couldn't look for videos just now. Try again in a minute.", 7000);
    else if (!me.heard) app.toast(`No videos found that play here.${app.moreVideos()}`, 7000);
    else app.toast(`That's the show: ${me.heard} of ${plural(me.songs.length, "track")} played.${me.heard < me.songs.length ? app.moreVideos() : ""}`, 7000);
  }

  /** A preview or a video ended by itself. Returns true when another follows it. */
  function ended() {
    if (run) {
      nextInRun();
      return true;
    }
    if (!sampling || sampling.i >= sampling.songs.length - 1) return false;
    nextSample();
    return true;
  }

  /** Play everything from a show that's on Spotify, on your Spotify app. */
  async function playShow(show) {
    if (gathering) return;
    gathering = { show, done: 0 };
    const list = songsIn(show);
    playing();
    const ids = [];
    let failed = null;
    const queue = list.map((song, i) => [song, i]);
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (queue.length && !failed) {
        const [song, i] = queue.shift();
        const hit = await lookUp(song).catch((err) => { failed = err; });
        if (hit) ids[i] = hit.id;
        gathering.done += 1;
        playing();
      }
    }));
    gathering = null;
    const uris = ids.filter(Boolean).map((id) => `spotify:track:${id}`);
    const first = uris.length ? { href: `https://open.spotify.com/track/${uris[0].slice(14)}`, label: "Open the first one" } : null;
    try {
      if (failed && !uris.length) throw failed;
      if (!uris.length) app.toast("None of this show's tracks are on Spotify.");
      else {
        pv.stop();
        if (await sp.playAll(uris)) {
          app.setPlaying(`show:${show.key}`, "spotify");
          app.toast(`Playing ${uris.length} of ${plural(list.length, "track")} on Spotify.`);
        } else app.toast("Open Spotify, then tap again to play the whole show.", 8000, first);
      }
    } catch (err) {
      app.spotifyTrouble(err, first);
    }
    playing();
  }

  /** Show what's playing: its row, its show's record turning, and the show's buttons. */
  function playing() {
    const now = app.nowPlaying();
    if (sampling && now.key !== sampling.key) sampling = null;
    if (run && now.key !== run.key) run = null; // you stopped it, or played something else
    if (set && now.key !== set.key) set = null;
    markSong();
    for (const c of el.querySelectorAll(".trk .cover")) {
      const state = c.dataset.play === now.key ? now.via : "";
      if ((c.dataset.state || "") === state) continue;
      c.dataset.state = state;
      c.className = `cover ${state ? `playing ${state}` : ""}`;
      c.style.removeProperty("--played");
      c.parentElement.classList.toggle("on", !!state); // its "+" lights up
      c.querySelector(".pi").textContent = state === "loading" ? "…" : state ? "■" : "▶";
      c.setAttribute("aria-label", `${state ? "Stop" : "Play a preview of"} ${songs.get(c.dataset.play.slice(3))?.title || ""}`);
    }
    const song = now.via && now.via !== "loading" && now.key.startsWith("dj:") ? songs.get(now.key.slice(3)) : null;
    const on = new Set(now.key.startsWith("show:") ? [now.key.slice(5)] : sampling || run || set ? [(sampling || run || set).show.key] : (song?.plays || []).map((p) => p.show.key));
    for (const slot of el.querySelectorAll(".slot")) slot.classList.toggle("turning", on.has(slot.dataset.slot));
    const s = frontShow();
    const all = $("[data-act=play-show]");
    if (all && s) {
      const on = now.key === `show:${s.key}`;
      render(all, gathering?.show === s ? `Finding ${gathering.done} of ${songsIn(s).length}…` : html`${raw(SPOTIFY_ICON)}${on ? "Pause" : "Play all"}`);
      all.setAttribute("aria-label", on ? "Pause Spotify" : `Play ${s.name} on Spotify`);
      all.disabled = !!gathering;
    }
    const taste = $("[data-act=sample]");
    if (taste && s) taste.textContent = sampling?.show === s ? "■ Stop" : "▶ Sample";
    const through = $("[data-act=nonstop]");
    if (through && s) {
      const mine = run?.show === s;
      render(through, mine ? (now.via === "loading" ? "Finding…" : "■ Stop") : html`${raw(YOUTUBE_ICON)}Non-stop`);
      through.setAttribute("aria-label", mine ? "Stop" : `Play ${s.name} non-stop, in full, from YouTube`);
    }
    const whole = $("[data-act=set]");
    if (whole && s) {
      const mine = set?.show.key === s.key; // the show's laid out again when more has been read
      render(whole, mine ? "■ Stop" : html`${raw(YOUTUBE_ICON)}Play the set`);
      whole.setAttribute("aria-label", mine ? "Stop" : `Play ${s.name} on YouTube, here`);
    }
  }

  // ------------------------------------------------------------------ taps

  /** Go to a show in the crate; song: the one to point out there. */
  function goTo(showKey, song = "") {
    const show = shows.find((s) => s.key === showKey);
    if (!show) return;
    const there = station.key === ALL || station.key === show.dj ? station : stations.find((s) => s.key === show.dj);
    front.set(there.key, show.key);
    view = "shows";
    prefs.set("djView", view);
    station = there;
    prefs.set("djStation", station.key);
    drawStation();
    settleDial();
    const r = song && $(`.show [data-song="${CSS.escape(song)}"]`);
    if (r) {
      r.classList.add("found");
      r.scrollIntoView({ block: "center", behavior: "instant" });
    } else el.scrollTo({ top: 0 });
  }

  el.addEventListener("click", (e) => {
    const hit = (sel) => e.target.closest(sel);
    const at = hit("[data-station]");
    if (at) return void tuneTo(at.dataset.station);
    const see = hit("[data-view]");
    if (see) {
      if (view === see.dataset.view) return;
      view = see.dataset.view;
      prefs.set("djView", view);
      return void drawStation();
    }
    const order = hit("[data-sort]");
    if (order) {
      sort = order.dataset.sort;
      drawSorts();
      drawList();
      return;
    }
    const to = hit("[data-goto]");
    if (to) return void goTo(to.dataset.goto, to.dataset.track);
    const when = hit("[data-set]");
    if (when) {
      const show = shows.find((x) => x.key === when.dataset.set);
      return void (show && playSet(show, Number(when.dataset.into), when.closest(".trk")));
    }
    const sleeve = hit(".sleeve");
    if (sleeve) { // one at the side comes to the front; the one in front plays
      const show = station.shows.find((s) => s.key === sleeve.parentElement.dataset.slot);
      if (show !== frontShow()) toFront(show);
      else if (sleeve.parentElement.classList.contains("turning")) app.stopPlaying();
      else sample(show);
      return;
    }
    const act = hit("[data-act]")?.dataset.act;
    const s = frontShow();
    if (act === "again") return void readAgain();
    if (act === "sample") return void (sampling?.show === s ? app.stopPlaying() : sample(s));
    if (act === "nonstop") return void (run?.show === s ? app.stopPlaying() : playNonstop(s));
    if (act === "set") return void (set?.show.key === s.key ? app.stopPlaying() : playSet(s));
    if (act === "play-show") return void (app.nowPlaying().key === `show:${s.key}` ? app.stopPlaying() : playShow(s));
    const song = songs.get(hit("[data-song]")?.dataset.song);
    if (!song) return;
    if (act === "add") return void (found.get(song.key) && app.adder.tap(addable(song)));
    if (act === "want") return void app.wanter.tap(wantable(song));
    if (act === "stock") return void app.showStock(song, inShops(song), target(song));
    if (hit("[data-play]")) return void app.tapCover(playKey(song), target(song));
    const a = hit("[data-sp]");
    if (!a || a.dataset.sp === "search") return; // its link opens YouTube
    e.preventDefault();
    e.stopPropagation(); // not also the page's own handler for links to Spotify and YouTube
    if (a.dataset.sp === "video") playVideo(song, a.closest(".trk"));
    else app.playOnSpotify(playKey(song), target(song));
  });

  /** Play a song's video in the player above the tabs. When it has none, its button searches YouTube from then on. */
  async function playVideo(song, rowEl) {
    sampling = null;
    if (await app.tapVideo(playKey(song), target(song))) {
      if (pv.videoOpen()) rowEl.scrollIntoView({ block: "nearest", behavior: glide() }); // the player may have covered it
      return;
    }
    noVideo.add(song.key);
    for (const r of el.querySelectorAll(`[data-song="${CSS.escape(song.key)}"]`)) decorate(r);
  }

  let typing = 0;
  el.addEventListener("input", (e) => {
    if (e.target.id !== "dj-search") return;
    query = e.target.value;
    clearTimeout(typing);
    typing = setTimeout(drawList, 140);
  });

  el.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    if (e.target.matches("[data-station]")) {
      const next = stations[stations.indexOf(station) + step];
      if (!next) return;
      e.preventDefault();
      tuneTo(next.key);
      el.querySelector(`[data-station="${CSS.escape(next.key)}"]`).focus({ preventScroll: true });
    } else if (e.target.matches(".sleeve")) {
      const i = station.shows.indexOf(frontShow()) + step;
      if (!station.shows[i]) return;
      e.preventDefault();
      toFront(station.shows[i]);
      el.querySelector(`[data-slot="${CSS.escape(station.shows[i].key)}"] .sleeve`).focus({ preventScroll: true });
    }
  });

  return { open, playing, progress, ended, nonstop: () => Boolean(run) };
}
