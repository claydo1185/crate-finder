import test from "node:test";
import assert from "node:assert/strict";
import { byArtist, likeliest, pressingLine, pressingOrder } from "../js/wantlist.js";

const r = (id, artist, format, extra = {}) => ({ id, artist, title: "Altered States", format, year: 1992, country: "Netherlands", label: "Djax-Up-Beats", ...extra });

test("a record is by the song's artist whatever Discogs adds to the name; compilations aren't", () => {
  assert.ok(byArtist("Mr. Fingers", "Mr Fingers*"));
  assert.ok(byArtist("Ron Trent", "Ron Trent (2)"));
  assert.ok(byArtist("Ron Trent & Chez Damier", "Chez Damier"));
  assert.ok(!byArtist("Ron Trent", "Various"));
  assert.ok(!byArtist("Ron Trent", "Larry Heard"));
});

test("vinyl by the artist first, downloads left out, test pressings after proper releases", () => {
  const found = [
    r(1, "Various", "Vinyl, LP, Compilation"),
    r(2, "Ron Trent", "File, MP3"),
    r(3, "Ron Trent", "CD, Compilation"),
    r(4, "Ron Trent", "Vinyl, 12\", Test Pressing"),
    r(5, "Ron Trent", "Vinyl, 12\", 33 ⅓ RPM"),
    r(6, "Ron Trent", "Vinyl, 12\", Repress"),
  ];
  assert.deepEqual(pressingOrder(found, "Ron Trent").map((x) => x.id), [5, 6, 4, 3, 1]);
});

test("a tap only puts a record on by itself when it's vinyl by that artist", () => {
  const ordered = (list) => pressingOrder(list, "Ron Trent");
  assert.equal(likeliest(ordered([r(5, "Ron Trent", "Vinyl, 12\"")]), "Ron Trent").id, 5);
  assert.equal(likeliest(ordered([r(3, "Ron Trent", "CD, Album")]), "Ron Trent"), null);
  assert.equal(likeliest(ordered([r(1, "Various", "Vinyl, LP, Compilation")]), "Ron Trent"), null);
  assert.equal(likeliest(ordered([r(4, "Ron Trent", "Vinyl, 12\", Test Pressing")]), "Ron Trent"), null);
  assert.equal(likeliest([], "Ron Trent"), null);
});

test("says which pressing it is in a line", () => {
  assert.equal(pressingLine(r(5, "Ron Trent", "Vinyl, 12\", 33 ⅓ RPM")), "12\" · 1992 · Netherlands · Djax-Up-Beats");
  assert.equal(pressingLine(r(6, "Ron Trent", "Vinyl, 12\", Repress", { year: 2003 })), "12\" reissue · 2003 · Netherlands · Djax-Up-Beats");
  assert.equal(pressingLine(r(7, "Ron Trent", "Vinyl, LP, Album", { year: null, country: "", label: "" })), "LP");
  assert.equal(pressingLine({ format: "" }), "");
});
