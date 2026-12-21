// Crate Finder: pick a record shop on the map, see which of its records are on your Spotify playlists.
import * as sp from "./spotify.js";
import * as dg from "./discogs.js";
import * as shops from "./shops.js";
import { groupPoints } from "./mapgrid.js";
import { shopText, findShops } from "./shopsearch.js";
import * as pv from "./preview.js";
import * as djs from "./djs.js";
import * as yt from "./ytsearch.js";
import { createWelcome, lookingAround } from "./welcome.js";
import {
  buildIndex, matchInventory, summarize, parseDiscogsShop, siteDomain, normalize, SORTS, sortBy, listingSortValue,
  FORMATS, formatKind, inFormat, cleanTitle, buildWantIndex, matchWant, searchTerms, searchText, searchMatches, stockQuery,
} from "./match.js";
import {
  priceVerdict, gradeOf, CONDITION_PREMIUM, GRADE_NAMES, bargainVerdict, huntScore, CHEAPEST_GRADES, POSTAGE, discount, ungraded, guideDiscount,
  couldFlip, moneyOrder, inGBP, flipFloor, FLIP_TARGET, FLIP_TARGETS, SELL_FEES, copyGrade, NO_COVER,
} from "./price.js";
import { prefs, idb } from "./store.js";
import { searchUrl as youtubeSearchUrl, watchUrl } from "./youtube.js";
import { appLink } from "./links.js";
import { mixLink, readMix, pastedSet, onRyser, ryserAnalyse } from "./mixlink.js";
import * as ryserWatch from "./ryserwatch.js";
import { unnamed, aboutMinutes } from "./skim.js";
import { createDjView } from "./djview.js";
import * as skimmer from "./skimplayer.js";
import { createAdder } from "./playlists.js";
import { createWanter } from "./wantlist.js";
import { createScanView, SCAN_ICON } from "./scanview.js";
import { fingerprint, wantsKey, tracksKey, groupCopies, breather, countStock } from "./shopcount.js";

// ---------------------------------------------------------------------------
// Tiny helpers

const $ = (sel, root = document) => root.querySelector(sel);
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
class Html {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}
const fmt = (v) => (v instanceof Html ? v.s : Array.isArray(v) ? v.map(fmt).join("") : v == null || v === false ? ""
  : String(v).replace(/[&<>"']/g, (c) => ESC[c]));
/** Tagged template that escapes everything except nested html`` results. */
const html = (strings, ...vals) => new Html(strings.reduce((out, s, i) => out + s + (i < vals.length ? fmt(vals[i]) : ""), ""));
const render = (el, h) => { el.innerHTML = fmt(h); };
const safeUrl = (u) => (/^https:\/\//i.test(u || "") ? u : "");
const num = (n) => (n ?? 0).toLocaleString();
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

// Know when your finger is on the screen or it's still scrolling, so lists that are filling in
// don't move under it (see renderResults and drawMyShops). A tap's click comes just after the finger
// lifts, so lists wait a moment longer: a row redrawn in between would swallow the tap.
const LIFT_MS = 500;
const touch = { down: false, upAt: 0, scrolledAt: 0 };
const busy = () => touch.down || Date.now() - touch.upAt < LIFT_MS || Date.now() - touch.scrolledAt < 700;
document.addEventListener("pointerdown", (e) => {
  touch.down = true;
  if (run && e.target.closest?.("#view-results .chips")) run.chipsHeld = true;
}, { capture: true, passive: true });
for (const type of ["pointerup", "pointercancel"]) {
  window.addEventListener(type, () => {
    if (!touch.down) return;
    touch.down = false;
    touch.upAt = Date.now();
    setTimeout(() => { // what waited, once the tap has landed
      if (busy()) return; // touched again: drawn when that finger lifts
      if (run) scheduleRender(run);
      if (route.name === "shops") drawMyShops();
    }, LIFT_MS + 20);
  }, { passive: true });
}
document.addEventListener("scroll", (e) => {
  touch.scrolledAt = Date.now();
  if (run && e.target.matches?.("#view-results .chips")) run.chipsHeld = true;
}, { capture: true, passive: true });

let toastTimer;
/** link: {href, label} adds a link after the message; web: true keeps it on the website (see openOut), here: true in the app. {act, label}: a button. */
function toast(message, ms = 3500, link = null) {
  const el = $("#toast");
  if (link?.act) {
    render(el, html`${message} <button type="button">${link.label}</button>`);
    el.querySelector("button").onclick = () => { el.hidden = true; link.act(); };
  } else if (link?.here) render(el, html`${message} <a href="${link.href}">${link.label}</a>`);
  else if (link) render(el, html`${message} <a href="${safeUrl(link.href)}" target="_blank" rel="noopener"${link.web ? html` data-web` : ""}>${link.label}</a>`);
  else render(el, html`${message}`);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

function ago(ts) {
  if (!ts) return "";
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

function price(p) {
  if (!p || p.value == null) return "";
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency", currency: p.currency, maximumFractionDigits: p.value % 1 ? 2 : 0,
    }).format(p.value);
  } catch {
    return `${p.value} ${p.currency}`;
  }
}

const TAG_ICON = new Html('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 12.3V4.5a1 1 0 0 1 1-1h7.8l8.2 8.2a1 1 0 0 1 0 1.4l-7.4 7.4a1 1 0 0 1-1.4 0z"/><circle cx="8.2" cy="8.2" r="1.7"/></svg>');

/** "Very Good Plus (VG+)" -> "VG+" */
function grade(c) {
  if (/^New\b/.test(c || "")) return "New"; // webshops' new records (graded Mint, as on Discogs)
  const m = /\(([^)]+)\)/.exec(c || "");
  return m ? m[1] : c || "";
}

/** "Record VG+ · Sleeve VG" for a Discogs copy; a webshop's copy just says "New" or "Second hand, not graded". */
function conditionOf(l) {
  if (l.offDiscogs) return /^New\b/.test(l.condition || "") ? "New" : "Second hand, not graded";
  return `Record ${grade(l.condition)}${l.sleeve ? ` · Sleeve ${grade(l.sleeve)}` : ""}`;
}

// ---------------------------------------------------------------------------
// Playlists -> index

let indexCache = { key: "", index: null, names: new Map(), tracks: 0 };

/**
 * Playlists you've unticked. Everything else is ticked, so a new playlist (like a copy of one you
 * follow) is included as soon as it shows up.
 */
function skippedIds(list) {
  let skipped = prefs.get("skipped", null);
  if (!skipped) {
    const chosen = prefs.get("selected", null); // earlier versions saved the ticked ones instead
    skipped = chosen && list.length ? list.filter((p) => p.readable && !chosen.includes(p.id)).map((p) => p.id) : [];
    if (chosen && list.length) {
      prefs.set("skipped", skipped);
      prefs.del("selected");
    }
  }
  return new Set(skipped);
}

function selectedPlaylists(list) {
  const skipped = skippedIds(list);
  return list.filter((p) => p.readable && p.total > 0 && !skipped.has(p.id));
}

async function freshPlaylists() {
  const saved = prefs.get("playlists");
  if (saved && Date.now() - saved.at < 10 * 60e3) return saved.list;
  try {
    return await sp.playlists();
  } catch (err) {
    if (saved && !err.needsLogin) return saved.list; // offline: use what we had
    throw err;
  }
}

// When your ticked playlists gave no songs at all, the app reads them from Spotify afresh, at most
// once every 10 minutes (so a Spotify that's refusing isn't asked again and again).
const EMPTY_RETRY_MS = 10 * 60e3;
let emptyRetryAt = 0;

/** Read the songs of the ticked playlists in list. */
async function readTracks(sel, onProgress) {
  const tracks = [];
  let done = 0;
  onProgress(0, sel.length);
  const queue = [...sel];
  let refused = null;
  let missed = 0;
  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
    while (queue.length) {
      const p = queue.shift();
      try {
        tracks.push(...(await sp.playlistTracks(p)));
      } catch (err) {
        // One playlist Spotify won't give (and with none saved) doesn't stop the others being matched.
        if (err.needsLogin) throw err;
        refused ||= err;
        missed += 1;
      }
      onProgress(++done, sel.length);
    }
  }));
  if (refused && missed === sel.length) throw refused; // none at all: say why
  tracks.missed = missed;
  return tracks;
}

/** Forget the saved playlist list and the songs saved for those playlists, so they're read again. */
async function forgetPlaylists() {
  const saved = prefs.get("playlists")?.list || [];
  prefs.del("playlists");
  await Promise.all(saved.map((p) => idb.del(`pl:${p.id}`).catch(() => {})));
  indexCache = { key: "", index: null, names: new Map(), tracks: 0 };
}

/**
 * Your ticked playlists, ready to match: {key, index, names, tracks, empty}. empty says why there are
 * no songs ("" when there are some): the app has already tried reading them from Spotify again.
 */
async function getIndex(onProgress = () => {}) {
  let sel = selectedPlaylists(await freshPlaylists());
  let key = sel.map((p) => `${p.id}:${p.snapshot}`).join(",");
  const recent = Date.now() - emptyRetryAt < EMPTY_RETRY_MS;
  if (indexCache.key === key && indexCache.index && (indexCache.tracks || recent)
    && !(indexCache.missed && Date.now() - indexCache.at > EMPTY_RETRY_MS)) return indexCache; // ask for missing playlists again after a while
  let tracks = await readTracks(sel, onProgress);
  let refused = null;
  if (!tracks.length && !recent) {
    // No songs at all: most likely a stale or half-read list. Read it all from Spotify again.
    emptyRetryAt = Date.now();
    const saved = prefs.get("playlists");
    await forgetPlaylists();
    let list;
    try {
      list = await sp.playlists();
    } catch (err) {
      if (err.needsLogin) throw err;
      refused = err;
      if (saved) prefs.set("playlists", saved); // keep what we had
      list = saved?.list || [];
    }
    sel = selectedPlaylists(list);
    key = sel.map((p) => `${p.id}:${p.snapshot}`).join(",");
    if (!refused) {
      try {
        tracks = await readTracks(sel, onProgress);
      } catch (err) {
        if (err.needsLogin) throw err;
        refused = err;
      }
    }
  }
  const empty = tracks.length ? ""
    : refused ? "Spotify isn't answering just now, so your playlists came back empty."
      : !sel.length ? "No playlists with songs are ticked in Settings."
        : "Your ticked playlists came back from Spotify with no songs.";
  indexCache = { key, index: buildIndex(tracks), names: new Map(sel.map((p) => [p.id, p.name])), tracks: tracks.length, empty,
    missed: tracks.missed || 0, at: Date.now() };
  return indexCache;
}

// What the DJs you follow played on their latest shows (see djs.js), matched like your playlists: each
// DJ is a "playlist". Read again after 6 hours; shows already read are kept on the phone.
let djIndexCache = { stamp: "", key: "", index: null, names: new Map(), tracks: 0 };
let djIndexJob = null;

/**
 * Your DJs' tracks, ready to match: {key, index, names: DJ key -> name, tracks}, or null when there are
 * none. key says what's in it: reading the same shows again keeps it, so My shops needn't count again.
 */
function getDjIndex() {
  djIndexJob ||= (async () => {
    try {
      const list = djs.list();
      const loaded = await Promise.all(list.map((dj) => djs.load(dj).catch(() => null))); // one DJ failing doesn't stop the rest
      const stamp = list.map((dj, i) => `${djs.key(dj)}@${loaded[i]?.at || 0}#${loaded[i]?.shows?.length || 0}`).join(",");
      if (djIndexCache.stamp !== stamp) {
        const tracks = list.flatMap((dj, i) => djs.tracksOf(dj, loaded[i]));
        const names = new Map(list.map((dj) => [djs.key(dj), dj.name]));
        const key = `${tracksKey(tracks)}.${fingerprint(JSON.stringify([...names]))}`;
        djIndexCache = djIndexCache.key === key ? { ...djIndexCache, stamp } : {
          stamp, key, index: tracks.length ? buildIndex(tracks) : null, names, tracks: tracks.length,
        };
      }
      return djIndexCache.index ? djIndexCache : null;
    } finally {
      djIndexJob = null;
    }
  })();
  return djIndexJob;
}

// ---------------------------------------------------------------------------
// Router

const views = ["map", "results", "shops", "djs", "bargains", "settings", "setup", "scan"];
const NEEDS_ACCOUNTS = ["results", "bargains"]; // Spotify and Discogs
let route = { name: "map", arg: "" };

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/**
 * Open a web address outside Crate Finder. Call straight from the tap. On an iPhone, Spotify and
 * YouTube open in their apps directly, so you don't come back to a blank screen (see links.js).
 */
function openOut(href) {
  const to = isIos() && appLink(href);
  if (!to) {
    window.open(href, "_blank", "noopener");
    return;
  }
  // Still here after a moment: the app may not be on this phone, so offer the website.
  let told = false;
  const timer = setTimeout(() => {
    told = true;
    toast(`${to.app} didn't open?`, 8000, { href, label: "Use the website", web: true });
  }, 2500);
  document.addEventListener("visibilitychange", () => { // it opened
    clearTimeout(timer);
    if (told) $("#toast").hidden = true;
  }, { once: true });
  location.href = to.url;
}

// The same for every Spotify and YouTube link on the page.
document.addEventListener("click", (e) => {
  const a = e.target.closest?.("a[target=_blank]");
  if (!a || "web" in a.dataset || !isIos() || !appLink(a.href)) return;
  e.preventDefault();
  openOut(a.href);
});

/** On an iPhone or iPad, in Safari rather than opened from the Home Screen. */
function iosBrowserTab() {
  const homeScreen = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  return isIos() && !homeScreen;
}

function ready() {
  return sp.isSignedIn() && !!dg.getToken();
}

function parseRoute() {
  const m = /^#\/([a-z]+)(?:\/(.*))?$/.exec(location.hash);
  return m ? { name: m[1], arg: m[2] ? decodeURIComponent(m[2]) : "" } : { name: "map", arg: "" };
}

async function onRoute() {
  const was = route;
  route = parseRoute();
  if (!views.includes(route.name)) route = { name: "map", arg: "" };
  if (nowPlaying.via && nowPlaying.via !== "spotify" && (route.name !== was.name || route.arg !== was.arg) && !djView.nonstop()) {
    pv.stop();
    nowPlaying = { key: "", via: "" };
  }
  // Somebody new starts at setup. Looking around first, only shops' records need it.
  if (!ready() && (NEEDS_ACCOUNTS.includes(route.name) || (!lookingAround() && route.name !== "settings" && route.name !== "setup"))) {
    route = { name: "setup", arg: location.hash };
  } else if (ready() && route.name === "setup") {
    go(route.arg || "#/map");
    return;
  }
  for (const v of views) $(`#view-${v}`).hidden = v !== route.name;
  $("#tabs").hidden = route.name === "setup" && !lookingAround();
  for (const a of document.querySelectorAll("#tabs a")) {
    a.classList.toggle("on", a.dataset.tab === route.name || (route.name === "results" && a.dataset.tab === "shops")
      || (route.name === "setup" && route.arg === `#/${a.dataset.tab}`));
  }
  if (route.name !== "map") closeSheet();
  if (route.name !== "shops") stopShopCheck();
  if (route.name !== "shops" && route.name !== "results") stockIndex.clear();
  huntBadge(); // a hunt carries on while you use the rest of the app
  if (route.name === "map") showMap(route.arg);
  if (route.name === "results") openResults(route.arg);
  if (route.name === "shops") renderShops();
  if (route.name === "djs") djView.open(route.arg);
  if (route.name === "scan") scanView.open();
  else if (was.name === "scan") scanView.leave(); // the camera goes off
  if (route.name === "bargains") renderBargains();
  if (route.name === "settings") renderAccounts($("#view-settings"), false);
  if (route.name === "setup") welcome.open(route.arg);
}

const go = (hash) => {
  if (location.hash === hash) onRoute();
  else location.hash = hash;
};

// ---------------------------------------------------------------------------
// Setup and settings

let discogsUser = prefs.get("discogsUser", "");

async function renderAccounts(el) {
  const spotifyOk = sp.isSignedIn();
  const discogsOk = !!dg.getToken();
  const who = spotifyOk ? prefs.get("spotifyMe")?.name : "";
  const list = spotifyOk ? sp.cachedPlaylists() : null;
  const skipped = list ? skippedIds(list) : new Set();
  const readable = (list || []).filter((p) => p.readable && p.total > 0);
  const others = (list || []).filter((p) => !p.readable);

  render(el, html`
    <header class="page-head">
      <h1>Settings</h1>
      ${iosBrowserTab() ? html`<div class="tip">
        <b>On iPhone, add Crate Finder to your Home Screen.</b>
        Tap the Share button (the square with an arrow), then <b>Add to Home Screen</b>. Open it from there:
        it opens like an app and stays signed in. The Home Screen app keeps its own sign-ins, so you'll connect Spotify and Discogs once more there.
      </div>` : ""}
    </header>

    <section class="card-block">
      <h2><span class="step ${spotifyOk ? "ok" : ""}">1</span> Spotify</h2>
      ${spotifyOk
        ? html`<p>Connected${who ? html` as <b>${who}</b>` : ""}.</p>
          ${!sp.canPlay() ? html`<p class="muted small">To play full songs on your Spotify app without leaving
            Crate Finder (Spotify Premium), <button class="link" data-act="sp-in" type="button">reconnect Spotify</button>.</p>` : ""}
          <button class="link" data-act="sp-out" type="button">Disconnect Spotify</button>`
        : html`<p>So the app can read your playlists, and play full songs on your Spotify app. Nothing is changed in your Spotify.</p>
          <button class="primary" data-act="sp-in" type="button">Connect Spotify</button>`}
    </section>

    <section class="card-block">
      <h2><span class="step ${discogsOk ? "ok" : ""}">2</span> Discogs</h2>
      ${discogsOk
        ? html`<p>Connected${discogsUser ? html` as <b>${discogsUser}</b>` : ""}.</p>
          <button class="link" data-act="dg-out" type="button">Remove Discogs key</button>`
        : html`<p>Discogs gives each person their own free key, to read shops' stock.</p>${welcome.keySteps()}`}
    </section>

    <section class="card-block">
      <h2><span class="step ${spotifyOk && readable.length ? "ok" : ""}">3</span> Playlists to look for</h2>
      ${!spotifyOk ? html`<p class="muted">Connect Spotify first.</p>`
        : !list ? html`<p class="muted">Loading your playlists…</p>`
        : html`
          ${readable.length ? html`<div class="pl-tools"><button class="link" data-act="pl-all" type="button">All</button> · <button class="link" data-act="pl-none" type="button">None</button></div>
          <ul class="playlists">${readable.map((p) => html`
            <li><label>
              <input type="checkbox" data-pl="${p.id}" ${skipped.has(p.id) ? "" : html`checked`}>
              ${p.image ? html`<img src="${safeUrl(p.image)}" alt="" loading="lazy">` : html`<span class="ph"></span>`}
              <span class="pl-name">${p.name}</span><span class="muted">${num(p.total)}</span>
            </label></li>`)}
          </ul>` : html`<p>No playlists of your own yet.</p>`}
          <button class="link" data-act="pl-reload" type="button">Refresh list</button>
          ${others.length ? html`<div class="followed">
            <h3>Playlists you follow</h3>
            <p class="muted small">Spotify doesn't let apps like this one see the songs in playlists made by someone else.
              To include one, save a copy as your own playlist, then tap <b>Refresh list</b>. The copy is ticked automatically.</p>
            <ol class="howto small">
              <li><b>Phone:</b> open the playlist in Spotify, tap <b>⋯</b> → <b>Add to other playlist</b> → <b>New playlist</b>.</li>
              <li><b>Computer:</b> open the playlist, click a song, press Cmd+A (Ctrl+A on Windows), right-click → <b>Add to playlist</b> → <b>New playlist</b>.</li>
            </ol>
            <ul class="playlists">${others.map((p) => html`
              <li><a href="https://open.spotify.com/playlist/${encodeURIComponent(p.id)}" target="_blank" rel="noopener">
                ${p.image ? html`<img src="${safeUrl(p.image)}" alt="" loading="lazy">` : html`<span class="ph"></span>`}
                <span class="pl-name">${p.name}</span><span class="muted">Open ↗</span>
              </a></li>`)}
            </ul>
            <p class="muted small">A copy doesn't change when the original does, so save it again now and then.</p>
          </div>` : ""}`}
    </section>

    <section class="card-block">
        <h2>DJs you follow</h2>
        <p class="muted small">Everything they played is on the <b>DJs</b> tab, show by show. Records of theirs show on a shop's page too, under <b>Played by your DJs</b>.
          The tracks come from NTS, Mixcloud, Do!! You!!!'s track ID log and MixesDB, checked for new shows every 6 hours.
          Type a DJ's name and the app finds their NTS show and MixesDB sets. With a YouTube key (below), it also finds their sets on YouTube and reads
          the tracklists people post under them, once a day. If a DJ only posts tracklists on Facebook or Instagram, paste the post under their
          name, or read the photos of it.</p>
        <div id="dj-list"></div>
        <form class="row" data-form="dj">
          <input name="link" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"
            placeholder="NTS, Mixcloud or MixesDB link, or a DJ's name" aria-label="Link to an NTS show, a Mixcloud page or a MixesDB DJ, or a DJ's name" required>
          <button class="primary" type="submit">Add</button>
        </form>
        <h3 class="mix-find-head">Find one show's tracks</h3>
        <p class="muted small">Paste a link to a show on NTS, Worldwide FM, Mixcloud, SoundCloud or YouTube. A posted tracklist is saved
          under its DJ straight away (added to your DJs if they're new). If there isn't one, the show's link is looked up on
          <a href="https://ryser.id/" target="_blank" rel="noopener">ryser.id</a>, which works out tracklists from the sound of sets. If
          it hasn't, <b>Analyse on ryser.id</b> sends it there to be worked out (free for 60 minutes of sets a month), and the app saves the
          tracklist once it's ready. Or <b>Skim for Shazam</b> plays 6 seconds every 2 minutes, above the tabs, for Shazam on your phone to
          hear; with Shazam linked to your Spotify, what it finds comes in by itself.</p>
        <form class="row" data-form="mix">
          <input name="link" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false"
            placeholder="Link to a show" aria-label="Link to one show or mix" required>
          <button class="primary" type="submit">Find</button>
        </form>
        <div class="mix-found small" data-mix-found aria-live="polite"></div>
        <p class="muted small" data-ryser-waits></p>
      </section>
      <section class="card-block" id="youtube">
        <h2>YouTube</h2>
        ${yt.hasKey() ? html`<p>Connected. Your DJs' sets on YouTube are on the <b>DJs</b> tab when someone has posted the tracklist in the description or a comment: tap
            a track's time to hear it in the set. Tracks that aren't on Spotify play their YouTube video in the app, up to 100 new ones a day.</p>
          <button class="link" data-act="yt-out" type="button">Remove YouTube key</button>`
          : html`<p>Optional. Tracks that aren't on Spotify play their YouTube video here, when Discogs lists one. With a free key from Google, the app can search YouTube itself and find many more,
            and your DJs' sets with the tracklists people post under them:</p>
          <ol class="howto">
            <li>Open <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener">YouTube Data API</a>, sign in with Google, make a project if it asks, and tap <b>Enable</b>.</li>
            <li>Open <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Credentials</a>, then <b>Create credentials</b> → <b>API key</b>. If it asks what the key is for, choose <b>YouTube Data API v3</b>.</li>
            <li>Copy the key and paste it here. It stays on this phone.</li>
          </ol>
          <form class="row" data-form="youtube">
            <input name="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste your YouTube key" aria-label="YouTube key" required>
            <button class="primary" type="submit">Save</button>
          </form>`}
      </section>
      ${spotifyOk ? html`<details class="card-block sp-log">
        <summary>What Spotify said lately</summary>
        <p class="muted small">The app's last searches on Spotify, newest first: to see why a song wasn't found.${
          (prefs.get("spotifyRestUntil") || 0) > Date.now() ? ` Spotify has asked for a rest until ${new Date(prefs.get("spotifyRestUntil")).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` : ""}</p>
        <ol class="small">${sp.recentSearches().map((x) => html`<li><b>${x.q}</b><br>${new Date(x.at).toLocaleTimeString()} · ${
          x.status === 200 ? `${x.count} results${x.hit ? `, picked “${x.hit}”` : ", none picked"}${x.top?.length ? `: ${x.top.join(" / ")}` : ""}`
            : `error ${x.status}${x.said ? `: ${x.said}` : ""}${x.wait ? ` (the app waits ${x.wait < 120 ? `${x.wait} s` : `${Math.round(x.wait / 60)} min`})` : ""}`}</li>`)}</ol>
        ${sp.recentSearches().length ? "" : html`<p class="muted small">No searches since the app was opened.</p>`}
      </details>` : ""}
      <section class="card-block">
        <h2>Saved data</h2>
        <p class="muted">Shop stock is saved for a week so the next visit is instant.</p>
        <button class="link" data-act="clear" type="button">Clear saved shop stock and playlists</button>
      </section>
      <p class="muted small about">Crate Finder uses the Discogs and Spotify APIs and map data from OpenStreetMap. It isn't made by Discogs or Spotify. Your keys stay in this browser.${
        runningDate ? ` This version was published ${new Date(runningDate).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` : ""}</p>
  `);

  drawDjs(el);
  if (spotifyOk && !list) {
    try {
      await sp.playlists();
      if (!el.hidden) renderAccounts(el);
    } catch (err) {
      handleError(err);
    }
  }
  if (spotifyOk && !prefs.get("spotifyMe")) sp.me().then(() => !el.hidden && renderAccounts(el)).catch(() => {});
}

/** Check a Discogs key and keep it. Resolves to whether Discogs took it. */
async function connectDiscogs(key) {
  dg.setToken(key);
  try {
    const me = await dg.identity();
    discogsUser = me.username;
    prefs.set("discogsUser", discogsUser);
    return true;
  } catch (err) {
    dg.setToken("");
    toast(err.status === 401 ? "Discogs didn't accept that key. Copy it again, or tap Generate new token for another." : err.message, 6000);
    return false;
  }
}

async function onSettingsKey(act, el, value) {
  if (await welcome.onKey(act, $("#view-settings"), value)) toast(`Discogs connected as ${discogsUser}.`);
  if (act !== "open-discogs") renderAccounts(el);
  else setTimeout(() => renderAccounts(el), 600); // not under the tap
}

function onAccountsClick(e) {
  const keyAct = e.target.closest("[data-key]")?.dataset.key;
  if (keyAct) return void onSettingsKey(keyAct, e.currentTarget);
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (!act) return;
  const el = e.currentTarget;
  const rerender = () => renderAccounts(el);
  if (act === "sp-in") sp.login();
  if (act === "sp-out") { sp.signOut(); rerender(); }
  if (act === "dg-out") { stopHunt(); dg.setToken(""); prefs.del("discogsUser"); discogsUser = ""; rerender(); }
  if (act === "yt-out") { yt.forgetKey(); rerender(); }
  if (act === "pl-all") { prefs.set("skipped", []); prefs.del("selected"); rerender(); }
  if (act === "pl-none") {
    prefs.set("skipped", (sp.cachedPlaylists() || []).filter((p) => p.readable).map((p) => p.id));
    prefs.del("selected");
    rerender();
  }
  if (act === "pl-reload") { prefs.del("playlists"); rerender(); }
  if (act === "dj-remove") {
    const k = e.target.closest("[data-dj]")?.dataset.dj;
    const dj = djs.list().find((d) => djs.key(d) === k);
    if (!dj) return;
    djs.save(djs.list().filter((d) => djs.key(d) !== k));
    djs.forget(dj);
    drawDjs(el);
    toast(`${dj.name} removed.`);
  }
  if (act === "dj-photos") $("[data-photos]", e.target.closest("form"))?.click();
  if (act === "skim") {
    const offer = skimOffers.get(e.target.closest("[data-act]").dataset.offer);
    if (offer && skimmer.start(offer.mix, offer.dj)) e.target.closest("[data-skim-offer]")?.replaceChildren();
  }
  if (act === "ryser") { // the link opens ryser.id; the app waits for what it finds
    const offer = skimOffers.get(e.target.closest("[data-act]").dataset.offer);
    if (offer) {
      ryserWatch.wait(offer.mix, offer.dj, offer.link);
      drawWaits(el);
      const box = e.target.closest("[data-ryser-offer]");
      if (box) render(box, html`<b>Sent to ryser.id.</b> Once it has worked the show out, its tracks are saved to ${offer.dj.name} by themselves.`);
    }
    return;
  }
  if (act === "ryser-forget") {
    ryserWatch.forget(e.target.closest("[data-id]").dataset.id);
    drawWaits(el);
    return;
  }
  if (act === "dj-unpaste") {
    const dj = djs.list().find((d) => djs.key(d) === e.target.closest("[data-dj]")?.dataset.dj);
    if (!dj) return;
    djs.forgetPasted(dj).then(() => drawDjs(el));
    toast(`Forgot the tracklists you pasted for ${dj.name}.`);
  }
  if (act === "clear") {
    stopHunt();
    bz.market.clear();
    idb.clear().then(() => {
      indexCache = { key: "", index: null, names: new Map(), tracks: 0 };
      shopCounts.clear();
      prefs.del("shopCounts");
      dg.forgetSavedTimes();
      toast("Cleared.");
    });
  }
}

function onAccountsChange(e) {
  if (e.target.matches?.("[data-photos]")) {
    readTracklistPhotos(e.target);
    return;
  }
  const id = e.target.dataset?.pl;
  if (!id) return;
  const skipped = skippedIds(sp.cachedPlaylists() || []);
  if (e.target.checked) skipped.delete(id);
  else skipped.add(id);
  prefs.set("skipped", [...skipped]);
}

function onAccountsSubmit(e) {
  if (e.target.dataset.form === "dj") {
    addDj(e);
    return;
  }
  if (e.target.dataset.form === "paste") {
    savePaste(e);
    return;
  }
  if (e.target.dataset.form === "mix") {
    e.preventDefault();
    clearTimeout(mixTimer);
    findMix(e.target);
    return;
  }
  if (e.target.dataset.form === "youtube") {
    saveYoutubeKey(e);
    return;
  }
  if (e.target.dataset.form === "key") {
    e.preventDefault();
    onSettingsKey("typed", e.currentTarget, e.target.elements.key.value);
  }
}

async function saveYoutubeKey(e) {
  e.preventDefault();
  const el = e.currentTarget;
  const key = e.target.elements.key.value.trim();
  const button = e.target.querySelector("button");
  if (!key) return;
  button.disabled = true;
  try {
    await yt.saveKey(key);
    toast("YouTube connected.");
    renderAccounts(el);
  } catch (err) {
    toast(err.message, 7000);
    button.disabled = false;
  }
}

/** What Settings says about a DJ: tracks read from their shows (or why there are none), and tracks you pasted. */
function djStatus(dj, data) {
  const where = djs.SOURCE_NAMES[dj.source] || dj.source;
  if (!data) return "Reading their shows…";
  const shows = data.shows || [];
  const theirs = shows.filter((s) => !s.pasted && !s.posted && !s.mixesdb && !s.youtube && !s.fans);
  const posted = shows.filter((s) => s.posted && !s.running);
  const running = shows.filter((s) => s.running); // records they post one by one
  const read = theirs.filter((s) => s.tracks.length);
  const mixes = shows.filter((s) => s.mixesdb && s.tracks.length);
  const videos = shows.filter((s) => s.youtube);
  const picked = shows.filter((s) => s.fans);
  const pasted = shows.filter((s) => s.pasted);
  const count = (list) => list.reduce((n, s) => n + s.tracks.length, 0);
  const parts = [];
  if (read.length) {
    parts.push(`${plural(count(read), "track")} from ${plural(read.length, "show")} · latest ${shortDate(Math.max(...read.map((s) => s.date)))}${
      data.error ? " · couldn't check for new shows" : ""}`);
  } else if (dj.source !== "pasted") {
    parts.push(data.error ? `Couldn't read it: ${data.error}`
      : theirs.length ? `No tracklists posted on ${where}` : `No shows on ${where} yet`);
  }
  if (posted.length) {
    parts.push(`Their ${posted[0].posted}: ${plural(count(posted), "track")} from ${plural(posted.length, "tracklist")}, latest ${shortDate(Math.max(...posted.map((s) => s.date)))}`);
  }
  if (running.length) parts.push(`Their ${running[0].posted}: ${plural(count(running), "record")}, latest ${shortDate(running[0].date)}`);
  if (mixes.length) {
    parts.push(`MixesDB: ${plural(count(mixes), "track")} from ${plural(mixes.length, "set")}, latest ${shortDate(Math.max(...mixes.map((s) => s.date)))}`);
  } else if (data.mixesdb !== undefined && dj.source === "pasted") {
    parts.push(data.mixesdb ? "No sets from the last 2 years on MixesDB" : "Not on MixesDB");
  }
  if (videos.length) {
    parts.push(`YouTube: ${plural(count(videos), "track")} from ${plural(videos.length, "set")}, latest ${shortDate(Math.max(...videos.map((s) => s.date)))}`);
  } else if (data.youtube && !djs.searchable(dj)) parts.push("Too common a name to search YouTube for: paste a set's link instead");
  else if (data.youtube) parts.push(data.youtube === "read" ? "No YouTube sets with a tracklist" : "Couldn't check YouTube");
  if (picked.length) {
    parts.push(`Fans' Spotify playlists: ${plural(count(picked), "song")} from ${plural(picked.length, "show")}, latest ${shortDate(Math.max(...picked.map((s) => s.date)))}`);
  } else if (data.fans?.error) parts.push("Couldn't check fans' Spotify playlists");
  if (pasted.length) parts.push(`${plural(count(pasted), "track")} pasted, from ${plural(pasted.length, "tracklist")}`);
  else if (dj.source === "pasted" && !mixes.length && !videos.length && !posted.length && !running.length) parts.push("Paste a tracklist to start");
  return parts.join(" · ");
}

