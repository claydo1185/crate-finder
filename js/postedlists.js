// Tracklists DJs post where the app can't read them (Luke Una types his up and posts them as photos on
// Instagram, days after each Worldwide FM show), typed up from their posts and kept here, so they're
// in the app for everyone who follows the DJ. Each show links back to the post it's from.
//
// Some DJs post one record at a time instead (Bear Winder names the record in each reel's caption). Theirs
// is one running list rather than shows: an entry with `running` (its name) and `posts`, newest first,
// each with the day it went up, its link and the records it names.
//
// Adding one: a new entry in POSTED, newest first, with the show's date as the station gives it (London
// day; it's named as the station names its upload, "Luke Una // DD-MM-YY"), the cover of the station's upload of it for its sleeve (art: for Worldwide FM, the 640x640 picture
// of its Mixcloud upload "Luke Una // DD-MM-YY", from api.mixcloud.com/search/?q=luke%20una&type=cloudcast),
// the post's link and its lines as the DJ wrote them, one "Artist - Title" a line (the usual way
// round where they wrote the title first, and names spelt as on the record, so they're found). Lines struck out in the post, and ones naming no record ("an
// edit of a Spanish library record"), are left out.

import { normalize } from "./match.js";

/**
 * By DJ, by their name as followed: { name, by, shows: [{ date: "YYYY-MM-DD", art?, post, name?, lines }] }, or for
 * a running list { name, by, running, page, posts: [{ date, post, lines }] }.
 */
