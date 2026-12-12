// Reading a tracklist from photos. Luke Una posts his as photos of a typed sheet with notes written all
// round it, which apps can't read from Instagram, so you save the photos (or screenshot them) and the app
// reads them on the phone with Tesseract (vendor/tesseract): nothing is sent anywhere. Coloured ink is
// faded first so the typed lines stand out, and lines the reader isn't sure of are left out. What it
// reads goes into the paste box for you to check before saving.

const DIR = new URL("../vendor/tesseract/", import.meta.url).href;
// A tiny WebAssembly module using SIMD: phones that can run it get the faster reader.
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

const MIN_WORD = 50; // a word's confidence (0–100) worth keeping at a line's ends
const MIN_LINE = 72; // a line's: handwriting reads well below this
const DASH = /\s[-–—]\s/;
const MARK = /^[^\p{L}\p{N}]+$/u; // "|", "~", ".": specks and drawings read as marks…
const KEEP = /^[-–—&+/()]+$/; // …but not the dash between artist and title, or an "&"
const junk = (w) => MARK.test(w.text) && !KEEP.test(w.text);

/**
 * The typed lines in what the reader saw, as text, one line each: [{y0, y1, words: [{text, conf, x0, x1}]}]
 * in, lines out. Pure, so it can be tested without a photo.
 * - Pieces of one line read separately ("Jos" + "e Gonzalez") are put back together.
 * - Typed words are close together, so words far off to one side (a note or a doodle beside the line)
 *   are a different piece of writing: the line keeps the piece the reader was surest of.
 * - Words it was unsure of at a line's ends, and lines it was unsure of overall (handwriting), go.
 * - A line that runs on to the next ("… (Daniele" / "Baldelli & DJ Rocca Remix)") is joined back up.
 * Lines without a track ("WWFM 11.11.26") stay, so you can see them; the paste box skips them.
 */
export function typedLines(lines) {
  // Lines side by side become one row.
  const rows = [];
  const sorted = (lines || []).filter((l) => l.words?.length).sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
  for (const l of sorted) {
    const last = rows[rows.length - 1];
    const h = last ? Math.min(last.y1 - last.y0, l.y1 - l.y0) : 0;
    if (last && Math.abs((last.y0 + last.y1) - (l.y0 + l.y1)) / 2 < 0.4 * h) {
      last.words.push(...l.words);
      last.y0 = Math.min(last.y0, l.y0);
      last.y1 = Math.max(last.y1, l.y1);
    } else rows.push({ y0: l.y0, y1: l.y1, words: [...l.words] });
  }

  const kept = [];
  for (const row of rows) {
    const h = row.y1 - row.y0;
    const words0 = row.words.filter((x) => !junk(x)).sort((a, b) => a.x0 - b.x0);
    // How wide a typed letter is on this line: gaps are measured in letters, as typed lines are spaced in them.
    const widths = words0.filter((w) => w.text.length >= 3 && w.conf >= 80).map((w) => (w.x1 - w.x0) / w.text.length).sort((a, b) => a - b);
    const em = widths.length ? widths[Math.floor((widths.length - 1) / 2)] : 0.4 * h; // a stretched box reads wide
    const pieces = [];
    for (const w of words0) {
      const piece = pieces[pieces.length - 1];
      if (piece && w.x0 - piece[piece.length - 1].x1 < 4.5 * em) piece.push(w); // a missed " - " is about 3 letters
      else pieces.push([w]);
    }
    const weight = (piece) => piece.reduce((n, w) => n + w.conf * w.text.length, 0);
    let words = pieces.sort((a, b) => weight(b) - weight(a))[0] || [];
    while (words.length && words[0].conf < MIN_WORD) words = words.slice(1);
    while (words.length && words[words.length - 1].conf < MIN_WORD) words = words.slice(0, -1);
    if (!words.length) continue;
    const chars = words.reduce((n, w) => n + w.text.length, 0);
    const conf = words.reduce((n, w) => n + w.conf * w.text.length, 0) / chars;
    let text = "";
    words.forEach((w, i) => {
      const touching = i > 0 && w.x0 - words[i - 1].x1 < 0.4 * em; // one word read in two pieces
      text += i === 0 || touching ? w.text : ` ${w.text}`;
    });
    const letters = (text.match(/\p{L}/gu) || []).length;
    if (conf < MIN_LINE || !letters) continue;
    const x0 = words[0].x0;
    const prev = kept[kept.length - 1];
    // The line before runs on to this one: it starts where that one did (typed lines do), on the next line
    // down (a new track is further down, with a note between), and has no dash of its own.
    const open = prev && (prev.text.match(/\(/g) || []).length > (prev.text.match(/\)/g) || []).length;
    const below = prev && (row.y0 + row.y1 - prev.y0 - prev.y1) / 2 < (open ? 4.5 : 3.3) * prev.em;
    const lined = prev && Math.abs(x0 - prev.x0) < 2 * prev.em;
    if (prev && lined && below && letters >= 3 && !DASH.test(text)) { // "Dub)", not a speck
      prev.text += /\p{L}-$/u.test(prev.text) ? text : ` ${text}`; // "Re-" + "Edit)" -> "Re-Edit)"
      prev.y0 = row.y0; // the next line is measured from this one
      prev.y1 = row.y1;
    } else if (letters >= 4) kept.push({ text, x0, em, y0: row.y0, y1: row.y1 });
  }
  return kept.map((r) => r.text);
}

