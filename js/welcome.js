// Getting a new person going, one thing to a screen: the Home Screen (on an iPhone), Spotify, then Discogs.
// Nothing's asked for before it's needed: "Look around first" opens the map and the DJs, which work without
// either, and the shops' records bring you back here.
import { prefs } from "./store.js";
import * as sp from "./spotify.js";
import * as dg from "./discogs.js";

const SPOTIFY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"/></svg>';
const SHARE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.5M8 7l4-4 4 4M7 10.5H5V21h14V10.5h-2"/></svg>';
const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>';

/** The Discogs key in some copied text (40 letters), or "". */
export const keyIn = (text) => /(?:^|[^A-Za-z0-9])([A-Za-z]{40})(?![A-Za-z0-9])/.exec(String(text || ""))?.[1] || "";

/** Whether you chose to look around before connecting anything. */
export const lookingAround = () => !!prefs.get("lookAround");

/**
 * app: {el, html, render, raw, toast, inBrowserTab() (an iPhone's Safari, not the Home Screen app),
 * connectDiscogs(key) (resolves to whether Discogs took it), go(hash)}
 */
export function createWelcome(app) {
  const { el, html, render, raw, toast } = app;
  let next = ""; // where to go once you're in
  let opened = false; // you've been sent to Discogs for a key
  let typing = false; // the box to type or paste the key in is showing

  function step() {
    if (sp.isSignedIn()) return "discogs";
    if (prefs.get("spotifyRefused")) return "refused";
    return app.inBrowserTab() && !prefs.get("setupInSafari") && !lookingAround() && !dg.getToken() ? "home" : "spotify";
  }

  /** Show the step you're at. to: the address to open afterwards. */
  function open(to = "") {
    next = to;
    draw();
  }

  function draw() {
    const at = step();
    const count = { spotify: 1, refused: 1, discogs: 2 }[at];
    const later = !lookingAround();
    render(el, html`<div class="wel" data-step="${at}">
      <div class="wel-disc" aria-hidden="true"></div>
      <p class="wel-step">${count && !dg.getToken() ? `Step ${count} of 2` : "Crate Finder"}</p>
      ${{ home, spotify, refused, discogs }[at](later)}
    </div>`);
  }

  const home = () => html`
    <h1>Put it on your Home&nbsp;Screen</h1>
    <p>That way it opens like an app and keeps you signed in.</p>
    <ol class="wel-do">
      <li><span class="wel-icon">${raw(SHARE)}</span><span>Tap <b>Share</b>. On newer iPhones it's behind the <b>···</b> button.</span></li>
      <li><span class="wel-icon">${raw(PLUS)}</span><span>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</span></li>
      <li><span class="wel-icon wel-app" aria-hidden="true"></span><span>Open <b>Crate Finder</b> from there.</span></li>
    </ol>
    <button class="link" data-wel="safari" type="button">Carry on in the browser instead</button>`;

  const spotify = (later) => html`
    <h1>Your playlists, in&nbsp;record&nbsp;shops</h1>
    <p>Tap a record shop and see which of its records are on your Spotify playlists.</p>
    <button class="primary big wide" data-wel="spotify" type="button">${raw(SPOTIFY)}Connect Spotify</button>
    <p class="wel-note">It reads your playlists and doesn't change them.</p>
    ${later ? html`<button class="link" data-wel="later" type="button">Look around first</button>` : ""}`;

  const refused = (later) => html`
    <h1>You're not on the list&nbsp;yet</h1>
    ${prefs.get("spotifyRefused") === "owner" ? html`<p>Spotify has paused Crate Finder, because the person who runs it needs Spotify Premium. Let them know.</p>`
      : html`<p>Spotify makes whoever runs Crate Finder add each person by hand. Send them the email address your Spotify account uses.</p>
      <button class="primary big wide" data-wel="ask" type="button">Ask to be added</button>`}
    <button class="secondary wide" data-wel="spotify" type="button">I've been added: try again</button>
    ${later ? html`<button class="link" data-wel="later" type="button">Look around while you wait</button>` : ""}`;

  const discogs = (later) => html`
    <h1>Last one: your Discogs&nbsp;key</h1>
    <p>Discogs is where shops list their records. It gives each person their own free key.</p>
    ${keySteps(html, { opened, typing })}
    ${later ? html`<button class="link" data-wel="later" type="button">Do this later</button>` : ""}`;

  /**
   * Spotify signs anybody in, then refuses those who aren't on the app's list. Asked as soon as you're back
   * from signing in, so you find out here and not in a shop. Resolves to false when it refused you.
   */
  async function checkListed() {
    try {
      await sp.me();
      prefs.del("spotifyRefused");
      return true;
    } catch (err) {
      if (err.status !== 403) return true; // can't tell: carry on
      sp.signOut();
      prefs.set("spotifyRefused", /premium/i.test(err.message) ? "owner" : "list");
      return false;
    }
  }

  async function ask() {
    const text = "Can you add me to Crate Finder? It's at developer.spotify.com/dashboard: open Vinyl Sync, then Settings, then User Management. The email on my Spotify account is: ";
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        toast("Message copied. Paste it to them, with your email on the end.", 5000);
      }
    } catch (err) {
      if (err.name !== "AbortError") toast("Couldn't open your messages. Send them the email on your Spotify account.", 6000);
    }
  }

  async function finish() {
    const to = next || "#/map";
    prefs.del("lookAround");
    app.go(to);
    const list = await sp.playlists().catch(() => null);
    const n = (list || []).filter((p) => p.readable && p.total > 0).length;
    if (n) toast(`You're in. ${n === 1 ? "Your playlist is" : `All ${n} of your playlists are`} included; choose in Settings.`, 5000);
    else if (list) toast("You're in. Spotify only shows apps the playlists you made yourself: see Settings to copy others.", 7000);
  }

  /** What the Discogs step's buttons do, here and in Settings. Resolves to whether you're connected. */
  async function onKey(act, box, value = "") {
    if (act === "open-discogs") {
      opened = true; // its link opens Discogs; paste is the next thing to tap
      return false;
    }
    if (act === "type-key") {
      typing = true;
      return false;
    }
    let text = value;
    if (act === "paste-key") {
      try {
        text = await navigator.clipboard.readText();
      } catch {
        typing = true;
        toast("This phone won't let the app paste. Paste it into the box instead.", 5000);
        return false;
      }
    }
    const key = keyIn(text);
    if (!key) {
      toast(text.trim() ? "That isn't a Discogs key. Copy the 40 letters under “Current token”, then try again." : "Nothing's copied yet. Open Discogs and copy your key first.", 6000);
      return false;
    }
    for (const b of box.querySelectorAll("button")) b.disabled = true;
    return app.connectDiscogs(key);
  }

  el.addEventListener("click", async (e) => {
    const keyAct = e.target.closest("[data-key]")?.dataset.key;
    if (keyAct) {
      if (await onKey(keyAct, el)) return void finish();
      if (keyAct === "open-discogs") return void setTimeout(draw, 600); // not under the tap
      return void draw();
    }
    const act = e.target.closest("[data-wel]")?.dataset.wel;
    if (act === "safari") { prefs.set("setupInSafari", true); draw(); }
    if (act === "spotify") { prefs.del("spotifyRefused"); sp.login(); }
    if (act === "later") { prefs.set("lookAround", true); app.go("#/map"); }
    if (act === "ask") ask();
  });
  el.addEventListener("submit", async (e) => {
    if (e.target.dataset.form !== "key") return;
    e.preventDefault();
    if (await onKey("typed", el, e.target.elements.key.value)) finish();
    else draw();
  });

  return { open, onKey, checkListed, keySteps: () => keySteps(html, { opened, typing }) };
}

/** Getting a key from Discogs and giving it to the app: one button each. */
function keySteps(html, { opened, typing }) {
  return html`<ol class="wel-do">
      <li><span class="wel-num">1</span><div>
        <a class="${opened ? "secondary" : "primary"} wide" data-key="open-discogs" href="https://www.discogs.com/settings/developers" target="_blank" rel="noopener">Open Discogs</a>
        <small>Sign in, or join for free. Tap <b>Generate new token</b>, then copy the letters it gives you.</small></div></li>
      <li><span class="wel-num">2</span><div>
        <button class="${opened ? "primary" : "secondary"} wide" data-key="paste-key" type="button">Paste my key</button>
        <small>It stays on this phone.</small>
        ${typing ? html`<form class="row" data-form="key">
            <input name="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Your Discogs key" aria-label="Your Discogs key" required>
            <button type="submit">Save</button></form>`
          : html`<button class="link" data-key="type-key" type="button">Type it in instead</button>`}</div></li>
    </ol>`;
}
