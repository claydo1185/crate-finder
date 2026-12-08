#!/usr/bin/env python3
"""Find the Discogs shops of record stores in an area and add them to data/known-shops.json.

    DISCOGS_TOKEN=... python3 tools/find_discogs_links.py 59.25,17.9,59.40,18.2

The area is south,west,north,east. For each music shop OpenStreetMap knows about there:
  0. see if the shop's website is a Common Ground webshop (or has one at shop.<its domain>):
     that has the shop's whole stock, and the app reads it like a Discogs shop ("cg:<host>");
  1. look for a discogs.com/seller/... or /user/... link on the shop's own website;
  2. try likely usernames (shop name, web address) and keep an account only if its
     Discogs home page is the shop's website, or it's in the same city and sells records.
Every shop is saved (so the app can show the area instantly); links are saved only when found on
the shop's website or confirmed by the account's home page. Weaker guesses are only
printed, so you can check them and add them with --add osm=node/123 user=name.
Standard library only. Discogs allows 60 requests a minute; this waits between requests.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KNOWN = ROOT / "data" / "known-shops.json"
UA = "CrateFinder/1.0 (+https://github.com/claydo1185/crate-finder)"
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
DISCOGS_LINK = re.compile(r"discogs\.com/(?:[a-z]{2}/)?(?:seller|user|shop)/([A-Za-z0-9._-]+)", re.I)
NOT_USERS = {"profile", "settings", "sell", "mywants", "login"}


def get(url: str, headers: dict | None = None, data: bytes | None = None, timeout: int = 30):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def overpass_shops(bbox: str, osm_file: str | None = None) -> list[dict]:
    s, w, n, e = bbox.split(",")
    query = f'[out:json][timeout:60];nwr["shop"="music"]({s},{w},{n},{e});out center tags;'
    for url in [None] if osm_file else OVERPASS:
        try:
            if osm_file:
                body = json.loads(Path(osm_file).read_text())
            else:
                body = json.loads(get(url, data=urllib.parse.urlencode({"data": query}).encode(), timeout=120))
        except (urllib.error.URLError, ValueError, TimeoutError) as exc:
            print(f"  {url}: {exc}", file=sys.stderr)
            continue
        shops = []
        for el in body.get("elements", []):
            tags = el.get("tags") or {}
            centre = el.get("center") or el
            if not tags.get("name") or "lat" not in centre:
                continue
            shops.append({
                "osm": f"{el['type']}/{el['id']}", "name": tags["name"],
                "lat": round(centre["lat"], 6), "lon": round(centre["lon"], 6),
                "website": tags.get("website") or tags.get("contact:website") or "",
                "city": tags.get("addr:city") or "",
            })
        return shops
    sys.exit("OpenStreetMap search failed on every server; try again in a minute.")


def site_domain(url: str) -> str:
    if not url:
        return ""
    if not re.match(r"^[a-z]+://", url, re.I):
        url = "http://" + url
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def ascii_fold(text: str) -> str:
    return unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode()


def guesses(name: str, website: str) -> list[str]:
    compact = re.sub(r"[^A-Za-z0-9]", "", ascii_fold(name))
    domain = site_domain(website)
    stem = domain.split(".")[0] if domain else ""
    no_records = re.sub(r"records?$", "", compact, flags=re.I)
    out, seen = [], set()
    for g in [domain, compact, stem, f"{stem}records", f"{compact}Records", no_records, f"{no_records}-records"]:
        if g and len(g) >= 3 and g.lower() not in seen:
            seen.add(g.lower())
            out.append(g)
    return out


class Discogs:
    def __init__(self, token: str):
        self.token = token
        self.last = 0.0

    def user(self, name: str) -> dict | None:
        wait = 1.1 - (time.time() - self.last)
        if wait > 0:
            time.sleep(wait)
        self.last = time.time()
        url = f"https://api.discogs.com/users/{urllib.parse.quote(name)}"
        for attempt in range(4):
            try:
                return json.loads(get(url, {"Authorization": f"Discogs token={self.token}"}))
            except urllib.error.HTTPError as exc:
                if exc.code == 404:
                    return None
                if exc.code == 429 and attempt < 3:
                    time.sleep(20)
                    continue
                if exc.code == 401:
                    sys.exit("Discogs didn't accept the token (DISCOGS_TOKEN).")
                raise
        return None


def website_links(website: str) -> list[str]:
    if not website:
        return []
    try:
        html = get(website, timeout=20).decode("utf-8", "replace")
    except Exception:  # noqa: BLE001 - any failure just means no links
        return []
    found = []
    for name in DISCOGS_LINK.findall(html):
        if name.lower() not in NOT_USERS and name not in found:
            found.append(name)
    return found


def webshop(website: str) -> str | None:
    """The shop's Common Ground webshop ("cg:<host>"), if its website is one or has one at shop.<domain>."""
    domain = site_domain(website)
    if not domain:
        return None
    base = website if website.startswith("http") else f"https://{website}"
    # Plain http too: some domain forwarders' https is too old for Python to connect to.
    for url in dict.fromkeys([base, re.sub(r"^https:", "http:", base), f"https://shop.{domain}"]):
        try:
            # Some shops' domains only forward their home page to the webshop: follow that first.
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=20) as resp:
                host = (urllib.parse.urlparse(resp.geturl()).hostname or "").lower()
            req = urllib.request.Request(f"https://{host}/catalogue/releases", headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=20) as resp:
                body = resp.read().decode("utf-8", "replace")
        except Exception:  # noqa: BLE001 - not there
            continue
        if host and "item-tile" in body:  # a record in its catalogue
            return f"cg:{host}"
    return None


