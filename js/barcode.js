// Reading a record's barcode (EAN-13, and UPC-A, which is an EAN-13 starting with 0) from a camera picture.
// iPhones don't let web apps use their own barcode reader, so the app has this one. It looks along lines
// drawn across the picture, at several angles, for the bars' widths; a code only counts when its check
// digit is right and the bars fit well. Pure, so it can be tested without a camera.

// What each digit looks like, in modules (the width of the thinnest bar): 1 is a bar. L: the left half's
// plain digits. R, the right half's, is L with bars and gaps swapped; G, the left half's others, R backwards.
const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"].map((s) => [...s].map(Number));
const R = L.map((d) => d.map((x) => 1 - x));
const G = R.map((d) => [...d].reverse());
// Which of the left half's digits use G says what the first digit is.
const FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

const RUNS = 59; // bars and gaps in a whole code: 3 at each end, 5 in the middle, 4 for each of 12 digits
const MODULES = 95;
const QUIET = 5; // modules of plain paper to expect at each side (the standard says more; sleeves skimp)
// Where digits (and the guards) start and end: which edge that is, and how many modules along it should be.
const KNOTS = [[0, 0], [3, 3], [7, 10], [11, 17], [15, 24], [19, 31], [23, 38], [27, 45], [32, 50], [36, 57], [40, 64], [44, 71], [48, 78], [52, 85], [56, 92], [59, 95]];
const SOFT = 0.17; // how much of each neighbour a module's shade has in it, in a slightly soft picture
const ALIKE = 0.86; // how well a digit's shades must match (1 is perfectly)

/** A digit's modules as a soft picture shows them, with what's always either side of it, ready to compare. */
function looks(modules, before, after) {
  const x = [before, ...modules, after];
  return centred(x.map((v, i) => (1 - 2 * SOFT) * v + SOFT * ((x[i - 1] ?? v) + (x[i + 1] ?? v))));
}
function centred(v) {
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const size = Math.hypot(...v.map((x) => x - mean)) || 1;
  return v.map((x) => (x - mean) / size);
}
const LEFT = [...L, ...G].map((d) => looks(d, 1, 0)); // digits on the left follow a bar, and a gap follows them
const RIGHT = R.map((d) => looks(d, 0, 1));

/** Is the last digit the right check digit? */
export function validBarcode(code) {
  if (!/^\d{13}$/.test(code || "")) return false;
  const sum = [...code].reduce((n, d, i) => n + Number(d) * (i % 2 ? 3 : 1), 0);
  return sum % 10 === 0;
}

/**
 * A barcode as typed or printed ("5 060180 320379", "8 88837 16861 8") as its 13 digits, or "" when it
 * isn't one: too short or long, or the check digit's wrong.
 */
export function cleanBarcode(text) {
  if (!/^[\d\s-]+$/.test((text || "").trim())) return "";
  const digits = text.replace(/\D/g, "");
  const code = digits.length === 12 ? `0${digits}` : digits;
  return validBarcode(code) ? code : "";
}

/** Least squares: the p that makes rows·p nearest to y. rows: a few numbers each. */
function fit(rows, y) {
  const n = rows[0].length;
  const m = Array.from({ length: n }, (_, i) => [...Array.from({ length: n }, (__, j) => rows.reduce((t, r) => t + r[i] * r[j], 0)), rows.reduce((t, r, k) => t + r[i] * y[k], 0)]);
  for (let i = 0; i < n; i += 1) {
    let top = i;
    for (let j = i + 1; j < n; j += 1) if (Math.abs(m[j][i]) > Math.abs(m[top][i])) top = j;
    [m[i], m[top]] = [m[top], m[i]];
    if (Math.abs(m[i][i]) < 1e-9) return null;
    for (let j = 0; j < n; j += 1) {
      if (j === i) continue;
      const f = m[j][i] / m[i][i];
      for (let k = i; k <= n; k += 1) m[j][k] -= f * m[i][k];
    }
  }
  return m.map((r, i) => r[n] / r[i]);
}
const ROWS = KNOTS.map(([edge, u]) => [1, u / MODULES, (u / MODULES) ** 2, edge % 2 ? 1 : -1]); // the last: fat (or thin) ink

