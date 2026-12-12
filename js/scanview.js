// The Scan screen: point the camera at a record's barcode (or type its catalogue number, or photograph its
// label) and get one answer: buy it, leave it, or you've already got it. scan.js decides, barcode.js reads
// the bars. Pictures from the camera never leave the phone; only the number read from them goes to Discogs.

import * as dg from "./discogs.js";
import * as sp from "./spotify.js";
import { prefs } from "./store.js";
import { buildWantIndex, matchListing, matchWant } from "./match.js";
import { flipOf, PER_GBP, priceVerdict } from "./price.js";
import { grayOf, readBarcode } from "./barcode.js";
import { askFor, catnosIn, priceOf, records, seenOn, songsOn, verdictOf, wordsIn } from "./scan.js";

const LOOK_MS = 90; // between looks at the camera's picture
const LOOK_WIDE = 1400; // how many pixels of it, at most
const TILTS = [[20, -20], [45, -45], [70, -70]]; // besides straight across and up, a pair each look
const HINT_MS = 7000; // nothing read for this long: say what helps
const AGAIN_MS = 1600; // the record just scanned is read again once it's been out of sight this long
const PILE = 40; // scanned records it remembers
const PATIENCE = 8000; // how long to wait for your lists before giving a verdict without them
const GRADES = [["", "Condition?"], ["Mint (M)", "New"], ["Near Mint (NM or M-)", "Near Mint"], ["Very Good Plus (VG+)", "VG+"], ["Very Good (VG)", "VG"], ["Good (G)", "Worse"]];
const MONEY = { GB: "GBP", US: "USD", CA: "CAD", AU: "AUD", NZ: "NZD", JP: "JPY", CH: "CHF", MX: "MXN", BR: "BRL", SE: "SEK", ZA: "ZAR",
  ...Object.fromEntries("IE FR DE ES IT NL BE AT PT FI GR LU EE LV LT SI SK HR MT CY".split(" ").map((c) => [c, "EUR"])) };

const BARS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4"/><path d="M7.5 8v8M10.5 8v8M13 8v8M16.5 8v8"/></svg>';
export const SCAN_ICON = BARS;

function homeMoney() {
  const region = /-([A-Z]{2})\b/.exec(navigator.language || "")?.[1];
  return MONEY[region] || "GBP";
}