/**
 * Settings' list of DJs: what's saved straight away, then what's new once their shows are checked. The
 * rows are drawn once and only their status changes after, so a tracklist you're pasting isn't lost.
 */
async function drawDjs(el) {
  drawWaits(el);
  const box = $("#dj-list", el);
  if (!box) return;
  const list = djs.list();
  const sig = JSON.stringify(list);
  render(box, list.length ? list.map((dj) => {
    const k = djs.key(dj);
    const page = djs.pageOf(dj);
    return html`<div class="dj" data-dj-row="${k}">
      <div class="dj-top">
        <b class="dj-name">${page ? html`<a href="${page}" target="_blank" rel="noopener">${dj.name}</a>` : dj.name}</b>
        <button class="link" type="button" data-act="dj-remove" data-dj="${k}" aria-label="Remove ${dj.name}">Remove</button>
      </div>
      <p class="dj-meta">${dj.source === "pasted" ? "" : `${djs.SOURCE_NAMES[dj.source]} · `}<span data-dj-status>${djStatus(dj, null)}</span></p>
      ${ready() ? html`<a class="dj-see" href="#/djs/${encodeURIComponent(k)}">See what they played →</a>` : ""}
      <details class="dj-paste">
        <summary>Paste a mix's link or a tracklist</summary>
        <button class="link" type="button" data-act="dj-unpaste" data-dj="${k}" hidden>Forget the pasted tracks</button>
        <form data-form="paste" data-dj="${k}">
          <div class="photo-read">
            <button class="secondary" type="button" data-act="dj-photos">Read from photos</button>
            <span class="muted small">A typed tracklist in a photo, like Luke Una's: save them or screenshot them, then pick them all.</span>
            <input type="file" accept="image/*" multiple hidden data-photos aria-label="Photos of a tracklist for ${dj.name}">
          </div>
          <textarea name="text" rows="6" class="wide" aria-label="Tracklist for ${dj.name}"
            placeholder="Paste a link to a mix (Mixcloud, SoundCloud, YouTube, NTS), a post, or a tracklist from anywhere. Lines like “Artist – Title” are kept."></textarea>
          <p class="muted small" data-paste-note>Nothing pasted yet.</p>
          <button class="primary" type="submit" disabled>Save tracks</button>
        </form>
      </details>
    </div>`;
  }) : html`<p class="muted small">None yet. Add one below.</p>`);
  const update = (states) => {
    if ($("#dj-list", el) !== box || JSON.stringify(djs.list()) !== sig) return; // redrawn or changed meanwhile
    const rows = box.querySelectorAll("[data-dj-row]");
    list.forEach((dj, i) => {
      $("[data-dj-status]", rows[i]).textContent = djStatus(dj, states[i]);
      $("[data-act=dj-unpaste]", rows[i]).hidden = !states[i]?.shows?.some((s) => s.pasted);
    });
  };
  update(await Promise.all(list.map((dj) => djs.saved(dj))));
  update(await Promise.all(list.map((dj) => djs.load(dj).catch((err) => ({ error: err.message })))));
}

const trackText = (t) => `${t.artist} – ${t.title}`;
const pasteMix = new WeakMap(); // a paste box -> the mix its tracks were read from, by its link (see readMix)
let linkTimer = 0;

/**
 * What's in a paste box: {tracks, mix}. mix: the one its tracks came from, unless you've since pasted
 * something else over them. Its lines count as they were read, even ones that don't look like a track.
 */
function pasted(form) {
  const text = form.elements.text.value;
  const mix = pasteMix.get(form);
  const theirs = new Map(mix?.tracks.map((t) => [trackText(t), t]));
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  if (!lines.some((line) => theirs.has(line))) return { tracks: djs.pastedTracks(text), mix: null };
  const tracks = new Map(lines.flatMap((line) => (theirs.has(line) ? [theirs.get(line)] : djs.parseTracklist(line)))
    .map((t) => [trackText(t).toLowerCase(), t]));
  return { tracks: [...tracks.values()], mix };
}

/** While you paste: how many tracks the app found, before you save them. A link to a mix is looked up. */
function onPasteInput(e) {
  if (onMixInput(e)) return;
  const form = e.target.closest("[data-form=paste]");
  if (!form) return;
  clearTimeout(linkTimer);
  const { tracks, mix } = pasted(form);
  const link = tracks.length ? null : mixLink(form.elements.text.value);
  if (link) linkTimer = setTimeout(readMixLink, 400, form, link); // once you've stopped typing
  const date = mix?.date || djs.tracklistDate(form.elements.text.value);
  const shown = tracks.slice(0, 2).map((t) => `${t.artist} – ${t.title}`).join(", ");
  $("[data-paste-note]", form).textContent = tracks.length
    ? `${plural(tracks.length, "track")} found${mix ? ` on ${mix.from}, from “${mix.name}”${date ? ` (${shortDate(date)})` : ""}`
      : date ? `, from the show on ${shortDate(date)}` : ""}: ${shown}${tracks.length > 2 ? ", …" : ""}`
    : link ? "Looking for this mix's tracklist…"
    : form.elements.text.value.trim() ? "No “Artist – Title” lines found." : "Nothing pasted yet.";
  const button = $("button[type=submit]", form);
  button.disabled = !tracks.length;
  button.textContent = tracks.length ? `Save ${plural(tracks.length, "track")}` : "Save tracks";
}

/** A mix's link in the paste box: its posted tracklist goes in the box to check, or it says where else to look. */
async function readMixLink(form, link) {
  const box = form.elements.text;
  const asked = box.value;
  const note = $("[data-paste-note]", form);
  let mix;
  try {
    mix = await readMix(link);
  } catch (err) {
    if (box.value === asked) note.textContent = err.status || err.name === "TypeError" ? "Couldn't look that link up just now. Try again in a minute." : err.message;
    return;
  }
  if (box.value !== asked) return; // you've changed it meanwhile
  if (mix.tracks.length) {
    pasteMix.set(form, mix);
    box.value = mix.tracks.map(trackText).join("\n");
    box.rows = Math.min(16, Math.max(6, mix.tracks.length + 1));
    box.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  const hours = mix.seconds > 7200 ? `, and this one's ${Math.floor(mix.seconds / 3600)} h ${Math.round(mix.seconds % 3600 / 60)} min` : "";
  const unread = link.site === "youtube" && !yt.hasKey() ? html` With a free YouTube key (<b>YouTube</b>, below) it can look in the
    video's description and comments too.` : "";
  const dj = djs.list().find((d) => djs.key(d) === form.dataset.dj);
  const skimmable = dj && skimmer.playable(mix);
  if (skimmable) { // ryser.id may have worked it out already; if not, skim it now
    note.textContent = "No tracklist posted. Asking ryser.id…";
    const named = await onRyser(mix.audio || mix.url).catch(() => null);
    if (box.value !== asked) return;
    if (named) {
      pasteMix.set(form, { ...mix, tracks: named.tracks, from: "ryser.id", name: mix.name || named.name, credit: named.credit });
      box.value = named.tracks.map(trackText).join("\n");
      box.rows = Math.min(16, Math.max(6, named.tracks.length + 1));
      box.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    render(note, html`No tracklist posted${mix.name ? ` for “${mix.name}”` : ""}, and ryser.id hasn't worked it out yet. ${ryserOffer(mix, dj)}
      If it's in a photo, use <b>Read from photos</b>. Or play it here for Shazam: ${skimOffer(mix, dj, "Skim for Shazam", true)}`);
    return;
  }
  render(note, html`No tracklist posted${mix.name ? ` for “${mix.name}”` : ""} where the app can read it.${unread} If it's in a photo, use
    <b>Read from photos</b>. Or have the mix listened to: play it with <b>Auto Shazam</b> on, or try
    <a href="https://trackid.ninja/" target="_blank" rel="noopener">TrackID.ninja</a> (free for 2 hours of mixes a month${hours}),
    then paste what it finds here.${link.site === "youtube" ? " Keep the link in the box with it, and tapping a track's time plays the set from there." : ""}`);
}

// Skimming a mix for Shazam (skimplayer.js), offered where a link to one has no posted tracklist.
const skimOffers = new Map(); // a Skim button's number -> {mix, dj}
let mixTimer = 0;

/** A Skim button for a mix, for a DJ: the tap starts it, so phones let it play. second: not the main thing to do. */
function skimOffer(mix, dj, label = "Skim for Shazam", second = false) {
  const n = String(skimOffers.size + 1);
  skimOffers.set(n, { mix, dj });
  if (skimmer.playable(mix).site === "youtube") pv.readyPlayer(); // so it starts on the tap
  const long = skimmer.howLong(mix);
  return html`<span class="skim-offer" data-skim-offer><button class="${second ? "secondary" : "primary"}" type="button" data-act="skim" data-offer="${n}">${label}</button>
    <span class="muted">${long ? `${long}, ` : ""}for ${dj.name}</span></span>`;
}

/**
 * Analyse on ryser.id, for a show it hasn't got (mix, from readMix; dj, from whose): it opens ryser.id with the show filled
 * in, which works it out on its own computers, and the app waits for the tracklist (ryserwatch.js).
 */
function ryserOffer(mix, dj) {
  const n = String(skimOffers.size + 1);
  const link = mix.audio || mix.url;
  skimOffers.set(n, { mix, dj, link });
  return html`<span class="skim-offer" data-ryser-offer><a class="primary" href="${safeUrl(ryserAnalyse(link))}" target="_blank" rel="noopener"
    data-act="ryser" data-offer="${n}">Analyse on ryser.id ↗</a>
    <span class="muted">It works the show out on its own computers, with nothing playing here: free for 60 minutes of sets a month,
    with a free account there. The app looks for the tracklist every few minutes after, and saves it to ${dj.name}.</span></span>`;
}

/** The shows waiting on ryser.id, under "Find one show's tracks". */
function drawWaits(el) {
  const box = $("[data-ryser-waits]", el);
  if (!box) return;
  const list = ryserWatch.waiting();
  render(box, list.length ? html`Waiting for ryser.id: ${list.map((w, i) => html`${i ? ", " : ""}“${w.mix.name || w.mix.url}” for ${w.dj.name}
    <button class="link" type="button" data-act="ryser-forget" data-id="${w.mix.id}" aria-label="Stop waiting for ${w.mix.name || "it"}">Stop</button>`)}` : "");
}

/**
 * A show's link in "Find one show's tracks": its posted tracklist is saved under its DJ (added if they're new), or
 * it's offered for skimming.
 */
async function findMix(form) {
  const out = $("[data-mix-found]", form.parentElement);
  const text = form.elements.link.value;
  const link = mixLink(text);
  if (!link || link.site === "other" || link.site === "mixesdb") {
    if (text.trim()) out.textContent = "Paste a link to one show: on NTS, Worldwide FM, Mixcloud, SoundCloud or YouTube.";
    return;
  }
  out.textContent = link.site === "worldwidefm" ? "Finding the show on Worldwide FM's Mixcloud…" : "Looking for its tracklist…";
  let mix;
  let who;
  try {
    mix = await readMix(link);
    who = await skimmer.whose(mix);
  } catch (err) {
    if (form.elements.link.value === text) out.textContent = err.status || err.name === "TypeError" ? "Couldn't look that link up just now. Try again in a minute." : err.message;
    return;
  }
  if (form.elements.link.value !== text) return; // changed meanwhile
  const { dj, known } = who;
  if (mix.tracks.length) {
    if (!known) djs.save([...djs.list(), dj]);
    await djs.addPasted(dj, mix.tracks, Date.now(), mix.date || Date.now(), { id: mix.id, name: mix.name || undefined, url: mix.url, readAt: mix.readAt });
    render(out, html`<b>${plural(mix.tracks.length, "track")}</b> from ${mix.from}${mix.name ? `, “${mix.name}”` : ""}, saved to
      ${dj.name}${known ? "" : ", now one of your DJs"}. <a href="#/djs/${encodeURIComponent(djs.key(dj))}">See them →</a>`);
    form.reset();
    drawDjs(form.closest("#view-settings"));
    return;
  }
  if (!skimmer.playable(mix)) {
    out.textContent = `Nobody's posted a tracklist for ${mix.name ? `“${mix.name}”` : "it"}, and its sound isn't anywhere the app can play.`;
    return;
  }
  out.textContent = "No tracklist posted. Asking ryser.id…";
  const named = await onRyser(mix.audio || mix.url).catch(() => null);
  if (form.elements.link.value !== text) return;
  const see = html`<a href="#/djs/${encodeURIComponent(djs.key(dj))}">See them →</a>`;
  if (named) { // saved, credited; what it couldn't name can be skimmed
    if (!known) djs.save([...djs.list(), dj]);
    await djs.addPasted(dj, named.tracks, Date.now(), mix.date || Date.now(),
      { id: mix.id, name: mix.name || named.name || undefined, url: mix.url, credit: named.credit });
    const seconds = mix.seconds || named.seconds;
    const left = unnamed(seconds, named.known);
    const rest = left >= 10 * 60 ? skimOffer({ ...mix, seconds, known: named.known, base: named.tracks, credit: named.credit }, dj, "Skim the rest") : "";
    render(out, html`<b>${plural(named.tracks.length, "track")}</b> named by <a href="${safeUrl(named.credit)}" target="_blank" rel="noopener">ryser.id</a>${
      mix.name ? `, for “${mix.name}”` : ""}, saved to ${dj.name}${known ? "" : ", now one of your DJs"}. ${see}${
      rest ? html`<br>It couldn't name ${aboutMinutes(left)} of it. ${rest}` : ""}`);
    form.reset();
    drawDjs(form.closest("#view-settings"));
    return;
  }
  const from = mix.shared ? " (it plays from Worldwide FM's Mixcloud)" : "";
  render(out, html`No tracklist posted for ${mix.name ? html`<b>${mix.name}</b>` : "it"}${from}, and ryser.id hasn't worked it out yet.
    ${ryserOffer(mix, dj)}<br>Or play it here while Shazam listens on your phone: ${skimOffer(mix, dj, "Skim for Shazam", true)}${
    known ? "" : html` <span class="muted">(${dj.name} is added to your DJs when its tracks come in.)</span>`}`);
}

/** As you paste a show's link: looked up once you've stopped typing. */
function onMixInput(e) {
  const form = e.target.closest("[data-form=mix]");
  if (!form) return false;
  clearTimeout(mixTimer);
  if (mixLink(form.elements.link.value)) mixTimer = setTimeout(findMix, 500, form);
  return true;
}

async function savePaste(e) {
  e.preventDefault();
  const form = e.target;
  const el = e.currentTarget;
  const dj = djs.list().find((d) => djs.key(d) === form.dataset.dj);
  const { tracks, mix } = pasted(form);
  if (!dj || !tracks.length) return;
  $("button[type=submit]", form).disabled = true;
  try {
    const now = Date.now();
    await djs.addPasted(dj, tracks, now, mix?.date || djs.tracklistDate(form.elements.text.value, now) || now,
      mix ? { id: mix.id, name: mix.name || undefined, url: mix.url, readAt: mix.readAt, credit: mix.credit } : await pastedSet(form.elements.text.value) || {});
    toast(`Saved ${plural(tracks.length, "track")} for ${dj.name}. They'll show on shop pages.`);
  } catch (err) {
    toast("Couldn't save them on this phone.");
  }
  drawDjs(el);
}

/**
 * Read from photos: the typed lines in them go into the paste box, after anything already there, for you to
 * check before saving. The reader loads the first time (about 6 MB) and runs on the phone.
 */
async function readTracklistPhotos(input) {
  const form = input.closest("[data-form=paste]");
  const files = [...input.files];
  input.value = ""; // the same photos can be picked again
  if (!form || !files.length) return;
  const note = $("[data-paste-note]", form);
  const button = $("[data-act=dj-photos]", form);
  button.disabled = true;
  try {
    const { readPhotos } = await import("./ocr.js");
    const text = await readPhotos(files, {
      onLoad: (f) => { note.textContent = `Getting the text reader ready… ${Math.round(f * 100)}%`; },
      onStep: (i, n) => { note.textContent = n > 1 ? `Reading photo ${i} of ${n}…` : "Reading the photo…"; },
    });
    const box = form.elements.text;
    box.value = [box.value.trim(), text].filter(Boolean).join("\n");
    box.rows = Math.min(16, Math.max(6, box.value.split("\n").length + 1));
    box.dispatchEvent(new Event("input", { bubbles: true })); // counts the tracks, as when you paste
    note.textContent = text.trim() ? `${note.textContent} Check the lines: fix any letters it misread, or a missing dash, before saving.`
      : "Couldn't make out any typed lines. Try a closer, straighter photo.";
  } catch (err) {
    console.warn("Reading photos failed", err);
    note.textContent = "Couldn't read the photos on this phone.";
  } finally {
    button.disabled = false;
  }
}

async function addDj(e) {
  e.preventDefault();
  const form = e.target;
  const el = e.currentTarget;
  const link = form.elements.link.value.trim();
  if (!link) return;
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    // A link the app can read, or a name (a MixesDB link gives one). A name is looked up on NTS, for a show
    // of theirs; their MixesDB sets are found by it either way, and you can paste their other tracklists.
    const mixesdb = djs.mixesdbName(link);
    let dj;
    if (!mixesdb && djs.parseLink(link)) dj = await djs.lookUp(link);
    else {
      const named = djs.fromName(mixesdb || link);
      button.textContent = "Looking…";
      dj = (await djs.findOnNts(named.name).catch(() => null)) || named;
    }
    const pasting = dj.source === "pasted";
    if (djs.list().some((d) => djs.key(d) === djs.key(dj))) toast(`You already follow ${dj.name}.`);
    else {
      djs.save([...djs.list(), dj]);
      form.reset();
      toast(pasting ? `Added ${dj.name}. No NTS show of theirs; looking for their sets on MixesDB, and you can paste tracklists below.`
        : dj.source === "nts" && !djs.parseLink(link) ? `Added ${dj.name}, with their NTS show. Their shows are being read.`
          : `Added ${dj.name}. Their shows are being read.`);
    }
    drawDjs(el);
    if (pasting) {
      const row = [...$("#dj-list", el).querySelectorAll("[data-dj-row]")].find((r) => r.dataset.djRow === djs.key(dj));
      if (row) $("details", row).open = true;
    }
  } catch (err) {
    toast(err.message || "Couldn't add that.");
  } finally {
    button.disabled = false;
    button.textContent = "Add";
  }
}

$("#view-settings").addEventListener("click", onAccountsClick);
$("#view-settings").addEventListener("change", onAccountsChange);
$("#view-settings").addEventListener("input", onPasteInput);
$("#view-settings").addEventListener("submit", onAccountsSubmit);

const welcome = createWelcome({
  el: $("#view-setup"), html, render, raw: (s) => new Html(s), toast, inBrowserTab: iosBrowserTab, connectDiscogs, go,
});

// ---------------------------------------------------------------------------
// Map

let map = null;
const markers = new Map(); // what's drawn: a shop's key, or a group's -> its marker
let here = prefs.get("lastPosition", null); // {lat, lon, at}
let hereMarker = null;
let areaCtrl = null;
let sheetShop = null;

/** key: a shop to go to and open. */
function showMap(key = "") {
  if (!window.L) {
    setTimeout(showMap, 50, key); // Leaflet is still loading
    return;
  }
  if (!map) initMap(!key);
  else map.invalidateSize();
  drawShops();
  checkHere();
  if (key) showShop(key);
}

async function showShop(key) {
  await shops.load();
  if (!shops.get(key)) await shops.loadWorld();
  const shop = shops.get(key);
  if (!shop || route.name !== "map") return;
  if (shops.onMap(shop)) map.setView([shop.lat, shop.lon], Math.max(map.getZoom(), 16), { animate: false });
  openSheet(key);
}

function initMap(findMe = true) {
  // Start where you left the map, else where you last were, else the whole world until your
  // location comes in.
  const saved = prefs.get("mapView");
  const last = prefs.get("lastPosition", null);
  map = L.map("map", { zoomControl: false, attributionControl: true, worldCopyJump: true })
    .setView(saved?.center || (last ? [last.lat, last.lon] : [20, 10]), saved?.zoom || (last ? 15 : 2));
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  }).addTo(map);
  map.on("moveend", () => {
    const c = map.getCenter();
    prefs.set("mapView", { center: [c.lat, c.lng], zoom: map.getZoom() });
    $("#map").classList.toggle("near", map.getZoom() >= 16);
    drawShops();
    searchSoon();
  });
  let moved = 0;
  map.on("move", () => { // shops come in as you drag
    if (performance.now() - moved < 120) return;
    moved = performance.now();
    drawShops();
  });
  map.on("click", () => {
    closeSheet();
    closeFind();
  });
  $("#map").classList.toggle("near", map.getZoom() >= 16);
  shops.load().then(() => {
    drawShops();
    checkHere();
  });
  shops.loadWorld().then(() => {
    drawShops();
    searchSoon();
  });
  $("#locate").addEventListener("click", () => locate(true));
  locate(!saved && findMe);
}

function shopIcon(shop) {
  const linked = shops.isLinked(shop) || shops.isMine(shop);
  return L.divIcon({
    className: "",
    html: fmt(html`<div class="pin ${linked ? "linked" : ""}"><span class="dot"></span><span class="label">${shop.name}</span></div>`),
    iconSize: [0, 0],
  });
}

const APART_PX = 52; // shops closer than this on the screen make one marker, with how many
const CLOSE_PX = 30; // up close, where they have their names: only when they'd be on top of each other
const ALL_APART_ZOOM = 18; // from here, every shop has its own
const YOURS_APART_ZOOM = 10; // and from here, the ones you can check do

function groupIcon(n, yours) {
  const size = 34 + Math.min(26, Math.round(Math.log2(n) * 2.6));
  return L.divIcon({
    className: "",
    html: fmt(html`<div class="pin many ${yours ? "yours" : ""}" style="--size:${size}px"><span>${num(n)}</span></div>`),
    iconSize: [0, 0],
  });
}