/** Read one code whose 59 bars and gaps start at edge `at`, or null. s: the line's shades. e: its edges, in order. */
function readAt(s, e, at) {
  const width = e[at + RUNS] - e[at];
  const m = width / MODULES;
  if (m < 1.2) return null; // too small to make out
  if (e[at] - (e[at - 1] ?? -Infinity) < QUIET * m || (e[at + RUNS + 1] ?? Infinity) - e[at + RUNS] < QUIET * m) return null;
  // Where every digit starts, smoothed over the whole code: it may be seen at a slant, and any one edge can be a little off.
  const p = fit(ROWS, KNOTS.map(([k]) => e[at + k]));
  if (!p) return null;
  const where = (u) => p[0] + (p[1] * u) / MODULES + p[2] * (u / MODULES) ** 2;
  if (KNOTS.some(([k], i) => Math.abs(ROWS[i].reduce((t, x, j) => t + x * p[j], 0) - e[at + k]) > 0.7 * m)) return null;
  const shade = (u) => { // the middle of a module, dark as 1-ish
    let sum = 0;
    for (const d of [0.25, 0.42, 0.58, 0.75]) {
      const x = Math.min(s.length - 1.001, Math.max(0, where(u + d) - 0.5));
      const i = Math.floor(x);
      sum -= s[i] + (s[i + 1] - s[i]) * (x - i);
    }
    return sum;
  };
  let digits = "";
  let parity = "";
  let off = 0;
  for (let d = 0; d < 12; d += 1) {
    const from = d < 6 ? 3 + d * 7 : 50 + (d - 6) * 7;
    const v = centred(Array.from({ length: 9 }, (_, i) => shade(from + i - 1)));
    let best = -1;
    let like = -1;
    let next = -1;
    (d < 6 ? LEFT : RIGHT).forEach((t, n) => {
      let c = 0;
      for (let i = 0; i < 9; i += 1) c += t[i] * v[i];
      if (c > like) [best, like, next] = [n, c, like];
      else if (c > next) next = c;
    });
    if (like < ALIKE || like - next < 0.02) return null;
    digits += best % 10;
    if (d < 6) parity += best >= 10 ? "G" : "L";
    off += 1 - like;
  }
  const first = FIRST.indexOf(parity);
  const code = `${first}${digits}`;
  return first >= 0 && validBarcode(code) ? { code, off: off / 12 } : null;
}

/** Where a line goes from light to dark and back: positions between samples, the first one going dark. */
function edgesOf(s) {
  const n = s.length;
  // Light or dark is judged against what's around, as light falls unevenly on a shiny sleeve.
  const block = Math.max(6, Math.round(n / 60));
  const blocks = Math.ceil(n / block);
  const lo = new Float32Array(blocks).fill(255);
  const hi = new Float32Array(blocks);
  for (let i = 0; i < n; i += 1) {
    const b = Math.floor(i / block);
    if (s[i] < lo[b]) lo[b] = s[i];
    if (s[i] > hi[b]) hi[b] = s[i];
  }
  const out = [];
  let dark = false;
  let crossed = 0;
  let was = 0;
  for (let i = 0; i < n; i += 1) {
    const b = Math.floor(i / block);
    const [p, q] = [Math.max(0, b - 1), Math.min(blocks - 1, b + 1)];
    const low = Math.min(lo[p], lo[b], lo[q]);
    const range = Math.max(hi[p], hi[b], hi[q]) - low;
    const mid = low + range / 2;
    const over = s[i] - mid;
    if (i && over * was <= 0 && over !== was) crossed = i - 1 + was / (was - over) + 0.5;
    was = over;
    // A touch past the middle before it counts, so grain doesn't make edges of its own. Plain areas have none.
    const now = range < 26 ? (dark && low < 70) : dark ? over < 0.04 * range : over < -0.04 * range;
    if (now === dark) continue;
    out.push(crossed);
    dark = now;
  }
  return out;
}

/** A soft line with its edges brought back up a little. */
function sharper(s) {
  const out = new Float32Array(s.length);
  const at = (i) => s[Math.min(s.length - 1, Math.max(0, i))];
  for (let i = 0; i < s.length; i += 1) out[i] = Math.min(255, Math.max(0, 2.4 * s[i] - 0.45 * (at(i - 1) + at(i + 1)) - 0.25 * (at(i - 2) + at(i + 2))));
  return out;
}

