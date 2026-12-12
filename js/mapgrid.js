// Shops too close together to tell apart on the map, as one marker. Pure, so it can be tested with Node.

/**
 * Points ({x, y, ...}, in pixels on the whole world's map at one zoom) -> groups [{x, y, points}], each at the
 * middle of its points. Two groups are never nearer than apart pixels. They don't depend on what's in view,
 * so they stay put as the map moves.
 */
export function groupPoints(points, apart) {
  const cells = new Map(); // "column:row" -> the groups whose middle is in that square
  const at = (g) => `${Math.floor(g.x / apart)}:${Math.floor(g.y / apart)}`;
  const put = (g) => {
    const k = at(g);
    if (!cells.has(k)) cells.set(k, new Set());
    cells.get(k).add(g);
  };
  const nearest = (g) => {
    const [cx, cy] = [Math.floor(g.x / apart), Math.floor(g.y / apart)];
    let best = null;
    let bestD = apart;
    for (let x = cx - 1; x <= cx + 1; x++) {
      for (let y = cy - 1; y <= cy + 1; y++) {
        for (const other of cells.get(`${x}:${y}`) || []) {
          const d = Math.hypot(other.x - g.x, other.y - g.y);
          if (d < bestD) [best, bestD] = [other, d];
        }
      }
    }
    return best;
  };
  for (const p of points) {
    let g = { x: p.x, y: p.y, points: [p] };
    // Joining moves the middle, which can bring it up to another group: join that too.
    for (let other = nearest(g); other; other = nearest(g)) {
      cells.get(at(other)).delete(other);
      const n = g.points.length + other.points.length;
      g = {
        x: (g.x * g.points.length + other.x * other.points.length) / n,
        y: (g.y * g.points.length + other.y * other.points.length) / n,
        points: [...other.points, ...g.points],
      };
    }
    put(g);
  }
  return [...cells.values()].flatMap((set) => [...set]);
}