let grouped = { from: "", zoom: 0, groups: [] };
/** The world's shops as the markers to draw at this zoom: [{x, y, shops, linked}], in pixels on the whole map. */
function shopGroups() {
  const zoom = map.getZoom();
  const linked = new Set(shops.list().filter((s) => shops.isLinked(s) || shops.isMine(s)).map((s) => s.key));
  const from = [zoom, shops.stamp(), ...linked].join();
  if (grouped.from !== from) {
    const points = shops.everywhere().map((shop) => {
      const { x, y } = map.project([shop.lat, shop.lon], zoom);
      return { x, y, shop };
    });
    const alone = (p) => zoom >= ALL_APART_ZOOM || (zoom >= YOURS_APART_ZOOM && linked.has(p.shop.key));
    const groups = [...points.filter(alone).map((p) => ({ x: p.x, y: p.y, points: [p] })),
      ...groupPoints(points.filter((p) => !alone(p)), zoom >= 16 ? CLOSE_PX : APART_PX)];
    grouped = {
      from, zoom, groups: groups.map((g) => ({
        x: g.x, y: g.y, shops: g.points.map((p) => p.shop), yours: g.points.some((p) => linked.has(p.shop.key)),
      })),
    };
  }
  return grouped.groups;
}

/** Draw the shops in view, and a bit around it so they're there as you drag. */
function drawShops() {
  if (!map || !Number.isInteger(map.getZoom())) return; // mid-pinch
  const zoom = map.getZoom();
  const view = map.getPixelBounds();
  const [w, h] = [view.max.x - view.min.x, view.max.y - view.min.y];
  const within = (g, pad) => g.x > view.min.x - w * pad && g.x < view.max.x + w * pad && g.y > view.min.y - h * pad && g.y < view.max.y + h * pad;
  const wanted = new Map();
  let inView = 0;
  for (const g of shopGroups()) {
    if (!within(g, 0.6)) continue;
    if (within(g, 0)) inView += g.shops.length;
    const one = g.shops.length === 1;
    wanted.set(one ? `${g.shops[0].key}|${g.yours}` : `${zoom}|${g.shops[0].key}|${g.shops.length}|${g.yours}`, g);
  }
  for (const [key, marker] of markers) {
    if (wanted.has(key)) continue;
    marker.remove();
    markers.delete(key);
  }
  for (const [key, g] of wanted) {
    if (markers.has(key)) continue;
    const [shop] = g.shops;
    const one = g.shops.length === 1;
    const marker = L.marker(one ? [shop.lat, shop.lon] : map.unproject([g.x, g.y], zoom), {
      icon: one ? shopIcon(shop) : groupIcon(g.shops.length, g.yours), zIndexOffset: g.yours ? 1000 : one ? 0 : 500, keyboard: true,
      title: one ? shop.name : plural(g.shops.length, "record shop"),
    }).on("click", (e) => {
      L.DomEvent.stopPropagation(e);
      if (one) openSheet(shop.key);
      else openGroup(g);
    }).addTo(map);
    markers.set(key, marker);
  }
  if (shops.hasWorld()) mapStatus(inView ? plural(inView, "record shop") : "No record shops here");
  else if (zoom < 12) mapStatus("Zoom in to find record shops");
}

/** Tap a group: go in to where its shops come apart. */
function openGroup(g) {
  const box = L.latLngBounds(g.shops.map((s) => [s.lat, s.lon]));
  map.setView(box.getCenter(), Math.min(18, Math.max(map.getZoom() + 1, map.getBoundsZoom(box, false, L.point(60, 120)))));
}

function mapStatus(text) {
  const el = $("#map-status");
  el.textContent = text || "";
  el.hidden = !text;
}

let searchTimer = 0;
/** Look for shops newer than the app's own list, once the map's been still a moment. */
function searchSoon() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(searchHere, 600);
}

async function searchHere() {
  if (!map || map.getZoom() < 12) return;
  const b = map.getBounds();
  areaCtrl?.abort();
  areaCtrl = new AbortController();
  const ctrl = areaCtrl;
  const quiet = shops.hasWorld(); // these are only extras then
  const timer = setTimeout(() => { if (!quiet) mapStatus("Finding record shops…"); }, 400);
  try {
    const asked = await shops.searchArea(b.getSouth(), b.getWest(), b.getNorth(), b.getEast(), { signal: ctrl.signal });
    if (asked) drawShops();
    if (!quiet) mapStatus("");
  } catch (err) {
    if (err.name !== "AbortError" && !quiet) mapStatus(err.message);
  } finally {
    clearTimeout(timer);
  }
}

function locate(recenter) {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition((pos) => {
    here = { lat: pos.coords.latitude, lon: pos.coords.longitude, at: Date.now() };
    prefs.set("lastPosition", here);
    if (map) {
      const ll = [here.lat, here.lon];
      if (!hereMarker) {
        hereMarker = L.circleMarker(ll, { radius: 7, weight: 3, color: "#fff", fillColor: "#2f80ed", fillOpacity: 1 }).addTo(map);
      } else hereMarker.setLatLng(ll);
      if (recenter) map.setView(ll, Math.max(map.getZoom(), 15));
    }
    checkHere();
  }, (err) => {
    if (recenter && err.code === err.PERMISSION_DENIED) toast("Location is off, so move the map to your shop.");
  }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
}

/** "At Snickars Records?" when you're standing next to a linked shop. */
function checkHere() {
  const el = $("#here-banner");
  if (!here || Date.now() - here.at > 15 * 60e3) {
    el.hidden = true;
    return;
  }
  let best = null;
  for (const shop of shops.list()) {
    if (!shops.isLinked(shop) || shop.lat == null) continue;
    const d = shops.distanceM(here, shop);
    if (d < 120 && (!best || d < best.d)) best = { shop, d };
  }
  if (!best) {
    el.hidden = true;
    return;
  }
  render(el, html`<div><small>You're at</small><b>${best.shop.name}</b></div>
    <a class="primary" href="#/results/${encodeURIComponent(best.shop.key)}">Check my playlists</a>`);
  el.hidden = false;
}

// Find a shop on the map by its name: the magnifier, top right. Every shop is on the phone already
// (see shops.loadWorld), so it's searched as you type, nearest first.

let findIndex = { stamp: -1, items: [] };
function findItems() {
  if (findIndex.stamp !== shops.stamp()) {
    findIndex = { stamp: shops.stamp(), items: shops.everywhere().map((shop) => ({ shop, text: shopText(shop) })) };
  }
  return findIndex.items;
}

function openFind() {
  $("#shop-find").hidden = false;
  const input = $("#shop-find-q");
  input.focus();
  input.select();
  findNow();
}

function closeFind() {
  if (!$("#shop-find")) return; // a page older than this file, for a moment after an update
  $("#shop-find").hidden = true;
  $("#shop-find-q").blur();
}

async function findNow() {
  const input = $("#shop-find-q");
  const list = $("#shop-find-list");
  const q = input.value;
  const show = (h) => {
    render(list, h);
    list.hidden = !h;
  };
  if (!searchTerms(q).length) {
    show("");
    return;
  }
  if (!shops.hasWorld()) {
    show(html`<li class="find-note muted small"><span class="spinner"></span> Getting the world's record shops…</li>`);
    await shops.loadWorld();
    if (input.value !== q) return; // you've typed more since
  }
  const you = here && Date.now() - here.at < 3600e3 ? here : null;
  const c = map?.getCenter();
  const from = you || (c && { lat: c.lat, lon: c.lng }); // nearest to you, else to where the map is
  const { found, total } = findShops(q, findItems(), (s) => (from ? shops.distanceM(from, s) : 0));
  const row = (s) => html`<li><button type="button" class="find-row" data-find="${s.key}">
    <b>${s.name}</b>
    <span class="muted small">${[s.address, you && `${shops.formatDistance(shops.distanceM(you, s))} away`].filter(Boolean).join(" · ")}</span>
    ${shops.isMine(s) ? html`<span class="find-tag">My shop</span>` : ""}
  </button></li>`;
  show(found.length
    ? html`${found.map(row)}${total > found.length
      ? html`<li class="find-note muted small">And ${plural(total - found.length, "more shop")}: type more of the name.</li>` : ""}`
    : html`<li class="find-note muted small">No record shop on the map has “${q.trim()}” in its name.</li>`);
}

// (?. : missing for a moment after an update, if the page is older than this file)
$("#find-shop")?.addEventListener("click", openFind);
$("#shop-find-q")?.addEventListener("input", findNow);
$("#shop-find-q")?.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  $("#shop-find-list [data-find]")?.click(); // the best one
});
$("#shop-find")?.addEventListener("click", (e) => {
  const row = e.target.closest("[data-find]");
  if (row) {
    closeFind();
    showShop(row.dataset.find);
  } else if (e.target.closest("[data-act=find-close]")) closeFind();
});

// ---------------------------------------------------------------------------
// Shop sheet (tap a shop on the map)

let sheetCtrl = null;

function closeSheet() {
  sheetCtrl?.abort();
  sheetShop = null;
  $("#sheet").hidden = true;
}

async function openSheet(key) {
  const shop = shops.get(key);
  if (!shop) return;
  sheetCtrl?.abort();
  sheetCtrl = new AbortController();
  sheetShop = shop;
  $("#sheet").hidden = false;
  if (!ready()) {
    renderSheet(shop, { state: "connect" });
    return;
  }
  renderSheet(shop, { state: shops.isLinked(shop) ? "linked" : "searching" });
  if (shops.isLinked(shop)) {
    loadSellerInfo(shop, sheetCtrl.signal);
  } else {
    findLink(shop, sheetCtrl.signal);
  }
}

async function loadSellerInfo(shop, signal) {
  const users = shops.linksFor(shop);
  const info = [];
  for (const u of users) {
    try {
      info.push(await dg.user(u, { signal }));
    } catch (err) {
      if (err.name === "AbortError") return;
      info.push({ username: u, error: err.message });
    }
  }
  if (sheetShop === shop) renderSheet(shop, { state: "linked", info });
}

async function findLink(shop, signal) {
  try {
    const found = await shops.findDiscogs(shop, { signal });
    if (sheetShop !== shop) return;
    if (found.confirmed.length) {
      shops.setLinks(shop, found.confirmed.map((u) => u.username));
      drawShops();
      renderSheet(shop, { state: "linked", info: found.confirmed });
    } else if (found.candidates.length) {
      renderSheet(shop, { state: "ask", candidates: found.candidates });
    } else {
      renderSheet(shop, { state: "none" });
    }
  } catch (err) {
    if (err.name === "AbortError") return;
    if (sheetShop === shop) renderSheet(shop, { state: "none", error: err.message });
  }
}

/** Where a seller's stock is: its Discogs seller page, or its webshop. */
const sellerUrl = (u) => (u.webshop ? safeUrl(u.uri) : `https://www.discogs.com/seller/${encodeURIComponent(u.username)}/profile`);
/** "1,758 for sale", "about 1,760 for sale" (a webshop not read yet only says how many pages it has). */
const forSale = (u) => `${u.approx ? "about " : ""}${num(u.num_for_sale)} for sale`;

function sellerLine(u) {
  if (u.error) return html`<li><b>${dg.isWebshop(u.username) ? siteDomain(u.username.slice(3)) : u.username}</b> <span class="muted">${u.error}</span></li>`;
  if (u.webshop) {
    return html`<li><a href="${sellerUrl(u)}" target="_blank" rel="noopener"><b>${u.name || siteDomain(u.uri)}</b></a>
      <span class="muted">Their webshop · ${forSale(u)}</span></li>`;
  }
  const rating = u.seller_rating != null && u.seller_num_ratings ? html` · ${u.seller_rating}% positive` : "";
  return html`<li><a href="https://www.discogs.com/seller/${encodeURIComponent(u.username)}/profile" target="_blank" rel="noopener"><b>${u.username}</b></a>
    <span class="muted">${num(u.num_for_sale)} for sale${rating}${u.location ? html` · ${u.location}` : ""}</span></li>`;
}

/** Put the shop in My shops, or take it out. */
function mineButton(shop) {
  const yes = shops.isMine(shop);
  return html`<button class="secondary wide mine ${yes ? "on" : ""}" data-act="mine" type="button" aria-pressed="${yes ? "true" : "false"}">${yes ? "✓ In My shops" : "+ Add to My shops"}</button>`;
}

/** From a shop's sheet or its records. Redraws the button it was tapped on. */
function toggleMine(shop, btn) {
  const yes = !shops.isMine(shop);
  shops.setMine(shop, yes);
  shopsDrawn = { head: "", list: "" };
  drawShops();
  if (btn.classList.contains("mine")) btn.outerHTML = fmt(mineButton(shop));
  toast(yes ? `${shop.name} is in My shops.` : `${shop.name} is out of My shops.`, 3000, yes ? { href: "#/shops", label: "See My shops", here: true } : null);
}

function renderSheet(shop, { state, info = [], candidates = [], error = "" }) {
  const dist = here && shops.onMap(shop) && Date.now() - here.at < 3600e3 ? shops.formatDistance(shops.distanceM(here, shop)) : "";
  const site = safeUrl(shop.website.startsWith("http") ? shop.website.replace(/^http:/, "https:") : shop.website ? `https://${shop.website}` : "");
  const head = html`
    <button class="close" data-act="close" type="button" aria-label="Close">×</button>
    <h2>${shop.name}</h2>
    <p class="muted">${[shop.address, dist && `${dist} away`].filter(Boolean).join(" · ")}
      ${site ? html`${shop.address || dist ? " · " : ""}<a href="${site}" target="_blank" rel="noopener">${siteDomain(shop.website)}</a>` : ""}</p>`;
  const linkForm = html`
    <form class="row" data-form="link">
      <input name="link" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Their Discogs or webshop link" required>
      <button type="submit">Link</button>
    </form>
    <p class="muted small">On discogs.com, open the shop's seller page and copy its address, e.g. discogs.com/seller/<i>name</i>.
      Or paste their webshop's address, if it runs on Common Ground (its pages say so at the bottom).</p>`;
  let body;
  if (state === "connect") {
    const back = shops.isLinked(shop) ? `#/results/${encodeURIComponent(shop.key)}` : `#/setup/${encodeURIComponent(`#/map/${encodeURIComponent(shop.key)}`)}`;
    body = html`<p>See which of its records are on your playlists. You'll need to connect Spotify and Discogs, once.</p>
      <a class="primary big wide" href="${back}">Connect</a>${mineButton(shop)}`;
  } else if (state === "linked") {
    body = html`
      <ul class="sellers">${info.length ? info.map(sellerLine) : shops.linksFor(shop).map((u) => html`<li><b>${u}</b></li>`)}</ul>
      <a class="primary big wide" href="#/results/${encodeURIComponent(shop.key)}">Check my playlists</a>
      ${mineButton(shop)}
      <details class="change"><summary>Wrong shop?</summary>${linkForm}
        <button class="link" data-act="unlink" type="button">Unlink this shop</button></details>`;
  } else if (state === "searching") {
    body = html`<p class="searching"><span class="spinner"></span> Looking for this shop's stock online…</p>${mineButton(shop)}`;
  } else if (state === "ask") {
    body = html`<p><b>Is this their ${candidates.every((u) => u.webshop) ? "webshop" : candidates.some((u) => u.webshop) ? "shop online" : "Discogs shop"}?</b></p>
      <ul class="candidates">${candidates.map((u) => html`<li>
        ${safeUrl(u.avatar_url) ? html`<img src="${safeUrl(u.avatar_url)}" alt="" loading="lazy">` : ""}
        <div><a href="${sellerUrl(u)}" target="_blank" rel="noopener"><b>${u.webshop ? u.name || siteDomain(u.uri) : u.username}</b></a>
          <div class="muted small">${[u.webshop ? "Webshop" : u.location, forSale(u), siteDomain(u.home_page)].filter(Boolean).join(" · ")}</div></div>
        <div class="yn"><button class="primary" data-act="yes" data-user="${u.username}" type="button">Yes</button>
          <button data-act="no" data-user="${u.username}" type="button">No</button></div></li>`)}</ul>
      ${mineButton(shop)}
      <details class="change"><summary>It's a different account</summary>${linkForm}</details>`;
  } else {
    body = html`<p>${error || "Couldn't find this shop's stock online, so its records can't be checked."}</p>${mineButton(shop)}
      <details class="change"><summary>Know where they list their records?</summary>${linkForm}</details>`;
  }
  render($("#sheet"), html`${head}${body}`);
}

$("#sheet").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn || !sheetShop) return;
  const shop = sheetShop;
  const act = btn.dataset.act;
  if (act === "close") closeSheet();
  if (act === "mine") toggleMine(shop, btn);
  if (act === "yes") {
    shops.setLinks(shop, [...new Set([...shops.linksFor(shop), btn.dataset.user])]);
    drawShops();
    openSheet(shop.key);
  }
  if (act === "no") {
    shops.reject(shop, btn.dataset.user);
    btn.closest("li").remove();
    if (!$("#sheet .candidates li")) renderSheet(shop, { state: "none" });
  }
  if (act === "unlink") {
    for (const u of shops.linksFor(shop)) shops.reject(shop, u);
    shops.setLinks(shop, []);
    drawShops();
    renderSheet(shop, { state: "none" });
  }
});