/**
 * The code along a line of shades (0 to 255), or null: {code, off} with off how badly it fits (0 is
 * perfect). Read either way round, and once more sharpened when it's too soft to make out.
 */
export function readLine(line) {
  let best = null;
  for (const s of [line, sharper(line)]) {
    const e = edgesOf(s);
    if (e.length <= RUNS) continue;
    const back = e.map((x) => s.length - x).reverse();
    let turned = null;
    for (const way of [0, 1]) {
      const edges = way ? back : e;
      for (let at = way ? (e.length % 2 ? 1 : 0) : 0; at + RUNS < edges.length; at += 2) {
        if (way && !turned) turned = s.slice().reverse();
        const got = readAt(way ? turned : s, edges, at);
        if (got && (!best || got.off < best.off)) best = got;
      }
    }
    if (best) return best;
  }
  return best;
}

/** Shades along a line across the picture, each the average of a few beside it (grain goes, bars stay). */
function sample(gray, w, h, x0, y0, x1, y1) {
  const length = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.floor(length);
  if (n < 120) return null;
  const dx = (x1 - x0) / n;
  const dy = (y1 - y0) / n;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    let sum = 0;
    let count = 0;
    for (let k = -3; k <= 3; k += 1) { // beside the line
      const x = x0 + dx * i - dy * k;
      const y = y0 + dy * i + dx * k;
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      if (xi < 0 || yi < 0 || xi >= w - 1 || yi >= h - 1) continue;
      const fx = x - xi;
      const fy = y - yi;
      const at = yi * w + xi;
      sum += (gray[at] * (1 - fx) + gray[at + 1] * fx) * (1 - fy) + (gray[at + w] * (1 - fx) + gray[at + w + 1] * fx) * fy;
      count += 1;
    }
    out[i] = count ? sum / count : 255;
  }
  return out;
}

/** Lines across the picture at an angle, `count` of them evenly apart: [x0, y0, x1, y1]. */
function linesAt(w, h, degrees, count) {
  const a = (degrees * Math.PI) / 180;
  const [ux, uy] = [Math.cos(a), Math.sin(a)];
  const across = Math.abs(w * uy) + Math.abs(h * ux); // how much there is to cover, side to side
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const d = ((i + 0.5) / count - 0.5) * across;
    const [cx, cy] = [w / 2 - uy * d, h / 2 + ux * d];
    // Cut the line where it leaves the picture.
    let t0 = -Infinity;
    let t1 = Infinity;
    for (const [c, u, size] of [[cx, ux, w - 1], [cy, uy, h - 1]]) {
      if (Math.abs(u) < 1e-6) continue;
      const [p, q] = [(0 - c) / u, (size - c) / u].sort((x, y) => x - y);
      t0 = Math.max(t0, p);
      t1 = Math.min(t1, q);
    }
    if (t1 > t0) out.push([cx + ux * t0, cy + uy * t0, cx + ux * t1, cy + uy * t1]);
  }
  return out;
}

export const ANGLES = [0, 90, 20, -20, 45, -45, 70, -70];

/**
 * The barcode in a picture, or "". gray: its brightness, a byte a pixel, w by h.
 * angles: which way to look (a camera tries a few in each picture it takes, see ANGLES).
 * A code read along two lines is right; one read along a single line must fit the bars very well.
 */
export function readBarcode(gray, w, h, { angles = ANGLES, lines = 24 } = {}) {
  const seen = new Map(); // code -> {times, off}
  for (const angle of angles) {
    for (const [x0, y0, x1, y1] of linesAt(w, h, angle, lines)) {
      const line = sample(gray, w, h, x0, y0, x1, y1);
      const got = line && readLine(line);
      if (!got) continue;
      const was = seen.get(got.code) || { times: 0, off: 1 };
      was.times += 1;
      was.off = Math.min(was.off, got.off);
      seen.set(got.code, was);
      if (was.times >= 2) return got.code;
    }
  }
  const [only] = [...seen].sort((a, b) => a[1].off - b[1].off);
  return only && only[1].off < 0.12 ? only[0] : "";
}

/** A picture's brightness, from canvas pixels. */
export function grayOf(rgba, w, h) {
  const out = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < out.length; i += 1, p += 4) out[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  return out;
}
