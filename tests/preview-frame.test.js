import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

test("the preview frame's security policy allows its own script, by hash", () => {
  const html = readFileSync(new URL("../deezer.html", import.meta.url), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1, "deezer.html: one inline script");
  const hash = `'sha256-${createHash("sha256").update(scripts[0][1], "utf8").digest("base64")}'`;
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.ok(csp.includes(`script-src ${hash} https://api.deezer.com;`), `deezer.html: set script-src to ${hash} https://api.deezer.com`);
});

test("the app may open the preview frame and play Deezer's previews", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /media-src [^;]*https:\/\/\*\.dzcdn\.net/);
});