def check(shop: dict, discogs: Discogs, city_words: list[str]) -> tuple[list[str], list[str], str]:
    """Returns (confirmed usernames, possible usernames, how). A webshop's "username" is "cg:<host>"."""
    domain = site_domain(shop["website"])
    found = webshop(shop["website"])
    if found:
        host = found[3:]
        if not host.endswith(".common-ground.io"):
            print(f"  ! {shop['name']}: its webshop is on its own domain. The app can only read it once https://{host} "
                  "is in connect-src in index.html and in OWN_DOMAINS in js/commonground.js.", file=sys.stderr)
        return [found], [], "its own webshop (Common Ground)"
    confirmed, possible = [], []
    for name in website_links(shop["website"]):
        user = discogs.user(name)
        if user and user.get("num_for_sale", 0) > 0:
            confirmed.append(user["username"])
    if confirmed:
        return confirmed, [], "link on the shop's website"
    for name in guesses(shop["name"], shop["website"]):
        user = discogs.user(name)
        if not user or user.get("num_for_sale", 0) == 0:
            continue
        home = site_domain(user.get("home_page") or "")
        location = ascii_fold(user.get("location") or "").lower()
        if domain and home and (home == domain or home.endswith("." + domain)):
            confirmed.append(user["username"])
        elif any(w in location for w in city_words):
            possible.append(f"{user['username']} ({user.get('location')}, {user.get('num_for_sale')} for sale)")
    return confirmed, possible, "Discogs home page is the shop's website" if confirmed else ""


def load_known() -> dict:
    if KNOWN.exists():
        return json.loads(KNOWN.read_text())
    return {"shops": []}


def save_known(known: dict) -> None:
    known["updated"] = time.strftime("%Y-%m-%d")
    known["shops"].sort(key=lambda s: s["name"].lower())
    KNOWN.parent.mkdir(exist_ok=True)
    KNOWN.write_text(json.dumps(known, ensure_ascii=False, indent=1) + "\n")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("bbox", nargs="?", help="south,west,north,east")
    ap.add_argument("--city", default="stockholm,sweden,sverige",
                    help="words a Discogs location must contain to count as nearby (comma separated)")
    ap.add_argument("--osm-file", help="use a saved OpenStreetMap (Overpass JSON) answer instead of asking")
    ap.add_argument("--add", nargs=2, metavar=("osm=TYPE/ID", "user=NAME"),
                    help="add a link you've checked yourself, using an OSM id from an earlier run")
    args = ap.parse_args()
    known = load_known()
    by_osm = {s.get("osm"): s for s in known["shops"]}

    if args.add:
        osm = args.add[0].split("=", 1)[1]
        user = args.add[1].split("=", 1)[1]
        if osm not in by_osm:
            sys.exit(f"{osm} isn't in {KNOWN.name} yet; run an area search that includes it first.")
        shop = by_osm[osm]
        if user not in shop["discogs"]:
            shop["discogs"].append(user)
        shop["how"] = "checked by hand"
        save_known(known)
        print(f"Linked {shop['name']} to {user}.")
        return

    if not args.bbox:
        ap.error("give an area (south,west,north,east) or --add")
    token = os.environ.get("DISCOGS_TOKEN")
    if not token:
        sys.exit("Set DISCOGS_TOKEN first (a personal token from discogs.com/settings/developers).")
    discogs = Discogs(token)
    city_words = [w.strip().lower() for w in args.city.split(",") if w.strip()]

    shops = overpass_shops(args.bbox, args.osm_file)
    area = [float(x) for x in args.bbox.split(",")]
    if area not in known.setdefault("areas", []):
        known["areas"].append(area)  # the app won't ask OpenStreetMap again for shops inside these
    print(f"{len(shops)} music shops in that area.\n")
    for shop in shops:
        entry = by_osm.get(shop["osm"])
        if entry and entry.get("discogs"):
            print(f"  = {shop['name']}: already linked to {', '.join(entry['discogs'])}")
            continue
        confirmed, possible, how = check(shop, discogs, city_words)
        # Every shop is saved (linked or not) so the app can draw this area without OpenStreetMap.
        entry = entry or {}
        entry.update({k: v for k, v in shop.items() if k != "city"})
        entry["discogs"] = confirmed
        if how:
            entry["how"] = how
        if shop["osm"] not in by_osm:
            known["shops"].append(entry)
            by_osm[shop["osm"]] = entry
        if confirmed:
            print(f"  + {shop['name']}: {', '.join(confirmed)} ({how})")
        elif possible:
            print(f"  ? {shop['name']} [{shop['osm']}]: maybe {'; '.join(possible)}")
        else:
            print(f"  - {shop['name']}: no Discogs shop found")
        save_known(known)


if __name__ == "__main__":
    main()