$("#sheet").addEventListener("submit", async (e) => {
  if (e.target.dataset.form !== "link" || !sheetShop) return;
  e.preventDefault();
  const shop = sheetShop;
  const text = e.target.elements.link.value.trim();
  // A link to anywhere but Discogs: maybe the shop's Common Ground webshop.
  if (/^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+([/?#]|$)/i.test(text) && !/discogs\.com/i.test(text)) {
    if (!dg.canReadWebshop(text) && /[/:]/.test(text)) {
      toast("Crate Finder can read webshops at common-ground.io addresses. One on a shop's own domain needs adding to the app first.", 6000);
      return;
    }
    const u = await dg.findWebshop(text, { quick: false });
    if (u) {
      if (!u.num_for_sale) toast(`${u.name || "Their webshop"} has nothing for sale right now.`);
      shops.setLinks(shop, [u.username]);
      drawShops();
      renderSheet(shop, { state: "linked", info: [u] });
      return;
    }
    if (/[/:]/.test(text)) { // a Discogs username can have a dot in it, but not these
      toast("That isn't a Discogs link or a Common Ground webshop (or it can't be reached right now).");
      return;
    }
  }
  const name = parseDiscogsShop(text);
  if (!name) {
    toast("That doesn't look like a Discogs link or username.");
    return;
  }
  try {
    const u = await dg.user(name, { fresh: true });
    if (!u.num_for_sale) toast(`${u.username} has nothing for sale on Discogs right now.`);
    shops.setLinks(shop, [u.username]);
    drawShops();
    renderSheet(shop, { state: "linked", info: [u] });
  } catch (err) {
    toast(err.status === 404 ? `No Discogs user called ${name}.` : err.message);
  }
});

// ---------------------------------------------------------------------------
// Results: this shop's stock vs your playlists

let run = null;
let openWith = null; // {key, filter}: open that shop's page on that chip (My shops' links to what's new)
const stockReads = new Map(); // shop key -> its page, while its stock is being read (in the background too)

function stopResults() {
  run?.ctrl.abort();
  run = null;
}

/** New records (see seenMarker in discogs.js): copies the app first saw after you last looked at the shop. */
const isNew = (r, l) => (l.seen || 0) > r.since;

/**
 * Once you've seen the shop's stock against your playlists, read to the end, what's in it isn't new
 * any more (on My shops, and next time you open the shop). This visit keeps showing what was new.
 */
function noteLooked(r) {
  if (r.looked || !r.done || r.error || !r.idx || route.name !== "results" || route.arg !== r.shop.key) return;
  r.looked = true;
  markLooked(r.shop.key);
}

/** full: read all the shop's stock again (↻), not just what's been listed since last time. */
async function openResults(key, { full = false } = {}) {
  await shops.load();
  const filter = openWith?.key === key ? openWith.filter : null;
  openWith = null;
  if (run?.shop.key === key && !run.ctrl.signal.aborted) {
    if (filter) run.filter = filter;
    noteLooked(run);
    renderResults(run, true); // still loading in the background, or finished
    return;
  }
  stopResults();
  const shop = shops.get(key);
  const el = $("#view-results");
  if (!shop) {
    render(el, html`<p class="empty">That shop isn't on this phone yet. <a href="#/map">Back to the map</a></p>`);
    return;
  }
  const users = shops.linksFor(shop);
  if (!users.length) {
    go("#/map");
    openSheet(shop.key);
    return;
  }
  const r = {
    shop, users, ctrl: new AbortController(), idx: null, pending: [],
    acc: { records: [], artists: new Map(), seen: new Set() },
    progress: new Map(), filter: filter || "all", stage: "Reading your playlists…", error: "", listings: new Map(), prices: new Map(),
    sellers: new Map(), started: Date.now(), since: lookedAt(shop.key),
    wantIdx: null, wantAcc: { records: [], seen: new Set() }, wantLoading: false, wantError: "", // your Discogs wantlist
    djIdx: null, djAcc: { records: [], artists: new Map(), seen: new Set() }, // what your DJs played
  };
  run = r;
  scheduleRender(r, true);
  const signal = r.ctrl.signal;
  const tick = setInterval(() => (r.done || run !== r ? clearInterval(tick) : scheduleRender(r)), 2000);

  for (const u of users) dg.user(u, { signal }).then((info) => { r.sellers.set(u, info); scheduleRender(r); }).catch(() => {});

  const addBatch = (batch) => {
    if (run !== r) return; // you've opened another shop: this read only finishes, and is saved
    for (const l of batch) r.listings.set(`${l.seller}:${l.id}`, l);
    if (r.idx) matchInventory(batch, r.idx.index, r.acc);
    else r.pending.push(...batch);
    if (r.wantIdx) matchWants(r, batch);
    if (r.djIdx) matchInventory(batch, r.djIdx.index, r.djAcc);
    scheduleRender(r);
  };
  // Start downloading stock straight away; read playlists at the same time. Opening another shop doesn't
  // stop it: it finishes behind that shop's (a big shop takes minutes) and is saved, so it isn't read
  // from the start again next time, and My shops counts it.
  const stock = Promise.all(users.map((u) => dg.loadInventory(u, {
    forceFull: full,
    background: () => run !== r,
    onBatch: addBatch,
    onProgress: (p) => {
      r.progress.set(u, p);
      scheduleRender(r);
      if (route.name === "shops") drawMyShops();
    },
  })));
  stockReads.set(shop.key, r);
  const readDone = () => {
    if (stockReads.get(shop.key) === r) stockReads.delete(shop.key);
    if (route.name === "shops") drawMyShops();
  };
  stock.then(readDone, readDone);
  if (wantsOn()) loadWants(r);
  getDjIndex().then((idx) => {
    if (run !== r || !idx) return;
    r.djIdx = idx;
    matchInventory([...r.listings.values()], idx.index, r.djAcc); // the stock read so far; addBatch does the rest
    scheduleRender(r);
  }).catch(() => {}); // no DJs' tracks: the page works without them
  try {
    r.idx = await getIndex((done, total) => {
      r.stage = total ? `Reading your playlists… ${done} of ${total}` : "Reading your playlists…";
      scheduleRender(r);
    });
    if (run !== r) return;
    r.stage = "";
    matchInventory(r.pending, r.idx.index, r.acc);
    r.pending = [];
    scheduleRender(r);
    await stock;
  } catch (err) {
    if (err.name === "AbortError" || run !== r) return;
    if (err.needsLogin) {
      toast(err.message);
      go("#/settings");
      return;
    }
    r.stage = ""; // nothing is still being read: no spinner under the error
    r.error = err.status === 403
      ? "Discogs won't show this shop's stock to apps (it may be on holiday or private)."
      : err.status === 429 && "retryAfter" in err // Spotify's refusal, while reading your playlists
        ? "Spotify is asking Crate Finder to slow down, so your playlists couldn't be read. Try again in a few minutes."
        : err.message || "Something went wrong.";
  }
  if (run !== r) return; // its stock finished after you opened another shop: saved, nothing to show
  r.done = true;
  noteLooked(r);
  scheduleRender(r);
  if (!r.error && r.idx) checkPrices(r);
}

/** Include your Discogs wantlist when browsing a shop? Remembered for every shop; on unless you leave it out. */
const wantsOn = () => prefs.get("withWants", true) !== false;

/** Look listings up on your wantlist (each once). */
function matchWants(r, listings) {
  for (const l of listings) {
    const k = `${l.seller}:${l.id}`;
    if (r.wantAcc.seen.has(k)) continue;
    r.wantAcc.seen.add(k);
    const m = matchWant(l, r.wantIdx);
    if (m) r.wantAcc.records.push({ listing: l, ...m });
  }
}

/**
 * Read your Discogs wantlist (saved, and read again when it's over an hour old: a request per 100
 * records), then look up the shop's stock read so far on it. New stock is looked up as it comes in.
 */
async function loadWants(r) {
  if (r.wantIdx || r.wantLoading) return;
  r.wantLoading = true;
  r.wantError = "";
  scheduleRender(r);
  try {
    if (!discogsUser) {
      discogsUser = (await dg.identity()).username;
      prefs.set("discogsUser", discogsUser);
    }
    const { wants } = await dg.wantlist(discogsUser, { signal: r.ctrl.signal });
    if (run !== r) return;
    r.wantIdx = buildWantIndex(wants);
    matchWants(r, r.listings.values());
    if (r.done && !r.error && r.idx) checkPrices(r); // the stock was in first: price the wantlist's records too
  } catch (err) {
    if (err.name === "AbortError" || run !== r) return;
    r.wantError = err.status === 404 ? "Discogs couldn't find your wantlist." : err.message || "Couldn't read your wantlist.";
  } finally {
    r.wantLoading = false;
    scheduleRender(r);
  }
}

/** The records whose price is checked: those on your playlists, and on your wantlist when it's included. */
function pricedListings(r) {
  const out = summarize(r.acc).records.map((m) => m.listing);
  if (wantsOn()) out.push(...r.wantAcc.records.map((m) => m.listing));
  return [...new Set(out)]; // a record on both once
}

/**
 * "Is this a good price?" for the records on your playlists and wantlist: once the stock is in, look
 * up the cheapest copy of each on Discogs (one request each, saved for a day). Asked again while it
 * runs (your wantlist came in), it goes round again for the records it hasn't priced.
 */
async function checkPrices(r) {
  if (r.pricing) {
    r.priceAgain = true;
    return;
  }
  r.pricing = true;
  try {
    do {
      r.priceAgain = false;
      await checkPricesOnce(r);
    } while (r.priceAgain && run === r && !r.ctrl.signal.aborted);
  } finally {
    r.pricing = false;
  }
}

async function checkPricesOnce(r) {
  // A webshop's catalogue says the Discogs release of only some records: look up the rest (once each).
  const unknown = pricedListings(r).filter((l) => !l.releaseId && l.price && dg.isWebshop(l.seller));
  r.priceCheck = { done: 0, total: unknown.length };
  for (const l of unknown) {
    if (run !== r) return;
    try {
      l.releaseId = await dg.releaseOf(l, { signal: r.ctrl.signal });
    } catch (err) {
      if (err.name === "AbortError") return;
    }
    r.priceCheck.done += 1;
    scheduleRender(r);
  }
  const todo = new Map(); // release -> currency
  for (const l of pricedListings(r)) {
    if (l.releaseId && l.price?.currency && !r.prices.has(l.releaseId)) todo.set(l.releaseId, l.price.currency);
  }
  r.priceCheck = { done: 0, total: todo.size };
  for (const [id, currency] of todo) {
    if (run !== r) return;
    try {
      r.prices.set(id, await dg.priceStats(id, currency, { signal: r.ctrl.signal }));
    } catch (err) {
      if (err.name === "AbortError") return;
      r.prices.set(id, null);
      if (err.status === 401 || err.status === 0) break; // no point carrying on
    }
    r.priceCheck.done += 1;
    scheduleRender(r);
  }
  r.priceCheck.done = r.priceCheck.total;
  scheduleRender(r);
}

// ---------------------------------------------------------------------------
// Playing: tap a cover for a 30-second preview from Deezer, inside Crate Finder. The staff
// card has the full song on Spotify (on your Spotify app, with Premium; else it opens Spotify).
//
// A play target says what to play for a row: {song, songArtists, id, name} for the song on your
// playlists (id: its Spotify track), {title, artist} for the record, and fallback: a song by the
// artist from your playlists ({id, name, artists}).

let nowPlaying = { key: "", via: "" }; // via: "loading" | "preview" | "spotify"

function setPlaying(key, via) {
  if (key && via !== "skim" && skimmer.active()) skimmer.pause(); // Shazam would hear this instead
  nowPlaying = { key, via };
  if (route.name === "results" && run) renderResults(run, true);
  if (route.name === "bargains") drawBargains(true);
  if (route.name === "shops") drawSearch();
  if (route.name === "djs" || djView.nonstop()) djView.playing();
  if (route.name === "scan") scanView.playing();
}

function stopPlaying() {
  if (nowPlaying.via === "spotify") sp.pause().catch(() => {});
  else if (nowPlaying.via === "skim") skimmer.pause();
  else pv.stop();
  setPlaying("", "");
}

pv.listen({
  onStop: (failed, ended) => {
    if (nowPlaying.via === "skim") { // a set being skimmed
      skimmer.videoStopped(ended);
      return false;
    }
    if (nowPlaying.via !== "preview") return false;
    if (ended && (route.name === "djs" || djView.nonstop()) && djView.ended()) return true; // sampling a show, or playing it non-stop: the next track follows
    setPlaying("", "");
    if (failed) toast("The preview stopped. Check your connection.");
    return false;
  },
  onProgress: (share, seconds) => {
    if (seconds != null && nowPlaying.via === "skim" && skimmer.videoTime(seconds, share)) return;
    if (seconds != null) djView.progress(seconds);
    const cover = document.querySelector(`.cover[data-play="${CSS.escape(nowPlaying.key)}"]`);
    cover?.style.setProperty("--played", share.toFixed(3));
  },
});

/** The song on Spotify when it's known (see findOnSpotify), or a search for it. */
function spotifyLink(target, song = spotifySong(target)) {
  if (song) return { href: `https://open.spotify.com/track/${encodeURIComponent(song.id)}`, label: "Play on Spotify" };
  const by = target.song && target.songArtists?.length ? target.songArtists[0] : target.artist;
  return { href: `https://open.spotify.com/search/${encodeURIComponent(`${by} ${target.song || target.title}`)}`, label: "Search Spotify" };
}

/** A search on YouTube for the row's song or record, for the toast when there's nothing to play here. */
function youtubeLink(target) {
  const artist = target.songArtists?.length ? target.songArtists : target.artist;
  return { href: youtubeSearchUrl(artist, target.song || target.title), label: "Search YouTube" };
}

/** The record's own YouTube video, from its Discogs page (see pv.findVideo); null when there's none, undefined when nobody could be asked. */
async function videoFor(target) {
  try {
    const releaseId = target.releaseId || (target.listing ? await dg.releaseOf(target.listing) : null);
    if (target.byName) return await pv.findSongVideo({ song: target.song, artist: target.songArtists, releaseId });
    return await pv.findVideo({
      releaseId, song: target.song || target.fallback?.name || "", title: target.title,
      artist: target.songArtists?.length ? target.songArtists : target.artist,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    return undefined; // Discogs couldn't be asked: the toast offers a YouTube search instead
  }
}

/** What to add when there's no video: how to find more, for someone without a YouTube key. Said once. */
function moreVideos() {
  if (yt.hasKey() || prefs.get("ytKeyTip")) return "";
  prefs.set("ytKeyTip", true);
  return " A free YouTube key finds many more: see Settings.";
}

/**
 * Find the target's video and play it in the player above the tabs. none(): what to say when there isn't one.
 * Resolves false only when it has none: not when it couldn't be looked for.
 */
async function playItsVideo(key, target, none, refused = null) {
  const spotify = sp.isSignedIn() && !target.notOnSpotify;
  if (spotify) findOnSpotify(target); // for the player's Spotify button
  const video = await videoFor(target);
  if (nowPlaying.key !== key) return true; // you tapped something else meanwhile
  if (refused && (!video || video.id === refused.id)) {
    setPlaying("", "");
    toast("YouTube only plays that one on its own site.", 7000, { href: watchUrl(refused.id), label: "Open YouTube" });
    return false;
  }
  if (!video) {
    setPlaying("", "");
    toast(video === undefined && target.byName ? "Couldn't look for its video just now. Try again in a minute." : none(), 7000, youtubeLink(target));
    return video === undefined;
  }
  setPlaying(key, "preview");
  const artist = [].concat(target.songArtists?.length ? target.songArtists : target.artist).filter(Boolean)[0] || "";
  // YouTube stops when the phone locks or you leave the app; the Spotify app keeps going.
  const onSpotify = spotify ? () => playOnSpotify(key, target) : null;
  const started = await pv.playVideo(video, { artist, onSpotify });
  if (nowPlaying.key !== key) return true;
  if (started === "refused") { // try the song's next best video
    await pv.refuseVideo(video.id);
    if (nowPlaying.key !== key) return true;
    pv.stop();
    setPlaying(key, "loading");
    return playItsVideo(key, target, none, video);
  }
  const wanted = target.song && !video.exact ? ` (no video of “${target.song}”)` : "";
  if (!started) toast(`Tap the video to play “${video.title}”${wanted}.`, 5000);
  else if (wanted) toast(`Playing “${video.title}”${wanted}.`, 4000);
  else if (onSpotify && !prefs.get("ytLockTip")) {
    prefs.set("ytLockTip", true);
    toast("YouTube stops when your phone locks. To keep listening, tap Spotify on the player.", 6000);
  } else if (!onSpotify) pocketTip();
  return true;
}

/** Said once. */
function pocketTip() {
  if (prefs.get("pocketTip")) return;
  prefs.set("pocketTip", true);
  toast("Putting your phone away? Tap the moon on the player: it keeps playing on a dark screen.", 7000);
}

/** Tap a song's YouTube button: play (or stop) its video here. Resolves false when there's none to play. */
async function tapVideo(key, target) {
  if (nowPlaying.key === key && (pv.videoOpen() || nowPlaying.via === "loading")) { // not its 30-second preview
    stopPlaying();
    return true;
  }
  if (nowPlaying.via === "spotify") sp.pause().catch(() => {});
  else pv.stop();
  pv.allowVideo(); // now, while it's still the tap: phones only let a tap start sound
  setPlaying(key, "loading");
  return playItsVideo(key, target, () => `No video found that plays here.${moreVideos()}`);
}

/** Tap a cover: play (or stop) a preview of the record's song: Deezer's, else the record's video on YouTube. */
async function tapCover(key, target) {
  if (!target) return;
  if (nowPlaying.key === key) {
    stopPlaying();
    return;
  }
  pv.unlock(); // now, while it's still the tap: phones only let a tap start sound
  if (nowPlaying.via === "spotify") sp.pause().catch(() => {});
  setPlaying(key, "loading");
  try {
    let found = null;
    let deezerError = null; // Deezer out of reach: YouTube may still be
    try {
      if (target.song) found = await pv.findPreview({ song: target.song, artist: target.songArtists?.length ? target.songArtists : target.artist });
      if (!found && target.title) found = await pv.findPreview({ title: target.title, artist: target.artist });
      if (!found && target.fallback?.name) {
        found = await pv.findPreview({ song: target.fallback.name, artist: target.fallback.artists?.length ? target.fallback.artists : target.artist });
      }
    } catch (err) {
      if (err.name === "AbortError") throw err;
      deezerError = err;
    }
    if (nowPlaying.key !== key) return; // you tapped something else meanwhile
    if (!found) {
      await playItsVideo(key, target, () => deezerError?.message || (target.byName ? `No preview or video to play here.${moreVideos()}`
        : "No preview on Deezer, and no video on the record's Discogs page."));
      return;
    }
    await pv.play(found.url);
    if (nowPlaying.key !== key) return;
    setPlaying(key, "preview");
    const other = target.song && normalize(cleanTitle(found.name)) !== normalize(cleanTitle(target.song)) || !target.song && target.fallback && !target.title;
    toast(`Preview: “${found.name}”${other ? ` by ${found.artist}` : ""}`, 3500, found.link ? { href: found.link, label: "Deezer" } : null);
  } catch (err) {
    if (nowPlaying.key !== key) return;
    setPlaying("", "");
    if (err.name === "AbortError") return; // another tap took over
    toast(err.name === "NotAllowedError" ? "Tap the cover again to play the preview." : err.message || "Couldn't play the preview.", 6000, spotifyLink(target));
  }
}

// Songs looked up on Spotify before you tap, so the tap opens the song itself (Spotify starts a song it's
// sent to; a search just opens): what was asked -> {song: {id, name, album} or null once known, job}.
const spotifySongs = new Map();
const spotifyKey = (t) => JSON.stringify([t.song, t.songArtists, t.title, t.artist]);

/** The song a play target has on Spotify: null when it isn't there, undefined until it's been looked up. */
const spotifySong = (t) => (t.id ? { id: t.id, name: t.name || t.song, album: "" } : spotifySongs.get(spotifyKey(t))?.song);

/** Look the song up, once. Resolves to it, null when it isn't there, or undefined when Spotify couldn't be asked. */
function findOnSpotify(t) {
  if (t.id) return Promise.resolve(spotifySong(t));
  if (!sp.isSignedIn()) return Promise.resolve(undefined);
  const key = spotifyKey(t);
  let hit = spotifySongs.get(key);
  if (!hit) {
    spotifySongs.set(key, hit = { song: undefined });
    const asked = { song: t.song, title: t.title, artist: t.song && t.songArtists?.length ? t.songArtists : t.artist };
    hit.job = sp.findSong(asked).then((song) => (hit.song = song), () => {
      spotifySongs.delete(key); // ask again next time
      return undefined;
    });
  }
  return hit.job;
}

/**
 * The card's Spotify button (and the YouTube player's): play the song on your Spotify app, without
 * leaving Crate Finder (needs Premium, and permission from a Spotify sign-in since this feature).
 * Otherwise open the song in Spotify.
 */
async function playOnSpotify(key, target) {
  if (!target) return;
  // Phones only let a tap open another app for a moment after it: past that, offer the song to tap.
  const open = (song) => {
    if (nowPlaying.key && nowPlaying.via !== "spotify") { // Spotify starts the song itself when nothing else plays
      pv.stop();
      setPlaying("", "");
    }
    const link = spotifyLink(target, song);
    if (navigator.userActivation?.isActive !== false) {
      openOut(link.href);
      return true;
    }
    toast(song ? `“${song.name}” is on Spotify.` : song === null ? "Couldn't find this one on Spotify." : "Search for it on Spotify.", 8000, link);
    return false;
  };
  let song = spotifySong(target);
  if (song === undefined) { // tapped before it was found
    toast("Finding it on Spotify…", 5000);
    song = await Promise.race([findOnSpotify(target), new Promise((ok) => setTimeout(ok, 4000, undefined))]);
    $("#toast").hidden = true;
  }
  if (!sp.isSignedIn() || !sp.canPlay() || prefs.get("spotifyNoPremium")) {
    if (open(song) && sp.isSignedIn() && !sp.canPlay() && !prefs.get("playTipShown")) {
      prefs.set("playTipShown", true);
      toast("To play full songs without leaving Crate Finder, reconnect Spotify in Settings.", 6000);
    }
    return;
  }
  if (nowPlaying.via !== "spotify") pv.stop();
  const link = spotifyLink(target);
  try {
    song ||= target.fallback?.id ? target.fallback : null; // another song of theirs, from your playlists
    if (!song) { // null: Spotify hasn't got it; undefined: Spotify couldn't be asked just now
      toast(song === null ? "Couldn't find this record on Spotify." : "Couldn't ask Spotify just now. Search for it there instead.", 6000, link);
      return;
    }
    if (await sp.play(`spotify:track:${song.id}`, song.album)) {
      setPlaying(key, "spotify");
      toast(`Playing “${song.name}” on Spotify. Tap the cover to pause.`);
    } else open(song); // Spotify isn't running on anything: start it with the song
  } catch (err) {
    spotifyTrouble(err, link);
  }
}

/** Say why Spotify didn't play. link: what to open there instead. */
function spotifyTrouble(err, link = null) {
  if (err.reason === "PREMIUM_REQUIRED") {
    prefs.set("spotifyNoPremium", true);
    toast("Playing full songs from Crate Finder needs Spotify Premium.", 6000, link);
  } else if (err.needsLogin) {
    handleError(err);
  } else {
    toast(err.status === 403 ? "Reconnect Spotify in Settings to play from here." : err.message || "Couldn't play that.", 6000, link);
  }
}

/** What the card's Spotify button says: the song it plays, when the row isn't itself a song of yours. */
function spotifyLabel(target) {
  const song = spotifySong(target);
  if (target.id || song === undefined) return "▶ Full song on Spotify";
  return song ? `▶ “${song.name}” on Spotify` : "Search Spotify ↗";
}

const DEAL_TAG = { good: "good price", fair: "fair price", high: "pricey" };

/** The small price tag on a row, once its price has been checked. */
function dealTag(r, l) {
  const v = priceVerdict(l.price, r.prices.get(l.releaseId), l.condition, l.sleeve);
  return v ? html`<small class="deal ${v.level}">${DEAL_TAG[v.level]}</small>` : "";
}

/** The price check in words, for the staff card. */
function dealText(l, stats) {
  if (stats === undefined) return html`<span class="muted">Checking Discogs…</span>`;
  if (stats === null) return html`<span class="muted">Couldn't check Discogs just now.</span>`;
  const v = priceVerdict(l.price, stats, l.condition, l.sleeve);
  if (!v) return html`<span class="muted">No ${l.offDiscogs ? "" : "other "}copies for sale on Discogs.</span>`;
  const n = v.forSale > 1 ? `${num(v.forSale)} for sale` : "";
  if (v.level === "good" && l.offDiscogs) {
    // A webshop copy isn't on Discogs, so its cheapest copy is someone else's: say how much less this is.
    const { saving } = discount(l, stats);
    const less = saving >= 0.01 ? `${Math.round(saving * 100)}% less than` : "the same as";
    return html`<b class="deal good">Good price</b> · ${less} the cheapest ${v.forSale > 1 ? `of ${n}` : "copy for sale"} on Discogs,
      ${price(v.lowest)} plus postage, in any condition`;
  }
  if (v.level === "good") {
    return html`<b class="deal good">Good price</b> · ${v.forSale > 1 ? `the cheapest of ${n} on Discogs` : "the only copy for sale on Discogs"}`;
  }
  // The copy's grade is its record's or its sleeve's, whichever is worse: say so when it's the sleeve's.
  const grade = copyGrade(l);
  const media = gradeOf(l.condition);
  const copy = (g) => `${GRADE_NAMES[g]} copy${g !== media ? ` (${GRADE_NAMES[media] || media} record, ${GRADE_NAMES[g]} sleeve)` : ""}`;
  const verdict = v.level === "fair" ? (v.grade ? `Fair price for a ${copy(v.grade)}` : "Fair price")
    : CONDITION_PREMIUM[grade] ? `Pricey, even for a ${copy(grade)}`
      : grade && grade !== media && CONDITION_PREMIUM[media] ? `Pricey, with a ${grade === NO_COVER ? "missing cover" : `${GRADE_NAMES[grade] || grade} sleeve`}` : "Pricey";
  return html`<b class="deal ${v.level}">${verdict}</b> · the cheapest on Discogs is ${price(v.lowest)} plus postage,
    in any condition${n ? ` (${n})` : ""}`;
}

let renderQueued = false;
let lastRender = 0;
function scheduleRender(r, now = false) {
  if (r !== run) return;
  if (now) {
    renderResults(r, true);
    return;
  }
  if (renderQueued) return;
  renderQueued = true;
  const wait = Math.max(0, 300 - (Date.now() - lastRender));
  setTimeout(() => {
    renderQueued = false;
    lastRender = Date.now();
    if (r === run) renderResults(r);
  }, wait);
}

/** partial: Discogs didn't send some pages. unsaved: the phone wouldn't keep the stock, so it's read again next time. */
function stockTotals(r) {
  let loaded = 0, total = 0, visible = 0, done = true, cachedAt = Infinity, partial = false, unsaved = false;
  for (const u of r.users) {
    const p = r.progress.get(u);
    if (!p) { done = false; continue; }
    loaded += p.loaded;
    total += p.total || 0;
    visible += dg.visibleTotal(u, p.total);
    done = done && p.done;
    partial ||= !!p.partial;
    unsaved ||= !!p.unsaved;
    if (p.cachedAt) cachedAt = Math.min(cachedAt, p.cachedAt);
  }
  return { loaded, total, visible, done, partial, unsaved, cachedAt: Number.isFinite(cachedAt) ? cachedAt : null };
}

function inFilter(playlists, filter) {
  return filter === "all" || playlists.has(filter);
}

/** The formats (and vinyl sizes) these listings come in. */
function formatsPresent(listings) {
  const present = new Set();
  for (const l of listings) {
    const { kind, size } = formatKind(l.format);
    present.add(kind);
    if (size) present.add(size);
  }
  return present;
}

/** The format menu's choices: the formats present, vinyl sizes only when there's a choice, and the current one. */
function formatChoices(present, format) {
  const sizes = ["lp", "12", "10", "7"].filter((k) => present.has(k));
  return FORMATS.filter(([k]) => k === "all" || k === format || (sizes.includes(k) ? sizes.length > 1 : present.has(k)));
}

/** Current sort: {by, desc}. */
function currentSort() {
  const saved = prefs.get("sort", null);
  const by = SORTS[saved?.by] ? saved.by : "recent";
  return { by, desc: SORTS[by].desc !== !!saved?.reverse };
}

/** Format filter ("all", "vinyl", "lp", "12", "cd", …), remembered across shops. */
function currentFormat() {
  const saved = prefs.get("format", "all");
  return FORMATS.some(([k]) => k === saved) ? saved : "all";
}

function directionLabel(by, desc) {
  if (by === "price") return desc ? "Highest first" : "Lowest first";
  if (by === "artist" || by === "title") return desc ? "Z–A" : "A–Z";
  return desc ? "Newest first" : "Oldest first";
}

/** "3 Jan" this year, "3 Jan 2024" before. */
function shortDate(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

/** fresh: tag the row New (a copy the app first saw since you last looked at the shop). */
function listingRow(l, extra = "", copies = [], deal = "", cond = null, fresh = false) {
  const meta = [l.format, l.year || "", l.label && `${l.label}${l.catno && l.catno !== "none" ? ` · ${l.catno}` : ""}`].filter(Boolean).join(" · ");
  const key = `${l.seller}:${l.id}`;
  const state = nowPlaying.key === key ? nowPlaying.via : "";
  return html`<div class="item">
    <button class="cover ${state ? `playing ${state}` : ""}" type="button" data-play="${key}"
      aria-label="${state ? `Stop ${l.title}` : `Play a preview of ${l.title}`}">
      ${safeUrl(l.thumb) ? html`<img src="${safeUrl(l.thumb)}" alt="" loading="lazy">` : html`<span class="ph"></span>`}
      <span class="pi" aria-hidden="true">${state === "loading" ? "…" : state ? "■" : "▶"}</span>
    </button>
    <button class="main" type="button" data-listing="${key}">
      <span class="info">
        <span class="t">${fresh ? html`<b class="fresh">New</b> ` : ""}${l.title}</span>
        <span class="a">${l.artist}</span>
        <span class="m">${meta}</span>
        ${extra}
      </span>
      <span class="p">${price(l.price)}<small>${copies.length > 1 ? `${copies.length} copies` : cond ?? grade(l.condition)}</small>${deal}</span>
    </button>
  </div>`;
}

/**
 * What to play for a record on your playlists: the song of yours it matched (a single named after
 * it), or the one from it you added most recently.
 */
function songFor(m) {
  const list = (m.record.trackList || []).filter((t) => t.id);
  const want = normalize(m.matched || "");
  return list.find((t) => normalize(cleanTitle(t.name)) === want)
    || list.sort((a, b) => b.addedAt - a.addedAt)[0] || null;
}

/** Draw the results. force: you just changed something, so redraw now even if you're touching the screen. */
function renderResults(r, force = false) {
  const el = $("#view-results");
  if (el.hidden) return; // shown again when you come back
  const t = stockTotals(r);
  const everything = r.idx ? summarize(r.acc) : { records: [], artists: [] };
  const names = new Map([...(r.idx?.names || []), ...(r.djIdx?.names || [])]); // playlists and DJs, by id

  // Format filter first: everything below (chips, counts, lists) only sees records in that format.
  const format = currentFormat();
  const fits = (l) => inFormat(l.format, format);
  const res = {
    records: everything.records.filter((m) => fits(m.listing)),
    artists: everything.artists.map((g) => ({ ...g, listings: g.listings.filter(fits) })).filter((g) => g.listings.length),
  };
  // Records your DJs played: only records, since the artists a DJ plays would be half the shop.
  const djAll = r.djIdx ? summarize({ records: r.djAcc.records, artists: new Map() }).records : [];
  const djHere = djAll.filter((m) => fits(m.listing));
  // Your Discogs wantlist, when it's included: the pressing you want, or another pressing of it.
  const withWants = wantsOn();
  const wantsAll = withWants ? r.wantAcc.records : [];
  const wantsHere = wantsAll.filter((m) => fits(m.listing));
  // The menu offers the formats this shop's matches come in.
  const formatOptions = formatChoices(formatsPresent([...everything.records.map((m) => m.listing),
    ...everything.artists.flatMap((g) => g.listings), ...wantsAll.map((m) => m.listing), ...djAll.map((m) => m.listing)]), format);
  const formatLabel = FORMATS.find(([k]) => k === format)[1];

  // Playlist chips. The number is how many records from that playlist the shop has: the same count
  // "On your playlists" shows when you tap it (copies counted once). Playlists with only artist
  // matches get a chip without a number, at the end.
  const counts = new Map();
  for (const list of [res.records, djHere]) { // a chip for each DJ too: their ids are their "playlists"
    for (const group of groupCopies(list, (m) => m.listing)) {
      for (const p of new Set(group.flatMap((m) => [...m.record.playlists]))) counts.set(p, (counts.get(p) || 0) + 1);
    }
  }
  const chipIds = new Set(counts.keys());
  for (const g of res.artists) for (const p of g.artist.playlists) chipIds.add(p);
  const chips = [...chipIds].filter((id) => names.has(id)).map((id) => [id, counts.get(id) || 0])
    .sort((a, b) => b[1] - a[1] || names.get(a[0]).localeCompare(names.get(b[0])));
  const wantCount = groupCopies(wantsHere, (m) => m.listing).length;
  // "All": every record from your playlists, wantlist and DJs, a record on more than one counted once.
  const allRecords = groupCopies([...res.records, ...wantsHere, ...djHere], (m) => m.listing).length;
  // "New": the copies of those the app first saw since you last looked at the shop.
  const fresh = (m) => isNew(r, m.listing);
  const newCount = groupCopies([...res.records, ...wantsHere, ...djHere].filter(fresh), (m) => m.listing).length;
  const settled = t.done && r.idx && !r.wantLoading; // My shops' "new" link waits for the counts
  if (r.filter === "new" ? settled && !newCount
    : r.filter === "wants" ? !wantCount : r.filter !== "all" && !chipIds.has(r.filter)) r.filter = "all"; // its matches are all in other formats

  // The wantlist chip shows only your wantlist; a playlist's chip, only that playlist; New, what's new.
  const onNew = r.filter === "new";
  const records = onNew ? res.records.filter(fresh) : res.records.filter((m) => inFilter(m.record.playlists, r.filter));
  const artists = onNew
    ? res.artists.map((g) => ({ ...g, listings: g.listings.filter((l) => isNew(r, l)) })).filter((g) => g.listings.length)
    : res.artists.filter((g) => inFilter(g.artist.playlists, r.filter));
  const wants = onNew ? wantsHere.filter(fresh) : r.filter === "all" || r.filter === "wants" ? wantsHere : [];
  const djRecords = onNew ? djHere.filter(fresh) : djHere.filter((m) => inFilter(m.record.playlists, r.filter));
  const artistListings = artists.reduce((n, g) => n + g.listings.length, 0);

  const pct = t.visible ? Math.min(100, Math.round((t.loaded / t.visible) * 100)) : 0;
  const pagesLeft = Math.ceil(Math.max(0, t.visible - t.loaded) / dg.PER_PAGE);
  let status;
  if (r.error) status = html`<span class="err">${r.error}</span>`;
  else if (!t.done && dg.limiter.blockedUntil > Date.now() + 1500) {
    status = html`Discogs asked for a pause · carrying on in ${Math.ceil((dg.limiter.blockedUntil - Date.now()) / 1000)} s…`;
  } else if (!t.done) {
    const eta = dg.estimateSeconds(pagesLeft);
    status = t.loaded
      ? html`Checked ${num(t.loaded)} of ${num(t.visible)} records${eta > 15 ? html` · about ${eta > 90 ? `${Math.round(eta / 60)} min` : `${Math.round(eta / 10) * 10} s`} left` : ""}…`
      : "Opening the shop's stock…";
  } else {
    const pc = r.priceCheck;
    status = t.partial ? html`Checked ${num(t.loaded)} of ${num(t.visible)} records: Discogs didn't send the rest. ↻ reads them again.`
      : pc && pc.done < pc.total
        ? html`Checked ${num(t.loaded)} records · checking prices ${pc.done} of ${pc.total}…`
        : html`Checked ${num(t.loaded)} records${t.cachedAt && Date.now() - t.cachedAt > 60e3 ? html` · updated ${ago(t.cachedAt)}` : ""}`;
    if (t.unsaved) status = html`${status} Your phone wouldn't keep them (it may be short of space), so they're read again next time.`;
  }

  const sellerInfo = r.users.map((u) => {
    const s = r.sellers.get(u);
    if (!s) return dg.isWebshop(u) ? `${siteDomain(u.slice(3))} webshop` : u;
    return s.webshop ? `${s.name || siteDomain(s.uri)} webshop · ${forSale(s)}` : `${u} · ${forSale(s)}`;
  }).join(" + ");

  // Sorting. Copies of one release are always cheapest first; the chosen sort orders the rows.
  const { by, desc } = currentSort();
  r.copies = new Map();
  r.releases = new Map();
  r.playTargets = new Map(); // row -> what to play (see tapCover)
  const remember = (copies) => {
    const sorted = [...copies].sort((a, b) => (a.price?.value ?? 0) - (b.price?.value ?? 0));
    r.copies.set(`${sorted[0].seller}:${sorted[0].id}`, sorted);
    return sorted;
  };
  const rowBy = by === "recent" ? "price" : by; // within one artist, "recently added" means nothing
  const sortRows = (rows) => sortBy(rows, (copies) => listingSortValue(copies[0], rowBy), { desc: by === "recent" ? false : desc });

  const recordGroups = groupCopies(records, (m) => m.listing).map((group) => ({ m: group[0], copies: remember(group.map((x) => x.listing)) }));
  const recordValue = (g) => (by === "recent" ? g.m.record.addedAt || null : listingSortValue(g.copies[0], by));
  const sortedRecords = [ // sure matches first, then other versions of songs you play
    ...sortBy(recordGroups.filter((g) => g.m.sure), recordValue, { desc }),
    ...sortBy(recordGroups.filter((g) => !g.m.sure), recordValue, { desc }),
  ];
  const recordCards = sortedRecords.map(({ m, copies }) => {
    const pl = [...m.record.playlists].map((id) => names.get(id)).filter(Boolean).join(", ");
    // Sorted by "recently added": lead with the date so it's never cut off.
    const lead = by === "recent" && m.record.addedAt
      ? `${m.sure ? "♫ Added" : "Other version · added"} ${shortDate(m.record.addedAt)}: `
      : m.sure ? "♫ You play " : "Another version of ";
    const song = songFor(m);
    r.playTargets.set(`${copies[0].seller}:${copies[0].id}`, {
      ...(song ? { id: song.id, name: song.name, song: song.name, songArtists: song.artists || [] } : {}),
      title: copies[0].title, artist: copies[0].artist, fallback: null, listing: copies[0],
    });
    return listingRow(copies[0], html`<span class="why ${m.sure ? "" : "maybe"}">${lead}“${m.matched || m.record.title}”${pl ? html` <i>· ${pl}</i>` : ""}</span>`, copies, dealTag(r, copies[0]),
      null, copies.some((l) => isNew(r, l)));
  });

  // Played by your DJs: sorted like your playlists' records, "recently added" meaning when it was played.
  const djGroups = groupCopies(djRecords, (m) => m.listing).map((group) => ({ m: group[0], copies: remember(group.map((x) => x.listing)) }));
  const sortedDj = [
    ...sortBy(djGroups.filter((g) => g.m.sure), recordValue, { desc }),
    ...sortBy(djGroups.filter((g) => !g.m.sure), recordValue, { desc }),
  ];
  const djCards = sortedDj.map(({ m, copies }) => {
    const who = [...m.record.playlists].map((id) => names.get(id)).filter(Boolean).join(", ");
    const when = m.record.addedAt ? ` · ${shortDate(m.record.addedAt)}` : "";
    // The track they played: a record matched by its album's name has the track in its list of names.
    const tracks = m.record.tracks || [];
    const played = tracks.find((n) => normalize(cleanTitle(n)) === normalize(cleanTitle(m.matched || ""))) || tracks[0];
    const song = m.sure && played ? played : m.matched || m.record.title;
    const key = `${copies[0].seller}:${copies[0].id}`;
    if (!r.playTargets.has(key)) { // on your playlists too: that row's song (on Spotify) wins
      r.playTargets.set(key, { song, songArtists: m.record.artists, title: copies[0].title, artist: copies[0].artist, fallback: null, listing: copies[0] });
    }
    // Who and when, first and short: on a phone the end of the line is cut off. The heading says they played it, and
    // the row shows the title.
    const track = normalize(cleanTitle(song)) !== normalize(cleanTitle(copies[0].title)) ? html` · “${song}”` : "";
    const why = m.sure ? html`♫ ${who}${when}${track}` : html`${who}${when} · another version: “${song}”`;
    return listingRow(copies[0], html`<span class="why ${m.sure ? "" : "maybe"}">${why}</span>`, copies, dealTag(r, copies[0]),
      null, copies.some((l) => isNew(r, l)));
  });

  const groupRows = artists.map((g) => ({ g, rows: sortRows(groupCopies(g.listings).map(remember)) }));
  const groupValue = ({ g, rows }) => (by === "recent" ? g.artist.addedAt || null
    : by === "artist" ? normalize(g.artist.name) : listingSortValue(rows[0][0], by));
  const artistGroups = sortBy(groupRows, groupValue, { desc }).map(({ g, rows }) => {
    r.releases.set(g.key, rows);
    for (const [l] of rows) r.playTargets.set(`${l.seller}:${l.id}`, { title: l.title, artist: l.artist, fallback: g.artist.lastTrack, listing: l });
    const pl = [...g.artist.playlists].map((id) => names.get(id)).filter(Boolean).join(", ");
    const added = by === "recent" && g.artist.addedAt ? ` · last added ${shortDate(g.artist.addedAt)}` : "";
    const shown = rows.slice(0, 4);
    const more = rows.length - shown.length;
    return html`<div class="group">
      <div class="group-head"><b>${g.artist.name}</b><span class="muted small">${plural(g.artist.songs, "song")} on ${pl}${added}</span></div>
      ${shown.map((copies) => listingRow(copies[0], "", copies, dealTag(r, copies[0]), null, copies.some((l) => isNew(r, l))))}
      ${more > 0 ? html`<button class="link more" type="button" data-more="${g.key}">Show ${more} more</button>` : ""}
    </div>`;
  });

  // Your wantlist: the pressings you want first, then other pressings. "Recently added" means added to your wantlist.
  const wantGroups = groupCopies(wants, (m) => m.listing).map((group) => ({ m: group[0], copies: remember(group.map((x) => x.listing)) }));
  const wantValue = (g) => (by === "recent" ? g.m.want.added || null : listingSortValue(g.copies[0], by));
  const sortedWants = [
    ...sortBy(wantGroups.filter((g) => g.m.exact), wantValue, { desc }),
    ...sortBy(wantGroups.filter((g) => !g.m.exact), wantValue, { desc }),
  ];
  const wantCards = sortedWants.map(({ m, copies }) => {
    const l = copies[0];
    const key = `${l.seller}:${l.id}`;
    if (!r.playTargets.has(key)) r.playTargets.set(key, { title: l.title, artist: l.artist, fallback: null, listing: l });
    const added = by === "recent" && m.want.added ? shortDate(m.want.added) : "";
    const pressing = [m.want.year, m.want.format].filter(Boolean).join(" ");
    const why = m.exact ? `♥ On your wantlist${added ? ` since ${added}` : ""}`
      : `♥ Your wantlist has ${pressing ? `the ${pressing} pressing` : "another pressing"}${added ? ` (added ${added})` : ""}`;
    return listingRow(l, html`<span class="why ${m.exact ? "" : "maybe"}">${why}</span>`, copies, dealTag(r, l), null,
      copies.some((c) => isNew(r, c)));
  });

  const nothingYet = !records.length && !artists.length && !wants.length && !djRecords.length;
  const anyMatches = everything.records.length > 0 || everything.artists.length > 0 || wantsAll.length > 0 || djAll.length > 0;
  const hiddenByFormat = nothingYet && anyMatches; // there are matches, just not in this format
  const mine = shops.isMine(r.shop);
  const head = html`
    <header class="results-head">
      <a class="back" href="#/map" aria-label="Back to map">‹</a>
      <div class="titles"><h1>${r.shop.name}</h1><p class="muted small">${sellerInfo}</p></div>
      ${mine ? "" : html`<button class="icon" data-act="mine" type="button" aria-label="Add to My shops" title="Add to My shops">+</button>`}
      <a class="icon" href="#/bargains/${encodeURIComponent(r.shop.key)}" aria-label="Bargains in this shop" title="Bargains in this shop">${TAG_ICON}</a>
      <button class="icon" data-act="reload" type="button" aria-label="Reload all stock" title="Reload all stock" ${t.done ? "" : html`disabled`}>↻</button>
    </header>`;
  const statusBar = html`
    <div class="progress ${t.done ? "done" : ""}"><span style="width:${t.done ? 100 : Math.max(pct, 3)}%"></span></div>
    <p class="status muted small ${r.error ? "has-err" : ""}">${status}${r.stage && !r.error ? html` · ${r.stage}` : ""}</p>`;
  const body = html`
    ${wants.length ? html`<section class="results res-wants">
      <h2>On your wantlist <span class="count">${sortedWants.length}</span></h2>
      ${wantCards}
    </section>` : ""}

    ${records.length ? html`<section class="results res-playlists">
      <h2>On your playlists <span class="count">${sortedRecords.length}</span></h2>
      ${recordCards}
    </section>` : ""}

    ${djRecords.length ? html`<section class="results res-djs">
      <h2>♫ Played by your DJs <span class="count">${sortedDj.length}</span></h2>
      ${djCards}
    </section>` : ""}

    ${artists.length ? html`<section class="results res-artists">
      <h2>Artists you play <span class="count">${plural(artistListings, "record")}</span></h2>
      ${artistGroups}
    </section>` : ""}

    ${hiddenByFormat ? html`<p class="empty">No matches in ${formatLabel}${t.done ? "" : " yet"}.<br>
      <button type="button" class="link" data-act="all-formats">Show all formats</button></p>` : ""}

    ${nothingYet && !hiddenByFormat ? html`<p class="empty">${t.done && !r.stage
      ? html`Nothing from your playlists${withWants ? " or wantlist" : ""} in this shop's stock right now.<br><a href="#/settings">Add more playlists</a> or try another shop.`
      : html`<span class="spinner"></span> Looking through the shop's records…`}</p>` : ""}

    ${t.total > t.visible ? html`<p class="note muted small">Discogs only shows apps a shop's newest ${num(t.visible)} listings (this shop has ${num(t.total)}), so ask staff about older stock too.</p>` : ""}
  `;
  if (!$("#res-body", el) || r.drawnFor !== el.dataset.run) {
    render(el, html`<div id="res-head"></div><div id="res-status"></div>
      <div class="chips" role="tablist" hidden></div>
      <div class="filters">
      <div class="sortbar" data-row="wants">
        <label for="wants" class="muted small">Wantlist</label>
        <select id="wants" data-wants><option value="on">Include</option><option value="off">Leave out</option></select>
        <span class="muted small note" data-wants-note></span>
      </div>
      <div class="sortbar" data-row="format" hidden>
        <label for="format" class="muted small">Format</label>
        <select id="format" data-format></select>
      </div>
      <div class="sortbar" data-row="sort" hidden>
        <label for="sort-by" class="muted small">Sort by</label>
        <select id="sort-by" data-sort>${Object.entries(SORTS).map(([k, o]) => html`<option value="${k}">${o.label}</option>`)}</select>
        <button type="button" class="chip" data-act="reverse"></button>
      </div>
      </div>
      <div id="res-body"></div>`);
    el.dataset.run = r.drawnFor = String(r.started);
    r.headSig = r.bodySig = "";
  }
  const headSig = fmt(head);
  if (headSig !== r.headSig) {
    $("#res-head", el).innerHTML = r.headSig = headSig;
  }
  render($("#res-status", el), statusBar);

  // Chips and menus are updated in place, never rebuilt, so you can slide the chips and tap them
  // while the shop's stock is still loading.
  const wantChip = wantCount ? [["wants", "♥ Wantlist", wantCount]] : [];
  const newChip = newCount || onNew ? [["new", "New", newCount]] : [];
  const chipItems = chips.length + wantChip.length + newChip.length > 1
    ? [["all", wantChip.length || chips.some(([id]) => r.djIdx?.names.has(id)) ? "All" : "All playlists", allRecords],
      ...newChip, ...wantChip, ...chipOrder(r, chips).map(([id, n]) => [id, names.get(id), n])] : [];
  const chipRow = $(".chips", el);
  chipRow.hidden = !chipItems.length;
  patchChildren(chipRow, chipItems, ([id]) => id, ([id]) => makeChip(id),
    (b, [id, label, n]) => {
      const inner = fmt(html`${label}${n ? html` <small>${n}</small>` : ""}`);
      if (b.dataset.html !== inner) { b.innerHTML = inner; b.dataset.html = inner; }
      b.classList.toggle("on", r.filter === id);
      b.setAttribute("aria-selected", r.filter === id);
    });

  // Wantlist: included or left out, and how reading it went.
  const wantsMenu = $("#wants", el);
  if (wantsMenu.value !== (withWants ? "on" : "off")) wantsMenu.value = withWants ? "on" : "off";
  wantsMenu.classList.toggle("on", !withWants); // highlighted when it hides something, like the other menus
  const wantsNote = $("[data-wants-note]", el);
  const noteText = !withWants ? "" : r.wantError ? r.wantError : r.wantLoading ? "Reading your wantlist…"
    : r.wantIdx ? `${num(r.wantIdx.size)} on your wantlist` : ""; // not how much of the shop was checked: that's above
  if (wantsNote.textContent !== noteText) wantsNote.textContent = noteText;
  wantsNote.classList.toggle("err", !!(withWants && r.wantError));

  $("[data-row=format]", el).hidden = !anyMatches;
  const formatMenu = $("#format", el);
  patchChildren(formatMenu, formatOptions, ([k]) => k, ([k, label]) => new Option(label, k), () => {});
  if (formatMenu.value !== format) formatMenu.value = format;
  formatMenu.classList.toggle("on", format !== "all");

  $("[data-row=sort]", el).hidden = nothingYet;
  const sortMenu = $("#sort-by", el);
  if (sortMenu.value !== by) sortMenu.value = by;
  const reverse = $("[data-act=reverse]", el);
  reverse.textContent = `⇅ ${directionLabel(by, desc)}`;
  reverse.setAttribute("aria-label", `Reverse order: now ${directionLabel(by, desc)}`);

  // The list is redrawn only when it changed, so covers don't flicker while stock is loading. While
  // your finger is on the screen (or it's still scrolling), new matches wait until you let go, so
  // nothing moves under your finger and taps aren't lost.
  const sig = fmt(body);
  if (sig !== r.bodySig) {
    if (!force && busy()) {
      r.retry ||= setTimeout(() => { r.retry = 0; scheduleRender(r); }, 750);
      return;
    }
    $("#res-body", el).innerHTML = sig;
    r.bodySig = sig;
    if (r.expanded) {
      for (const key of r.expanded) expandGroup(r, key);
    }
  }
}

function makeChip(id) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "chip";
  b.setAttribute("role", "tab");
  b.dataset.filter = id;
  return b;
}

/** Chip order. Most records first, until you touch the chip row; then the chips stay where they
 * are, and playlists with new matches join at the end. */
function chipOrder(r, chips) {
  if (!r.chipsHeld) {
    r.chipOrder = chips.map(([id]) => id);
    return chips;
  }
  const counts = new Map(chips);
  r.chipOrder ||= [];
  for (const [id] of chips) if (!r.chipOrder.includes(id)) r.chipOrder.push(id);
  return r.chipOrder.filter((id) => counts.has(id)).map((id) => [id, counts.get(id)]);
}

/** Make box's children match items, in order, reusing the elements already there. */
function patchChildren(box, items, keyOf, create, update) {
  const old = new Map([...box.children].map((c) => [c.dataset.key, c]));
  let prev = null;
  for (const item of items) {
    const key = keyOf(item);
    let c = old.get(key);
    old.delete(key);
    if (!c) {
      c = create(item);
      c.dataset.key = key;
    }
    update(c, item);
    const at = prev ? prev.nextElementSibling : box.firstElementChild;
    if (c !== at) box.insertBefore(c, at);
    prev = c;
  }
  for (const c of old.values()) c.remove();
}

function expandGroup(r, key) {
  const rows = r.releases?.get(key);
  const btn = $(`#view-results [data-more="${CSS.escape(key)}"]`);
  if (!rows || !btn) return;
  const div = document.createElement("div");
  render(div, html`${rows.slice(4).map((copies) => listingRow(copies[0], "", copies, dealTag(r, copies[0]), null, copies.some((l) => isNew(r, l))))}`);
  btn.replaceWith(...div.childNodes);
}

$("#view-results").addEventListener("click", (e) => {
  const r = run;
  if (!r) return;
  const chip = e.target.closest("[data-filter]");
  if (chip) {
    r.filter = chip.dataset.filter;
    renderResults(r, true);
    return;
  }
  const more = e.target.closest("[data-more]");
  if (more) {
    (r.expanded ||= new Set()).add(more.dataset.more);
    expandGroup(r, more.dataset.more);
    return;
  }
  const cover = e.target.closest("[data-play]");
  if (cover) {
    tapCover(cover.dataset.play, r.playTargets?.get(cover.dataset.play));
    return;
  }
  const item = e.target.closest("[data-listing]");
  if (item) {
    showListing(r.listings.get(item.dataset.listing), r, r.copies?.get(item.dataset.listing) || []);
    return;
  }
  if (e.target.closest("[data-act=reverse]")) {
    const saved = prefs.get("sort", {}) || {};
    prefs.set("sort", { by: currentSort().by, reverse: !saved.reverse });
    renderResults(r, true);
    return;
  }
  if (e.target.closest("[data-act=all-formats]")) {
    prefs.set("format", "all");
    renderResults(r, true);
    return;
  }
  if (e.target.closest("[data-act=mine]")) {
    toggleMine(r.shop, e.target);
    renderResults(r, true);
    return;
  }
  if (e.target.closest("[data-act=reload]")) {
    // Read in full, keeping the saved stock until then: it says which records are new.
    dg.forgetWantlist(discogsUser).then(() => {
      const key = r.shop.key;
      stopResults();
      openResults(key, { full: true });
    });
  }
});

$("#view-results").addEventListener("change", (e) => {
  if (!run) return;
  if (e.target.matches("[data-wants]")) {
    prefs.set("withWants", e.target.value === "on");
    if (wantsOn()) {
      loadWants(run); // the first time it's included in this shop
      if (run.wantIdx && run.done && !run.error && run.idx) checkPrices(run);
    }
  } else if (e.target.matches("[data-sort]")) prefs.set("sort", { by: e.target.value, reverse: false });
  else if (e.target.matches("[data-format]")) prefs.set("format", e.target.value);
  else return;
  renderResults(run, true);
});

/**
 * Big, clear card you can show to the shop staff. r: the shop's results, or from other screens
 * {users: [], shopName}. online: what Discogs says about the price, when the caller already knows.
 */
let cardTarget = null; // {key, target}: what the open card's Spotify button plays

/**
 * Discogs' own pages for the record, to check before you buy: every copy for sale, cheapest first
 * (what the next copy costs, which Discogs doesn't tell apps), and the release page, whose statistics
 * say what copies have sold for (lowest, median and highest; not in Discogs' API either).
 */
function marketLinks(l) {
  const id = Number(l.releaseId);
  if (!(id > 0)) return "";
  return html`<p class="market small">Check on Discogs:
    <a href="https://www.discogs.com/sell/release/${id}?sort=price%2Casc" target="_blank" rel="noopener">copies for sale, cheapest first ↗</a>
    · <a href="https://www.discogs.com/release/${id}" target="_blank" rel="noopener">what it's sold for ↗</a></p>`;
}

function showListing(l, r, copies = [], online = null) {
  if (!l) return;
  const key = `${l.seller}:${l.id}`;
  const target = r.playTargets?.get(key) || r.target || null;
  cardTarget = target ? { key, target } : null;
  const webshop = dg.isWebshop(l.seller);
  const checkable = !!(l.price && r.prices && (l.releaseId || webshop));
  const modal = $("#modal");
  const notes = l.comments ? html`<p class="notes">“${l.comments}”</p>` : "";
  const others = copies.length > 1 ? html`<h3>${copies.length} copies in this shop</h3>
    <ul class="copies">${copies.map((c) => html`<li><a href="${safeUrl(c.uri)}" target="_blank" rel="noopener">
      <b>${price(c.price)}</b> <span>${conditionOf(c)}</span>
      <span class="muted">#${c.id}</span>${r.since != null && isNew(r, c) ? html` <b class="fresh">New</b>` : ""}</a></li>`)}</ul>` : "";
  render(modal, html`<div class="dialog" role="dialog" aria-modal="true" aria-label="${l.artist} – ${l.title}">
    <button class="close" data-act="close" type="button" aria-label="Close">×</button>
    ${safeUrl(l.thumb) ? html`<img class="cover" src="${safeUrl(l.thumb)}" alt="">` : ""}
    <p class="muted small">Show this to the staff</p>
    <h2>${l.title}</h2>
    <p class="artist">${l.artist}</p>
    <dl>
      ${l.label ? html`<dt>Label</dt><dd>${l.label}</dd>` : ""}
      ${l.catno && l.catno !== "none" ? html`<dt>Cat. no.</dt><dd class="big">${l.catno}</dd>` : ""}
      <dt>Format</dt><dd>${l.format}${l.year ? ` · ${l.year}` : ""}</dd>
      ${r.genre ? html`<dt>Genre</dt><dd>${r.genre}</dd>` : ""}
      <dt>Condition</dt><dd>${conditionOf(l)}</dd>
      <dt>Price</dt><dd class="big">${price(l.price)}</dd>
      ${online ? html`<dt>Online</dt><dd>${online}</dd>`
        : checkable ? html`<dt>Online</dt><dd id="deal" data-for="${l.seller}:${l.id}">${dealText(l, l.releaseId ? r.prices.get(l.releaseId) : undefined)}</dd>` : ""}
      ${r.shopName ? html`<dt>Shop</dt><dd>${r.shopName}</dd>` : ""}
      <dt>${webshop ? "Webshop item" : "Discogs item"}</dt><dd>#${l.id}${r.users.length > 1 ? ` · ${webshop ? siteDomain(l.uri) : l.seller}` : ""}</dd>
    </dl>
    ${notes}
    ${others}
    ${target ? html`<button type="button" class="wide play-btn" data-spotify="${key}">${spotifyLabel(target)}</button>` : ""}
    <a class="primary wide" href="${safeUrl(l.uri)}" target="_blank" rel="noopener">${webshop ? "Open in their webshop" : "Open on Discogs"}</a>
    ${marketLinks(l)}
  </div>`);
  modal.hidden = false;
  if (target && spotifySong(target) === undefined) {
    findOnSpotify(target).then(() => {
      const btn = $("[data-spotify]", modal);
      if (btn?.dataset.spotify === key) btn.textContent = spotifySong(target) === undefined ? "Search Spotify ↗" : spotifyLabel(target);
    });
  }
  if (!online && checkable && !(l.releaseId && r.prices.has(l.releaseId))) {
    const signal = r.ctrl?.signal;
    const show = (text) => {
      const dd = $("#deal");
      if (dd?.dataset.for === `${l.seller}:${l.id}` && !modal.hidden) render(dd, text);
    };
    (async () => {
      // A webshop record's Discogs release may need looking up on its own page first.
      if (!l.releaseId) l.releaseId = await dg.releaseOf(l, { signal });
      if (!l.releaseId) return show(html`<span class="muted">Not on Discogs, so there's no price to compare.</span>`);
      if (r.prices.has(l.releaseId)) return show(dealText(l, r.prices.get(l.releaseId)));
      const stats = await dg.priceStats(l.releaseId, l.price.currency, { signal, priority: true });
      r.prices.set(l.releaseId, stats);
      show(dealText(l, stats));
      if (r.ctrl) scheduleRender(r);
    })().catch((err) => {
      if (err.name === "AbortError") return;
      if (l.releaseId) r.prices.set(l.releaseId, null);
      show(dealText(l, null));
    });
  }
}

$("#modal").addEventListener("click", (e) => {
  if (e.target.closest("[data-spotify]") && cardTarget) playOnSpotify(cardTarget.key, cardTarget.target);
  if (e.target.id === "modal" || e.target.closest("[data-act=close]")) $("#modal").hidden = true;
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!$("#modal").hidden) $("#modal").hidden = true;
  else if ($("#shop-find")?.hidden === false) closeFind();
  else closeSheet();
});

// ---------------------------------------------------------------------------
// My shops

const NEAR_M = 30_000; // "shops near you": within 30 km
// shop key -> {sig, at, records, artists, seen}. Saved, so My shops shows the last counts straight away.
const shopCounts = new Map(Object.entries(prefs.get("shopCounts", {}) || {}));
let shopCheckSummary = ""; // what the last "Check all shops" found, until you leave My shops
let shopsUpdating = false; // My shops is checking whether any counts changed
let shopsAwaitPlaylists = false; // ...and is still waiting for your playlists to come back from Spotify
let shopIdx = null; // your playlists, for counting
let shopDjIdx = null; // what your DJs played, for counting
let shopWantIdx = null; // your Discogs wantlist, for counting when it's included: {key: what's on it, at: when it was read, index}
let shopIdxError = "";
let shopCheck = null; // "Check all shops" while it runs: {ctrl, list, i, pct, failed}
let shopsDrawn = { head: "", list: "" };
let shopsOrder = []; // the order the list was last drawn in: kept while counts come in, so rows don't move

/** My shops whose stock the app can read. */
function linkedShops() {
  return shops.list().filter((s) => shops.isLinked(s) && shops.isMine(s));
}

/** Linked shops you can walk into (online shops aren't near anywhere), nearest first when that's known. */
function nearShops() {
  const all = linkedShops().filter(shops.onMap);
  if (!here) return all;
  return all.filter((s) => shops.distanceM(here, s) <= NEAR_M)
    .sort((a, b) => shops.distanceM(here, a) - shops.distanceM(here, b)); // check the nearest first
}

/**
 * When you last saw a shop's stock against your playlists: its page, read to the end. Records the
 * app first saw in the shop after that are new (see seenMarker in discogs.js), wherever the stock was
 * read (Check all shops, a bargain hunt or the shop's page), until you open the shop.
 */
function lookedAt(key) {
  return prefs.get("shopLooked", {})?.[key] || 0;
}

function markLooked(key) {
  const all = prefs.get("shopLooked", {}) || {};
  all[key] = Date.now();
  prefs.set("shopLooked", all);
}

/** How many records from your playlists are new in a shop since you last looked at it. */
function newRecords(key) {
  const since = lookedAt(key);
  return (shopCounts.get(key)?.seen || []).filter((at) => at > since).length;
}

function saveShopCounts() {
  const linked = new Set(linkedShops().map((s) => s.key));
  prefs.set("shopCounts", Object.fromEntries([...shopCounts].filter(([k, n]) => linked.has(k) && n.records != null)));
}

/**
 * How many records from your playlists a shop has, from its saved stock: the same number as its
 * "All playlists" chip (in the format you've chosen). Remembered (across visits too) until the
 * stock, your playlists or the format change; then the stock is read and matched again, a little
 * at a time, so the screen keeps answering while it does. Returns true if the count changed.
 */
async function countShop(shop) {
  const job = {};
  counting.set(shop.key, job);
  try {
    return await countShopNow(shop, () => counting.get(shop.key) === job);
  } finally {
    if (counting.get(shop.key) === job) counting.delete(shop.key);
  }
}
const counting = new Map(); // shop key -> its count in progress: a newer one takes over, so an older one can't overwrite it

async function countShopNow(shop, current) {
  const users = shops.linksFor(shop).map((u) => u.toLowerCase());
  const format = currentFormat();
  const old = shopCounts.get(shop.key);
  const idx = shopIdx, djIdx = shopDjIdx; // what this count is with, even if they're read again meanwhile
  const wantIdx = wantsOn() ? shopWantIdx : null;
  const sigOf = (ats) => fingerprint(`${idx?.key || ""}|${djIdx?.key || ""}|${wantIdx?.key || ""}|${format}|${ats.join(",")}`);
  const known = users.map((u) => dg.savedAt(u));
  if (known.every(Boolean) && old?.sig === sigOf(known) && old.records != null) return false; // nothing changed
  // Your playlists not in yet (a slow one, or Spotify not answering): a shop keeps its last count, unless
  // its stock is new since then. That's counted from your wantlist and DJs now, and again with the playlists.
  if (!idx && ((!djIdx && !wantIdx) || (old?.records != null && String(old.stock ?? old.at) === known.join(",")))) return false;
  const invs = await Promise.all(users.map((u) => idb.get(`inv:${u}`).catch(() => null)));
  invs.forEach((inv, i) => dg.noteSaved(users[i], inv?.listings ? inv.at : 0)); // stock saved before this was noted
  const have = invs.filter((inv) => inv?.listings);
  if (!current()) return false;
  if (!have.length) {
    if (!shopCounts.delete(shop.key)) return false;
    saveShopCounts();
    return true;
  }
  const ats = invs.map((inv) => (inv?.listings ? inv.at : 0));
  const sig = sigOf(ats);
  if (old?.sig === sig && old.records != null) return false;
  // The same records as the shop's "All": your playlists, wantlist and DJs, a record on more than one
  // counted once. seen: when the app first saw each record's newest copy, for those it saw after its
  // first read of the shop: compared with when you last looked (newRecords), it says what's new.
  const n = await countStock(have.flatMap((inv) => inv.listings), {
    index: idx?.index, djIndex: djIdx?.index, wantIndex: wantIdx?.index, format, breathe: breather(8, nextTask),
  });
  if (!current()) return false;
  // stock: which reads of its stock this counted. noPlaylists: counted before your playlists were in.
  shopCounts.set(shop.key, { sig, at: Math.min(...have.map((inv) => inv.at)), stock: ats.join(","), noPlaylists: !idx, ...n });
  saveShopCounts();
  return true;
}

/**
 * Let the page draw and answer taps, then carry on (a long job, done a little at a time). A timer,
 * because browsers draw and handle taps before timers; quicker ways to carry on held up the drawing.
 */
const nextTask = () => new Promise((ok) => setTimeout(ok, 0));

/**
 * Your Discogs wantlist, ready to count with (saved, read again when over an hour old), or null. Its
 * key says what's on it, so reading the same wants again doesn't make My shops count every shop again.
 */
async function getShopWants() {
  if (!wantsOn()) return shopWantIdx;
  try {
    if (!discogsUser) {
      discogsUser = (await dg.identity()).username;
      prefs.set("discogsUser", discogsUser);
    }
    const { at, wants } = await dg.wantlist(discogsUser);
    if (shopWantIdx?.at === at) return shopWantIdx;
    const key = wantsKey(wants);
    if (shopWantIdx?.key === key) return { ...shopWantIdx, at };
    return wants.length ? { key, at, index: buildWantIndex(wants) } : null;
  } catch {
    return shopWantIdx; // keep counting with the last one read
  }
}

async function renderShops() {
  await shops.load();
  shopsDrawn = { head: "", list: "" };
  shopsOrder = [];
  shopCheckSummary = "";
  render($("#view-shops"), html`
    <header class="page-head"><h1>My shops</h1>
      <p class="muted">Which shop has the most records from your playlists?</p></header>
    <section class="record-search" aria-label="Search for records">
      <a class="icon scan-go" href="#/scan" aria-label="Scan a record" title="Scan a record">${new Html(SCAN_ICON)}</a>
      <input type="search" id="record-search" value="${search.q}" placeholder="Find a record: artist, title, cat. no."
        aria-label="Search your shops for a record" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false">
      <div id="search-results" aria-live="polite"></div>
    </section>
    <div id="shops-head"></div>
    <p id="shops-status" class="status muted small"></p>
    <ul id="shops-list" class="shop-list"></ul>
    <p class="muted small">Missing a shop? Tap it on the <a href="#/map">map</a>, then <b>Add to My shops</b>.</p>`);
  shopsUpdating = true;
  drawMyShops(); // the counts from last time, straight away
  if (search.q) runSearch(); // what you were looking for before you opened a shop
  const djJob = getDjIndex().catch(() => null); // at the same time as your playlists
  const wantJob = getShopWants();
  let playlistsIn = false;
  const playlistJob = getIndex().then((idx) => {
    shopIdx = idx;
    shopIdxError = "";
  }, (err) => {
    shopIdx = null;
    shopIdxError = err.needsLogin ? "Connect Spotify in Settings to count your records." : "Couldn't read your playlists just now.";
  }).finally(() => { playlistsIn = true; });
  shopDjIdx = await djJob;
  shopWantIdx = await wantJob;
  // Then whatever changed since (new stock, playlists or format), nearest first. Your playlists are
  // usually in by now (they're saved on the phone). One that's slow to come back from Spotify doesn't
  // hold up the rest: shops with new stock are counted from your wantlist and DJs meanwhile, then again.
  await Promise.race([playlistJob, new Promise((ok) => setTimeout(ok, 3000))]);
  const countAll = async () => {
    const list = linkedShops().sort((a, b) => shops.onMap(b) - shops.onMap(a)
      || (here && shops.onMap(a) ? shops.distanceM(here, a) - shops.distanceM(here, b) : 0));
    for (const s of list) {
      if (route.name !== "shops") return; // counted next time
      if (await countShop(s)) drawMyShops();
      await new Promise((ok) => setTimeout(ok)); // keep the screen responsive
    }
  };
  await countAll();
  if (!playlistsIn) {
    shopsAwaitPlaylists = true;
    drawMyShops();
    await playlistJob;
    shopsAwaitPlaylists = false;
    await countAll();
  }
  shopsUpdating = false;
  drawMyShops();
}

/**
 * A shop's stock saved while My shops is open (its page carried on reading it after you came back,
 * or a bargain hunt read it): count it again now, not next time My shops opens.
 */
dg.onStockSaved((seller) => {
  if (route.name !== "shops") return;
  const u = seller.toLowerCase();
  for (const s of linkedShops()) {
    if (shopCheck?.list.some((x) => x.key === s.key)) continue; // Check all shops counts it itself
    if (shops.linksFor(s).some((x) => x.toLowerCase() === u)) countShop(s).catch(() => false).then(() => drawMyShops());
  }
});

/**
 * Draw My shops from what's known. The list waits while your finger is on the screen.
 * force: you just changed something, so redraw now.
 */
let shopsRetry = 0;
function drawMyShops(force = false) {
  const el = $("#view-shops");
  if (el.hidden || !$("#shops-list", el)) return;
  const sortBy = here && prefs.get("shopSort", "records") === "near" ? "near" : "records";
  const near = nearShops();
  const dist = (s) => (here && shops.onMap(s) ? shops.distanceM(here, s) : 0);
  const count = (s) => shopCounts.get(s.key)?.records ?? -1;
  const order = (a, b) => (sortBy === "records" ? count(b) - count(a) : 0) || dist(a) - dist(b) || a.name.localeCompare(b.name);
  // Shops you can walk into, then online shops (Discogs sellers with records from your wantlist). While
  // counts are coming in, shops stay where they were drawn (new ones go at the end), so the one you're
  // about to tap doesn't move; they're put in order once it's done, or when you pick an order.
  const was = new Map(shopsOrder.map((k, i) => [k, i]));
  const keep = (shopsUpdating || shopCheck) && !force && was.size;
  const settle = (sorted) => (keep ? sorted.map((x, i) => [x, was.get(x.key) ?? shopsOrder.length + i]).sort((a, b) => a[1] - b[1]).map(([x]) => x) : sorted);
  const walkIn = settle(linkedShops().filter(shops.onMap).sort(order));
  const online = settle(linkedShops().filter((s) => !shops.onMap(s))
    .sort((a, b) => count(b) - count(a) || b.wants - a.wants || a.name.localeCompare(b.name)));
  const list = [...walkIn, ...online];
  const offline = shops.list().filter((s) => shops.isMine(s) && !shops.isLinked(s)).sort((a, b) => dist(a) - dist(b) || a.name.localeCompare(b.name));
  const top = walkIn.reduce((m, x) => (count(x) > count(m || {}) ? x : m), null);
  const best = sortBy === "records" && top && count(top) > 0 ? top.key : null;

  const c = shopCheck;
  const head = html`
    ${here ? html`<div class="chips">
      <button type="button" class="chip ${sortBy === "records" ? "on" : ""}" data-shop-sort="records">Most records</button>
      <button type="button" class="chip ${sortBy === "near" ? "on" : ""}" data-shop-sort="near">Nearest</button>
    </div>` : ""}
    ${c ? html`<button type="button" class="secondary wide" data-act="stop-check">Stop checking</button>`
      : near.length ? html`<button type="button" class="primary wide" data-act="check-all">
        Check ${near.length === 1 ? "the shop" : `all ${near.length} shops`}${here ? " near you" : ""}</button>` : ""}
    ${shopIdx?.empty && !shopIdxError ? html`<p class="pl-empty small"><span>${shopIdx.empty} The numbers below don't include them.</span>
      ${shopsUpdating ? "" : html`<button type="button" class="link" data-act="shops-pl-reload">Refresh playlists</button>`}</p>` : ""}`;
  const headSig = fmt(head);
  if (headSig !== shopsDrawn.head) $("#shops-head", el).innerHTML = shopsDrawn.head = headSig;

  const status = $("#shops-status", el);
  status.textContent = c
    ? `Checking ${c.list[c.i]?.name || ""}… ${c.pct}% · shop ${c.i + 1} of ${c.list.length}. Keep this screen open.`
    : !ready() ? "" : shopIdxError || (shopsAwaitPlaylists ? "Still reading your playlists from Spotify. Until then, shops with new stock are counted from your wantlist and DJs."
      : shopsUpdating ? (shopCounts.size ? "Checking for changes…" : "Counting your records…") : shopCheckSummary);
  status.hidden = !status.textContent;

  // Shops with records from your playlists that are new since you last looked, most first.
  const fresh = list.map((s) => [s, newRecords(s.key)]).filter(([, k]) => k > 0).sort((a, b) => b[1] - a[1]);
  const news = fresh.length ? html`<li class="news">
      <p><b>New from your playlists</b> <span class="muted small">since you last looked at the shop</span></p>
      <div class="chips">${fresh.map(([s, k]) => html`<a class="chip" href="#/results/${encodeURIComponent(s.key)}"
        data-new="${s.key}">${s.name} <small>${num(k)} new</small></a>`)}</div></li>` : "";

  const row = (s) => {
    const n = shopCounts.get(s.key);
    const k = newRecords(s.key);
    const checking = c && c.list[c.i]?.key === s.key;
    // Its page is still reading its stock (you came back here meanwhile): counted again when that's done.
    const reading = !checking && stockReads.has(s.key) ? stockTotals(stockReads.get(s.key)) : null;
    const pct = reading?.visible ? Math.round((reading.loaded / reading.visible) * 100) : 0;
    const failed = c?.failed.get(s.key) || shopCheckFailed.get(s.key);
    const line = [
      shops.onMap(s) ? here && shops.formatDistance(dist(s)) : `Online${s.address ? ` · ${s.address}` : ""}`,
      reading ? "reading its stock" : "",
      n?.noPlaylists && n.records != null ? "your playlists not counted yet" : "",
      s.wants && shops.pickedByOwner() ? `${num(s.wants)} of your wants` : "",
      n?.artists ? `${num(n.artists)} by your artists` : "",
      n?.djs ? `${num(n.djs)} played by your DJs` : "",
      failed || (n ? `checked ${ago(n.at)}` : "not checked yet"),
    ].filter(Boolean).join(" · ");
    return html`<li class="${s.key === best ? "best" : ""}">
      <a href="#/results/${encodeURIComponent(s.key)}">
        <span class="info">${s.key === best ? html`<span class="tag">Best bet</span>` : ""}<b>${s.name}</b>
          <span class="muted small">${line}</span></span>
        ${checking ? html`<span class="score muted"><span class="spinner"></span></span>`
          : reading ? html`<span class="score muted"><span class="spinner"></span>${pct > 0 && pct < 100 ? html`<small>${pct}%</small>` : ""}</span>`
          : n?.records != null ? html`<span class="score"><b>${num(n.records)}</b><small>${n.records === 1 ? "record" : "records"}</small>
            ${k ? html`<span class="fresh">${num(k)} new</span>` : ""}</span>`
          : html`<span class="go">Check ›</span>`}
      </a></li>`;
  };
  const items = list.length ? [
    ...(fresh.length ? [["news", news]] : []),
    ...walkIn.map((s) => [s.key, row(s)]),
    ...(online.length ? [["online", html`<li class="group">
      <h2>Online shops <span class="count">${online.length}</span></h2>
      <p class="muted small">${shops.pickedByOwner() ? "Discogs sellers with the most records from your wantlist, most first (counted in December 2026)." : "Discogs sellers who post their records."}
        You can't walk in, so they aren't in “Check all shops” or the Bargains hunt near you: tap one to check it.</p></li>`],
    ...online.map((s) => [s.key, row(s)])] : []),
  ] : offline.length && !ready() ? [] : [["empty", html`<li class="empty"><p>${offline.length ? "Nothing to check yet." : "No shops yet."} Tap one on the map, then <b>Add to My shops</b>.</p>
      <a class="primary" href="#/map">Find a shop</a></li>`]];
  if (offline.length) {
    items.push(["offline", html`<li class="group"><h2>${ready() ? "Stock not found" : "Added by you"} <span class="count">${offline.length}</span></h2>
      <p class="muted small">${ready() ? "The app hasn't found where these shops list their records. Tap one to look again, or to give it a link."
        : html`To see which of their records are on your playlists, <a href="#/setup/${encodeURIComponent("#/shops")}">connect Spotify and Discogs</a>.`}</p></li>`], ...offline.map((s) => [s.key, html`<li>
      <a href="#/map/${encodeURIComponent(s.key)}"><span class="info"><b>${s.name}</b>
        <span class="muted small">${[here && shops.formatDistance(dist(s)), s.address].filter(Boolean).join(" · ")}</span></span><span class="go">Map ›</span></a></li>`]));
  }
  if (!shops.onlineIn() && ready()) {
    const n = shops.list().filter((s) => !shops.onMap(s) && s.discogs?.length).length;
    if (n) {
      items.push(["add-online", html`<li class="group"><h2>Online shops</h2>
        <p class="muted small">${num(n)} Discogs sellers who post their records. You can check them against your playlists like any shop.</p>
        <button class="secondary wide" data-act="add-online" type="button">Add them all</button></li>`]);
    }
  }
  const listSig = items.map(([k, h]) => `${k}\n${fmt(h)}`).join("\n");
  if (listSig !== shopsDrawn.list) {
    if (!force && busy()) {
      shopsRetry ||= setTimeout(() => { shopsRetry = 0; drawMyShops(); }, 750);
      return;
    }
    patchRows($("#shops-list", el), items);
    shopsDrawn.list = listSig;
  }
  shopsOrder = list.map((x) => x.key);
}

/**
 * Update a list in place: [key, html] items, in order. A row that hasn't changed is left alone (a row
 * being tapped isn't swapped for a copy); one that has is replaced; rows that went are removed.
 */
const rowHtml = new WeakMap();
function patchRows(box, items) {
  const old = new Map([...box.children].map((c) => [c.dataset.key, c]));
  let prev = null;
  for (const [key, h] of items) {
    const markup = fmt(h);
    let c = old.get(key);
    old.delete(key);
    if (!c || rowHtml.get(c) !== markup) {
      const t = document.createElement("template");
      t.innerHTML = markup;
      const made = t.content.firstElementChild;
      made.dataset.key = key;
      rowHtml.set(made, markup);
      if (c) c.replaceWith(made);
      c = made;
    }
    const at = prev ? prev.nextElementSibling : box.firstElementChild;
    if (c !== at) box.insertBefore(c, at);
    prev = c;
  }
  for (const c of old.values()) c.remove();
}

const shopCheckFailed = new Map(); // shop key -> why its stock couldn't be read

/** Read the stock of every shop near you, one after another, and count your records in each. */
async function checkAllShops() {
  const list = nearShops();
  if (!list.length || shopCheck) return;
  const c = { ctrl: new AbortController(), list, i: 0, pct: 0, failed: new Map() };
  shopCheck = c;
  drawMyShops();
  for (c.i = 0; c.i < list.length; c.i += 1) {
    const shop = list[c.i];
    c.pct = 0;
    drawMyShops();
    const progress = new Map();
    try {
      await Promise.all(shops.linksFor(shop).map((u) => dg.loadInventory(u, {
        signal: c.ctrl.signal,
        onProgress: (p) => {
          progress.set(u, p);
          let loaded = 0, total = 0;
          for (const [s, q] of progress) {
            loaded += q.loaded;
            total += dg.visibleTotal(s, q.total);
          }
          c.pct = total ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
          if (shopCheck === c) drawMyShops();
        },
      })));
      shopCheckFailed.delete(shop.key);
    } catch (err) {
      if (err.name === "AbortError") break;
      if (err.status === 401) {
        toast(err.message);
        break;
      }
      shopCheckFailed.set(shop.key, err.status === 403 ? "Discogs won't show its stock" : "couldn't check it");
    }
    await countShop(shop);
    if (search.q) queueSearch();
  }
  if (shopCheck === c) {
    shopCheck = null;
    // New records show at the top; say so when there are none, so you know it looked.
    const finished = c.i >= list.length && c.failed.size < list.length;
    if (finished && !list.some((s) => newRecords(s.key))) {
      shopCheckSummary = `Nothing new from your playlists since you last looked at ${list.length === 1 ? "the shop" : "these shops"}.`;
    }
  }
  drawMyShops();
}

function stopShopCheck() {
  shopCheck?.ctrl.abort();
  shopCheck = null;
}

$("#view-shops").addEventListener("click", (e) => {
  const cover = e.target.closest("#search-results [data-play]");
  if (cover) {
    const hit = search.byKey.get(cover.dataset.play);
    tapCover(cover.dataset.play, hit && { title: hit.l.title, artist: hit.l.artist, listing: hit.l });
    return;
  }
  const record = e.target.closest("#search-results [data-listing]");
  if (record) {
    const hit = search.byKey.get(record.dataset.listing);
    if (hit) {
      showListing(hit.l, { users: shops.linksFor(hit.shop), shopName: hit.shop.name, target: { title: hit.l.title, artist: hit.l.artist } },
        hit.copies);
    }
    return;
  }
  const more = e.target.closest("[data-search-more]");
  if (more) {
    search.open.add(more.dataset.searchMore);
    drawSearch();
    return;
  }
  const sort = e.target.closest("[data-shop-sort]");
  if (sort) {
    prefs.set("shopSort", sort.dataset.shopSort);
    drawMyShops(true);
    return;
  }
  if (e.target.closest("[data-act=shops-pl-reload]")) {
    // Read the playlists from Spotify again now, whenever the app last tried (once: not again straight after).
    emptyRetryAt = Date.now();
    forgetPlaylists().then(() => { shopIdx = null; if (route.name === "shops") renderShops(); });
    return;
  }
  if (e.target.closest("[data-act=check-all]")) {
    if (!shopIdx) toast(shopIdxError || "Still reading your playlists. Try again in a moment.");
    else {
      shopCheckSummary = "";
      checkAllShops();
    }
    return;
  }
  const fresh = e.target.closest("[data-new]");
  if (fresh) openWith = { key: fresh.dataset.new, filter: "new" }; // the link opens the shop showing what's new
  if (e.target.closest("[data-act=add-online]")) {
    shops.addOnline();
    renderShops();
    return;
  }
  if (e.target.closest("[data-act=stop-check]")) {
    stopShopCheck();
    drawMyShops();
  }
});

$("#view-shops").addEventListener("input", (e) => {
  if (e.target.id !== "record-search") return;
  search.q = e.target.value;
  search.open.clear();
  queueSearch();
});
$("#view-shops").addEventListener("focusin", (e) => {
  if (e.target.id === "record-search") loadStockIndex(); // read the saved stock while you type
});
$("#view-shops").addEventListener("keydown", (e) => {
  if (e.target.id === "record-search" && e.key === "Enter") e.target.blur(); // put the keyboard away to see the results
});

// ---------------------------------------------------------------------------
// Search for records: which of your shops has a record. It searches the stock saved on this phone
// (from Check all shops, a bargain hunt or opening the shop), so it asks Discogs nothing: it's instant,
// costs none of Discogs' allowance and works with no signal. Shops never checked aren't searched.

const SEARCH_SHOWN = 5; // records shown per shop until you tap "Show all"
const search = {
  q: "", // what you typed: kept while the app is open, so it's still there when you come back from a shop
  open: new Set(), // shops whose every match is shown
  timer: 0,
  hits: [], // [{shop, at, groups: [[cheapest copy, ...others]]}], the shops with matches
  searched: 0, unchecked: 0, // how many shops were searched, and how many near you have no saved stock
  byKey: new Map(), // "seller:id" -> {l, shop, copies}, for the rows shown
};
const stockIndex = new Map(); // shop key -> {sig, at, items: [{l, text}]}: saved stock, ready to search
let stockLoading = null;

/** Read every linked shop's saved stock that changed since it was last read for searching. */
function loadStockIndex() {
  stockLoading ||= (async () => {
    try {
      const linked = linkedShops();
      const keep = new Set(linked.map((s) => s.key));
      for (const k of stockIndex.keys()) if (!keep.has(k)) stockIndex.delete(k);
      await Promise.all(linked.map(async (shop) => {
        const users = shops.linksFor(shop).map((u) => u.toLowerCase());
        const sig = users.map((u) => dg.savedAt(u)).join(",");
        if (stockIndex.get(shop.key)?.sig === sig) return;
        const invs = (await Promise.all(users.map((u) => idb.get(`inv:${u}`).catch(() => null)))).filter((inv) => inv?.listings);
        stockIndex.set(shop.key, invs.length ? {
          sig, at: Math.min(...invs.map((inv) => inv.at)),
          items: invs.flatMap((inv) => inv.listings).map((l) => ({ l, text: searchText(l) })),
        } : { sig, at: 0, items: null });
      }));
    } finally {
      stockLoading = null;
    }
  })();
  return stockLoading;
}

function queueSearch() {
  clearTimeout(search.timer);
  search.timer = setTimeout(runSearch, 150);
}

async function runSearch() {
  const q = search.q;
  const terms = searchTerms(q);
  if (!terms.length) {
    search.hits = [];
    drawSearch();
    return;
  }
  if (!stockIndex.size) drawSearch(true); // the first search reads the saved stock: say so
  await loadStockIndex();
  if (q !== search.q || route.name !== "shops") return; // you've typed more since
  const linked = linkedShops();
  const dist = (s) => (here && shops.onMap(s) ? shops.distanceM(here, s) : Infinity);
  search.searched = 0;
  // Shops in other cities you've linked aren't worth a mention; ones near you are.
  search.unchecked = nearShops().filter((s) => !stockIndex.get(s.key)?.items).length;
  const hits = [];
  for (const shop of linked) {
    const part = stockIndex.get(shop.key);
    if (!part?.items) continue;
    search.searched += 1;
    const found = part.items.filter((it) => searchMatches(it.text, terms)).map((it) => it.l);
    if (!found.length) continue;
    const byPrice = (a, b) => (a.price?.value ?? Infinity) - (b.price?.value ?? Infinity);
    const groups = groupCopies(found).map((g) => g.sort(byPrice))
      .sort((a, b) => a[0].artist.localeCompare(b[0].artist) || a[0].title.localeCompare(b[0].title) || byPrice(a[0], b[0]));
    hits.push({ shop, at: part.at, groups });
  }
  // Shops you can walk into, nearest first (or with the most matches when that isn't known), then online shops.
  hits.sort((a, b) => shops.onMap(b.shop) - shops.onMap(a.shop) || dist(a.shop) - dist(b.shop)
    || b.groups.length - a.groups.length || a.shop.name.localeCompare(b.shop.name));
  search.hits = hits;
  drawSearch();
}

function drawSearch(reading = false) {
  const box = $("#search-results");
  if (!box) return;
  search.byKey = new Map();
  if (!searchTerms(search.q).length) {
    render(box, "");
    return;
  }
  if (reading) {
    render(box, html`<p class="muted small"><span class="spinner"></span> Reading your shops' saved stock…</p>`);
    return;
  }
  const { hits, searched, unchecked } = search;
  const records = hits.reduce((n, h) => n + h.groups.length, 0);
  const left = unchecked ? html` <span class="muted">${plural(unchecked, "shop")}${here ? " near you" : ""} not checked yet, so not searched:
    <b>Check all shops</b> below reads them.</span>` : "";
  if (!searched) {
    render(box, html`<p class="muted small">None of your shops has been checked yet, so there's no stock to search.
      Open a shop, or tap <b>Check all shops</b> below.</p>`);
    return;
  }
  const summary = hits.length
    ? html`<p class="small search-sum"><b>${plural(records, "record")}</b> in ${hits.length === 1 ? "1 shop" : `${hits.length} shops`},
      of ${plural(searched, "shop")} searched.${left}</p>`
    : html`<p class="small search-sum">None of the ${plural(searched, "shop")} searched has “${search.q.trim()}”.${left}</p>`;
  const shopBlock = ({ shop, at, groups }) => {
    const open = search.open.has(shop.key) || groups.length <= SEARCH_SHOWN + 1;
    const shown = open ? groups : groups.slice(0, SEARCH_SHOWN);
    const where = shops.onMap(shop) ? here && shops.formatDistance(shops.distanceM(here, shop)) : "Online";
    const line = [where, plural(groups.length, "record"), `stock from ${ago(at)}`].filter(Boolean).join(" · ");
    for (const copies of shown) search.byKey.set(`${copies[0].seller}:${copies[0].id}`, { l: copies[0], shop, copies });
    return html`<div class="search-shop">
      <a class="search-shop-head" href="#/results/${encodeURIComponent(shop.key)}"><b>${shop.name}</b>
        <span class="muted small">${line}</span><span class="go">›</span></a>
      ${shown.map((copies) => listingRow(copies[0], "", copies, "", shortCondition(copies[0])))}
      ${open ? "" : html`<button type="button" class="link more" data-search-more="${shop.key}">Show all ${num(groups.length)} in ${shop.name}</button>`}
    </div>`;
  };
  render(box, html`${summary}${hits.map(shopBlock)}`);
}

// ---------------------------------------------------------------------------
// Bargains: records in shops near you that are cheaper than every other copy for sale on Discogs, in
// great condition. Discogs doesn't tell apps how much cheaper (its "lowest price" includes the shop's
// own copy), and its price guide runs far above real prices (see market() in discogs.js), so
// must-buys are judged by how many people want the record, against how many have it.
//
// Discogs gives prices one record at a time, about one a second, so the order matters. A hunt checks
// the copies listed longest ago first (their prices are the likeliest to be out of date; in the
// prices checked so far, the oldest third held twice as many bargains as the newest), then the most
// wanted on Discogs, then the cheapest. Checked prices are kept for a week, so each hunt carries on
// where the last one stopped. A bargain found on a price over a day old is checked again first.
//
// Sorted by Most money, it's after records you could resell on Discogs for a profit target (£50 unless
// you pick another): a hunt checks only records that could make it, dearest first (see couldFlip() and
// moneyOrder() in price.js). Only webshop copies' profit is known; a Discogs shop's copy says what the
// next copy would need to cost, and its card links to Discogs' own pages to check.

const KEEP_MS = 7 * dg.DAY_MS; // how long a checked price is good for (bargains are rechecked after a day)
const FRESH_MS = 1800; // how long a bargain just found glows (the "found" animation in app.css)
const bz = {
  scope: "", shops: [], missing: [], present: new Set(),
  pool: [], seen: new Map(), // the stock read so far: [{l, shop}], and which listings are in it (key -> item)
  groups: [], groupMap: new Map(), // records worth a price check, one per release and currency
  market: new Map(), byKey: new Map(), shown: new Map(), head: "", list: "", ready: Promise.resolve(), // shown: key -> when first drawn
  guides: new Map(), rates: new Map(), // price guides by release (for Biggest discount), exchange rates "AUD:SEK" -> 7.1
  genres: new Map(), // release -> {genres, styles}, for the bargains found (the Genre menu)
};
let hunt = null; // while hunting: {ctrl, scope, reading, readIdx, nShops, pct, stockDone, checked, current, wake}
const huntFailed = new Map(); // shop key -> why its stock couldn't be read
let bzRetry = 0;

/** A Bargains scope, as shop keys: none means all shops near you. (Keys never have commas in them.) */
const scopeKeys = (scope) => (scope ? scope.split(",").filter(Boolean) : []);

/** The shops a hunt covers: the ones you picked (or came from, with a shop's tag button), else all shops near you. */
function bargainShops(scope) {
  if (!scope) return nearShops();
  const far = (s) => (here && shops.onMap(s) ? shops.distanceM(here, s) : Infinity);
  return scopeKeys(scope).map((k) => shops.get(k)).filter((s) => s && shops.isLinked(s))
    .sort((a, b) => far(a) - far(b)); // the nearest read first
}

/** What a scope is called, for messages: "Egg Records", "3 shops", or "" for all shops near you. */
function scopeName(scope) {
  if (!scope) return "";
  const list = bargainShops(scope);
  return list.length === 1 ? list[0].name : plural(list.length, "shop");
}

/** The shops Bargains can hunt in: those you can walk into near you, nearest first, then online shops. */
function pickableShops() {
  const online = linkedShops().filter((s) => !shops.onMap(s)).sort((a, b) => a.name.localeCompare(b.name));
  return [...nearShops(), ...online];
}

/** Add listings to the pool (each once). group: also add them to the records worth checking. */
function poolAdd(items, group = true) {
  const fresh = [];
  for (const item of items) {
    const k = `${item.l.seller}:${item.l.id}`;
    let it = bz.seen.get(k);
    if (it) {
      // A webshop record read before its Discogs release was looked up: now it can be checked.
      if (it.l.releaseId || !item.l.releaseId) continue;
      it.l = item.l;
    } else {
      it = item;
      bz.seen.set(k, it);
      bz.pool.push(it);
    }
    fresh.push(it);
    if (huntScore(it.l, CHEAPEST_GRADES)) {
      const { kind, size } = formatKind(it.l.format);
      bz.present.add(kind);
      if (size) bz.present.add(size);
    }
  }
  if (group) groupAdd(fresh);
  return fresh.length;
}

/** The saved stock of the shops in scope, with wantlist counts (older saved stock doesn't count). No requests. */
async function loadPool() {
  const list = bargainShops(bz.scope);
  Object.assign(bz, { shops: list, missing: [], present: new Set(), pool: [], seen: new Map() });
  for (const shop of list) {
    const invs = await Promise.all(shops.linksFor(shop).map((u) => idb.get(`inv:${u.toLowerCase()}`).catch(() => null)));
    const good = invs.filter((inv) => inv?.listings && (inv.v || 1) >= 2);
    if (good.length < invs.length) bz.missing.push(shop);
    for (const inv of good) poolAdd(inv.listings.map((l) => ({ l, shop })), false);
  }
}

/**
 * Add pool items to the records worth a price check (in the format you've chosen). Sorted by Most
 * money, only those that could make your profit target (see couldFlip()).
 */
function groupAdd(items) {
  const format = currentFormat();
  const target = moneySort() ? flipTarget() : 0;
  for (const item of items) {
    const { l } = item;
    if (!inFormat(l.format, format) || !huntScore(l, CHEAPEST_GRADES)) continue;
    if (target && !couldFlip(l, target)) continue;
    const k = `${l.releaseId}:${l.price.currency}`;
    let g = bz.groupMap.get(k);
    if (!g) {
      g = { k, id: l.releaseId, cur: l.price.currency, items: [], day: Infinity, want: l.want || 0, cost: Infinity, top: 0, graded: false };
      bz.groupMap.set(k, g);
      bz.groups.push(g);
    }
    g.items.push(item);
    // Its oldest copy's listing day (copies listed together in a batch tie), and its cheapest copy.
    const listed = Date.parse(l.posted || "");
    g.day = Math.min(g.day, listed > 0 ? Math.floor(listed / dg.DAY_MS) : Infinity);
    g.cost = Math.min(g.cost, l.price.value / (POSTAGE[l.price.currency] ?? 10));
    g.top = Math.max(g.top, inGBP(l.price) ?? 0); // its dearest copy, in pounds
    g.graded ||= !ungraded(l);
  }
}

/**
 * The order to check records in: listed longest ago, then copies whose condition is known (webshops
 * don't grade second-hand records), then most wanted, then cheapest. Sorted by Most money: dearest
 * first, since the dearer a record, the smaller the jump to the next copy that makes your target.
 */
const huntOrder = (a, b) => (moneySort() ? b.top - a.top || a.day - b.day
  : a.day - b.day || b.graded - a.graded || b.want - a.want || a.cost - b.cost);

/** All the records worth a price check, in the order to check them. */
function rankPool() {
  bz.groupMap = new Map();
  bz.groups = [];
  groupAdd(bz.pool);
  bz.groups.sort(huntOrder);
}

/** The next record to check: the first in hunt order not checked yet, from the stock read so far. */
function bestUnchecked() {
  let best = null;
  for (const g of bz.groups) if (!bz.market.get(g.k) && (!best || huntOrder(g, best) < 0)) best = g;
  return best;
}

/** When a market was checked. */
function checkedAt(m) {
  return m?.stats?.at || 0;
}

/** A record that's a bargain on a price checked over a day ago: it's checked again before anything new. */
function staleBargain() {
  const old = Date.now() - dg.DAY_MS;
  for (const g of bz.groups) {
    const m = bz.market.get(g.k);
    const at = checkedAt(m);
    if (at && at < old && g.items.some((item) => bargainVerdict(item.l, m, flipTarget()))) return g;
  }
  return null;
}

/** Roughly how long checking n more records takes, at Discogs' pace. */
function huntTime(n) {
  const min = Math.ceil(n / 55);
  return min < 90 ? `about ${plural(min, "minute")}` : `about ${Math.round(min / 60)} hours`;
}

/** Rank the records again and look up the prices already checked (in the last week). */
async function refreshBargains() {
  rankPool();
  // Every record's saved price, however far down the order: a hunt checks records as their shop's
  // stock comes in, so what it found early can end up anywhere in the order once all stock is read.
  const todo = bz.groups.filter((g) => !bz.market.has(g.k));
  for (let i = 0; i < todo.length; i += 2500) {
    const part = todo.slice(i, i + 2500);
    const markets = await dg.cachedMarkets(part.map((g) => [g.id, g.cur]), KEEP_MS);
    part.forEach((g, j) => bz.market.set(g.k, markets[j]));
  }
  await savedCounts();
  await savedGuides();
  await savedGenres();
  drawBargains(true);
}

async function renderBargains() {
  await shops.load();
  // The shops in the address (picked, or a shop's tag button), else the ones you picked last time; "all": near you.
  const asked = route.arg === "all" ? "" : route.arg || prefs.get("bargainScope", "");
  const scope = scopeKeys(asked).filter((k) => { const s = shops.get(k); return s && shops.isLinked(s); }).join(",");
  if (scope) prefs.set("bargainScope", scope);
  else prefs.del("bargainScope");
  if (hunt && hunt.scope !== scope) {
    const was = scopeName(hunt.scope);
    stopHunt();
    toast(`Stopped the hunt ${was ? `at ${was}` : "in shops near you"}. Tap Hunt to look here.`, 5000);
  }
  // Bargains you've seen stay seen; ones a hunt found while you were away glow as they appear.
  if (scope !== bz.scope) bz.shown = new Map();
  bz.scope = scope;
  bz.head = bz.list = "";
  for (const [k, m] of bz.market) if (!m) bz.market.delete(k); // prices checked elsewhere since
  render($("#view-bargains"), html`
    <header class="page-head"><h1>Bargains</h1><div id="bz-scope"></div></header>
    <div id="bz-head"></div>
    <div id="bz-status" class="status muted small"></div>
    <div id="bz-list"></div>`);
  drawBargains(true);
  if (hunt) return; // a hunt is filling in the pool: keep it
  bz.ready = loadPool().then(refreshBargains);
  await bz.ready;
}

/** How Bargains are ordered: "money" (the default), "best" (must-buys, then the most copies beaten) or "discount". */
const bargainSort = () => {
  const s = prefs.get("bargainSort", "money");
  return s === "discount" || s === "best" ? s : "money";
};
// Most money became the default in December 2026. A "best" saved before then was the old default
// (picked going back from Biggest discount), not a choice against Most money: start on Most money once.
if (!prefs.get("bargainSortV")) {
  if (prefs.get("bargainSort") === "best") prefs.del("bargainSort");
  prefs.set("bargainSortV", 2);
}
/** Most money: bargains you could resell on Discogs for your profit target, the hunt going after them. */
const moneySort = () => bargainSort() === "money";
/** The profit worth a trip, in pounds (Most money). */
const flipTarget = () => {
  const t = prefs.get("flipTarget", FLIP_TARGET);
  return FLIP_TARGETS.includes(t) ? t : FLIP_TARGET;
};

/**
 * Can these bargains be sorted by discount? On Discogs' price guide, which needs an account with
 * seller settings. (Discogs doesn't tell apps what the next copy costs when a Discogs shop's copy is
 * the cheapest, so that can't be the discount.)
 */
const discountKnown = (cheapest) => cheapest.length > 0 && !dg.guidesOff();
const guideHelp = html` Biggest discount uses Discogs' price guide, which Discogs only gives accounts with
  <a href="https://www.discogs.com/settings/seller" target="_blank" rel="noopener">seller settings</a> filled in.
  Once they are, choose Biggest discount again.`;

/** "AUD:SEK" when a copy's price needs converting to the guide's currency (your Discogs one), else "". */
function rateKey(l) {
  const guide = bz.guides.get(l.releaseId);
  const cur = guide && Object.values(guide.byGrade)[0]?.currency;
  return cur && l.price?.currency !== cur && l.mine?.currency !== cur ? `${l.price.currency}:${cur}` : "";
}

/** A copy's discount on the price guide for its condition, from what's loaded (see guideDiscount()). */
function guideOf(l) {
  return guideDiscount(l, bz.guides.get(l.releaseId), bz.rates.get(rateKey(l)));
}

/** The price guides already saved for the bargains found (no requests). */
async function savedGuides() {
  const ids = [...new Set(bargainsFound().cheapest.map((x) => x.l.releaseId))].filter((id) => !bz.guides.has(id));
  const saved = await dg.cachedGuides(ids);
  ids.forEach((id, i) => saved[i] && bz.guides.set(id, saved[i]));
}

let guideFill = false; // fetching guides now
let guideFailAt = 0;

/**
 * Biggest discount needs each bargain's price guide, and an exchange rate for prices in a currency
 * that isn't your Discogs one (webshops): ask Discogs for what isn't saved, top of the list first,
 * while Bargains is open in that order. One request per bargain, saved for a week.
 */
function fillGuides() {
  if (guideFill || bargainSort() !== "discount" || dg.guidesOff() || Date.now() - guideFailAt < 60e3) return;
  guideFill = true;
  (async () => {
    try {
      while (bargainSort() === "discount" && !$("#view-bargains").hidden && !dg.guidesOff()) {
        const graded = bargainsFound().cheapest.filter((x) => copyGrade(x.l));
        const next = graded.find((x) => !bz.guides.has(x.l.releaseId));
        if (next) {
          bz.guides.set(next.l.releaseId, await dg.priceGuide(next.l.releaseId, { priority: true }));
        } else {
          const need = graded.find((x) => rateKey(x.l) && !bz.rates.has(rateKey(x.l)));
          if (!need) break;
          const [from, to] = rateKey(need.l).split(":");
          const rate = await dg.exchangeRate(from, to, need.l.releaseId, { priority: true });
          if (!rate) throw new Error(`No exchange rate for ${from}`);
          bz.rates.set(rateKey(need.l), rate);
        }
        drawBargains();
      }
    } catch (err) {
      if (err.name !== "AbortError") {
        guideFailAt = Date.now(); // try again in a minute
        console.warn("Couldn't get a price guide", err);
      }
    } finally {
      guideFill = false;
    }
  })();
}

/** The genre Bargains shows ("" for all), remembered. */
const bargainGenre = () => prefs.get("bargainGenre", "") || "";
/** A record's genres, once looked up (see fillGenres()), else null. */
const genresOf = (l) => bz.genres.get(l.releaseId)?.genres || null;
/** "Jazz · Hard Bop, Modal", for the staff card. */
function genreText(l) {
  const g = bz.genres.get(l.releaseId);
  return g ? [g.genres.join(", "), g.styles.slice(0, 3).join(", ")].filter(Boolean).join(" · ") : "";
}
/** Is this verdict a bargain the list shows? Most money leaves out smaller profits. */
const listedBargain = (v) => !!v && (!moneySort() || v.kind === "below" || v.flip || v.profit == null);

/**
 * What's been found among the records checked so far, in the genre you've chosen (genre: "" for all).
 * Also genres: how many of the bargains listed are in each genre (before choosing one), and
 * unknownGenre: how many of them have no genre yet (they're left out until it's known).
 */
function bargainsFound(genre = bargainGenre()) {
  let below = [];
  let cheapest = [];
  let checked = 0;
  const target = flipTarget();
  for (const g of bz.groups) {
    const m = bz.market.get(g.k);
    if (!m) continue;
    checked += 1;
    const at = checkedAt(m);
    for (const item of g.items) {
      const v = bargainVerdict(item.l, m, target);
      if (v) (v.kind === "below" ? below : cheapest).push({ ...item, v, at, gd: guideOf(item.l) });
    }
  }
  // Must-buys first. Or the biggest discount on Discogs' price guide first, where that's known, then
  // the rest (no guide for the release or its condition, or no grade: webshops' second-hand records).
  // Or Most money: flips, then ones that could be (see moneyOrder()); smaller profits aren't listed.
  below.sort((a, b) => b.v.must - a.v.must || b.v.saving - a.v.saving);
  const best = (a, b) => b.v.must - a.v.must || b.v.forSale - a.v.forSale || huntScore(b.l) - huntScore(a.l);
  let dropped = []; // Most money: smaller profits, not listed
  if (moneySort()) {
    cheapest.sort(moneyOrder);
    dropped = cheapest.filter((x) => !listedBargain(x.v));
    cheapest = cheapest.filter((x) => listedBargain(x.v));
  } else cheapest.sort(bargainSort() === "discount" ? (a, b) => (b.gd.saving ?? -Infinity) - (a.gd.saving ?? -Infinity) || best(a, b) : best);
  // Genres: Discogs gives a release's genres (usually one, sometimes two or three) on its own page.
  const genres = new Map();
  let unknownGenre = 0;
  for (const x of [...below, ...cheapest]) {
    const gs = genresOf(x.l);
    if (!gs) unknownGenre += 1;
    for (const name of gs || []) genres.set(name, (genres.get(name) || 0) + 1);
  }
  const listed = below.length + cheapest.length; // in every genre
  if (genre) {
    const fits = (x) => !!genresOf(x.l)?.includes(genre);
    [below, cheapest, dropped] = [below.filter(fits), cheapest.filter(fits), dropped.filter(fits)];
  }
  const must = below.filter((x) => x.v.must).length + cheapest.filter((x) => x.v.must).length;
  const flips = cheapest.filter((x) => x.v.flip).length;
  return { below, cheapest, checked, must, flips, smaller: dropped.length, genres, unknownGenre, listed };
}

/** The genres already saved for the bargains found (no requests). */
async function savedGenres() {
  const { below, cheapest } = bargainsFound("");
  const ids = [...new Set([...below, ...cheapest].map((x) => x.l.releaseId))].filter((id) => !bz.genres.has(id));
  const saved = await dg.cachedGenres(ids);
  ids.forEach((id, i) => saved[i] && bz.genres.set(id, saved[i]));
}

let genreFill = false; // looking genres up now
let genreFailAt = 0;

/**
 * The Genre menu needs each bargain's genres, which shops' stock doesn't say: one request per
 * release, saved for months. A hunt looks them up as it finds bargains; this fills in the rest
 * (bargains found on prices saved before), top of the list first, while Bargains is open.
 */
function fillGenres() {
  if (genreFill || Date.now() - genreFailAt < 60e3) return;
  genreFill = true;
  (async () => {
    try {
      while (!$("#view-bargains").hidden) {
        const { below, cheapest } = bargainsFound("");
        const next = [...below, ...cheapest].find((x) => !bz.genres.has(x.l.releaseId));
        if (!next) break;
        bz.genres.set(next.l.releaseId, await dg.releaseGenres(next.l.releaseId, { priority: huntPriority }));
        drawBargains();
      }
    } catch (err) {
      if (err.name !== "AbortError") {
        genreFailAt = Date.now(); // try again in a minute
        console.warn("Couldn't look up a genre", err);
      }
    } finally {
      genreFill = false;
    }
  })();
}

const about = (p) => price({ value: p.value >= 20 ? Math.round(p.value) : p.value, currency: p.currency });
/** A sum, and about how much that is in pounds when it's in another currency: "A$136 (£69)". */
function withGBP(p) {
  const gbp = p.currency === "GBP" ? null : inGBP(p);
  return `${about(p)}${gbp != null ? ` (£${Math.round(gbp)})` : ""}`;
}
/** Discogs' fees, in words. */
const FEES_WORDS = `Discogs' fees (about ${Math.round(SELL_FEES * 100)}%)`;
/** " · checked 3 days ago" for a price over a day old. */
const checkedNote = (at) => (at && Date.now() - at > dg.DAY_MS ? ` · checked ${ago(at)}` : "");

function bargainRow(item, showShop, fresh = false) {
  const { l, shop, v, at } = item;
  const dist = showShop && here && shops.onMap(shop) && Date.now() - here.at < 3600e3 ? shops.formatDistance(shops.distanceM(here, shop)) : "";
  const where = showShop ? html` <i>· ${[shop.name, dist].filter(Boolean).join(" · ")}</i>` : "";
  const must = v.must ? html`<b>Must buy</b> · ` : ungraded(l) ? html`<i>Condition not listed</i> · ` : "";
  // Sorted by discount on the price guide: that's the discount shown.
  const gd = bargainSort() === "discount" && item.gd?.saving != null ? item.gd : null;
  const guide = gd ? `Guide ${about(gd.guide)} · ` : "";
  const less = gd ? (gd.saving >= 0.01 ? `${Math.round(gd.saving * 100)}% under guide` : "above guide")
    : v.saving >= 0.01 ? `${Math.round(v.saving * 100)}% less` : "";
  // Most money: what you'd make, or what the next copy would need to cost for your target.
  const cur = l.price.currency;
  const money = moneySort() && v.kind === "cheapest";
  const why = v.kind === "below"
    ? html`<span class="why">${must}Usually ${about(v.worth)}${checkedNote(at)}${where}</span>`
    : money && v.profit != null ? html`<span class="why">${must}About ${withGBP({ value: v.profit, currency: cur })} profit on Discogs, where the cheapest is ${about(v.next)}${checkedNote(at)}${where}</span>`
      : money ? html`<span class="why">${must}Cheapest of ${num(v.forSale)} on Discogs · £${flipTarget()} if the next is ${about({ value: v.need, currency: cur })}+${checkedNote(at)}${where}</span>`
        : v.next ? html`<span class="why">${must}${guide}Next cheapest ${about(v.next)} on Discogs, of ${num(v.forSale - 1)}${checkedNote(at)}${where}</span>`
          : html`<span class="why">${must}${guide}Cheapest of ${num(v.forSale)} on Discogs${checkedNote(at)}${where}</span>`;
  const tag = html`<small class="deal good">${money && v.profit != null ? `+${about({ value: v.profit, currency: cur })}` : less || "cheapest"}</small>`;
  const cls = [fresh && "fresh", v.must && "must"].filter(Boolean).join(" ");
  const row = listingRow(l, why, [], tag, shortCondition(l));
  return cls ? html`<div class="${cls}">${row}</div>` : row;
}

/** Record and sleeve grades, short, under a bargain's price: "NM/VG+", or just "NM" when they're the same or the sleeve isn't graded. */
function shortCondition(l) {
  const media = grade(l.condition);
  const sleeve = gradeOf(l.sleeve) || (/^no cover$/i.test(l.sleeve || "") ? "no cover" : "");
  return sleeve && sleeve !== media ? `${media}/${sleeve}` : media;
}

/** A copy's condition in words: "Near Mint", "Mint, in a VG+ sleeve", "Near Mint, sleeve too". */
function copyWords(l) {
  const name = (g) => GRADE_NAMES[g] || g;
  const media = gradeOf(l.condition);
  const sleeve = gradeOf(l.sleeve);
  if (sleeve) return sleeve === media ? `${name(media)}, sleeve too` : `${name(media)}, in a ${name(sleeve)} sleeve`;
  return /generic/i.test(l.sleeve || "") ? `${name(media)}, in a generic sleeve` : name(media);
}

/** The bargain in words, for the staff card. */
function bargainText({ l, v, at, gd }) {
  const name = GRADE_NAMES[v.grade] || v.grade;
  const guide = gd?.saving >= 0.01 ? html` Discogs' price guide, from past sales, puts a ${name} copy at about ${about(gd.guide)}:
    this one's ${Math.round(gd.saving * 100)}% under. (The guide runs high, so it's for comparing bargains.)` : "";
  const when = at && Date.now() - at > dg.DAY_MS ? html` Prices checked ${ago(at)}: a hunt checks them again first.` : "";
  if (v.kind === "below") {
    return html`<b class="deal good ${v.must ? "must-tag" : ""}">${v.must ? "Must buy" : "Bargain"}</b> · a ${name} copy usually goes for
      about ${about(v.worth)} on Discogs (its price guide, from past sales). This one's ${copyWords(l)}, and ${Math.round(v.saving * 100)}% less.${when}`;
  }
  const wanted = v.must && l.want != null ? ` ${num(l.want)} people want it on Discogs and ${num(l.have || 0)} have it, so copies sell.` : "";
  const cur = l.price.currency;
  const resell = v.profit != null
    ? (v.profit >= 0.5 ? ` Sell it on Discogs for that and you'd make about ${withGBP({ value: v.profit, currency: cur })}, after ${FEES_WORDS}.`
      : ` Selling it on Discogs for that wouldn't make anything, after ${FEES_WORDS}.`)
    : v.need ? ` To make £${flipTarget()} selling it on Discogs, after ${FEES_WORDS}, the next copy would need to be ${withGBP({ value: v.need, currency: cur })} or more:
      check the copies for sale, and what it's sold for, below.` : "";
  if (v.next) {
    // A webshop copy: Discogs' cheapest is someone else's, so what the next cheapest costs is known.
    return html`<b class="deal good ${v.must ? "must-tag" : ""}">${v.must ? "Must buy" : v.flip ? `£${flipTarget()}+ flip` : "Cheaper than Discogs"}</b> · cheaper than all
      ${num(v.forSale - 1)} copies for sale on Discogs, in any condition: the cheapest there is ${price(v.next)} plus postage${v.saving >= 0.01 ? `, so this one's ${Math.round(v.saving * 100)}% less` : ""}.
      ${ungraded(l) ? "It's second hand, and the webshop doesn't list its condition: look it over, it could be worn."
        : `And it's ${l.condition.startsWith("New") ? "new" : copyWords(l)}.`}${resell}${wanted}${guide}${when}`;
  }
  return html`<b class="deal good ${v.must ? "must-tag" : ""}">${v.must ? "Must buy" : "Cheapest on Discogs"}</b> · cheaper than the other
    ${num(v.forSale - 1)} copies for sale there, in any condition, and this one's ${copyWords(l)}.${wanted}
    Discogs doesn't tell apps what the others cost.${resell}${guide}${when}`;
}

/** Most money's list: flips (the profit's known), then copies that could be (cheapest on Discogs, next price unknown). */
function moneyList(cheapest, flips, smaller, showShop, isNew) {
  const target = flipTarget();
  const maybe = cheapest.slice(flips);
  const less = smaller ? html` ${plural(smaller, "bargain")} with less profit than that: Best first lists ${smaller === 1 ? "it" : "them"}.` : "";
  return html`
    ${flips ? html`<section class="results">
      <h2>£${target}+ profit <span class="count">${flips}</span></h2>
      <p class="muted small sub">Cheaper than every copy for sale on Discogs, by enough to make £${target} selling it there, after
        ${FEES_WORDS}. Only shops' own webshops can show this: their copies aren't on Discogs, so Discogs' cheapest is someone else's.${maybe.length ? "" : less}</p>
      ${cheapest.slice(0, Math.min(flips, 100)).map((item) => bargainRow(item, showShop, isNew(item)))}
    </section>` : ""}
    ${maybe.length ? html`<section class="results">
      <h2>Could make £${target} <span class="count">${maybe.length}</span></h2>
      <p class="muted small sub">The cheapest copy on Discogs, priced at £${Math.ceil(flipFloor(target))} or more, in VG+ or better. Discogs
        doesn't tell apps what the next copy costs, so each says what it would need to be: tap one, then check the copies for sale and what
        it's sold for. Dearest first: they need the smallest jump.${less}</p>
      ${maybe.slice(0, 100).map((item) => bargainRow(item, showShop, isNew(item)))}
    </section>` : ""}`;
}

/**
 * Bargains' shop picker: a bar saying which shops the hunt covers, opening into a list of the shops
 * near you (and online shops) to tick. Showing them goes to #/bargains/<keys>; "All near you" to #/bargains/all.
 */
function shopPicker() {
  const list = pickableShops();
  if (!list.length) return "";
  const keys = new Set(scopeKeys(bz.scope));
  const near = nearShops().length;
  const now = !bz.scope ? (here ? `All ${near} near you` : `All ${near} shops`) : scopeName(bz.scope);
  const line = (s) => {
    const at = Math.max(0, ...shops.linksFor(s).map((u) => dg.savedAt(u)));
    return [
      shops.onMap(s) ? here && shops.formatDistance(shops.distanceM(here, s)) : "Online",
      at ? `stock read ${ago(at)}` : "stock not read yet",
    ].filter(Boolean).join(" · ");
  };
  const firstOnline = list.findIndex((s) => !shops.onMap(s));
  return html`<details class="shop-pick">
    <summary><span>Shops</span><b>${now}</b></summary>
    <ul>${list.map((s, i) => html`${i === firstOnline && i > 0 ? html`<li class="pick-group">Online shops</li>` : ""}<li><label>
      <input type="checkbox" name="bz-shop" value="${s.key}" aria-label="${s.name}" ${keys.has(s.key) ? html`checked` : ""}>
      <span><b>${s.name}</b><small>${line(s)}</small></span></label></li>`)}</ul>
    <div class="pick-actions">
      <button type="button" class="secondary" data-act="bz-all-shops">All near you</button>
      <button type="button" class="primary" data-act="bz-pick-shops" ${keys.size ? "" : html`disabled`}>${keys.size ? `Show ${plural(keys.size, "shop")}` : "Show shops"}</button>
    </div>
  </details>`;
}

/** Draw Bargains from what's known. The list waits while your finger is on the screen. force: redraw now. */
function drawBargains(force = false) {
  const el = $("#view-bargains");
  if (el.hidden || !$("#bz-list", el)) return;
  const h = hunt && hunt.scope === bz.scope ? hunt : null;
  const picked = bz.scope ? bz.shops : null; // the shops you picked, or null for all near you
  const { below, cheapest, checked, must, flips, smaller, genres, unknownGenre, listed } = bargainsFound();
  const genre = bargainGenre();
  const unchecked = bz.groups.length - checked;
  const money = moneySort();
  const target = flipTarget();
  const floor = Math.ceil(flipFloor(target));
  // Sorted by discount on the price guide: guides still to get (in the background).
  const guidesLeft = bargainSort() === "discount" && discountKnown(cheapest)
    ? cheapest.filter((x) => copyGrade(x.l) && !bz.guides.has(x.l.releaseId)).length : 0;
  fillGuides();
  fillGenres();
  const format = currentFormat();

  const records = genre ? `${genre} records` : "Records";
  const what = moneySort() ? `you could resell on Discogs for £${flipTarget()} or more profit`
    : "that cost well below what they go for on Discogs, for their condition";
  const names = (picked || []).slice(0, 3).map((s) => html`<b>${s.name}</b>`);
  if (picked?.length > 3) names.push(html`${plural(picked.length - 3, "more shop")}`);
  const at = names.length > 1 ? html`${names.slice(0, -1).map((n, i) => (i ? html`, ${n}` : n))} and ${names.at(-1)}` : names[0];
  render($("#bz-scope", el), picked?.length
    ? html`<p class="muted">${records} at ${at} ${what}.</p>`
    : html`<p class="muted">${records} in shops ${here ? "near you" : "you've linked"} ${what}.</p>`);

  const label = !checked ? "Hunt for bargains" : unchecked ? "Keep hunting" : "Look for new stock";
  const head = html`
    ${shopPicker()}
    ${h ? html`<button type="button" class="secondary wide" data-act="stop-hunt">Stop hunting</button>`
      : bz.shops.length ? html`<button type="button" class="primary wide" data-act="hunt">${label}</button>` : ""}
    <div class="filters">
    ${bz.shops.length ? html`<div class="sortbar">
      <label for="bz-sort" class="muted small">Sort by</label>
      <select id="bz-sort" data-bz-sort class="${bargainSort() !== "best" ? "on" : ""}">
        <option value="best" ${bargainSort() === "best" ? html`selected` : ""}>Best first</option>
        <option value="money" ${money ? html`selected` : ""}>Most money</option>
        ${cheapest.length || bargainSort() === "discount" ? html`<option value="discount" ${bargainSort() === "discount" ? html`selected` : ""}>Biggest discount</option>` : ""}
      </select>
    </div>` : ""}
    ${money && bz.shops.length ? html`<div class="sortbar">
      <label for="bz-target" class="muted small">Profit</label>
      <select id="bz-target" data-bz-target class="on">${FLIP_TARGETS.map((t) =>
        html`<option value="${t}" ${t === target ? html`selected` : ""}>£${t} or more</option>`)}</select>
    </div>` : ""}
    ${bz.present.size > 1 ? html`<div class="sortbar">
      <label for="bz-format" class="muted small">Format</label>
      <select id="bz-format" data-format class="${format !== "all" ? "on" : ""}">${formatChoices(bz.present, format).map(([k, name]) =>
        html`<option value="${k}" ${k === format ? html`selected` : ""}>${name}</option>`)}</select>
    </div>` : ""}
    ${bz.shops.length && (genres.size || genre) ? html`<div class="sortbar">
      <label for="bz-genre" class="muted small">Genre</label>
      <select id="bz-genre" data-bz-genre class="${genre ? "on" : ""}">
        <option value="" ${genre ? "" : html`selected`}>All genres</option>
        ${[...genres, ...(genre && !genres.has(genre) ? [[genre, 0]] : [])].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .map(([name, n]) => html`<option value="${name}" ${name === genre ? html`selected` : ""}>${name} (${n})</option>`)}
      </select>
    </div>` : ""}
    </div>`;
  const headSig = fmt(head);
  // Not while you're picking from one of its menus (the counts change as a hunt finds bargains).
  const picking = (!force && document.activeElement?.closest?.("#bz-head select")) || $("#bz-head .shop-pick[open]");
  if (headSig !== bz.head && !picking) $("#bz-head", el).innerHTML = bz.head = headSig;

  const found = below.length + cheapest.length;
  const failed = bz.shops.filter((s) => huntFailed.has(s.key)).map((s) => `${s.name}: ${huntFailed.get(s.key)}`);
  let status;
  let bar = null; // a hunt's progress, 0..1
  if (h) {
    const reading = h.reading ? ` · reading the stock at ${h.reading.name}, ${h.pct}%${h.nShops > 1 ? ` (shop ${h.readIdx + 1} of ${h.nShops})` : ""}`
      : h.lookup ? ` · matching second-hand records at ${h.lookup.name} to Discogs, ${num(h.lookup.done)} of ${num(h.lookup.total)}` : "";
    const until = Math.max(dg.limiter.blockedUntil, h.waiting?.until || 0);
    const secs = Math.ceil((until - Date.now()) / 1000);
    const now = h.waiting?.why === "offline" ? `No connection · trying again ${navigator.onLine ? "now" : `in ${secs} s`}`
      : secs > 1 ? `Discogs asked for a pause · carrying on in ${secs} s`
        : h.current ? `Checking “${h.current.title}”` : h.reading || h.lookup ? "Reading the stock" : "Finishing";
    const left = h.stockDone && unchecked ? ` · ${huntTime(unchecked)} to go` : "";
    const so = money ? `${plural(flips, `£${target}+ flip`)} and ${num(found - flips)} that could be, so far` : `${plural(found, "bargain")} so far${must ? ` (${num(must)} must-buy)` : ""}`;
    status = `${now}… ${so} · ${num(checked)} of ${num(bz.groups.length)} checked${left}${reading}.`
      + " It carries on while you use the rest of the app.";
    const stock = h.stockDone ? 1 : (h.readIdx + h.pct / 100) / Math.max(1, h.nShops);
    bar = Math.min(stock, checked / Math.max(1, bz.groups.length)); // done when the stock is read and every record checked
  } else if (!bz.shops.length) {
    status = bz.scope ? "The shops you picked aren't linked to Discogs any more. Pick others above." : "No shops yet. Tap one on the map, then Add to My shops.";
  } else if (!bz.pool.length) {
    status = money ? `Crate Finder reads the stock of ${bz.shops.length === 1 ? "the shop" : plural(bz.shops.length, "shop")}, then checks prices on
      Discogs, dearest first: records that could make you £${target} selling them on Discogs. That's every webshop copy, and Discogs
      shops' copies priced at £${floor} or more (cheaper ones would need the next copy to cost over three times as much).`
      : `Crate Finder reads the stock of ${bz.shops.length === 1 ? "the shop" : plural(bz.shops.length, "shop")}, then checks prices on
      Discogs: oldest listings first (their prices are the likeliest to be out of date), then the most wanted, then the cheapest.`;
  } else {
    const read = bz.shops.length - bz.missing.length;
    status = `Checked ${num(checked)} of ${num(bz.groups.length)} records ${money ? `that could make £${target}` : "worth a look"}${bz.shops.length > 1 ? ` in ${plural(read, "shop")}` : ""},
      ${money ? "dearest" : "oldest listings"} first.${unchecked ? ` The rest would take ${huntTime(unchecked)}.` : ""}`
      + (bz.missing.length && read ? ` ${plural(bz.missing.length, "shop")} not read yet.` : "");
  }
  const statusEl = $("#bz-status", el);
  render(statusEl, html`${bar != null ? html`<div class="progress"><span style="width:${Math.max(3, Math.round(bar * 100))}%"></span></div>` : ""}
    <p>${[status, ...failed].join(" ")}</p>`);

  bz.byKey = new Map([...below, ...cheapest].map((item) => [`${item.l.seller}:${item.l.id}`, item]));
  bz.playTargets = new Map([...bz.byKey].map(([k, { l }]) => [k, { title: l.title, artist: l.artist, listing: l }]));
  const showShop = bz.shops.length > 1;
  // Found during this hunt in the last couple of seconds: it glows (redraws keep it until it's done).
  const isNew = (item) => !!h && Date.now() - (bz.shown.get(`${item.l.seller}:${item.l.id}`) ?? Date.now()) < FRESH_MS;
  const otherGenres = listed - unknownGenre - found; // bargains in other genres, when one's chosen
  const list = html`
    ${genre && unknownGenre ? html`<p class="muted small"><span class="spinner"></span> Looking up the genre of ${plural(unknownGenre, "more bargain")}.</p>` : ""}
    ${below.length ? html`<section class="results">
      <h2>Well below the going rate <span class="count">${below.length}</span></h2>
      ${below.slice(0, 100).map((item) => bargainRow(item, showShop, isNew(item)))}
    </section>` : ""}
    ${money ? moneyList(cheapest, flips, smaller, showShop, isNew)
    : cheapest.length ? html`<section class="results">
      <h2>Cheapest on Discogs <span class="count">${cheapest.length}</span></h2>
      <p class="muted small sub">In VG+ condition or better, and cheaper than every other copy for sale on Discogs, worn ones too.${
        cheapest.some((x) => ungraded(x.l)) ? " Shops' own webshops don't list the condition of second-hand records: those say so." : ""}${
        bargainSort() === "discount" && dg.guidesOff() ? guideHelp
        : bargainSort() === "discount" && discountKnown(cheapest) ? html` Biggest discount on Discogs' price guide for the copy's condition first
          (from past sales: it runs high, so the discounts look big). Ones without a guide price come after.${
          guidesLeft ? html` <span class="spinner"></span> Getting the price guide for ${plural(guidesLeft, "more bargain")}.` : ""}` : ""}</p>
      ${cheapest.slice(0, 100).map((item) => bargainRow(item, showShop, isNew(item)))}
    </section>` : ""}
    ${found || (genre && unknownGenre) ? "" : genre && otherGenres > 0 ? html`<p class="empty">No ${genre} bargains ${h ? "yet" : "among the records checked so far"}: ${plural(otherGenres, "bargain")} in other genres.<br>
        <button type="button" class="link" data-act="all-genres">Show all genres</button></p>`
      : h ? html`<p class="empty"><span class="spinner"></span> Hunting. Bargains show up here as they're found.</p>`
      : checked ? html`<p class="empty">${money ? `Nothing that could make £${target} among the records checked so far.${smaller ? ` ${plural(smaller, "bargain")} with less profit: Best first lists ${smaller === 1 ? "it" : "them"}.` : ""}`
        : "No bargains among the records checked so far."}</p>` : ""}`;
  const listSig = fmt(list);
  if (listSig !== bz.list) {
    if (!force && busy()) {
      bzRetry ||= setTimeout(() => { bzRetry = 0; drawBargains(); }, 750);
      return;
    }
    $("#bz-list", el).innerHTML = bz.list = listSig;
    const now = Date.now();
    for (const k of bz.byKey.keys()) if (!bz.shown.has(k)) bz.shown.set(k, h ? now : 0);
    if (h) setTimeout(() => drawBargains(), FRESH_MS + 50); // and stops glowing
  }
}

/**
 * Hunt: read the stock of every shop in scope, nearest first (saved stock is reused), and at the
 * same time check the prices of the most promising records read so far, so bargains show up as
 * they're found. Price checks go ahead of stock pages in Discogs' queue, so both move along.
 * The hunt goes on until every record worth a look has been checked, or you stop it.
 */
async function startHunt() {
  if (hunt) return;
  await bz.ready;
  if (hunt) return;
  const h = {
    ctrl: new AbortController(), scope: bz.scope, reading: null, readIdx: 0, nShops: 0, pct: 0,
    stockDone: false, checked: 0, current: null, wake: null, waiting: null, fails: 0,
  };
  hunt = h;
  h.ctrl.signal.addEventListener("abort", () => huntNudge(h));
  // While it waits for Discogs or a connection, count down on screen.
  const tick = setInterval(() => { if (h.waiting || dg.limiter.blockedUntil > Date.now()) drawBargains(); }, 1000);
  drawBargains(true);
  try {
    await Promise.all([readStock(h), huntPrices(h)]);
  } finally {
    clearInterval(tick);
    if (hunt === h) hunt = null;
    if (!h.ctrl.signal.aborted) {
      bz.ready = loadPool().then(refreshBargains); // drop records sold since, and sort again
      await bz.ready;
      if (huntAway()) {
        const { below, cheapest } = bargainsFound();
        toast(`Bargain hunt done: ${plural(below.length + cheapest.length, "bargain")}. They're on the Bargains tab.`, 5000);
      }
    } else drawBargains(true);
    huntBadge();
  }
}

/** Wake the price checker: there's new stock to look at (or the hunt is over). */
function huntNudge(h) {
  const wake = h.wake;
  h.wake = null;
  wake?.();
}

/**
 * Discogs asking for a pause (or busy), or no connection: the hunt waits and carries on with the
 * same record or shop. Only your Stop button, or Discogs turning down your token, ends a hunt.
 */
const passing = (err) => err.status === 0 || err.status === 429 || err.status >= 500;

/** Wait a while longer each time in a row (20 s, 40 s, 80 s, then 2 minutes), sooner if the connection comes back. False if the hunt was stopped meanwhile. */
async function huntWait(h) {
  h.fails += 1;
  const why = navigator.onLine ? "pause" : "offline";
  h.waiting = { why, until: Date.now() + Math.min(120e3, 20e3 * 2 ** (h.fails - 1)) };
  drawBargains();
  try {
    while (hunt === h && !h.ctrl.signal.aborted && Date.now() < h.waiting.until) {
      if (why === "offline" && navigator.onLine) break;
      await new Promise((r) => setTimeout(r, 500));
    }
  } finally {
    h.waiting = null;
  }
  return hunt === h && !h.ctrl.signal.aborted;
}

async function readStock(h) {
  const list = bargainShops(h.scope);
  h.nShops = list.length;
  try {
    for (h.readIdx = 0; h.readIdx < list.length && hunt === h; h.readIdx += 1) {
      const shop = (h.reading = list[h.readIdx]);
      h.pct = 0;
      drawBargains();
      const progress = new Map();
      for (;;) try {
        await Promise.all(shops.linksFor(shop).map((u) => dg.loadInventory(u, {
          signal: h.ctrl.signal,
          needWants: true,
          background: huntAway,
          onBatch: (batch) => {
            if (hunt === h && poolAdd(batch.map((l) => ({ l, shop })))) huntNudge(h);
          },
          onProgress: (p) => {
            progress.set(u, p);
            let loaded = 0, total = 0;
            for (const [s, q] of progress) {
              loaded += q.loaded;
              total += dg.visibleTotal(s, q.total);
            }
            h.pct = total ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
            drawBargains();
          },
        })));
        huntFailed.delete(shop.key);
        bz.missing = bz.missing.filter((s) => s.key !== shop.key);
        h.fails = 0;
        break;
      } catch (err) {
        if (err.name === "AbortError") return;
        if (err.status === 401) {
          toast(err.message);
          h.ctrl.abort();
          return;
        }
        if (passing(err)) {
          if (await huntWait(h)) continue; // and read this shop again
          return;
        }
        huntFailed.set(shop.key, err.status === 403 ? "Discogs won't show its stock." : "couldn't read its stock.");
        break;
      }
    }
    h.reading = null;
    // Webshops' second-hand records: each one's Discogs release is on its own page (hundreds of pages
    // for a big shop), so they're looked up last, once every shop's stock is in. Once per record.
    for (const shop of list) {
      for (const u of shops.linksFor(shop).filter(dg.isWebshop)) {
        if (hunt !== h) return;
        try {
          await dg.lookUpSecondHand(u, {
            signal: h.ctrl.signal,
            low: huntAway,
            onBatch: (batch) => {
              if (hunt === h && poolAdd(batch.map((l) => ({ l, shop })))) huntNudge(h);
            },
            onProgress: (done, total) => {
              h.lookup = total && done < total ? { name: shop.name, done, total } : null;
              drawBargains();
            },
          });
        } catch (err) {
          if (err.name === "AbortError") return; // otherwise the next hunt tries again
        } finally {
          h.lookup = null;
        }
      }
    }
  } finally {
    h.reading = null;
    h.lookup = null;
    h.stockDone = true;
    huntNudge(h);
    drawBargains();
  }
}

/**
 * Webshop records don't come with Discogs' wantlist counts, and a bargain needs them to be a
 * must-buy: ask Discogs for them (only for bargains, so it's a few). Saved for a week.
 */
async function addCounts(g, opts) {
  const m = bz.market.get(g.k);
  const need = g.items.filter((item) => item.l.want == null && item.l.offDiscogs && !ungraded(item.l) && bargainVerdict(item.l, m, flipTarget()));
  if (!need.length) return;
  const c = await dg.releaseCounts(g.id, opts);
  for (const item of need) item.l = { ...item.l, want: c.want, have: c.have };
}

/**
 * A bargain's genres, for the Genre menu, as soon as it's found (so a must-buy outside the genre
 * you've chosen doesn't pop up). One request, saved for months; webshop bargains got them with their
 * counts. If it fails, fillGenres() tries again later: the price check stands.
 */
async function addGenres(g, opts) {
  if (bz.genres.has(g.id)) return;
  const m = bz.market.get(g.k);
  if (!g.items.some((item) => listedBargain(bargainVerdict(item.l, m, flipTarget())))) return;
  try {
    bz.genres.set(g.id, await dg.releaseGenres(g.id, opts));
  } catch (err) {
    if (err.name === "AbortError") throw err;
  }
}

/** The wantlist counts already saved for webshop records (no requests). */
async function savedCounts() {
  const groups = bz.groups.filter((g) => g.items.some((item) => item.l.want == null && item.l.offDiscogs));
  const counts = await dg.cachedCounts(groups.map((g) => g.id));
  groups.forEach((g, i) => {
    const c = counts[i];
    if (c) for (const item of g.items) if (item.l.want == null) item.l = { ...item.l, want: c.want, have: c.have };
  });
}

async function huntPrices(h) {
  try {
    while (hunt === h && !h.ctrl.signal.aborted) {
      const stale = staleBargain(); // a bargain on an old price: make sure it still is one
      const g = stale || bestUnchecked();
      if (!g) {
        if (h.stockDone) break;
        h.current = null; // nothing being checked: the status says what's being read
        drawBargains();
        await new Promise((resolve) => { h.wake = resolve; }); // until more stock comes in
        continue;
      }
      h.current = g.items[0].l;
      drawBargains();
      try {
        const maxAge = stale ? dg.DAY_MS : KEEP_MS;
        bz.market.set(g.k, await dg.market(g.id, g.cur, { signal: h.ctrl.signal, priority: huntPriority, maxAge }));
        await addCounts(g, { signal: h.ctrl.signal, priority: huntPriority });
        await addGenres(g, { signal: h.ctrl.signal, priority: huntPriority });
      } catch (err) {
        if (err.name === "AbortError") return;
        if (err.status === 401) {
          toast(err.message);
          h.ctrl.abort();
          return;
        }
        if (passing(err)) {
          if (await huntWait(h)) continue; // and check this record again
          return;
        }
        bz.market.set(g.k, {}); // e.g. a release Discogs removed: nothing to compare
      }
      h.fails = 0;
      h.checked += 1;
      drawBargains();
      huntBadge(true);
    }
  } finally {
    h.current = null;
  }
}

function stopHunt() {
  hunt?.ctrl.abort();
  hunt = null;
  huntBadge();
}

/** You're not looking at the hunt (it carries on while you use the rest of the app). */
const huntAway = () => route.name !== "bargains";
/** Price checks go ahead of the hunt's own stock reading; elsewhere, after anything you're doing. */
const huntPriority = () => (huntAway() ? "low" : true);

const toldMustBuys = new Set();

/**
 * The Bargains tab, while you're elsewhere: a pulsing dot while a hunt runs, and how many bargains it
 * found that you haven't seen. tell: also say when a must-buy turns up (one at a time).
 */
function huntBadge(tell = false) {
  const tab = $('#tabs a[data-tab="bargains"]');
  if (!tab) return;
  const away = huntAway();
  let unseen = 0;
  if (away) {
    const { below, cheapest } = bargainsFound();
    for (const item of [...below, ...cheapest]) {
      const k = `${item.l.seller}:${item.l.id}`;
      if (bz.shown.has(k)) continue;
      unseen += 1;
      if (tell && item.v.must && !toldMustBuys.has(k)) {
        toldMustBuys.add(k);
        tell = false;
        const made = item.v.flip ? `, about ${withGBP({ value: item.v.profit, currency: item.l.price.currency })} profit` : "";
        toast(`Must buy: “${item.l.title}” at ${item.shop.name}${made}. It's on the Bargains tab.`, 6000);
      }
    }
  }
  tab.classList.toggle("hunting", !!hunt && away);
  let badge = $(".badge", tab);
  if (!unseen) {
    badge?.remove();
    return;
  }
  if (!badge) {
    badge = document.createElement("b");
    badge.className = "badge";
    tab.append(badge);
  }
  badge.textContent = unseen > 99 ? "99+" : String(unseen);
  badge.setAttribute("aria-label", `${unseen} new`);
}

$("#view-bargains").addEventListener("click", (e) => {
  if (e.target.closest("[data-act=bz-all-shops]")) {
    go("#/bargains/all");
    return;
  }
  if (e.target.closest("[data-act=bz-pick-shops]")) {
    const keys = [...document.querySelectorAll("#bz-head [name=bz-shop]:checked")].map((c) => c.value);
    const picker = e.target.closest(".shop-pick");
    if (picker) picker.open = false;
    go(keys.length ? `#/bargains/${keys.map(encodeURIComponent).join(",")}` : "#/bargains/all");
    return;
  }
  if (e.target.closest("[data-act=hunt]")) {
    startHunt();
    return;
  }
  if (e.target.closest("[data-act=stop-hunt]")) {
    stopHunt();
    drawBargains(true);
    return;
  }
  const cover = e.target.closest("[data-play]");
  if (cover) {
    tapCover(cover.dataset.play, bz.playTargets?.get(cover.dataset.play));
    return;
  }
  if (e.target.closest("[data-act=all-genres]")) {
    prefs.del("bargainGenre");
    drawBargains(true);
    huntBadge();
    return;
  }
  const row = e.target.closest("[data-listing]");
  const item = row && bz.byKey.get(row.dataset.listing);
  if (item) {
    showListing(item.l, { users: [], shopName: item.shop.name, target: bz.playTargets.get(row.dataset.listing), genre: genreText(item.l) },
      [], bargainText(item));
  }
});

$("#view-bargains").addEventListener("change", (e) => {
  if (e.target.matches("[name=bz-shop]")) { // ticking shops: say how many will show
    const n = document.querySelectorAll("#bz-head [name=bz-shop]:checked").length;
    const show = $("#bz-head [data-act=bz-pick-shops]");
    show.disabled = !n;
    show.textContent = n ? `Show ${plural(n, "shop")}` : "Show shops";
    return;
  }
  if (e.target.matches("[data-bz-sort]")) {
    const was = moneySort();
    prefs.set("bargainSort", e.target.value);
    if (e.target.value === "discount") dg.retryGuides(); // maybe you've filled in your seller settings since
    // Most money checks other records, in another order.
    if (moneySort() !== was) refreshBargains();
    else drawBargains(true);
    return;
  }
  if (e.target.matches("[data-bz-genre]")) {
    if (e.target.value) prefs.set("bargainGenre", e.target.value);
    else prefs.del("bargainGenre");
    drawBargains(true); // genres only choose what's shown: the hunt checks every record
    huntBadge();
    return;
  }
  if (e.target.matches("[data-bz-target]")) {
    prefs.set("flipTarget", Number(e.target.value));
    refreshBargains(); // a lower target makes cheaper records worth a look
    return;
  }
  if (!e.target.matches("[data-format]")) return;
  prefs.set("format", e.target.value);
  refreshBargains();
});

// ---------------------------------------------------------------------------
// The DJs tab (djview.js): what your DJs played, show by show

let djFindsCache = { sig: "", finds: new Map() };

/**
 * The records your DJs played that your shops have, in the format you've chosen, from the shops' saved
 * stock: record key (see recordKey in match.js) -> [{shop, listing}]. Only sure matches.
 */
async function djFinds() {
  await shops.load();
  const idx = await getDjIndex();
  if (!idx) return djFindsCache.finds;
  const format = currentFormat();
  const list = linkedShops();
  const sig = [idx.key, format, ...list.flatMap((s) => shops.linksFor(s).map((u) => `${u}@${dg.savedAt(u.toLowerCase())}`))].join("|");
  if (djFindsCache.sig === sig) return djFindsCache.finds;
  const finds = new Map();
  for (const shop of list) {
    const invs = await Promise.all(shops.linksFor(shop).map((u) => idb.get(`inv:${u.toLowerCase()}`).catch(() => null)));
    for (const m of matchInventory(invs.flatMap((inv) => inv?.listings || []), idx.index).records) {
      if (!m.sure || !inFormat(m.listing.format, format)) continue;
      if (!finds.has(m.record.key)) finds.set(m.record.key, []);
      finds.get(m.record.key).push({ shop, listing: m.listing });
    }
    await new Promise((ok) => setTimeout(ok)); // keep the screen responsive
  }
  djFindsCache = { sig, finds };
  return finds;
}

/** A track's record in your shops: its card, or My shops' search when more than one shop has it. */
function showStock(song, found, target) {
  if (new Set(found.map((x) => x.shop.key)).size > 1) {
    search.q = stockQuery(song, found.map((x) => x.listing)); // in the shops' spelling, which can differ from the DJ's
    go("#/shops");
    return;
  }
  const { shop, listing } = found[0];
  showListing(listing, { users: [], shopName: shop.name, target }, found.map((x) => x.listing));
}

/** "+" on a song: into one of your Spotify playlists (playlists.js). */
const adder = createAdder({ html, render, raw: (s) => new Html(s), safeUrl, plural, toast, modal: $("#modal"), refresh: () => getIndex(), hush: () => { $("#toast").hidden = true; } });

/** Your Discogs name, asked of Discogs the first time. */
async function myDiscogs() {
  if (!discogsUser) {
    discogsUser = (await dg.identity()).username;
    prefs.set("discogsUser", discogsUser);
  }
  return discogsUser;
}

/** The heart on a DJ's track: its record onto your Discogs wantlist (wantlist.js). */
const wanter = createWanter({ html, render, raw: (s) => new Html(s), safeUrl, toast, modal: $("#modal"), discogsUser: myDiscogs, hush: () => { $("#toast").hidden = true; } });

const djsSaved = () => {
  if (route.name === "djs") djView.open(route.arg);
  if (route.name === "settings") drawDjs($("#view-settings"));
};
skimmer.init({ toast, setPlaying, stopOthers: stopPlaying, saved: djsSaved });
ryserWatch.init({ toast, saved: djsSaved });

const djView = createDjView({
  adder, wanter,
  el: $("#view-djs"), html, render, raw: (s) => new Html(s), safeUrl, plural, price, toast, busy, setPlaying, stopPlaying, tapCover, tapVideo,
  playOnSpotify, spotifyLink, spotifyTrouble, videoFor, moreVideos, pocketTip, showStock, finds: djFinds, nowPlaying: () => nowPlaying,
});

/** A record in your hand: the camera, and what to do about it (scanview.js). */
const scanView = createScanView({
  el: $("#view-scan"), html, render, raw: (s) => new Html(s), safeUrl, price, plural, toast, tapCover, stopPlaying, dealText, marketLinks,
  nowPlaying: () => nowPlaying, getIndex: () => getIndex(), getDjIndex, followsDjs: () => djs.list().length > 0, flipTarget: () => flipTarget(),
  discogsUser: myDiscogs,
});
for (const a of document.querySelectorAll(".scan-go")) a.insertAdjacentHTML("afterbegin", SCAN_ICON);

// ---------------------------------------------------------------------------
// Updates. An app opened from the Home Screen keeps running the version it started with (iPhones
// rarely close it), so when it comes back to the front, ask the server whether any of its files
// have changed, and offer to load the new version. Also as soon as it opens: phones may reuse files
// they downloaded up to 10 minutes ago (GitHub Pages says so), so it can open on the old version.

const appBase = new URL(".", location.href).href;
let runningVersion = null; // file -> its ETag (or date) in the version this page is running
let runningDate = null; // when the version this page is running was published
let lastUpdateCheck = 0;

function appFiles() {
  const files = new Set([appBase]);
  for (const e of performance.getEntriesByType("resource")) {
    const u = e.name.split(/[?#]/)[0];
    if (u.startsWith(appBase) && /\.(js|css|json)$/.test(u) && !/\/vendor\/|dev-config/.test(u)) files.add(u);
  }
  return [...files];
}

async function fileVersions(cache) {
  const out = new Map();
  await Promise.all(appFiles().map(async (u) => {
    try {
      const res = await fetch(u, { cache, method: cache === "no-store" ? "HEAD" : "GET" });
      const v = res.ok && (res.headers.get("etag") || res.headers.get("last-modified"));
      if (v) out.set(u, v);
    } catch {
      /* offline */
    }
  }));
  return out;
}

async function checkForUpdate() {
  if (!runningVersion || !navigator.onLine || Date.now() - lastUpdateCheck < 5 * 60e3) return;
  lastUpdateCheck = Date.now();
  const now = await fileVersions("no-store");
  const bar = $("#update"); // missing for a moment after an update, if the page is older than this file
  if (bar && [...now].some(([u, v]) => runningVersion.has(u) && runningVersion.get(u) !== v)) bar.hidden = false;
}

async function startUpdateChecks() {
  runningVersion = await fileVersions("force-cache"); // the copies this page was loaded from
  try {
    const res = await fetch(new URL("js/app.js", appBase), { cache: "force-cache" });
    const at = Date.parse(res.headers.get("last-modified") || "");
    if (at) runningDate = at;
  } catch {
    /* offline */
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkForUpdate();
  });
  setInterval(checkForUpdate, 30 * 60e3);
  checkForUpdate();
}

$("#update")?.addEventListener("click", async (e) => {
  if (!e.target.closest("[data-act=update]")) return;
  e.target.disabled = true;
  // Fetch every file fresh first, so the reload can't pick up old copies from the browser's cache.
  await Promise.all(appFiles().map((u) => fetch(u, { cache: "reload" }).catch(() => {})));
  location.reload();
});

// ---------------------------------------------------------------------------
// Start

function handleError(err) {
  console.error(err);
  if (err?.needsLogin) {
    toast(err.message);
    if (route.name !== "setup") go("#/settings");
  } else toast(err?.message || "Something went wrong.");
}

async function devConfig() {
  // Local testing only: tokens from a git-ignored file next to the app.
  if (!["127.0.0.1", "localhost"].includes(location.hostname)) return;
  try {
    const res = await fetch("dev-config.json", { cache: "no-store" });
    if (!res.ok) return;
    const c = await res.json();
    if (c.discogsToken && !dg.getToken()) dg.setToken(c.discogsToken);
    if (c.spotifyAccessToken && !sp.isSignedIn()) sp.useDevToken(c.spotifyAccessToken, c.spotifyExpiresAt);
  } catch {
    /* no dev config */
  }
}

async function start() {
  shops.settleMine();
  try {
    if (await sp.handleRedirect()) {
      prefs.del("spotifyNoPremium");
      const on = await welcome.checkListed();
      if (!on) go(`#/setup/${encodeURIComponent(location.hash)}`);
      else if (!adder.resume() && dg.getToken()) toast("Spotify connected.");
    }
  } catch (err) {
    handleError(err);
  }
  await devConfig();
  if (dg.getToken() && !discogsUser) {
    dg.identity().then((me) => { discogsUser = me.username; prefs.set("discogsUser", discogsUser); }).catch(() => {});
  }
  window.addEventListener("hashchange", onRoute);
  onRoute();
  startUpdateChecks();
}

start();
