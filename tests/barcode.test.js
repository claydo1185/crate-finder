import test from "node:test";
import assert from "node:assert/strict";
import { cleanBarcode, grayOf, readBarcode, validBarcode } from "../js/barcode.js";

// Pictures of barcodes, drawn from the standard's own bit patterns (not the widths the reader uses).
const LB = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const flip = (s) => [...s].map((c) => (c === "1" ? "0" : "1")).join("");
const RB = LB.map(flip);
const GB = RB.map((s) => [...s].reverse().join(""));
const FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
function bits(code) {
  const p = FIRST[code[0]];
  return `101${[...code.slice(1, 7)].map((d, i) => (p[i] === "L" ? LB : GB)[d]).join("")}01010${[...code.slice(7)].map((d) => RB[d]).join("")}101`;
}
function rng(seed) {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
/** A camera picture of a barcode: size (pixels a module), turned, blurred, grainy, with light falling off to one side. */
function photo(code, { w = 700, h = 500, module = 2.4, turn = 0, blur = 0.8, grain = 8, shade = 0, ink = 35, paper = 215, gain = 0, seed = 1, tall = 60, behind = 120 } = {}) {
  const b = bits(code);
  const a = (turn * Math.PI) / 180;
  const random = rng(seed);
  let img = new Float32Array(w * h);
  const N = 3; // samples a pixel, each way
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let sum = 0;
      for (let j = 0; j < N; j += 1) {
        for (let i = 0; i < N; i += 1) {
          const px = x + (i + 0.5) / N - w / 2;
          const py = y + (j + 0.5) / N - h / 2;
          const u = (px * Math.cos(a) + py * Math.sin(a)) / module + 47.5;
          const v = (-px * Math.sin(a) + py * Math.cos(a)) / module;
          if (Math.abs(v) > tall / 2 + 5 || u < -9 || u > 104) sum += behind; // the sleeve round the label
          else if (Math.abs(v) > tall / 2 || u < 0 || u >= 95) sum += paper;
          else {
            const at = Math.floor(u);
            const near = b[at] === "1" || (gain && ((u - at < gain && b[at - 1] === "1") || (at + 1 - u < gain && b[at + 1] === "1")));
            sum += near ? ink : paper;
          }
        }
      }
      img[y * w + x] = sum / (N * N);
    }
  }
  if (blur) {
    const r = Math.ceil(blur * 3);
    const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * blur * blur)));
    const total = k.reduce((x, y) => x + y);
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const out = new Float32Array(w * h);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          let sum = 0;
          for (let i = -r; i <= r; i += 1) {
            const X = Math.min(w - 1, Math.max(0, x + dx * i));
            const Y = Math.min(h - 1, Math.max(0, y + dy * i));
            sum += img[Y * w + X] * k[i + r];
          }
          out[y * w + x] = sum / total;
        }
      }
      img = out;
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const light = 1 - (shade * x) / w;
      out[y * w + x] = Math.max(0, Math.min(255, img[y * w + x] * light + (random() + random() + random() - 1.5) * 2 * grain));
    }
  }
  return [out, w, h];
}
const CODES = ["0888837168618", "5060180320379", "4012957201234", "8013252881237", "9780201379624"].map((c) => {
  const sum = [...c.slice(0, 12)].reduce((n, d, i) => n + d * (i % 2 ? 3 : 1), 0);
  return c.slice(0, 12) + ((10 - (sum % 10)) % 10);
});

test("a barcode's check digit, and codes as people type them", () => {
  assert.equal(validBarcode("0888837168618"), true);
  assert.equal(validBarcode("0888837168617"), false);
  assert.equal(cleanBarcode("8 88837 16861 8"), "0888837168618");
  assert.equal(cleanBarcode("0888837168618"), "0888837168618");
  assert.equal(cleanBarcode("BLP 4195"), "");
  assert.equal(cleanBarcode("88883716861"), ""); // a catalogue number that's all digits
  assert.equal(cleanBarcode(""), "");
});

test("reads a clear barcode, every first digit", () => {
  for (let d = 0; d < 10; d += 1) {
    const body = `${d}06018032037`;
    const sum = [...body].reduce((n, c, i) => n + c * (i % 2 ? 3 : 1), 0);
    const code = body + ((10 - (sum % 10)) % 10);
    assert.equal(readBarcode(...photo(code, { module: 4, blur: 0.5, grain: 2 })), code);
  }
});

test("reads small, blurred and grainy ones, as a phone sees them", () => {
  for (const [i, code] of CODES.entries()) {
    assert.equal(readBarcode(...photo(code, { module: 2.2, blur: 0.9, grain: 8, seed: i + 1 })), code, `small ${code}`);
    assert.equal(readBarcode(...photo(code, { module: 3, blur: 1.5, grain: 10, seed: i + 9 })), code, `soft ${code}`);
  }
});

test("reads them turned any way, in uneven light, and fat with ink", () => {
  for (const turn of [0, 12, -15, 33, 45, 90, 118, 180, 200, 270]) {
    assert.equal(readBarcode(...photo(CODES[1], { module: 2.6, turn, seed: turn + 400 })), CODES[1], `turned ${turn}`);
  }
  assert.equal(readBarcode(...photo(CODES[0], { module: 3, shade: 0.7 })), CODES[0]);
  assert.equal(readBarcode(...photo(CODES[2], { module: 3, gain: 0.25 })), CODES[2]);
  assert.equal(readBarcode(...photo(CODES[3], { module: 3, ink: 90, paper: 160, grain: 5 })), CODES[3]); // faded
});

test("never makes one up", () => {
  const random = rng(7);
  const [w, h] = [500, 400];
  const noise = Uint8Array.from({ length: w * h }, () => random() * 256);
  assert.equal(readBarcode(noise, w, h), "");
  const stripes = Uint8Array.from({ length: w * h }, (_, i) => (Math.floor((i % w) / 3) % 2 ? 220 : 30)); // a stripy sleeve
  assert.equal(readBarcode(stripes, w, h), "");
  let bars = 0; // bars of random widths: thousands of chances to be wrong
  for (let n = 0; n < 150; n += 1) {
    const row = [];
    while (row.length < w) row.push(...Array(2 + Math.floor(random() * 8)).fill(row.length % 2 ? 220 : 30));
    const img = new Uint8Array(w * 60);
    for (let y = 0; y < 60; y += 1) img.set(row.slice(0, w), y * w);
    if (readBarcode(img, w, 60, { angles: [0, 20, -20] })) bars += 1;
  }
  assert.equal(bars, 0);
  // Too blurred to read: says nothing rather than something wrong.
  const got = readBarcode(...photo(CODES[4], { module: 2, blur: 3 }));
  assert.ok(got === "" || got === CODES[4]);
});

test("brightness from canvas pixels", () => {
  assert.deepEqual([...grayOf(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]), 2, 1)], [255, 0]);
});
