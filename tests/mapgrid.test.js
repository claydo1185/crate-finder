import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { groupPoints } from "../js/mapgrid.js";

test("shops close together make one marker, and others keep their own", () => {
  const groups = groupPoints([{ x: 0, y: 0, id: 1 }, { x: 10, y: 0, id: 2 }, { x: 200, y: 0, id: 3 }], 50);
  assert.equal(groups.length, 2);
  const pair = groups.find((g) => g.points.length === 2);
  assert.deepEqual([pair.x, pair.y], [5, 0]);
  assert.deepEqual(groups.find((g) => g.points.length === 1).points[0].id, 3);
});

test("every shop in the world is in exactly one group, and no two markers overlap", () => {
  const { shops, updated } = JSON.parse(readFileSync(new URL("../data/world-shops.json", import.meta.url), "utf8"));
  assert.match(updated, /^\d{4}-\d\d-\d\d$/);
  for (const s of shops) assert.ok(/^[nwr]\d+$/.test(s[0]) && s[1] && Math.abs(s[2]) <= 90 && Math.abs(s[3]) <= 180, s.join());
  for (const zoom of [2, 6, 11]) {
    const size = 256 * 2 ** zoom;
    const points = shops.map(([id, , lat, lon]) => ({
      id, x: ((lon + 180) / 360) * size,
      y: (0.5 - Math.log((1 + Math.sin((lat * Math.PI) / 180)) / (1 - Math.sin((lat * Math.PI) / 180))) / (4 * Math.PI)) * size,
    }));
    const groups = groupPoints(points, 52);
    const ids = groups.flatMap((g) => g.points.map((p) => p.id));
    assert.equal(ids.length, shops.length);
    assert.equal(new Set(ids).size, shops.length);
    const sorted = [...groups].sort((a, b) => a.x - b.x);
    sorted.forEach((a, i) => {
      for (let j = i + 1; j < sorted.length && sorted[j].x - a.x < 51; j++) {
        assert.ok(Math.hypot(a.x - sorted[j].x, a.y - sorted[j].y) >= 51, `two markers on top of each other at zoom ${zoom}`);
      }
    });
  }
});
