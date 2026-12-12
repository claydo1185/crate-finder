import { test } from "node:test";
import assert from "node:assert/strict";
import { typedLines } from "../js/ocr.js";

// A word as the reader gives it: typed letters 30 pixels wide, so a space is about 30 pixels.
const w = (text, x0, conf = 95) => ({ text, conf, x0, x1: x0 + 30 * text.length });
/** Words one space apart from x, as typed. */
const typed = (text, x = 300, conf = 95) => text.split(" ").map((t) => {
  const word = w(t, x, conf);
  x = word.x1 + 30;
  return word;
});
const line = (y0, words, h = 50) => ({ y0, y1: y0 + h, words });

test("photos of a typed tracklist: the typed lines, without the notes round them", () => {
  const lines = [
    line(100, [w("WWFM", 300), w("11.11.26", 480)]),
    line(200, [w(".", 40, 30), ...typed("Taxi Driver - Diary of a Taxi Driver"), w("3;", 1900, 63)]), // specks beside
    line(260, typed("I wanted to start with the brutality", 120, 35)), // a note in biro: unsure
    line(400, [w("Jos", 300)]), // one line read in two pieces
    line(398, [w("e", 400), ...typed("Gonzalez - Tjyumme (DJ Koze Remix)", 460).map((x) => (x.text === "Tjyumme" ? { ...x, conf: 39 } : x))]),
    line(600, typed("Inta-City - Journey To The Sun (Daniele")),
    line(655, typed("Baldelli & DJ Rocca Remix)")), // runs on to the next line
    line(800, typed("The Kay Gees - Latican Funk (LUKEUNA Re-")),
    line(855, typed("Edit)")),
    line(1000, typed("Dizco CRUNCHY TUNE")), // no dash: kept so you can see it, skipped when saving
    line(1065, [w("A", 310, 90)]), // a speck under it, where a line would run on
    line(1200, typed("Kerri Chandler - Inspiration")),
  ];
  assert.deepEqual(typedLines(lines), [
    "WWFM 11.11.26",
    "Taxi Driver - Diary of a Taxi Driver",
    "Jose Gonzalez - Tjyumme (DJ Koze Remix)", // a misread word in the middle stays, to be fixed
    "Inta-City - Journey To The Sun (Daniele Baldelli & DJ Rocca Remix)",
    "The Kay Gees - Latican Funk (LUKEUNA Re-Edit)",
    "Dizco CRUNCHY TUNE",
    "Kerri Chandler - Inspiration",
  ]);
});

test("a missed dash isn't taken for a gap between two pieces of writing", () => {
  // "Thompson Twins - The Saint" with the dash missed leaves three letters' space.
  const words = [...typed("Thompson Twins"), ...typed("The Saint (8th Street", 300 + 30 * 15 + 90)];
  assert.deepEqual(typedLines([line(100, words), line(155, typed("Dub)"))]), ["Thompson Twins The Saint (8th Street Dub)"]);
});

test("a track further down isn't joined to the one before, nor is a line with its own dash", () => {
  assert.deepEqual(typedLines([
    line(100, typed("Syreeta - Tiki Tiki Donga,")),
    line(220, typed("Only Child- U Bring Me Vibes")), // the dash hidden by a sticky note, a track further down
    line(275, typed("Jose Gonzalez - Tjomme")), // the next line down, but a track of its own
  ]), ["Syreeta - Tiki Tiki Donga,", "Only Child- U Bring Me Vibes", "Jose Gonzalez - Tjomme"]);
  assert.deepEqual(typedLines([]), []);
  assert.deepEqual(typedLines(null), []);
});
