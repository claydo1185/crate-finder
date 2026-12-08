# Crate Finder

Walk into a record shop, tap it on the map, and see which of its records are on your Spotify playlists.

**App:** https://claydo1185.github.io/crate-finder/

It's a web app, so there's nothing to download from an app store. When a new version is out, the app
says so and offers to update when you next open it. On iPhone, open the link in Safari, tap
Share, then **Add to Home Screen**, and set it up from the new icon. It opens full screen like an app,
and it stays signed in. (Safari clears a site's saved data after 7 days of not opening it; Home Screen
apps keep theirs. The Home Screen app has its own sign-ins, separate from Safari's.)

## How it works

1. **Map.** Record shops come from OpenStreetMap. Shops whose Discogs shop is known show as a record
   with their name.
2. **Tap a shop.** The app finds its Discogs shop, by looking for a link on the shop's website and
   checking likely usernames. If it isn't sure, it asks you ("Is this them?"). You can also paste a
   Discogs seller link yourself.
3. **Check my playlists.** The app reads the shop's Discogs stock (newest first) and matches it against
   the songs in your Spotify playlists:
   - **On your playlists**: the record, or a single or EP of a song you play. "Another version of"
     means a different mix or edition of something you play.
   - **Artists you play**: other records by artists on your playlists.
   - Use the playlist chips to show only one playlist's matches. A chip's number is how many records
     from that playlist the shop has; playlists with only artist matches have no number. You can
     slide and tap them while the shop's stock is still loading: once you've touched them they stay
     in place, and new matches wait until your finger is off the screen.
   - **Format**: vinyl (or just LP, 12", 10" or 7"), CD, cassette, or other formats (78s, DVDs and
     so on). Your choice is remembered for every shop.
   - **Sort by** recently added (when you added the song on Spotify), cost, year released (the year
     of that pressing, from Discogs), artist or title. Tap the ⇅ button to reverse the order. Copies of
     the same record are one row, cheapest first.
   - Tap a record for a big card to show the staff (label, catalogue number, condition, price).
   - **Tap a cover to hear it.** With Spotify Premium, the song from your playlist (or the album, for
     artist matches) plays on your Spotify app without leaving Crate Finder; tap the cover again to
     pause. Without Premium, or until you reconnect Spotify in Settings once, a tap opens the song
     in Spotify instead. The card has a **Play on Spotify** button too.
   - **Is this a good price?** Once the stock is in, the app looks up the cheapest copy of each
     record on your playlists for sale anywhere on Discogs, and tags it **good price** (none cheaper),
     **fair price** or **pricey**. Discogs only tells apps the cheapest copy in any condition (prices by
     condition need an account set up to sell), and that's often a well-played one. So a copy can cost
     more and still be fair: by the postage you'd pay online, plus up to 60% for Mint, 40% for Near
     Mint or 15% for VG+. The card says what the cheapest copy costs, and when the condition made it fair.
4. **Which shop should I go to?** My shops shows how many records from your playlists each shop
   has, with the best bet first. **Check all shops near you** (within 30 km) reads each shop's stock
   in turn; keep the screen open while it runs. Small shops take seconds; a 10,000-record shop about
   2 minutes the first time.

A shop's stock is saved on your phone for a week, so the second visit is instant. After 6 hours, the app
only fetches what's been listed since your last visit.

## First-time setup (about 2 minutes)

1. **Connect Spotify.** The app reads your playlists, and plays a song on your Spotify app when you tap a cover. Spotify lets apps read the songs in playlists
   you made or collaborate on, but not ones you only follow (it answers "Forbidden"). To include a
   playlist you follow, save a copy as your own: on your phone, open it in Spotify, tap **⋯** →
   **Add to other playlist** → **New playlist**. Settings lists the playlists you follow, with these
   steps, and new playlists are ticked automatically.
2. **Discogs token.** Discogs asks every user of an app like this for their own key:
   [discogs.com/settings/developers](https://www.discogs.com/settings/developers) → **Generate new token**
   → paste it into the app. It's kept only in your browser.
3. **Pick playlists.** All your own playlists are ticked to start with.

## Limits worth knowing

- **Discogs shows apps only a shop's newest 10,000 listings.** For bigger shops (Snickars has about
  32,000) the app says so; older stock isn't checked.
- **Speed.** Discogs allows 60 requests a minute, and each returns 100 records. A 10,000-record shop
  takes about 2 minutes the first time. Matches appear as soon as they're found, and after that the
  shop is instant. If Discogs asks for a pause, the app says so and carries on by itself.
- **Spotify Development Mode.** The Spotify app ("Vinyl Sync") is in Development Mode, so only the
  Spotify accounts added under *User Management* in the
  [Spotify dashboard](https://developer.spotify.com/dashboard) can sign in (up to 5).
- **Playing songs** needs Spotify Premium and a Spotify app that's awake: on an iPhone, open Spotify
  first if the app says so (iPhones put Spotify to sleep in the background). Spotify no longer gives
  new apps 30-second previews, so there's no way to play songs inside Crate Finder itself.
- Discogs stock can be in the shop's storage or already sold in person. The staff card has the
  catalogue number to ask about.

## Privacy

Everything runs in your browser. Your Discogs token and Spotify sign-in are stored in this browser's
local storage and sent only to Discogs and Spotify. (The Discogs token goes in the request address,
which Discogs supports, because sending it as a header makes browsers send twice as many requests.) There's no server, account or tracking. Map tiles
and shop locations come from OpenStreetMap.

## For developers

Plain HTML, CSS and JavaScript modules. No build step. [Leaflet](https://leafletjs.com) 1.9.4 is
included in `vendor/` (BSD-2-Clause).

```
index.html            page shell
css/app.css           styles (light and dark)
js/app.js             screens: map, shop card, results, my shops, settings
js/match.js           matching Discogs listings to playlist songs (pure, tested)
js/discogs.js         Discogs API: stock, users, rate limiting
js/spotify.js         Spotify sign-in (PKCE) and playlists
js/shops.js           shop list, OpenStreetMap search, linking shops to Discogs
data/known-shops.json shops already linked to Discogs (so they show without an OpenStreetMap search)
tools/                find_discogs_links.py (link a city's shops), make_icons.py
```

Run the tests (Node 20+):

```bash
node --test
```

Run it locally:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open http://127.0.0.1:8000. Spotify sign-in only works from addresses registered in the Spotify
app's settings. For local testing you can put `{"discogsToken": "...", "spotifyAccessToken": "...",
"spotifyExpiresAt": <ms>}` in `dev-config.json`, which is git-ignored and only read on 127.0.0.1.

Link the record shops in a new area (south, west, north, east):

```bash
DISCOGS_TOKEN=... python3 tools/find_discogs_links.py 51.45,-0.25,51.56,0.0 --city london,uk,"united kingdom"
```

South of the equator the area starts with a minus sign, so put `--` before it:

```bash
DISCOGS_TOKEN=... python3 tools/find_discogs_links.py --city sydney,australia,nsw -- -34.08,150.85,-33.68,151.35
```

It saves every music shop it finds. It links a Discogs account only when the shop's website links to it,
or when the account's home page is the shop's website. It prints likely matches it isn't sure of; add
those with `--add osm=node/123 user=name` once you've checked them.

Not affiliated with Discogs or Spotify. Data from the Discogs API, Spotify Web API and OpenStreetMap
(ODbL).
