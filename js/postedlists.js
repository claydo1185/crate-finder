// Tracklists DJs post where the app can't read them (Luke Una types his up and posts them as photos on
// Instagram, days after each Worldwide FM show), typed up from their posts and kept here, so they're
// in the app for everyone who follows the DJ. Each show links back to the post it's from.
//
// Adding one: a new entry in POSTED, newest first, with the show's date as the station gives it (London
// day), the post's link and its lines as the DJ wrote them, one "Artist - Title" a line (the usual way
// round where they wrote the title first, and names spelt as on the record, so they're found). Lines struck out in the post, and ones naming no record ("an
// edit of a Spanish library record"), are left out.

import { normalize } from "./match.js";

/** By DJ, by their name as followed: { name, shows: [{ date: "YYYY-MM-DD", post, name?, lines }] }. */
export const POSTED = [
  {
    name: "Luke Una",
    by: "Instagram",
    shows: [
      {
        date: "2026-12-09", post: "https://www.instagram.com/p/Dg5C066iI-t/",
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
        date: "2026-11-11", post: "https://www.instagram.com/p/Df_uaygiOls/",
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
        date: "2026-05-13", post: "https://www.instagram.com/p/DYrKJ7WCD8g/", // his sheet says 1st May: recorded before his honeymoon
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
        date: "2026-04-08", post: "https://www.instagram.com/p/DXQ9ZKYCDEv/",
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
        date: "2026-03-11", post: "https://www.instagram.com/p/DV-5gFACCgn/",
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
        date: "2026-02-11", post: "https://www.instagram.com/p/DU-jHRZiEyo/",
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
        date: "2026-01-14", post: "https://www.instagram.com/p/DTm21LrCNLW/",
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
];

/** "Artist - Title" lines as tracks: split at the first spaced dash. */
function tracksOf(lines) {
  return lines.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const at = l.indexOf(" - ");
    return at < 0 ? null : { artist: l.slice(0, at).trim(), title: l.slice(at + 3).trim() };
  }).filter(Boolean);
}

/**
 * The tracklists a DJ posted, as shows: [{id, date, name, url, posted, tracks}], newest first, or [] for a
 * DJ with none here. The DJ is known by name, however they're followed (Mixcloud, NTS or by name). Pure.
 */
export function postedShows(dj) {
  const who = normalize(dj?.name || "");
  const entry = who && POSTED.find((x) => normalize(x.name) === who);
  if (!entry) return [];
  return entry.shows.map((s) => ({
    id: `posted:${s.date}`, date: Date.parse(`${s.date}T12:00:00Z`),
    name: s.name || `${entry.name}'s tracklist`, url: s.post, posted: entry.by, tracks: tracksOf(s.lines),
  }));
}
