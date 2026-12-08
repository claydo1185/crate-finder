#!/usr/bin/env python3
"""Draw the app icons (a record on orange) as PNGs, with no image libraries."""
import math
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "icons"
BG = (226, 85, 43)
DISC = (27, 26, 23)
GROOVE = (52, 49, 44)
LABEL = (246, 243, 238)
DOT = (226, 85, 43)


def colour_at(x: float, y: float) -> tuple:
    r = math.hypot(x - 0.5, y - 0.5)
    if r < 0.022:
        return DISC
    if r < 0.075:
        return DOT
    if r < 0.15:
        return LABEL
    if r < 0.4:
        # a few grooves and a soft highlight across the disc
        if any(abs(r - g) < 0.004 for g in (0.2, 0.26, 0.32, 0.37)):
            return GROOVE
        shine = max(0.0, math.cos((math.atan2(y - 0.5, x - 0.5) - 0.8) * 2)) ** 8 * 0.18
        return tuple(min(255, int(c + 255 * shine)) for c in DISC)
    return BG


def png(size: int, path: Path, ss: int = 3) -> None:
    rows = []
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            acc = [0, 0, 0]
            for sy in range(ss):
                for sx in range(ss):
                    c = colour_at((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size)
                    for i in range(3):
                        acc[i] += c[i]
            row += bytes(int(v / (ss * ss)) for v in acc)
        rows.append(bytes(row))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
    data += chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b"")
    path.write_bytes(data)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for name, size in [("icon-192.png", 192), ("icon-512.png", 512), ("apple-touch-icon.png", 180)]:
        png(size, OUT / name)
        print("wrote", name)