export const POSTED = [
  {
    name: "Luke Una",
    by: "Instagram",
    shows: [
      {
        date: "2026-12-09", art: "https://thumbnailer.mixcloud.com/unsafe/640x640/extaudio/f/0/6/f/616b-0c50-412c-b3a7-19ba9c353bfe", // the cover of Worldwide FM's upload of it
        post: "https://www.instagram.com/p/Dg5C066iI-t/",
        lines: `Sun Tan Club - One Day In Summer
The Circling Sun - Yard
Lani Hall - Love Song
Gato Barbieri - Maiden Voyage
Hard Meat - New Day
Lester Freeman and his Symphony Orchestra - Tre Minuti Per Un Assassinio
The Tropicals - Jamaican Love Song
Gasper-Lawal - Awon Ojise Oluwa
Jo Bisso - Odwa
Psychederek - Everything Settles
Earth Angel - Lost Children
Leon Thomas - Um, Um, Um
Adelhard Roidinger - Kontrabad (Joe Claussell Mix)
Sputnik - Mumakata
George Decimus - Sika
Sputnik - Sun King
Eagles Pray - Tonto's Drum
Jean-Luc Ponty - Savannah (Aroop Roy Rework)
Finn Rees - Feel the Sun
Skyrager - 2000 Years
Zanzibar Chanel - Contort Yourself
3 Kolor Pin - Running Man
Luke Una - Hush Hush Edit
Donato Dozzy - Astro
Radio Slave - Tankatan`,
      },
      {
        date: "2026-11-11", art: "https://thumbnailer.mixcloud.com/unsafe/640x640/extaudio/4/7/8/1/491e-e823-4205-8e6e-56b302a88a01", // the cover of Worldwide FM's upload of it
        post: "https://www.instagram.com/p/Df_uaygiOls/",
        lines: `Taxi Driver - Diary of a Taxi Driver
Lonnie Liston Smith - Astral Travelling
The Circling Sun - Flora and Fauna
Armand Lemal - Souffle
A Guy Called Gerald - Message to Black Youth
Flip Nunez - See You Later
Richie Havens - Inside of You
X-Press 2 - Don't Make Me Wait (hidden demo)
The Dramatics - In the Rain
Truth & Devotion - I Must See The Lord
Love Unlimited - Move Me No Mountain
Gene Dunlap - It's Just The Way I Feel
The Mighty Bop - Feeling Good
Képa - Doom Sunset Groove
Melodies of Love - SWM Ethno Jazz (unreleased)
Inta-City - Journey To The Sun (Daniele Baldelli & DJ Rocca Remix)
Syreeta - Tiki Tiki Donga
Only Child - U Bring Me Vibes
Jose Gonzalez - Tjomme (DJ Koze Remix)
Craven Area Disco - Tonight
Thompson Twins - The Saint (8th Street Dub)
Kerri Chandler - Inspiration
No Pain - It's Gonna Be Alright
K.C.Y.C. - Under Control
Underground Resistance - When Angels Speak
Kevin Yost - Fullfillment
Juan Atkins - Dimensions
Dizco - Crunchy Tune
Mary Mundi - Love Me Love Me (Patchouli Brothers Edit)
The Kay Gees - Latican Funk (Lukeuna Re-Edit)
N. Astaria - Telmo San`,
      },
      {
        date: "2026-08-12", art: "https://thumbnailer.mixcloud.com/unsafe/640x640/extaudio/f/0/6/2/efd8-dd00-480f-807b-49ac7d6fcfb3", // his sheet is headed 8th July, but the post (with a screenshot of "Luke Una // 12-08-26") is this show's
        post: "https://www.instagram.com/p/DcDUd_xiBQc/", // handwritten: a Ron Trent promo, a Moby cover on 7", and two lines too hard to read, are left out
        lines: `Yasuko Agawa - L.A. Night (Ambient Mix)
David Crosby - Orleans
David Crosby - I'd Swear There Was Somebody Here
Chêne Noir - La Musique Des Amants
Longineu Parsons - Spaced
Arthur Verocai - Dedicada A Ela
Curtis Mayfield - The Other Side Of Town
Rhein - Sacandole Brillo Al Piso
Roger Davy - Suspense Electronique
Photek - Modus Operandi
Jun Fukamachi - Sea Horse
The Blue Nile - Tinseltown In The Rain
Psychemagik - Amazing Grace
Iz & Diz - Mouth (Brad Peeps Remix For Friends)
A Tellurian Brothers - The Mars Probe
Candler - Touch (Red Rack'em Remix)
Block 16 feat. Jon Lucien - Morning Sun (Pepe Bradock Brad Deep Mix)
Musclecars - Euphoria
Nonna Fab - Eternal (A Deeper Dub)
Merle - Likes To Dance (Rulie Remix)
Masters At Work - Odyssey
Mither - Cos I Need It (Shutterz Mix)
Harold Heath - Can You Feel
Salsoul Orchestra - It's Good For The Soul (Rev. P Edit)
Luke Alessi - After Five
Stevie Wonder - Race Babbling
Ben Tankard - Eden (Una Edit)`,
      },
      {
        date: "2026-07-08", art: "https://thumbnailer.mixcloud.com/unsafe/640x640/extaudio/5/0/b/e/b9b0-c3a6-4cfd-bee5-96480769e662", // the cover of Worldwide FM's upload of it
        post: "https://www.instagram.com/p/DbfUaVLCAGw/", // handwritten, 3 hours: two lines with no title read (Alex Attias feat. Georgia Anne Muldrow, Chicken Lips) are left out
        lines: `Al Green - Simply Beautiful
Abdullah Ibrahim - Haji
O'Donel Levy - I Am, I Am
Juman - In The Fall Of The Year
The 4th Way - The Sun & Moon Have Come Together
Charles Earland - Journey Of The Soul
Tavares - Bad Times (Ashley Beadle Heavy Disco Edit)
Angela Bofill - Under The Moon And Over The Sky
Andre Solomko - Summer 79
Timmy Thomas - Why Can't We Live Together
Scott Grooves - E2-E4
Manchen feat. Jali Yankuba Conteh - Approaching The 3
Markway Swapper - Hush Hush Edit
Misa Negra - Spiritual Vibes (Afroboogie House Mix)
DJ Nature - Anna (LP Version)
Sounds Of Blackness - The Pressure
Frankie Knuckles - Lullaby (Luke Una Summer Edit)
Atjazz & Fred Everything - Conquest
Ron Trent - Electric Jungle
Emanuele Cisi - Pharoah's Message
Joaquin's Sacred Arts - Drummers Dub
Enzo Leep - Seoul (Giralda)
Street Corner Symphony - Memories Of Aphrodite`,
      },
      {
        date: "2026-05-13", art: "https://thumbnailer.mixcloud.com/unsafe/640x640/extaudio/e/3/8/6/cc59-809f-4ac5-999e-08fa100da170", // the cover of Worldwide FM's upload of it
        post: "https://www.instagram.com/p/DYrKJ7WCD8g/", // his sheet says 1st May: recorded before his honeymoon
        lines: `Terry Riley - Descending Moonshine Dervishes
Carl Craig - Meditation Four
Dave Grusin - Condor!
Karin Krog - We Could Be Flying
McCoy Tyner - Asante
Misha Panfilov - Meteor
Baden Powell & Vinicius De Moraes - Tristeza E Solidao
Los Caribos - Summertime
Hall & Oates - She's Gone
Jesse McFall and The Funk Elegant Orchestra - Thought You Ought To Know
Wendell Harrison - Take Time Out
Curtis Mayfield - You're So Good To Me
Nas - Life's A Bitch (Instrumental)
DJ Spinna - Untitled
Toto - Georgy Porgy
Roy Ayers - We Live In Brooklyn Baby (Instrumental)
Bobby Thorpe & Psychederek - A Little Emotion
Afrodesia - Deep Down In Zanzibar
Ozo - Anambra
Shy One - Liv Dis Ting (Belt Drives)
Sumbawanga - Yebo (Daneus Version)
Ground - Language Is Love
Richard Harcastle & Dave Thompson - The Spiral
Quando Quango - Genius
Hotline - Rock This House
Funky Chocolate - Deep Moods
Mr. Scruff ft. Nke - Giffin (Taken Re-edit Speechless Dub Mix)
Rhythm Plate - Lean
Kenny Larkin - Cirque De Soul
Warodjah - Zou's Journey (Fett Burger Mix)
Johnny Fiasco - Kalimba`,
      },
      {
        date: "2026-04-08", art: "https://thumbnailer.mixcloud.com/unsafe/640x640/extaudio/1/7/0/7/89ff-ec48-42d6-ab88-8a76e1cf2e34", // the cover of Worldwide FM's upload of it
        post: "https://www.instagram.com/p/DXQ9ZKYCDEv/",
        lines: `Singh Kaur - Peace Lagoon
Wampís of Guayabal & AboutFace - Los Bosquesinos (People of the Forests)
Kelan Phil Cohran & Legacy - White Nile
Arica - Heaven
Joe Henderson - Water
Stevie Wonder - If It's Magic
Nyron Higar - Estou Pensando Em Você (feat. Johanna)
Vivianne - Dizem por aí
The Stylistics - People Make the World Go Round
Dave Grusin - Condor!
Roy Williams Family - A Touch of Class
Mourning Light - 2001 Space Oddity
Isaac Hayes - Hung Up On My Baby
Peter Brown - For Your Love (DK Edit)
Melodies Of Love - SWM Beefa Edit
JE Movement - Ama Bad Girls
Patti Boulaye - You Stepped Into My Life
Johnson Products - Jumping Johnson
Danny Ward - Sunflowers In Dub (Deep Summer Mix)`,
      },
      {
        date: "2026-03-11", art: "https://thumbnailer.mixcloud.com/unsafe/640x640/extaudio/c/d/3/0/23cf-2476-4448-bc3c-9a1ba2d1e02b", // the cover of Worldwide FM's upload of it
        post: "https://www.instagram.com/p/DV-5gFACCgn/",
        lines: `Joe Claussell - Cry For Help
Warm Days - Sunrise (QB's Soweto Mix)
Stomu Yamash'ta & Come To The Edge - One Way
Eddie Harris - Space Commercial
Manu Dibango - Images De Famille
Yutaka - The Rest Of My Life
Hiroshi Sato - Night In L.A.
CAN - I'm Too Leise
Misha Panfilov - Meteor
Heikki Sarmanto and Greg Smith - Duke and Trane
Vinícius Cantuária - Dizem por aí
Kylyn/Kazumi Watanabe - I'll Be There
Madeline Bell - Love Is All
Metropolis - Everytime I See Him
Ashford & Simpson - Stay Free (Joe Claussell 12" Mix)
The Alan Parsons Project - The Voice (Joe Claussell Extended Version)
Ashley Beedle - Railroad Man
Charles Webster and Thabo Tonick - Flame
Satoshi Tomiie and Arnold Jarvis - And I Loved You
Blaze - Love Remains The Same (Louis Vega Remix)
49th Floor - Night Passage (Bongo Mix)
DJ Nature - One
Jon Da Silva - Hush Hush
Rhoda Scott - Molybdenum
Lou Courtney - 911`,
      },
      {
        date: "2026-02-11", art: "https://thumbnailer.mixcloud.com/unsafe/640x640/extaudio/6/9/8/8/6393-e7ff-41ae-9f77-a1f0246e8654", // the cover of Worldwide FM's upload of it
        post: "https://www.instagram.com/p/DU-jHRZiEyo/",
        lines: `SAB - Menou
Madhya - La Grande Porte Rouge et Or
Morgan Sheppard Project - Seven Pillars of Wisdom
Armand Lemal - Souffle (Pt.2)
Jacmelina - Es Pas Per Res
Pierre Barouh - Un Hombre y una Mujer
Crazy P - If Life Could Be This Way
Flaire - Winter's Gone
Lil Louis & The World - Insecure
Lalah Hathaway - Baby Don't Cry (Crybaby Club Version)
Craig T. Cooper - Quality Time
Odyssey - Our Lives Are Shaped By What We Love
Cecilia Angeles - Climax (Our First Day Of Love)
Rice & Beans Orchestra - Love Is On My Mind
The Willow Band - Willow Man
Al Kent - One Day Happiness
Kraftwerk - Neon Lights
Beres Hammond - Comin' At You
Terry And Deep South - Trying To Get By
Ron Base Jam - 8 Bit Slowdown
Theo Parrish - Dan Ryan
DJ Nature - Yeah (Groove Express)
Luke Una - South Korean Acid Bump (Hush Hush Edit)
Jon Da Silva - Sun Brings Joy
DJ Nature - Eternal Winter
DJ Food - Peace (Harvey's 30 Something Mix)
The Sound Experience - You Know What I Am`,
      },
      {
        date: "2026-01-14", art: "https://thumbnailer.mixcloud.com/unsafe/640x640/extaudio/9/e/7/9/c42e-b22e-48f6-a035-8bf2e39758ad", // the cover of Worldwide FM's upload of it
        post: "https://www.instagram.com/p/DTm21LrCNLW/",
        lines: `Hariprasad Chaurasia - Mukti
CY Timmons - Nowhere
Lily Rae Grant - Poison Ivy
Ian M. Hale - I've Got Those Feelings
Leon Thomas - The Creator Has A Master Plan
Hubert Eaves III - Slow Down
Kenny Rankin - Berimbau
Keni Burke - Risin' To The Top (Acoustic Edit)
Ralf Moufang, Elastic Headache - Still On My Mind
The Voices Of East Harlem - Can You Feel It (Part II)
Paradise Stars - Dancing To The Groove
Quiet Storm - Only You (Long Version)
The Bam Jam Band - Would You Believe In Me
Sue Roberson - Too Hot To Trot
Walter Jackson - Good To See You
E.T. Webster - My Music
Idjut Boys - Hush Hush Edit
Rick Moore - You Know What I Am`,
      },
    ],
  },
  {
    name: "Bear Winder",
    by: "Instagram",
    running: "Bear Winder Insta",
    page: "https://www.instagram.com/bear_winder/",
    posts: [
      { date: "2026-12-19", post: "https://www.instagram.com/reel/DhI4gGKBAFX/", lines: "Chewy/Simms - Love Everlasting" },
      { date: "2026-12-14", post: "https://www.instagram.com/reel/Dg7MEchuaTg/", lines: "The Klubb Kidz - Don't Wanna Hurt You" },
      { date: "2026-11-27", post: "https://www.instagram.com/reel/DgPOTfNIZpO/", lines: "Underground Solution - Release The Pressure" },
      { date: "2026-11-20", post: "https://www.instagram.com/reel/Df9SwJJKNVZ/", lines: "Highrise - Lost N Found EP" },
      { date: "2026-11-11", post: "https://www.instagram.com/reel/Dfm6mPEKgk7/", lines: "Everything But The Girl - Driving (Masters At Work Dub)" },
      { date: "2026-10-19", post: "https://www.instagram.com/reel/DerpThBKM6m/", lines: "Cerrone - Love In C Minor (MDZ Love Sequence)" },
      { date: "2026-10-15", post: "https://www.instagram.com/reel/Dehgsufiuum/", lines: "K-Lone - Bad\nDub Masters - Pump Up The Volume" },
      { date: "2026-10-06", post: "https://www.instagram.com/reel/DeKN5kLKz5F/", lines: "Debbie Pender - Movin On (Industry Standard Pirate Dub)" },
      { date: "2026-09-18", post: "https://www.instagram.com/reel/DdbF-tmqkEQ/", lines: "Loose ft. Yolanda Reynolds - About You\nGroove Connection 2 - Club Lonely" },
      { date: "2026-08-24", post: "https://www.instagram.com/reel/DccCl_1CN6_/", lines: "Danny J Lewis - Inside Out" }, // her premiere play of it, posted by him
      { date: "2026-08-17", post: "https://www.instagram.com/reel/DcJmsFbKyYU/", lines: "Max Lessig - Thinkin'" },
      { date: "2026-08-05", post: "https://www.instagram.com/reel/Dbp2SxYqo0f/", lines: "Moné - Movin' (Jazz-N-Groove Flavour)" },
      { date: "2026-07-22", post: "https://www.instagram.com/reel/DbGkvYPKCCh/", lines: "Key To Life ft. Sabrina Johnston - Forever (2 High's Full On Vocal Mix)" },
      { date: "2026-07-18", post: "https://www.instagram.com/reel/Da8PauHKKHs/", lines: "Y Tribe - Baby (You Bring Me Up) (Kensal Rise Speed Mix)" },
      { date: "2026-06-04", post: "https://www.instagram.com/reel/DZLHqi5qBhW/", lines: "Voices - Can You See The Light? (Kings Of Tomorrow Remix)" },
      { date: "2026-05-19", post: "https://www.instagram.com/reel/DYh1CMEKui1/", lines: "Groove Chronicles - Don't Need Nobody\nPJ Statham - One More Time" },
    ],
  },
];