/** A photo as a canvas the reader likes: 2000 pixels across or so, with coloured ink faded to paper. */
async function prepare(file) {
  const img = await createImageBitmap(file);
  const short = Math.min(img.width, img.height);
  const scale = Math.min(2.5, 2000 / short, 4096 / Math.max(img.width, img.height), Math.sqrt(12e6 / (img.width * img.height)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close?.();
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const p = pixels.data;
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i];
    const g = p[i + 1];
    const b = p[i + 2];
    // Grey, made lighter the more colourful it is: blue biro, red pen and highlighter fade, black type stays.
    const v = Math.min(255, 0.299 * r + 0.587 * g + 0.114 * b + 2.2 * (Math.max(r, g, b) - Math.min(r, g, b)));
    p[i] = p[i + 1] = p[i + 2] = v;
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

let progress = null;

async function startReader() {
  const { default: Tesseract } = await import("../vendor/tesseract/tesseract.esm.min.js");
  const simd = WebAssembly.validate(SIMD);
  return Tesseract.createWorker("eng", 1, { // 1: the newer reader only, which the small English model is for
    workerPath: `${DIR}worker.min.js`,
    corePath: `${DIR}tesseract-core-${simd ? "simd-" : ""}lstm.js`,
    langPath: DIR,
    gzip: true,
    cacheMethod: "none", // the browser keeps the files; nothing extra saved on the phone
    workerBlobURL: false,
    logger: (m) => progress?.(m),
  });
}

/**
 * Everything written on a record's label, spine or sleeve: [{text, conf, size}], size its height in the
 * picture. canvas: the photo. Words go anywhere on a label, in any ink, so it's read as scattered text.
 */
export async function readLabel(canvas, { onLoad, onRead } = {}) {
  progress = (m) => { if (/^loading/.test(m.status) && onLoad) onLoad(m.progress || 0); };
  const reader = await startReader();
  try {
    onRead?.();
    await reader.setParameters({ tessedit_pageseg_mode: "11" });
    const { data } = await reader.recognize(canvas, {}, { blocks: true, text: false });
    const lines = (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
    return lines.map((l) => {
      const words = l.words.filter((w) => w.confidence >= 30);
      const chars = words.reduce((n, w) => n + w.text.length, 0);
      return { text: words.map((w) => w.text).join(" "), conf: chars ? words.reduce((n, w) => n + w.confidence * w.text.length, 0) / chars : 0, size: l.bbox.y1 - l.bbox.y0 };
    }).filter((l) => l.text.trim());
  } finally {
    progress = null;
    await reader.terminate().catch(() => {});
  }
}

/**
 * The typed lines in photos of a tracklist, as text for the paste box. onStep(i, n) says which photo
 * it's on; onLoad(fraction) how far loading the reader has got (about 6 MB, the first time).
 */
export async function readPhotos(files, { onStep, onLoad } = {}) {
  const list = [...files];
  progress = (m) => { if (/^loading/.test(m.status) && onLoad) onLoad(m.progress || 0); };
  const reader = await startReader();
  try {
    const out = [];
    for (const [i, file] of list.entries()) {
      onStep?.(i + 1, list.length);
      const canvas = await prepare(file);
      const { data } = await reader.recognize(canvas, {}, { blocks: true, text: false });
      const lines = [];
      for (const b of data.blocks || []) {
        for (const para of b.paragraphs) {
          for (const l of para.lines) {
            lines.push({
              y0: l.bbox.y0, y1: l.bbox.y1,
              words: l.words.map((w) => ({ text: w.text, conf: w.confidence, x0: w.bbox.x0, x1: w.bbox.x1 })),
            });
          }
        }
      }
      out.push(...typedLines(lines));
      canvas.width = canvas.height = 0; // let the phone have the memory back
    }
    return out.join("\n");
  } finally {
    progress = null;
    await reader.terminate().catch(() => {});
  }
}
