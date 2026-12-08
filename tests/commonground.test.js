import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseCatalogue, parseRelease, parsePrice, labelOf, webshopId, webshopGuesses, catalogueUrl, isWebshop, readable, OWN_DOMAINS,
} from "../js/commonground.js";

// A catalogue page shaped like Common Ground's: tiles in HTML, prices streamed in later (a
// placeholder <template id="P:x"> filled by <div hidden id="S:x">, sometimes twice over), and the
// page's data in self.__next_f.push(...) scripts, where some records say their Discogs release.
const push = (text) => `<script>self.__next_f.push([1,${JSON.stringify(text)}])</script>`;
const tile = ({ id, cls, format, details, alt, price, artist, title }) => `<div data-testid="item-tile" data-item-type="releaseItem"
 data-format="${format}" data-format-descriptions="${details}" class="tile releaseItem ${cls}"><a class="artwork" href="/release/${id}/slug"><img alt="${alt}" loading="lazy"
 src="https://img.example/${id}.jpg"/></a><div class="priceAndActions"><p class="price">${price}</p></div><p class="artists"><span><a
 href="/catalogue?artists=1">${artist}</a></span></p><p class="title"><a href="/release/${id}/slug">${title}</a></p></div>`;
const PAGE = `<html><body>
${push('{"shopName":"Test Shop","shopId":"9"} 1:{"basket":{"shopName":"Test Shop","currency":"AUD"}}')}
<div hidden id="S:3"><div class="entries">${tile({
    id: "111", cls: "new", format: "Vinyl", details: "12&quot;, EP", alt: "Artist A - Title B | Label &amp; Co (CAT 1)",
    price: '<template id="P:5"></template>', artist: "Artist A", title: "Title B",
  })}${tile({
    id: "222", cls: "secondHand", format: "Vinyl", details: "LP, Album", alt: "Artist C - Title D | Other",
    price: '<template id="P:6"></template>', artist: "Artist C", title: "Title D",
  })}</div></div><script>$RC("B:3","S:3")</script>
<div hidden id="S:5"><span class="price ">A$38.00</span></div><script>$RC("B:5","S:5")</script>
<div hidden id="S:6"><p class="price"><template id="P:e5"></template><span class="secondHand"></span></p></div><script>$RC("B:6","S:6")</script>
<div hidden id="S:e5"><span class="price ">A$1,234.50</span></div><script>$RC("B:e5","S:e5")</script>
${push('7:["$","span",null,{"className":"pageCount","children":["Page"," ",1," of 3"]}]')}
${push('{"_id":"x","id":"111","path":"/release/111/slug","descriptions":{"main":"Artist A - Title B | Label \\"&\\" Co (CAT 1)"},"data":{"discogsId":999,"images":[]}}')}
</body></html>`;

test("reads a catalogue page", () => {
  const page = parseCatalogue(PAGE, "cg:shop.example.com");
  assert.equal(page.name, "Test Shop");
  assert.equal(page.currency, "AUD");
  assert.equal(page.page, 1);
  assert.equal(page.pages, 3);
  assert.equal(page.listings.length, 2);
  const [a, b] = page.listings;
  assert.deepEqual(
    { id: a.id, seller: a.seller, artist: a.artist, title: a.title, format: a.format, label: a.label, catno: a.catno },
    { id: "111", seller: "cg:shop.example.com", artist: "Artist A", title: "Title B", format: 'Vinyl, 12", EP', label: "Label & Co", catno: "CAT 1" },
  );
  assert.equal(a.releaseId, 999);
  assert.deepEqual(a.price, { value: 38, currency: "AUD" });
  assert.equal(a.condition, "New (M)");
  assert.equal(a.offDiscogs, true);
  assert.equal(a.want, null);
  assert.equal(a.uri, "https://shop.example.com/release/111/slug");
  assert.equal(a.thumb, "https://img.example/111.jpg");
  // The price streamed in two steps; no release on this page; second hand isn't graded.
  assert.deepEqual(b.price, { value: 1234.5, currency: "AUD" });
  assert.equal(b.releaseId, null);
  assert.equal(b.condition, "Second hand");
  assert.deepEqual({ label: b.label, catno: b.catno }, { label: "Other", catno: "" });
});

test("a page that isn't a Common Ground catalogue", () => {
  assert.throws(() => parseCatalogue("<html><body>Hello</body></html>", "cg:example.com"));
});

test("a record's release from its own page", () => {
  assert.equal(parseRelease(PAGE, "111"), 999);
  assert.equal(parseRelease(PAGE, "222"), null);
});

test("prices in different styles", () => {
  assert.equal(parsePrice("A$38.00"), 38);
  assert.equal(parsePrice("A$1,234.50"), 1234.5);
  assert.equal(parsePrice("1 234,50 kr"), 1234.5);
  assert.equal(parsePrice("€12,5"), 12.5);
  assert.equal(parsePrice("A$1,234"), 1234);
  assert.equal(parsePrice("SEK 150"), 150);
  assert.equal(parsePrice("Sold out"), null);
});

test("label and catalogue number from the description", () => {
  assert.deepEqual(labelOf("A - B | Planet E (PLE 65270-1)"), { label: "Planet E", catno: "PLE 65270-1" });
  assert.deepEqual(labelOf("A - B | Label (Sub) (CAT 2)"), { label: "Label (Sub)", catno: "CAT 2" });
  assert.deepEqual(labelOf("A - B"), { label: "", catno: "" });
});

test("webshop ids and addresses", () => {
  assert.equal(webshopId("https://Altered-States.common-ground.io/catalogue?x=1"), "cg:altered-states.common-ground.io");
  assert.equal(webshopId("store.fanatico.au"), "cg:store.fanatico.au");
  assert.equal(webshopId("not a link"), "");
  assert.ok(isWebshop("cg:store.fanatico.au"));
  assert.ok(!isWebshop("RPMSydney"));
  assert.equal(catalogueUrl("cg:store.fanatico.au", 2), "https://store.fanatico.au/catalogue/releases?sort=added&order=-1&page=2");
});

test("likely webshop addresses for a shop: only ones the app can read", () => {
  assert.deepEqual(webshopGuesses("Altered States Records", "https://alteredstatesrecords.com/"), [
    "https://altered-states-records.common-ground.io",
    "https://altered-states.common-ground.io",
  ]);
  assert.deepEqual(webshopGuesses("Rock & Roll", ""), ["https://rock-and-roll.common-ground.io"]);
  assert.deepEqual(webshopGuesses("fanático records", "https://store.fanatico.au/"), [
    "https://store.fanatico.au", "https://fanatico-records.common-ground.io", "https://fanatico.common-ground.io",
  ]);
});

test("the page's security policy lets the app read every webshop it may read", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const connect = /connect-src ([^;]*);/.exec(page)[1].split(/\s+/);
  assert.ok(connect.includes("https://*.common-ground.io"));
  for (const host of OWN_DOMAINS) assert.ok(connect.includes(`https://${host}`), host);
  assert.ok(readable("cg:altered-states.common-ground.io") && readable("cg:store.fanatico.au"));
  assert.ok(!readable("cg:example.com") && !readable("RPMSydney"));
});