/** "Artist - Title" lines as tracks: split at the first spaced dash. */
function tracksOf(lines) {
  return lines.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const at = l.indexOf(" - ");
    return at < 0 ? null : { artist: l.slice(0, at).trim(), title: l.slice(at + 3).trim() };
  }).filter(Boolean);
}

const noon = (day) => Date.parse(`${day}T12:00:00Z`);

/** A show's name as its station gives its upload: "Luke Una // 12-08-26". */
const showName = (dj, day) => `${dj} // ${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(2, 4)}`;

/**
 * The tracklists a DJ posted, as shows: [{id, date, name, url, posted, tracks}], newest first, or [] for a
 * DJ with none here. The DJ is known by name, however they're followed (Mixcloud, NTS or by name). A running
 * list is one show, dated by its latest post, with running: true, linking to their page; each of its tracks
 * has the day it was posted (added) and the post. Pure.
 */
export function postedShows(dj) {
  const who = normalize(dj?.name || "");
  const entry = who && POSTED.find((x) => normalize(x.name) === who);
  if (!entry) return [];
  if (entry.running) {
    if (!entry.posts.length) return [];
    return [{
      id: "posted:running", date: noon(entry.posts[0].date), name: entry.running, url: entry.page, posted: entry.by, running: true,
      tracks: entry.posts.flatMap((p) => tracksOf(p.lines).map((t) => ({ ...t, added: noon(p.date), post: p.post }))),
    }];
  }
  return entry.shows.map((s) => ({
    id: `posted:${s.date}`, date: noon(s.date),
    name: s.name || showName(entry.name, s.date), url: s.post, posted: entry.by, tracks: tracksOf(s.lines), ...(s.art ? { art: s.art } : {}),
  }));
}
