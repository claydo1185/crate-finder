#!/usr/bin/env python3
"""Save every record shop OpenStreetMap knows about to data/world-shops.json, so the map has them all at once.

    python3 tools/world_shops.py              # ask OpenStreetMap (a minute or three)
    python3 tools/world_shops.py answer.json  # or use an answer you've already got

One request for the whole world. Run it every month or two: after 60 days the app starts asking OpenStreetMap
for new shops itself, wherever you zoom in. Places that only sell instruments, going by their name, are left
out. Standard library only.
"""
from __future__ import annotations

import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data" / "world-shops.json"
UA = "CrateFinder/1.0 (+https://github.com/claydo1185/crate-finder)"
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
QUERY = '[out:json][timeout:170];nwr["shop"="music"]["name"];out center tags qt;'
INSTRUMENTS = re.compile(r"guitar|gitar|piano|klavier|drum|violin|geige|luthier|instrument|karaoke|ktv\b", re.I)
RECORDS = re.compile(r"record|vinyl|disc|disk|disq|platt|schall|skiv|plade|plaat|\bcds?\b|\blps?\b", re.I)


def ask() -> dict:
    data = urllib.parse.urlencode({"data": QUERY}).encode()
    for attempt in range(4):
        url = OVERPASS[attempt % 2]
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers={"User-Agent": UA}), timeout=200) as res:
                return json.load(res)
        except Exception as err:  # busy, most likely
            print(f"{urllib.parse.urlsplit(url).netloc}: {err}", file=sys.stderr)
            time.sleep(15 * (attempt + 1))
    sys.exit("OpenStreetMap is too busy just now. Try again later.")


def row(el: dict) -> list | None:
    """[id ("n123"), name, lat, lon, website, address], without the empty ones at the end."""
    t, at = el.get("tags", {}), el.get("center", el)
    name = t.get("name", "").strip()
    if not name or "lat" not in at:
        return None
    if INSTRUMENTS.search(name) and not RECORDS.search(name) and not t.get("music"):
        return None
    street = " ".join(filter(None, [t.get("addr:street"), t.get("addr:housenumber")]))
    out = [f"{el['type'][0]}{el['id']}", name, round(at["lat"], 5), round(at["lon"], 5),
           (t.get("website") or t.get("contact:website") or "").strip(), ", ".join(filter(None, [street, t.get("addr:city")]))]
    while out[-1] == "":
        out.pop()
    return out


def main() -> None:
    body = json.loads(Path(sys.argv[1]).read_text()) if len(sys.argv) > 1 else ask()
    shops = sorted(filter(None, map(row, body["elements"])), key=lambda s: (s[2], s[3]))
    if len(shops) < 5000:
        sys.exit(f"Only {len(shops)} shops: that can't be all of them, so nothing was saved.")
    lines = ",\n".join(json.dumps(s, ensure_ascii=False, separators=(",", ":")) for s in shops)
    OUT.write_text(f'{{"updated":"{body["osm3s"]["timestamp_osm_base"][:10]}","shops":[\n{lines}\n]}}\n')
    print(f"{len(shops)} shops, {OUT.stat().st_size / 1000:.0f} KB")


if __name__ == "__main__":
    main()
