# Two map websites, in the style of Apple Maps and Google Maps

[**Apple style**](https://maplab-a.pages.dev), [**Google style**](https://maplab-g.pages.dev)

![The website in the style of Apple Maps](apple-style/public/preview.jpg)

![The website in the style of Google Maps](google-style/public/preview.jpg)

Full websites on open data: one in the style of Apple Maps on the web, one in the style of Google Maps on the web.
Search, place pages, results, directions with turns and a preview of the drive, guides to 371 landmarks in 3D, satellite,
globe, street photos, travel time, measuring, saved places, sharing, printing. Light and dark, wide and on a phone,
English and Greek.

Made with [Vite](https://vite.dev) and [MapLibre](https://maplibre.org), without a framework, without a server of its own.
The sites are not made or approved by Apple or Google, and no logo, map or picture of theirs is in them. The letters
and icons of the Google look are the ones that Google itself gives away under open licences.

## Start

```sh
npm install && npm run build   # once, in the folder above
cd sites && npm install
npm run apple            # http://127.0.0.1:5201
npm run google           # http://127.0.0.1:5202
npm run build            # → dist/apple-style, dist/google-style
```

Each folder in `dist/` is a whole website. It also opens as a file: double click its `index.html`. The first load is about
0.6 MB, plus the map itself.

## Put one online

Upload its folder in `dist/` anywhere that serves files, for example `npx wrangler pages deploy dist/apple-style`. Before that:

1. Read [what the free services allow](#what-the-free-services-allow). They are right for a small site.
2. Write your own address into `vite.config.js` of the site: a shared link needs it to show its picture.
3. Write `VITE_CONTACT=you@example.com` into a file `.env.local` beside this one. The page "Privacy" then shows it. The
   routing service asks every website for an e-mail address of the people who run it.

`shared/papers/_headers` holds the rules for the server, as Cloudflare Pages and Netlify read them. The page may load from
the services it names and from nowhere else. Search engines are asked to stay away, because the free services allow few
visitors: take that line out when you run your own.

A map can also stand inside another page: "Share", then "Embed a map" in the Google style, gives the line for it.

## What is where

| Folder | What it holds |
|---|---|
| `apple-style/`, `google-style/` | What one sees: `index.html`, `main.js`, `style.css` |
| `shared/app.js` | What both can do, without how it looks. A site listens: `app.on('place results trip', …)` |
| `shared/live.js` | Every question to a free service: search, addresses, hours, photos, weather |
| `shared/places.js` | What comes up while someone types: 50,000 well-known places from a list of our own, `places.tsv.gz` |
| `shared/letters.js` | How names are compared: accents, hyphens and apostrophes don't matter |
| `shared/map.js` | The map and what lies over it: satellite, trains, cycle ways, hills, street photos, globe |
| `shared/trip.js` | Ways with stops, times, turns, things to avoid |
| `shared/kinds.js` | The groups of places: restaurants, museums, pharmacies |
| `shared/address.js` | The address of the page says what it shows, so links and the back button work |
| `shared/papers/` | What a public site needs: the page about sources and privacy, licences, rules for the server |
| `shared/parts/` | Copies of the map styles and of the kit in [`ui/`](../ui). Don't edit them here, see "Make it again" |

`createApp({ look, container, start })` in `main.js` starts everything; `start` is the first view, for example
`{ center: [2.3522, 48.8566], zoom: 13 }`. In the console of the page `app` is there to try things:
`app.search('museums')`, `app.directions({ to })`, `app.layers.set({ kind: 'hybrid' })`.

## Sharp satellite pictures

The free ones are sharp in France, for example, and in the United States, but blurred in Greece. With a key of a
provider, for example MapTiler, they are sharper. Its free plan is for trying out and for private use, and wants its logo
on the map; a company needs a paid one. Put this in a file `.env.local` beside this one and build again:

```sh
VITE_SATELLITE=https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}?key=YOUR_KEY
VITE_SATELLITE_SIZE=512
VITE_SATELLITE_CREDIT=© MapTiler
```

`VITE_SATELLITE_SIZE` is the size of a tile in pixels, 256 or 512, as the provider names it.

The key can be read by anyone who opens the page. Limit it to your own address in the settings of the provider.

## What the free services allow

They ask for no key. `shared/live.js` leaves a second between two questions to the same service, and leaves a service alone
that refuses, but only for each visitor: the limits are for **all visitors of a site together**. With more than a few of them, run your own and change the addresses
at the top of that file and in `shared/papers/_headers`.

| Service | Gives | What it allows |
|---|---|---|
| [Nominatim](https://nominatim.org) of OpenStreetMap | Search with the Return key, addresses, hours, phones | **Read its [usage policy](https://operations.osmfoundation.org/policies/nominatim/) first.** At most one question a second for all visitors together, never while someone types, OpenStreetMap named. It can be closed to a site at any time |
| [OSRM and Valhalla](https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/) of FOSSGIS | Directions, travel time | About ten questions a minute for all visitors, no busy sites, a link to [report mistakes](https://www.openstreetmap.org/fixthemap), an e-mail address of the people who run the site |
| [Open-Meteo](https://open-meteo.com/en/terms) | Weather, air | Free for sites that earn nothing: no adverts, no subscriptions |
| [OpenFreeMap](https://openfreemap.org), [Mapterhorn](https://mapterhorn.com/attribution) | The map, the hills | No limit, their names on the map |
| [VersaTiles](https://versatiles.org), [USGS](https://www.usgs.gov) | Satellite | No limit, as good as they can |
| Wikipedia, Wikimedia Commons | Texts and photos | About 200 questions a minute for each visitor, maker and licence beside each photo |
| [Panoramax](https://panoramax.fr) | Photos from the street | Maker and licence beside each photo |

Suggestions while someone types ask nobody. They come from a list that is part of the site, made from
[Wikidata](https://www.wikidata.org) and [Natural Earth](https://www.naturalearthdata.com), and from the names on the map in sight.
Search as you type has no free service: Photon's public server is for very occasional searches and refuses some addresses.

No free source has traffic, ratings or reviews. Timetables are free from [Transitous](https://transitous.org/api/), but only
for open source projects that earn nothing, so the sites show lines and stations and no departures. They leave out what they
do not know and invent nothing. There are no accounts: saved places stay in the browser.

## Make it again

| What | Command |
|---|---|
| The newest map styles, landmarks and kit from the folder above | `npm run parts`, before every start and build by itself |
| Texts and photos of the landmarks, from Wikipedia | `npm run guides`, or `node tools/guides.mjs parthenon` for one |
| The list of well-known places, from Wikidata and Natural Earth | `npm run places` |
| Icons that the kit does not have | `node tools/icons.mjs` |
| The check: every button in every state, wide and on a phone, and the main flows | `npm run build && npm test` |
| What comes up for some letters | `node tests/places.mjs "new yo"` |
| Both sites online, with the live services | `node tests/online.mjs https://one.example https://two.example` |
| Pictures of many states, to look at | `node tests/look.mjs tests/scenes.json` |
| The main flows in Firefox and in Safari's engine, once in `tests`: `npm install --no-save playwright && npx playwright install firefox webkit` | `node tests/engines.mjs` |
| The same in Apple's own browser engine, on a Mac, with the live services | `swiftc -O tests/webkit.swift -o /tmp/webkit && /tmp/webkit dist tests/scenes.json /tmp/pictures` |

The check answers for the services from `tests/answers.json.gz`, so it asks them nothing. On one computer it takes some
minutes; several share it with `SHARD=1 SHARDS=8 node tests/run.mjs`. New questions land in `tests/out/missing-1.json`;
`node tests/answers.mjs tests/out/missing-1.json` asks them once and keeps the answers.

## Whose work it is

Sites and kit: our own, under the [MIT licence](../LICENSE). MapLibre (BSD), uqr (MIT). Icons: Phosphor (MIT), Material Symbols (Apache 2.0). Letters:
Google Sans Flex and Roboto (OFL), on Apple devices the letters of the system. The texts of the licences are in `shared/papers/licences`. Every built site
brings them along. Well-known places: Wikidata (CC0) and Natural Earth (public domain). Texts about landmarks: Wikipedia
(CC BY-SA 4.0). Some landmark models: Yannick Simon (CC0).

The map must name OpenStreetMap, OpenMapTiles, OpenFreeMap and Mapterhorn: the line at the bottom right does.
Photos show their maker and licence, texts link to Wikipedia. Keep both.
