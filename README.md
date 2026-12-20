# Crate Finder

Walk into a record shop, tap it on the map, and see which of its records are on your Spotify playlists.

**App:** https://claydo1185.github.io/crate-finder/

It's a web app, so there's nothing to download from an app store. When a new version is out, the app
says so and offers to update when you next open it. On iPhone, open the link in Safari, tap
Share, then **Add to Home Screen**, and set it up from the new icon. It opens full screen like an app,
and it stays signed in. (Safari clears a site's saved data after 7 days of not opening it; Home Screen
apps keep theirs. The Home Screen app has its own sign-ins, separate from Safari's.)

**Giving it to a friend.** Add the email of their Spotify account in the
[Spotify dashboard](https://developer.spotify.com/dashboard) (Vinyl Sync → Settings → User Management, up to
5 people besides you), then send them the link. The app takes them through the rest, one thing to a screen:
Home Screen, Spotify, then their own free Discogs key. **Look around first** skips all that: the map, My shops
and the DJs work without it. Someone who isn't on the Spotify list is told so, with a message to send you.

## How it works

1. **Map.** Every record shop on OpenStreetMap, anywhere in the world (about 7,400), as you move around.
   They come with the app, so they're there straight away. Zoomed out, shops close together show as one
   record with how many; tap it to go in. Your shops, and ones whose stock the app can read, have a
   lime label and their name.
2. **Tap a shop.** The app finds its stock online: its Discogs shop, or its own webshop if that runs on
   Common Ground (see *Shops' own webshops* below). It looks for a link on the shop's website and checks
   likely names. If it isn't sure, it asks you ("Is this them?"). You can also paste a Discogs seller
   link or webshop address yourself. **Add to My shops** keeps it there, whether or not its stock was found;
   tap again to take it out. Only shops in My shops are checked together, searched and hunted for bargains.
3. **Check my playlists.** The app reads the shop's Discogs stock (newest first) and matches it against
   the songs in your Spotify playlists:
   - **On your playlists**: the record, or a single or EP of a song you play. "Another version of"
     means a different mix or edition of something you play.
   - **Artists you play**: other records by artists on your playlists.
   - Use the playlist chips to show only one playlist's matches. A chip's number is how many records
     from that playlist the shop has; playlists with only artist matches have no number. You can
     slide and tap them while the shop's stock is still loading: once you've touched them they stay
     in place, and new matches wait until your finger is off the screen.
   - **Wantlist**: **Include** (where it starts) also looks the shop's records up on your Discogs
     wantlist: **On your wantlist** shows the pressings you want first, then other pressings of the same
     record (same artist and title), saying which pressing your wantlist has. The **♥ Wantlist** chip
     shows only those. **Leave out** hides them; your choice is remembered for every shop. The wantlist
     is read from Discogs (a request per 100 records) and kept for an hour; ↻ reads it again. With
     **Recently added**, wantlist records sort by when you added them to your wantlist.
   - **Format**: vinyl (or just LP, 12", 10" or 7"), CD, cassette, or other formats (78s, DVDs and
     so on). Your choice is remembered for every shop.
   - **Sort by** recently added (when you added the song on Spotify), cost, year released (the year
     of that pressing, from Discogs), artist or title. Tap the ⇅ button to reverse the order. Copies of
     the same record are one row, cheapest first.
   - Tap a record for a big card to show the staff (label, catalogue number, condition, price).
   - **Tap a cover to hear it.** A 30-second preview from Deezer plays inside Crate Finder: the
     song from your playlist, or a track from the record (for artist matches and bargains). Tap the
     cover again to stop. Nothing to sign in to.
   - **Not on Deezer? It plays from YouTube.** Discogs keeps YouTube links on most records' pages,
     usually one per track, so the app plays that very track (or another from the record) in a small
     player above the tabs. On an iPhone, tap the video to start it. Tap the cover or × to stop. If the
     record's page has no video, the message offers a YouTube search instead. YouTube stops when the
     phone locks or you leave the app (iPhones and YouTube both block it in web apps), so the player has
     a **Spotify** button: it plays the full song on your Spotify app, which keeps going. For songs that
     aren't on Spotify there's the moon, **pocket mode**: the screen goes black apart from the video and stays
     on, so the song carries on while the phone's put away. Hold the button to go back.
   - **YouTube links open in Brave** on an iPhone that has it (the free Brave browser): it blocks YouTube's
     ads and, with Brave's **Settings → Media → Enable Background Audio** on, keeps playing with the phone
     locked. A web page can't see which apps a phone has, so the first YouTube link tries Brave; without it,
     YouTube opens in its own app from then on. **Settings → YouTube** has the switch.
   - **Full song on Spotify** (on the record's card): with Spotify Premium, it plays on your Spotify
     app without leaving Crate Finder; tap the cover to pause. Without Premium, or until you reconnect
     Spotify in Settings once, it opens the song in the Spotify app instead. Records that aren't from
     your playlists are looked up on Spotify when you open the card, so the button names the song it
     plays; it only searches when Spotify hasn't got the record.
   - **Is this a good price?** Once the stock is in, the app looks up the cheapest copy of each
     record on your playlists for sale anywhere on Discogs, and tags it **good price** (none cheaper),
     **fair price** or **pricey**. Discogs only tells apps the cheapest copy in any condition, and
     that's often a well-played one. So a copy can cost
     more and still be fair: by the postage you'd pay online, plus up to 60% for Mint, 40% for Near
     Mint or 15% for VG+. Condition means the record and its sleeve, whichever is worse: a Near Mint
     record in a VG+ sleeve gets the VG+ allowance, and one with no cover gets none (a generic or
     ungraded sleeve goes by the record). The card says what the cheapest copy costs, and when the
     condition made it fair, or the sleeve made it pricey.
   - **Played by your DJs**: records in the shop that DJs you follow played on their latest radio
     shows, each with who played it and when ("♫ Macca · 5 Dec"), and a chip for each DJ. A different
     mix of the track shows as "another version". The tracks come from the shows' tracklists on
     [NTS](https://www.nts.live) and [Mixcloud](https://www.mixcloud.com): each DJ's latest 30 shows,
     kept on your phone and checked for new shows every 6 hours. A tracklist names the track, not the
     record, so a record counts when it's named after a track they played (singles and 12"s often are);
     an EP with the track on it under another name won't show.
     **Charlie Bones** comes from Do!! You!!!'s track ID log ([doyoutrackid.com](https://doyoutrackid.com)),
     which lists every track the station plays: the app keeps what was played 9am–1pm London time on the
     last 30 weekdays, the breakfast show (a guest host's tracks count too). Those name the album as well,
     so an album of that name counts too ("Endtroducing....." for a DJ Shadow track). Past days are kept;
     today's and yesterday's are read again, as the log can still grow.
     You follow Macca and Shanti Celeste (NTS), Luke Una (Mixcloud) and Charlie Bones to start with;
     change them in **Settings → DJs you follow**, by pasting a link to an NTS show or a Mixcloud page
     (any doyoutrackid.com link adds Charlie Bones back), or typing a DJ's name.
     The **DJs** tab has everything they played. Tune between DJs on the dial and flick through their shows
     like records in a crate: each show's tracks, when in the show each one came (NTS says), the other shows
     it's been in, and whether one of your shops has the record. The green button plays a track on Spotify
     (found by its recording's code, ISRC, when NTS gives one, otherwise by name, as its row comes into
     view). The red one means it isn't there, and plays its YouTube video in the app: one listed on a Discogs
     release the track's on, or, with a free YouTube key from Google (**Settings → YouTube**, 100
     searches a day), one the app finds on YouTube itself, which is many more. Once there turns out to be
     none, the button fades and searches YouTube instead. **+** puts the song in one of your Spotify playlists.
     The first time, you pick which (or make a new one); after that one tap adds to the same playlist, and
     **Change** in the message moves it to another. A tick means it's already in one of your playlists: tap
     it to see which. The app only takes out songs it put in itself. Spotify asks you once to let Crate
     Finder change your playlists. The tab loads YouTube's player ahead, out of sight,
     because iPhones only let a tap start sound in a player that's already there: so songs start on the first
     tap. A video its owner only allows on YouTube is skipped for the song's next one. **Play all** plays a show on your Spotify app (Premium). **Non-stop** plays
     its songs in full from YouTube, one after another, carrying on while you use the rest of the app; the player
     shows which song it's on, with a button for the next. Each song's video is found while the one before plays,
     so the gap is about a second, and songs with no video are skipped. The songs aren't mixed together: Spotify,
     YouTube and Deezer all rule that out for apps (the NTS link plays the show as the DJ mixed it). **Sample**
     plays 30 seconds of each track. **All tracks** is one list to search and sort.
     **Paste a tracklist** for DJs who only post theirs on Facebook or Instagram, like Luke Una (his
     Mixcloud and Worldwide FM shows have none, and apps can't read Facebook or Instagram posts): copy
     the post, or a SoundCloud description, and paste it under their name in Settings. The app keeps the
     lines that look like "Artist – Title" (any dash) or "Title by Artist", leaves out numbers, times,
     bullets and emoji, and skips links, hashtags and chat. It says how many tracks it found before you
     save. A pasted tracklist counts as a show on the date it gives ("WWFM 11.11.26"), or the day you
     pasted it; **Forget pasted** removes them. Pasted 1001Tracklists and MixesDB pages work too (cue
     marks, "w/" and "ID - ID" lines are handled). 1001Tracklists can't be read by the app itself: it
     blocks automated reading.
     **Paste a mix's link** (Mixcloud, SoundCloud, YouTube, NTS or MixesDB) in the same box and the app
     looks for its posted tracklist: on the mix's own page (NTS's tracklist, or a Mixcloud or SoundCloud
     description; with a YouTube key, a video's description and comments) and on MixesDB, which can be
     searched by a mix's link. A Mix Machina set's link counts as its YouTube video's. When nobody has posted a
     tracklist it offers **Skim for Shazam** (below). SoundCloud's short share links can't be looked up in
     full. Leave a YouTube link in the box with a tracklist you paste, and its times play the set (below).
     **Find one show's tracks** (Settings → DJs) takes any one show's link: NTS, Worldwide FM, Mixcloud,
     SoundCloud or YouTube. An NTS or Worldwide FM page is followed to where its sound is (NTS gives its
     SoundCloud or Mixcloud copy; Worldwide FM's is found on its Mixcloud by name and date). A posted
     tracklist is saved under the show's DJ at once. The DJ is worked out from the show (an NTS host, a
     Mixcloud uploader who isn't a station, or the name in the title, like "Bear Winder | Planet Wax") and
     added to your DJs if they're new; tap the name on the bar to correct it.
     **ryser.id** comes next when nobody's posted a tracklist: it works out tracklists from the sound of sets (every
     day for big channels like Boiler Room's, and for sets people run there), and its public lookup is free. If it
     has the show, its tracks are saved under the DJ at once, with a link to the set's page on ryser.id (its rules
     ask for that); if it named less than all of it (10 or more minutes left), **Skim the rest** skims only the
     stretches it couldn't name. If it hasn't got the show, **Analyse on ryser.id** opens ryser.id with the show filled
     in: it works the show out on its own computers, with nothing playing on your phone (free for 60 minutes of sets
     a month, with a free account there). The app then looks the show up every 5 minutes or so while it's open, for up
     to 2 weeks, and saves the tracklist under the DJ when it's ready; "Waiting for ryser.id" lists those shows (**Stop**
     to give up on one). ryser.id's lookup has the sets people ran there and shared, so share yours there if it
     doesn't turn up. The same happens for a show's link pasted under one DJ.
     **Skim for Shazam** is the other choice, for when you can listen: nothing about it is silent. The show plays in its own site's player
     (Mixcloud's, SoundCloud's or YouTube's) on a bar above the tabs, so the rest of the app carries on, and
     it hears 6 seconds every 2 minutes: in a DJ set each track plays 4 to 6 minutes with blends either side,
     so a stop lands in the clear part of almost every track, and Shazam needs about 5 seconds of it. It
     starts at 0:30 (past the station's jingle) and leaves out the last half-minute. A 2-hour show takes
     about 8 minutes. Turn on **Auto Shazam** on your phone, near the speaker. With Shazam linked to Spotify
     (in Shazam's settings), what it finds lands in its **My Shazam Tracks** playlist; the app reads that
     every 10 seconds, saves the finds under the DJ, and jumps on
     past each song found (by its length). Finds arriving up to 20 minutes after the skim ends still count.
     Any other sound in the app pauses it. The app doesn't listen to the sound itself: recognition needs a
     song library, and the services that have one charge (sites like ryser.id or Setlist.ID do whole mixes
     that way, mostly paid).
     **Read from photos** reads a typed tracklist in photos, like Luke Una's Instagram carousels: save
     the photos (or screenshot them), tap it and pick them all. Tesseract (vendor/tesseract, about 6 MB,
     loaded the first time) reads them on the phone; coloured ink is faded so handwritten notes drop
     out, and the typed lines go into the paste box for you to check before saving.
     **MixesDB** ([mixesdb.com](https://www.mixesdb.com)) adds every DJ's sets from the last 2 years,
     found by their name (club nights, Essential Mixes, podcasts; "VA" pages left out). A set on the
     day of one of their shows is left out as the same show. Add a DJ by name or by their MixesDB
     category link. A DJ added by name is looked up on NTS too: if they have a show of their own
     there (named after them, or "… w/ Name"), they're followed through it.
     **YouTube**, with your own free key, adds a DJ's sets from the last 2 years when someone has posted the
     tracklist in the video's description or a comment (at least 3 lines with times, or a list under a
     "Tracklist" heading). It's looked up once a day by the DJ's full name (one of the day's 100 searches);
     a one-word name like Macca finds too many other people, so paste those sets' links. Mixes of a DJ's
     records by someone else and line-ups that don't say who played what are left out. On the DJs tab,
     **Play the set** plays it in the app, and a track's time plays the set from there, with the track it's
     on marked. The app can't work out the songs from the sound: YouTube's rules don't let apps have it, and
     it doesn't give them its own music credits. What YouTube says is read again or deleted within 30 days,
     as its rules ask.
     On a shop's page each section's heading stays pinned at the top while you scroll its records.
4. **Which shop should I go to?** My shops shows how many records from your playlists each shop
   has, with the best bet first, and how many your DJs played ("5 played by your DJs"). It shows the last
   counts straight away, and only reads a shop's stock again when it, your playlists, your DJs' shows or
   the format have changed. **Check all shops near you** (within 30 km) reads each shop's stock
   in turn; keep the screen open while it runs. Small shops take seconds; a 10,000-record shop about
   2 minutes the first time.

   **What's new.** A shop with records from your playlists that have come in since you last opened it
   says so in green ("2 new"), and **New from your playlists**, at the top, lists those shops, most first:
   tap one to open the shop on its **New** chip. It doesn't matter what read the stock (Check all shops,
   a bargain hunt or the shop's page): a record stays new until you open the shop. If Check all shops finds
   nothing new, it says so. On a shop's page, the **New** chip and the green **New** tag show the copies
   that came in since your last visit (a second copy of a record counts too). New means new to the app:
   the first time it reads a shop, nothing is new.

   **Search for records.** The box at the top of My shops finds a record in your shops: type an artist, title,
   label or catalogue number ("burial untrue", "hdblp002"). It searches the stock saved on your phone, so it's
   instant, asks Discogs nothing and works with no signal; shops never checked aren't searched (it says how many
   near you, and **Check all shops** reads them). Matches are grouped by shop, nearest first, cheapest copy first:
   tap a cover to hear it, a record for its card, or a shop's name to open it. It says how old each shop's
   stock is, since a record may have sold since.

   **Online shops**, below the shops you can walk into, are Discogs sellers with the most records from
   your wantlist (taken from Discogs' *Shop my wants* page in December 2026), most first, with how many
   of your wants each had then. They have no place on the map, so they aren't in *Check all shops* or
   the Bargains hunt near you: tap one to check its stock, or hunt its bargains from there. To add more,
   put an entry like the others in data/known-shops.json, with no `lat`/`lon` and its Discogs name.

5. **Bargains.** Finds records in shops near you that you could resell on Discogs for £50 or more profit
   (**Most money**, where it starts), or that are cheaper than every other copy for sale on Discogs, in
   great condition (**Best first**). Tap **Hunt for bargains**: the app reads each shop's stock, nearest
   first, and while it does, checks the prices of the records most likely to be bargains. Discogs only
   gives prices one record at a time (about one a second), so the order matters. Most money checks only
   records that could make the profit, dearest first (see below). Best first checks the copies listed
   longest ago first (their prices are the likeliest to be out of date), then the most wanted on
   Discogs, then the cheapest; rare records (more people want them than have them) get a look too. Bargains show up
   as they're found, and the hunt keeps going
   until every record worth a look is checked, or you tap **Stop hunting**; **Keep hunting** carries on
   later. It also carries on while you use the rest of the app, going after whatever you're doing there:
   the Bargains tab shows a pulsing dot while it hunts and a count of bargains you haven't seen, and a
   must-buy pops up as a message. If Discogs asks for a pause or the connection drops, the hunt waits
   (with a countdown) and carries on.
   **Pick the shops:** tap the **Shops** bar at the top and tick one or several (nearest first, each
   saying whether its stock has been read), then **Show N shops**. **All near you** goes back to every
   shop near you. Bargains remembers your pick, so a hunt in your shops carries on when you come back
   to the tab. The tag button on a shop's page opens Bargains for just that shop.
   - **Condition means the record and its sleeve**: a copy counts as the worse of the two, since buyers
     on Discogs look at both. A Near Mint record in a VG+ sleeve is a VG+ copy; one in a VG sleeve, or
     with no cover, isn't a bargain at all, and the hunt doesn't spend a price check on it. A generic
     sleeve, or one the shop didn't grade, goes by the record (singles mostly came in plain sleeves).
     Bargains show both grades under the price ("NM/VG+") and on the card.
   - **Genre**: show only bargains in one genre (Jazz, Electronic, Rock…), with how many each has. Shops'
     stock doesn't say a record's genre, so the app asks Discogs for each bargain's (one request, kept for
     six months): a hunt does it as it finds them. The hunt still checks every genre; the menu chooses what's
     shown, the Bargains tab's count and must-buy messages included.
   - **Must buy**: the whole card turns bright yellow, and in Best first must-buys come first. That's a
     Mint or Near Mint copy (record and sleeve) that's the cheapest on Discogs, of a record at least 50 people want, and at
     least two thirds as many want as have (so it's scarce for how wanted it is). Half as many is
     enough when it's the cheapest of 20 or more copies (records with lots for sale are ones lots of
     people have, jazz especially). A VG+ copy counts too when more people want the record than have it.
   - **Cheapest on Discogs**: copies in VG+ or better that are cheaper than every other copy for sale
     on Discogs, of at least 5. Discogs' "lowest price" includes the shop's own copy, so the app can't
     say how much cheaper. A webshop's copy isn't on Discogs, so for those it can: "12% less", and the
     next cheapest price. Webshops don't grade second-hand records: those are marked **Condition not
     listed**.
   - **Sort by: Most money** (where Bargains starts) is for records you could resell for a profit (£50 or
     more, or pick £20, £100 or £200). The hunt checks only records that could make it, dearest first, and
     the list has two parts:
     - **£50+ profit**: cheaper than every copy on Discogs by enough to make the target selling it there,
       after Discogs' fees (about 12%: its 9% selling fee and about 3% to take the payment). Only shops'
       own webshops can show this, because their copies aren't on Discogs, so Discogs' cheapest is someone
       else's. These are must-buys when at least 10 people want the record (or the count isn't in yet).
     - **Could make £50**: a Discogs shop's copy that's the cheapest on Discogs, priced at £31 or more.
       Discogs doesn't tell apps what the next copy costs, so each says what it would need to cost
       ("£50 if the next is A$191+"). Cheaper copies would need the next to cost over three times as
       much, which is a long shot, so the hunt skips them. Tap one, then **Check on Discogs**: the copies
       for sale, cheapest first, and the release page, whose statistics say what copies have sold for.
       (Neither is in Discogs' API.) At 19th Nervous Breakdown that's 46 records to check instead of 384.
     Amounts in other currencies show about how much they are in pounds (a fixed rate, December 2026).
   - **Why can't it say what a Discogs shop's copy would sell for?** Discogs' API has no sold prices, and
     its price guide is no help: on 15 records tested at 19th Nervous Breakdown, the cheapest copy for
     sale was anywhere from 16% to 99% of the guide (The Cab, "Whisper War": guide £288 for VG+, 14 copies
     for sale from £58).
   - **Sort by: Biggest discount** orders bargains by how far under Discogs' price guide they are, for
     their condition ("40% under guide"). The guide comes from past sales and needs an account with
     seller settings; the app asks for it only for the bargains listed, while you use this sort, and
     keeps it for a week. Bargains without a guide price (or a grade) come after.
   - **Why doesn't the price guide decide what's a bargain?** It runs far above real prices: on 30
     records tested, the cheapest copy for sale was typically under a third of the guide's figure, so
     it would call most records bargains. It's only good for comparing bargains with each other.
   Checked prices are kept for a week, so going back is instant and each hunt carries on where the last
   stopped. A bargain found on a price over a day old says when it was checked, and the next hunt checks
   it again first.

A shop's stock is saved on your phone for a week, so the second visit is instant. After 6 hours, the app
only fetches what's been listed since your last visit.

**Scan a record.** In a shop, tap **Scan** on the map (or the barcode button in My shops) and hold the
record's barcode in the frame. The app finds it on Discogs and gives a verdict: **One of yours** (a song on
your playlists is on it, or your DJs played it), **You want this** (it's on your wantlist), **You've got it**
(it's in your Discogs collection), and so on. Type the price on the sticker and its condition and the verdict
weighs that too: **Buy it**, **Too dear**, or **Buy to sell** when you'd make money selling it on Discogs.
On a slow connection it answers after 8 seconds with what it knows, says what it hasn't checked yet, and
updates when the rest comes in.
Below are which songs, which DJs, what the cheapest copy on Discogs costs and how many people want it. Tap
the cover to hear it, or **Not this one?** for other pressings. **Your pile** keeps the last 40.
Older records have no barcode: type the catalogue number or the name, or **Photograph the label** and
the app reads the number off it. Printed labels work best; handwritten and very ornate ones often won't read.
iPhones don't give web apps a barcode reader, so the app has its own (`js/barcode.js`). A barcode it can't
read for sure is left alone rather than guessed. Scanning needs your Discogs key, and works best with Spotify
connected.

**Shops' own webshops.** Some shops sell online through their own webshop rather than Discogs. If it
runs on [Common Ground](https://common-ground.io), a webshop platform for record shops (its pages say so
at the bottom), the app reads it like a Discogs shop: playlist matching, price checks and bargains all
work. In Sydney, Altered States, fanático, Record Store and RPM Records are linked this way. Each record
comes with its Discogs release, so prices are compared with Discogs as usual. New records count as Mint,
as on Discogs.

## First-time setup (about 2 minutes)

1. **Connect Spotify.** The app reads your playlists, and plays full songs on your Spotify app. Spotify lets apps read the songs in playlists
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
- **Previews** come from Deezer, because Spotify no longer gives new apps previews, and its
  in-browser player doesn't work on phones. (Apple's iTunes search sends iPhones to the Music app
  instead of answering.) Deezer's search runs in a sealed-off frame (`deezer.html`), with no way
  into Crate Finder's storage, because Deezer answers browsers only with a script. When Deezer has
  none, the record's videos come from its Discogs release (one request, kept for a month), checked
  with YouTube's oEmbed (dead and unembeddable links are skipped) and played in YouTube's
  privacy-enhanced player (youtube-nocookie.com), which the DJs tab loads when
  you open it. No YouTube script runs in Crate Finder itself.
- **Full songs** need Spotify Premium and a Spotify app that's awake: on an iPhone, open Spotify
  first if the app says so (iPhones put Spotify to sleep in the background).
- **Webshops don't grade second-hand records.** They can still be bargains, marked **Condition not
  listed** (look them over: they could be worn), but never must-buys, and a hunt checks graded copies
  first. Their Discogs release is on each record's own page (about 30 KB), so a hunt looks those up
  last, once every shop's stock is in: a few hundred pages for a big shop, once. Records the webshop
  hasn't matched to a Discogs release can't be price-checked at all.
- **Webshops on a shop's own domain** (like store.fanatico.au) work only once added to the app: to
  `OWN_DOMAINS` in `js/commonground.js` and to `connect-src` in `index.html`'s security policy (a test
  checks the two agree). Addresses ending in common-ground.io work for any shop.
- **Mixcloud lets free listeners jump ahead only about 6 times** (Mixcloud Premium removes the limit).
  After that a skim plays the show straight on, with Shazam still listening, and asks Mixcloud again
  every 10 minutes, so a Mixcloud show takes nearly its full length. The app plays NTS shows from their
  SoundCloud copy when there is one; SoundCloud and YouTube allowed every jump in tests. The app keeps
  to the limit: it's part of Mixcloud's music licences.
- Discogs stock can be in the shop's storage or already sold in person. The staff card has the
  catalogue number to ask about.

## Privacy

Everything runs in your browser. Your Discogs token and Spotify sign-in are stored in this browser's
local storage and sent only to Discogs and Spotify. When you tap a cover, the record's artist and
title are sent to Deezer's search to find the preview; if Deezer has none, YouTube is asked whether the
record's videos still play, and plays one in its privacy-enhanced player. Your DJs' shows are read from NTS, Mixcloud and
Do!! You!!!'s track ID log, which see only which shows or days are asked for; with a YouTube key, YouTube is
asked for sets by their names. A show's link you paste that has no posted tracklist is looked up on ryser.id
(the link only: nothing about you, and no cookies), and again every few minutes for a show you sent there. A shop's webshop is read straight from the
webshop, as your browser would; nothing about you is sent. (The Discogs token goes in the request address,
which Discogs supports, because sending it as a header makes browsers send twice as many requests.) There's no server, account or tracking.
When you scan a record, the camera's pictures and label photos are read on your phone and never sent anywhere:
only the barcode or catalogue number goes to Discogs. To say what you own and want, the app reads your Discogs
collection and wantlist. Songs are added to a Spotify playlist only when you tap **+**. Map tiles
and shop locations come from OpenStreetMap.

## For developers

Plain HTML, CSS and JavaScript modules. No build step. [Leaflet](https://leafletjs.com) 1.9.4 is
included in `vendor/` (BSD-2-Clause).

```
index.html            page shell
css/app.css           styles (light and dark)
js/app.js             screens: map, shop card, results, my shops, settings
js/match.js           matching Discogs listings to playlist songs and your wantlist (pure, tested)
js/price.js           "is this a good price?", bargains, must-buys and resale profit (pure, tested)
js/discogs.js         Discogs API and webshops: stock, users, rate limiting
js/commonground.js    reading Common Ground webshop pages (pure, tested)
js/spotify.js         Spotify sign-in (PKCE) and playlists, and adding songs to them
js/playlists.js       the + on a DJ's song: which playlist, what's already in one, changing your mind (partly tested)
js/barcode.js         reading a record's barcode from a camera picture (pure, tested)
js/scan.js            what a scanned record means to you: the verdict and its reasons (pure, tested)
js/scanview.js        The Scan screen: camera, label photos, the verdict, your pile
css/scan.css          its styles
js/ocr.js             reading tracklists and record labels in photos, with Tesseract
js/preview.js         30-second previews from Deezer, and the YouTube player when Deezer has none
js/pocket.js          pocket mode: a dark screen that stays on while a YouTube song plays
js/youtube.js         YouTube links from Discogs releases: picking the track's video (pure, tested)
js/mixlink.js         A mix's posted tracklist from its link: its own page, YouTube's comments, or MixesDB (tested)
js/crate.js           Your DJs' shows and songs, laid out for the DJs tab (tested)
js/djview.js          The DJs tab: the dial, the crate, a show's tracks, songs on Spotify
css/djs.css           Its styles
js/links.js           Spotify and YouTube links that open their apps (or Brave) directly on iPhones (pure, tested)
js/djs.js             DJs you follow: shows' tracklists from NTS, Mixcloud and Do!! You!!!'s track ID log, and sets on MixesDB and YouTube, as playlist-like tracks (tested)
deezer.html           sandboxed frame that runs Deezer's search (JSONP) for preview.js
js/ytsearch.js        finding a song's video, and a DJ's sets with what's written under them, on YouTube, with your own key
js/welcome.js         getting a new person going: Home Screen, Spotify, Discogs (partly tested)
css/welcome.css       its styles
js/shops.js           shop list, My shops, OpenStreetMap search, linking shops to Discogs or a webshop
js/shopcount.js       My shops' counts: a shop's records on your playlists, wantlist and DJs, a little at a time (pure, tested)
js/mapgrid.js         shops close together on the map, as one marker (pure, tested)
data/world-shops.json every record shop on OpenStreetMap (© OpenStreetMap contributors, ODbL)
data/known-shops.json shops already linked (so they show without an OpenStreetMap search), and online shops
tools/                find_discogs_links.py (link a city's shops), world_shops.py (the map's shops), make_icons.py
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

Get the world's record shops again, every month or two (after 60 days the app also looks for newer ones itself,
wherever you zoom in):

```bash
python3 tools/world_shops.py
```

Link the record shops in a new area (south, west, north, east):

```bash
DISCOGS_TOKEN=... python3 tools/find_discogs_links.py 51.45,-0.25,51.56,0.0 --city london,uk,"united kingdom"
```

South of the equator the area starts with a minus sign, so put `--` before it:

```bash
DISCOGS_TOKEN=... python3 tools/find_discogs_links.py --city sydney,australia,nsw -- -34.08,150.85,-33.68,151.35
```

It saves every music shop it finds. First it checks each shop's website for a Common Ground webshop,
and links that if there is one; if the webshop is on the shop's own domain, it warns that the domain
needs adding to the app (see *Limits*). It links a Discogs account only when the shop's website links to it,
or when the account's home page is the shop's website. It prints likely matches it isn't sure of; add
those with `--add osm=node/123 user=name` once you've checked them.

Not affiliated with Discogs, Spotify or Common Ground. Data from the Discogs API, Spotify Web API, shops' webshops and OpenStreetMap
(ODbL).
