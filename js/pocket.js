// Pocket mode, for a YouTube song: the screen goes black apart from the video, and stays on, so the song
// carries on with the phone in your pocket. (YouTube stops when the phone locks.) The video stays in view,
// with nothing over it, as YouTube asks. Getting out takes a hold, so a stray touch doesn't.

const HOLD_MS = 700;
let layer = null;
let lock = null; // keeps the phone from locking itself

async function stayOn() {
  if (!layer || layer.over || document.visibilityState !== "visible" || (lock && !lock.released)) return;
  try {
    const got = await navigator.wakeLock.request("screen");
    if (layer && !layer.over) lock = got;
    else got.release();
  } catch { // an older phone, or Low Power Mode
    if (layer && !layer.over) layer.tip.textContent = "Your phone won't let the app keep the screen on. If it locks, the song stops: turn off Low Power Mode, or set Auto-Lock to longer.";
  }
}

/** The next song's started: say which. */
export function pocketSong({ title = "", artist = "" }) {
  if (!layer) return;
  const b = document.createElement("b");
  b.textContent = title;
  layer.song.replaceChildren(b, artist);
}

/** Go dark around the player. Call from a tap. what: {title, artist}. */
export function enterPocket(what = {}) {
  if (layer) return;
  layer = document.createElement("div");
  layer.className = "pocket";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-label", "Pocket mode");
  const song = document.createElement("p");
  song.className = "pocket-song";
  const tip = document.createElement("p");
  tip.textContent = "Keeps playing while the screen's on. Don't press the side button: YouTube stops when the phone locks.";
  const out = document.createElement("button");
  out.type = "button";
  out.textContent = "Hold to go back";
  let timer = 0;
  const letGo = () => { clearTimeout(timer); out.classList.remove("held"); };
  out.addEventListener("pointerdown", () => {
    out.classList.add("held");
    timer = setTimeout(leavePocket, HOLD_MS);
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) out.addEventListener(type, letGo);
  out.addEventListener("click", (e) => { if (e.detail === 0) leavePocket(); }); // a keyboard or VoiceOver
  out.addEventListener("contextmenu", (e) => e.preventDefault());
  layer.append(song, tip, out);
  Object.assign(layer, { song, tip, over: false });
  pocketSong(what);
  document.body.append(layer);
  document.body.classList.add("in-pocket");
  for (const el of document.querySelectorAll("main, .tabs")) el.inert = true;
  out.focus({ preventScroll: true });
  document.addEventListener("visibilitychange", stayOn); // the phone drops it when you leave the app
  stayOn();
}

function letLock() {
  lock?.release().catch(() => {});
  lock = null;
}

/** The music's over: stay dark, as the phone's most likely in a pocket, but let it lock. */
export function pocketOver() {
  if (!layer) return;
  layer.over = true;
  layer.tip.textContent = "That's the end. Your phone will lock as usual.";
  letLock();
}

export function leavePocket() {
  if (!layer) return;
  layer.remove();
  layer = null;
  document.body.classList.remove("in-pocket");
  for (const el of document.querySelectorAll("main, .tabs")) el.inert = false;
  document.removeEventListener("visibilitychange", stayOn);
  letLock();
  document.querySelector(".yt-dock:not(.parked) .yt-pocket")?.focus({ preventScroll: true });
}