/** app: what app.js shares (its templates, player, playlists), as for the DJs tab. */
export function createScanView(app) {
  const { el, html, render, raw, safeUrl, price, plural, toast } = app;
  const $ = (sel) => el.querySelector(sel);

  let stream = null;
  let starting = false;
  let looking = 0; // the timer between looks
  let turn = 0;
  let hintAt = 0;
  let last = { code: "", seen: 0 };
  let job = null; // {ctrl}: what's being looked up
  let shown = null; // the record on screen: {r: search result, others, card, error, typed, grade}
  let choice = null; // records to choose between
  let mine = null; // your lists, being read: {playlists, djs, owned, wants} as promises, and .got as they come in
  let here = false; // the Scan screen is open
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  // The currency you chose here last, else your Discogs account's, else your phone's region's.
  const money = () => [prefs.get("scanMoney", ""), prefs.get("discogsMoney", "")].find((c) => PER_GBP[c]) || homeMoney();
  const pile = () => prefs.get("scans", []) || [];

  // ------------------------------------------------------------------ opening and leaving

  function open() {
    here = true;
    if (!$(".finder")) draw();
    if (!dg.getToken()) return;
    readLists();
    if (!shown && !choice) startCamera();
  }

  function leave() {
    here = false;
    stopCamera();
  }

  document.addEventListener("visibilitychange", () => {
    if (!here) return;
    if (document.hidden) stopCamera();
    else if (!shown && !choice && dg.getToken()) startCamera();
  });

  /** Read what's yours, ready for the first record. Each is kept on the phone, so it's mostly instant. */
  function readLists() {
    if (mine && Date.now() - mine.at < 10 * 60e3 && !mine.failed) return;
    const me = { at: Date.now(), got: {}, failed: false };
    mine = me;
    const user = app.discogsUser();
    if (prefs.get("discogsMoney") == null) user.then((u) => dg.homeCurrency(u)).then((c) => prefs.set("discogsMoney", c)).catch(() => {});
    const read = (name, p) => p.then((v) => { me.got[name] = v; if (name === "djs" && !v && app.followsDjs()) me.failed = true; }, () => { me.got[name] = null; me.failed = true; }).then(() => { if (mine === me) drawVerdict(); });
    me.done = Promise.all([
      sp.isSignedIn() ? read("playlists", app.getIndex()) : read("playlists", Promise.resolve(null)),
      read("djs", app.getDjIndex()),
      read("owned", user.then((u) => dg.collection(u)).then((x) => buildWantIndex(x.wants))),
      read("wants", user.then((u) => dg.wantlist(u)).then((x) => buildWantIndex(x.wants))),
    ]);
  }

  function draw() {
    if (!dg.getToken()) {
      render(el, html`<header class="page-head"><h1>Scan a record</h1></header>
        <p>Point your phone at a record in a shop and find out if it's on your playlists, if your DJs have played it, if you own it already, and if the price is fair.</p>
        <p>It looks records up on Discogs, so it needs your free Discogs key first.</p>
        <div><a class="primary wide" href="#/settings">Add your Discogs key</a></div>`);
      return;
    }
    render(el, html`
      <header class="page-head scan-head"><h1>Scan a record</h1></header>
      <section class="scan-in">
        <div class="finder" data-state="off">
          <video playsinline muted aria-label="Camera"></video>
          <div class="aim" aria-hidden="true"><i></i><i></i><i></i><i></i><b></b></div>
          <button class="torch" type="button" data-act="torch" aria-pressed="false" aria-label="Light" hidden>${raw('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3L6 13.5h5L10 21l8-11h-5.5z"/></svg>')}</button>
          <p class="finder-note" role="status"></p>
        </div>
        <form class="by-hand">
          <input name="q" type="search" placeholder="Cat. no. or name" aria-label="Catalogue number, barcode, or artist and title" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false">
          <button class="secondary">Find</button>
        </form>
        <label class="by-photo">No barcode? <u>Photograph the label</u><input type="file" accept="image/*" capture="environment"></label>
      </section>
      <section class="scan-out" hidden aria-live="polite"></section>
      <section class="pile"></section>`);
    $("video").addEventListener("click", () => { if (!stream) startCamera(); });
    drawPile();
  }

  const say = (text, state) => {
    if ($(".finder-note")) render($(".finder-note"), text);
    if (state && $(".finder")) $(".finder").dataset.state = state;
  };

  // ------------------------------------------------------------------ the camera

  async function startCamera() {
    if (stream || starting || !$(".finder")) return;
    if (!navigator.mediaDevices?.getUserMedia) return void say("This browser can't use the camera here. Type the catalogue number instead.", "off");
    starting = true;
    say("Starting the camera…", "off");
    try {
      const got = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1440 } } });
      if (!here || document.hidden) return void got.getTracks().forEach((t) => t.stop());
      stream = got;
      const track = got.getVideoTracks()[0];
      track.addEventListener("ended", () => { if (stream === got) { stopCamera(); say("The camera stopped. Tap here to start it again.", "off"); } });
      const can = track.getCapabilities?.() || {};
      // Phones can't focus close up, so look closer instead: hold it back a bit and the bars still fill the frame.
      if (can.zoom?.max >= 2) track.applyConstraints({ advanced: [{ zoom: Math.max(2, can.zoom.min) }] }).catch(() => {});
      $(".torch").hidden = !can.torch;
      const video = $("video");
      video.srcObject = got;
      await video.play().catch(() => {});
      look();
    } catch (err) {
      say(err.name === "NotAllowedError" ? "The camera's blocked for Crate Finder. Allow it in your phone's settings, or type the catalogue number."
        : err.name === "NotFoundError" ? "No camera found. Type the catalogue number instead." : "Couldn't start the camera. Tap here to try again.", "off");
    } finally {
      starting = false;
    }
  }

  function stopCamera() {
    clearTimeout(looking);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    const video = $("video");
    if (video) video.srcObject = null;
    if ($(".finder")) $(".finder").dataset.state = "off";
  }

  /** Start looking for a barcode, or carry on. */
  function look() {
    clearTimeout(looking);
    if (!stream || shown || choice || job) return;
    $("video").play().catch(() => {});
    hintAt = Date.now() + HINT_MS;
    say("Hold the barcode in the frame", "on");
    const tick = () => {
      if (!stream || shown || choice || job) return;
      const code = glance();
      if (code && (code !== last.code || Date.now() - last.seen > AGAIN_MS)) {
        last = { code, seen: Date.now() };
        find({ barcode: code.replace(/^0/, "") });
        return;
      }
      if (code) last.seen = Date.now();
      if (Date.now() > hintAt) {
        say(html`Too close and it can't focus: move back a little.<br>No barcode? Type the number on the label.`);
        hintAt = Infinity;
      }
      looking = setTimeout(tick, LOOK_MS);
    };
    tick();
  }

  /** The barcode in the part of the camera's picture you can see, or "". */
  function glance() {
    const video = $("video");
    const [vw, vh] = [video.videoWidth, video.videoHeight];
    const box = $(".finder").getBoundingClientRect();
    if (!vw || !box.width) return "";
    const fill = Math.max(box.width / vw, box.height / vh);
    const [sw, sh] = [Math.min(vw, box.width / fill), Math.min(vh, box.height / fill)];
    const k = Math.min(1, LOOK_WIDE / Math.max(sw, sh));
    const [w, h] = [Math.round(sw * k), Math.round(sh * k)];
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, w, h);
    turn += 1;
    return readBarcode(grayOf(ctx.getImageData(0, 0, w, h).data, w, h), w, h, { angles: [0, 90, ...TILTS[turn % TILTS.length]] });
  }

  // ------------------------------------------------------------------ finding the record

  function begin(text) {
    job?.ctrl.abort();
    const me = { ctrl: new AbortController() };
    job = me;
    clearTimeout(looking);
    $("video")?.pause(); // hold the picture it was read from
    say(text, "busy");
    return me;
  }

  /** Back to looking, with a word on why. */
  function miss(me, text) {
    if (job !== me) return;
    job = null;
    if (stream) look();
    say(text, stream ? "on" : "off");
    hintAt = Date.now() + 2 * HINT_MS;
  }

  const trouble = (err) => (err.status === 401 ? "Discogs didn't accept your key. Check it in Settings." : err.status ? "Discogs couldn't look that up just now. Try again."
    : err.message || "Something went wrong. Try again.");

  /** Look a record up on Discogs. by: {barcode}, {catno} or {q}. */
  async function find(by) {
    const me = begin("Got it. Looking it up…");
    try {
      let found = records(await dg.findReleases(by, { signal: me.ctrl.signal }), by.catno);
      if (!found.length && by.catno) found = records(await dg.findReleases({ q: by.catno }, { signal: me.ctrl.signal }));
      if (job !== me) return;
      if (!found.length) {
        miss(me, by.barcode ? "Discogs doesn't know that barcode. Try the number on the spine or label." : `Nothing on Discogs for “${by.catno || by.q}”.`);
        return;
      }
      job = null;
      if (by.barcode || found.length === 1) show(found[0].best, [...found[0].others, ...found.slice(1).map((g) => g.best)]);
      else choose(found.slice(0, 12));
    } catch (err) {
      if (err.name !== "AbortError") miss(me, trouble(err));
    }
  }

  /** A photo of the label, spine or sleeve: its barcode if there's one in it, else what's written on it. */
  async function readPhoto(file) {
    const me = begin("Looking at the photo…");
    try {
      const img = await createImageBitmap(file);
      const k = Math.min(1, 2200 / Math.max(img.width, img.height));
      const photo = document.createElement("canvas");
      Object.assign(photo, { width: Math.round(img.width * k), height: Math.round(img.height * k) });
      const g = photo.getContext("2d", { willReadFrequently: true });
      g.drawImage(img, 0, 0, photo.width, photo.height);
      img.close?.();
      const code = readBarcode(grayOf(g.getImageData(0, 0, photo.width, photo.height).data, photo.width, photo.height), photo.width, photo.height, { lines: 60 });
      if (job !== me) return;
      if (code) return void find({ barcode: code.replace(/^0/, "") });
      const { readLabel } = await import("./ocr.js");
      const lines = await readLabel(photo, { onLoad: (f) => { if (job === me) say(`Getting the text reader ready… ${Math.round(f * 100)}%`); }, onRead: () => { if (job === me) say("Reading what's on it…"); } });
      if (job !== me) return;
      const numbers = catnosIn(lines);
      const words = wordsIn(lines);
      const maybe = [];
      for (const by of [...numbers.slice(0, 3).map((catno) => ({ catno })), ...(words ? [{ q: words }] : [])]) {
        say(`Trying ${by.catno || "the words on it"}…`);
        const found = records(await dg.findReleases(by, { signal: me.ctrl.signal }), by.catno).map((x) => ({ ...x, like: seenOn(x.best, lines) })).sort((a, b) => b.like - a.like);
        if (job !== me) return;
        if (found[0]?.like >= 0.6) {
          job = null;
          return void show(found[0].best, found[0].others);
        }
        maybe.push(...found.slice(0, 5));
      }
      if (!maybe.length) return void miss(me, numbers[0] ? `Read “${numbers[0]}”, but Discogs has nothing for it. Type it if that's not right.` : "Couldn't make out the label. Try closer and straighter, or type the number.");
      job = null;
      choose(maybe.sort((a, b) => b.like - a.like).slice(0, 12));
    } catch (err) {
      if (err.name !== "AbortError") miss(me, err.status != null ? trouble(err) : "Couldn't read that photo. Type the number instead.");
    }
  }

  // ------------------------------------------------------------------ the answer

  const about = (r) => [r.label && `${r.label}${r.catno && r.catno !== "none" ? ` ${r.catno}` : ""}`, r.country, r.year].filter(Boolean).join(" · ");

  function swap() {
    const out = !!(shown || choice);
    $(".scan-head").hidden = !!shown;
    $(".scan-in").hidden = out;
    $(".scan-out").hidden = !out;
    $(".pile").hidden = out;
    el.scrollTo({ top: 0 });
    if (out) clearTimeout(looking);
    else if (stream) look();
    else startCamera();
  }

  function choose(found) {
    choice = found;
    shown = null;
    render($(".scan-out"), html`<h2>Is it one of these?</h2>
      <ul class="pl-list which">${found.map((x, i) => html`<li><button type="button" data-which="${i}">
        ${safeUrl(x.best.thumb) ? html`<img src="${safeUrl(x.best.thumb)}" alt="" loading="lazy">` : html`<span class="ph"></span>`}
        <span class="info"><b>${x.best.title}</b><span>${x.best.artist}</span><small>${about(x.best)}</small></span><span class="mark">›</span></button></li>`)}</ul>
      <button type="button" class="secondary wide" data-act="next">None of these</button>`);
    swap();
  }

  async function show(r, others = []) {
    const me = { r, others, card: null, error: "", typed: "", grade: "" };
    shown = me;
    choice = null;
    drawCard();
    swap();
    readLists();
    setTimeout(() => { me.late = true; if (shown === me) drawVerdict(); }, PATIENCE);
    try {
      me.card = await dg.releaseCard(r.id, money());
    } catch (err) {
      me.error = trouble(err);
    }
    if (shown === me) drawVerdict();
  }

  /** What's yours about the record on screen, as far as it's known. null until its page on Discogs is in. */
  function facts() {
    const { r, card, error } = shown;
    const got = mine?.got || {};
    if (!card && !error) return null;
    const l = { artist: card?.artist || r.artist, title: card?.title || r.title, releaseId: r.id };
    const on = (idx) => {
      if (!idx?.index) return { songs: [], hit: null, names: [] };
      const songs = songsOn(card, idx.index);
      const hit = matchListing(l, idx.index);
      const ids = new Set([...songs.flatMap((s) => s.playlists), ...(hit?.kind === "record" && hit.sure ? hit.record.playlists : [])]);
      return { songs, hit, names: [...ids].map((id) => idx.names.get(id)).filter(Boolean) };
    };
    const lists = on(got.playlists);
    const djs = on(got.djs);
    const own = got.owned && matchWant(l, got.owned);
    const want = got.wants && matchWant(l, got.wants);
    const record = lists.hit?.kind === "record" && lists.hit.sure;
    const artist = lists.hit?.kind === "artist" ? got.playlists.index.artists.get(lists.hit.artistKey) : null;
    const value = priceOf(shown.typed);
    const sticker = value ? { value, currency: money() } : null;
    const v = sticker && card ? priceVerdict(sticker, card.stats, shown.grade) : null;
    const flip = sticker && card?.stats.lowest && !/\(G\)/.test(shown.grade) ? flipOf({ price: sticker }, card.stats.lowest, app.flipTarget()) : null;
    return {
      lists, djs, artist, record, sticker, flip, level: v?.level || "",
      own: own || (r.owned ? { exact: true, want: r } : null), want: want || (r.wanted ? { exact: true, want: r } : null),
    };
  }

  /**
   * The verdict, once nothing still being read could change it: putting a keeper back would be a shame. On a
   * slow connection it comes after PATIENCE anyway, saying what it hasn't checked, and changes if it must.
   */
  function answer(f) {
    const got = mine?.got || {};
    const unread = ["owned", "wants", "playlists", "djs"].filter((k) => !got[k] && !(k === "djs" && k in got && !app.followsDjs()));
    const waiting = unread.filter((k) => !(k in got));
    const yours = f.own || (!waiting.includes("owned") && (f.want || f.lists.songs.length || f.record));
    if (waiting.length && !yours && !shown.late) return null;
    return verdictOf({
      own: f.own ? (f.own.exact ? "this" : "other") : "", want: f.want ? (f.want.exact ? "this" : "other") : "",
      songs: f.lists.songs.length, record: f.record, artist: f.artist?.name || "", djs: f.djs.names, price: f.level, profit: !!f.flip?.flip, unread,
    });
  }

  const target = () => {
    const { r, card } = shown;
    const song = mine?.got.playlists && card ? songsOn(card, mine.got.playlists.index)[0] || (mine.got.djs && songsOn(card, mine.got.djs.index)[0]) : null;
    return { song: song?.name || "", songArtists: [], title: r.title, artist: r.artist, releaseId: r.id };
  };
  const playKey = () => `scan:${shown?.r.id}`;

  function drawCard() {
    const { r, others, grade } = shown;
    render($(".scan-out"), html`
      <div class="stamp" data-tone="wait"><b>Checking…</b><p></p></div>
      <div class="held">
        <button class="cover" type="button" data-play="${playKey()}" aria-label="Play a preview of ${r.title}">
          ${safeUrl(r.thumb) ? html`<img src="${safeUrl(r.thumb)}" alt="">` : html`<span class="ph"></span>`}<span class="pi" aria-hidden="true">▶</span></button>
        <div><h2>${r.title}</h2><p class="artist">${r.artist}</p><p class="about-it">${about(r)}</p></div>
      </div>
      <form class="ask" autocomplete="off">
        <label for="sticker">Price on the sticker</label>
        <div><select name="money" aria-label="Currency">${Object.keys(PER_GBP).map((c) => html`<option ${c === money() ? raw("selected") : ""}>${c}</option>`)}</select>
          <input id="sticker" name="sticker" inputmode="decimal" placeholder="0.00" enterkeyhint="done">
          <select name="grade" aria-label="Condition">${GRADES.map(([v, name]) => html`<option value="${v}" ${v === grade ? raw("selected") : ""}>${name}</option>`)}</select></div>
        <p class="deal-line"></p>
      </form>
      <dl class="facts"></dl>
      ${others.length ? html`<details class="presses"><summary>Not this one? <b>${plural(others.length, "other")}</b></summary>
        <ul>${others.slice(0, 30).map((o, i) => html`<li><button type="button" data-press="${i}"><b>${o.title === r.title ? "" : `${o.title} `}${[o.country, o.year].filter(Boolean).join(" ") || "Unknown pressing"}</b>
          <span>${[o.label && `${o.label} ${o.catno}`, o.format].filter(Boolean).join(" · ")}</span></button></li>`)}</ul></details>` : ""}
      ${app.marketLinks({ releaseId: r.id })}
      <div class="onward"><button type="button" class="primary wide big" data-act="next">${raw(BARS)} Scan the next one</button></div>`);
    drawVerdict();
    playing();
  }

  const several = (names, n = 3) => `${names.slice(0, n).join(", ")}${names.length > n ? ` and ${names.length - n} more` : ""}`;

  function drawVerdict() {
    if (!shown || !$(".stamp")) return;
    const me = shown;
    const { card, error } = me;
    if (card) render($(".about-it"), about(card));
    const f = facts();
    const stamp = $(".stamp");
    const line = $(".deal-line");
    const low = card?.stats.lowest;
    render(line, error && !card ? html`<span class="muted">${error}</span>`
      : !card ? html`<span class="muted">Checking Discogs…</span>`
        : f?.sticker ? html`${app.dealText({ price: f.sticker, condition: me.grade, offDiscogs: true, releaseId: me.r.id }, card.stats)}.${f.flip?.profit >= 5 * (PER_GBP[money()] || 1)
          ? html` <span>Sold at that price, you'd clear about <b>${price({ value: Math.round(f.flip.profit), currency: money() })}</b> after fees.</span>` : ""}`
          : low ? html`From <b>${price(low)}</b> on Discogs, in any condition (${plural(card.stats.forSale, "copy", "copies")} for sale). Type the price here and it'll say if it's fair.`
            : html`None for sale on Discogs right now.`);
    if (!f) return;
    const v = answer(f);
    stamp.dataset.tone = v?.tone || "wait";
    render(stamp, html`<b>${v?.word || "Checking…"}</b><p>${v?.why || "Reading your playlists, DJs and collection."}</p>`);
    const songs = (list) => several(list.map((s) => `${s.title}${s.pos ? ` (${s.pos})` : ""}`));
    const got = mine?.got || {};
    const reading = (k) => !(k in got) && "Reading…";
    const rows = [
      ["Playlists", reading("playlists") || (!sp.isSignedIn() ? html`<a href="#/settings">Connect Spotify</a> to check your playlists`
        : !got.playlists ? "Couldn't read your playlists just now"
          : f.lists.songs.length ? html`<b>${songs(f.lists.songs)}</b> in ${several(f.lists.names)}`
            : f.record ? html`<b>You play it</b>, in ${several(f.lists.names)}`
              : f.artist ? html`Not this one, but you play <b>${f.artist.name}</b> (${plural(f.artist.songs, "song")})` : "Not on them"), f.lists.songs.length || f.record],
      ["DJs", reading("djs") || (f.djs.names.length ? html`<b>${several(f.djs.names)}</b> played ${f.djs.songs.length ? songs(f.djs.songs) : "it"}` : !app.followsDjs() ? "You don't follow any yet" : !got.djs ? "Couldn't read their shows just now" : "None of yours have played it lately"), f.djs.names.length],
      ["Collection", reading("owned") || (!got.owned ? "Couldn't read your Discogs collection" : f.own ? html`<b>${f.own.exact ? "You own this pressing" : `You own another pressing${f.own.want.year ? ` (${f.own.want.year})` : ""}`}</b>` : "You don't own it"), !!f.own],
      ...(f.want ? [["Wantlist", html`<b>${f.want.exact ? "You want this pressing" : "You want another pressing of it"}</b>`, true]] : []),
      ...(card ? [["On Discogs", `${plural(card.have, "person has", "people have")} it, ${card.want.toLocaleString()} want it`, false]] : []),
    ];
    render($(".facts"), rows.map(([name, text, yes]) => html`<dt>${name}</dt><dd class="${yes ? "yes" : ""}">${text}</dd>`));
    if (v) keep(me, v);
  }

  /** Remember it in your pile. */
  function keep({ r, typed }, v) {
    const entry = { id: r.id, at: Date.now(), word: v.word, tone: v.tone, paid: priceOf(typed) ? { value: priceOf(typed), currency: money() } : null, r };
    const rest = pile().filter((x) => x.id !== r.id && !(r.master && x.r.master === r.master)); // or another pressing of it you tapped
    prefs.set("scans", [entry, ...rest].slice(0, PILE));
    drawPile();
  }

  function drawPile() {
    const list = pile();
    if (!$(".pile")) return;
    render($(".pile"), list.length ? html`<h2>Your pile <span class="count">${list.length}</span><button type="button" class="link" data-act="clear">Clear</button></h2>
      <ul class="pl-list">${list.map((x, i) => html`<li><button type="button" data-pile="${i}">
        ${safeUrl(x.r.thumb) ? html`<img src="${safeUrl(x.r.thumb)}" alt="" loading="lazy">` : html`<span class="ph"></span>`}
        <span class="info"><b>${x.r.title}</b><span>${x.r.artist}</span></span>
        <span class="call" data-tone="${x.tone}">${x.word}${x.paid ? html`<small>${price(x.paid)}</small>` : ""}</span></button></li>`)}</ul>` : "");
  }

  // ------------------------------------------------------------------ taps

  function next() {
    if (String(app.nowPlaying().key).startsWith("scan:")) app.stopPlaying();
    shown = null;
    choice = null;
    last.seen = Date.now(); // the one in front of the camera isn't new until it's been away
    swap();
  }

  el.addEventListener("click", (e) => {
    const hit = (sel) => e.target.closest(sel);
    const act = hit("[data-act]")?.dataset.act;
    if (act === "next") return void next();
    if (act === "clear") {
      prefs.del("scans");
      return void drawPile();
    }
    if (act === "torch") {
      const btn = hit("[data-act]");
      const on = btn.getAttribute("aria-pressed") !== "true";
      stream?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }).then(() => btn.setAttribute("aria-pressed", on), () => toast("Couldn't turn the light on."));
      return;
    }
    if (hit("[data-play]") && shown) return void app.tapCover(playKey(), target());
    const which = hit("[data-which]");
    if (which) {
      const x = choice[which.dataset.which];
      return void show(x.best, x.others);
    }
    const press = hit("[data-press]");
    if (press) {
      const { r, others, typed, grade } = shown;
      const to = others[press.dataset.press];
      show(to, [r, ...others.filter((o) => o !== to)]);
      Object.assign(shown, { typed, grade });
      $("#sticker").value = typed;
      $("[name=grade]").value = grade;
      return;
    }
    const old = hit("[data-pile]");
    if (old) {
      const x = pile()[old.dataset.pile];
      show(x.r);
      if (x.paid) {
        shown.typed = String(x.paid.value);
        $("#sticker").value = shown.typed;
      }
    }
  });
  el.addEventListener("submit", (e) => {
    e.preventDefault();
    if (e.target.matches(".by-hand")) {
      const by = askFor(e.target.elements.q.value);
      e.target.elements.q.blur();
      if (by) find(by);
    } else if (e.target.matches(".ask")) $("#sticker").blur();
  });
  el.addEventListener("input", (e) => {
    if (!shown || !e.target.closest(".ask")) return;
    const form = e.target.form.elements;
    shown.typed = form.sticker.value;
    shown.grade = form.grade.value;
    if (form.money.value !== money()) {
      prefs.set("scanMoney", form.money.value);
      const me = shown;
      me.card = null;
      dg.releaseCard(me.r.id, money()).then((card) => { me.card = card; }, (err) => { me.error = trouble(err); }).then(() => { if (shown === me) drawVerdict(); });
    }
    drawVerdict();
  });
  el.addEventListener("change", (e) => {
    if (!e.target.matches(".by-photo input")) return;
    const [file] = e.target.files;
    e.target.value = "";
    if (file) readPhoto(file);
  });

  function playing() {
    const cover = $(".held .cover");
    if (!cover) return;
    const now = app.nowPlaying();
    const state = now.key === playKey() ? now.via : "";
    cover.className = `cover ${state ? `playing ${state}` : ""}`;
    cover.style.removeProperty("--played");
    $(".held .pi").textContent = state === "loading" ? "…" : state ? "■" : "▶";
  }

  return { open, leave, playing };
}
