<img src="https://raw.githubusercontent.com/humanlike-co/humanlike-maps/main/docs/logo.png" width="96" height="96" alt="Humanlike Maps logo" />

# Humanlike Maps: Apple Maps and Google Maps styled tiles and UIs

Free, open source map styles and map UI components for [MapLibre GL JS](https://maplibre.org/maplibre-gl-js/docs/) and
OpenStreetMap that feel like Apple Maps or Google Maps. In light and dark, with 370 landmarks in 3D. No API key, no
account, no bill.

[**Try the map**](https://humanlike-co.github.io/humanlike-maps/) ·
[**Try the UI kit**](https://humanlike-co.github.io/humanlike-maps/ui/) ·
[**Apple Maps style website**](https://maplab-a.pages.dev) ·
[**Google Maps style website**](https://maplab-g.pages.dev)

![Tower Bridge in London in 3D, on the left in the Apple Maps style, on the right in the Google Maps style](docs/pictures/both.webp)

> An independent project. It is not made, approved or sponsored by Apple or Google, and has none of their maps, data or
> logos in it. Their names only say what the looks remind you of.

- **370 landmarks in 38 cities and regions.** Badges from afar, 3D models from close.
- **Shops that stand on their roofs.** Signs and dots, and a map that follows the hand, both measured on Apple Maps.
- **Small.** 57 KB over the network, on top of MapLibre GL JS.
- **Free tiles.** Without a key or a limit, also for business.

| What you get                                            | In short                                                                                                       |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| [Map tiles in three styles](#map-styles)                | `cupertino` in the style of Apple Maps, `material` in the style of Google Maps, `minimal` for your own content |
| [370 landmarks in 3D](#3d-landmarks)                    | The Acropolis, the Eiffel Tower, Tower Bridge and more in 38 cities and regions, with round badges             |
| [Places as signs and dots](#places-as-signs-and-dots)   | Shops, cafés and museums on the roofs of their houses, thinned out the way Apple Maps does it                  |
| [A map UI kit](#map-ui-kit)                             | Pins, place cards, search, directions, turn by turn guidance, clusters, badges and buttons, in both looks      |
| [Two complete map websites](#two-complete-map-websites) | One in the style of Apple Maps on the web, one in the style of Google Maps on the web, ready to build and host |

## Quick start

```sh
npm install https://github.com/humanlike-co/humanlike-maps/releases/download/v1.1.0/humanlike-maps-1.1.0.tgz maplibre-gl
```

That is the file of the [latest release](https://github.com/humanlike-co/humanlike-maps/releases). It is not on npm yet.

```js
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { createMap } from 'humanlike-maps'

maplibregl.setWorkerUrl(workerUrl)

const map = createMap(maplibregl, {
  container: 'map', // the id of an element that has a height
  center: [23.7262, 37.9716],
  zoom: 15.7,
  pitch: 58,
})
```

MapLibre 6 wants to know where its worker file is. The two lines with `workerUrl` say it in Vite. In webpack and Next.js
one line takes their place, and [MapLibre's guide](https://maplibre.org/maplibre-gl-js/docs/#esm) has the other bundlers:

```js
maplibregl.setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).toString())
```

With `maplibre-gl@5` you need neither.

You get a normal MapLibre map, so everything in [its guide](https://maplibre.org/maplibre-gl-js/docs/) works: markers,
popups, routes and your own data.

Without a build step, a few script tags are enough:

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/maplibre-gl@5/dist/maplibre-gl.css" />
<div id="map" style="height: 480px"></div>
<script src="https://cdn.jsdelivr.net/npm/maplibre-gl@5/dist/maplibre-gl.js"></script>
<script src="https://cdn.jsdelivr.net/gh/humanlike-co/humanlike-maps@1/dist/humanlike-maps.min.js"></script>
<script>
  // 'cupertino' in the style of Apple Maps, 'material' in the style of Google Maps
  HumanlikeMaps.createMap(maplibregl, { container: 'map', look: 'material', center: [2.344, 48.8561], zoom: 14 })
</script>
```

<details>
<summary>In React</summary>

```jsx
import { useEffect, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { createMap } from 'humanlike-maps'

maplibregl.setWorkerUrl(workerUrl)

export function CityMap() {
  const container = useRef(null)

  useEffect(() => {
    const map = createMap(maplibregl, { container: container.current, center: [23.7262, 37.9716], zoom: 15 })
    return () => map.remove()
  }, [])

  return <div ref={container} style={{ height: 480 }} />
}
```

</details>

## Map styles

|                                               | Light                                                                                   | Dark                                                                                       |
| --------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **cupertino**<br />in the style of Apple Maps | ![Free Apple Maps style for MapLibre, light, Paris](docs/pictures/cupertino-light.webp) | ![Free Apple Maps style for MapLibre, dark mode, Paris](docs/pictures/cupertino-dark.webp) |
| **material**<br />in the style of Google Maps | ![Free Google Maps style for MapLibre, light, Paris](docs/pictures/material-light.webp) | ![Free Google Maps style for MapLibre, dark mode, Paris](docs/pictures/material-dark.webp) |
| **minimal**<br />quiet, for your own data     | ![Minimal light map style for MapLibre, Paris](docs/pictures/minimal-light.webp)        | ![Minimal dark map style for MapLibre, Paris](docs/pictures/minimal-dark.webp)             |

Change the look while the map is open:

```js
import { setLook } from 'humanlike-maps'

setLook(map, { look: 'material', theme: 'dark' })
```

`material` is made for the letters of [Roboto](https://fonts.google.com/specimen/Roboto). Load them on your page in the
weights 400, 500 and 700, otherwise it uses those of the device.

### Options

`createMap` takes these, and every option of MapLibre's own `Map`.

| Option      | Default       | What it does                                                                                                                        |
| ----------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `look`      | `'cupertino'` | `'cupertino'`, `'material'`, `'minimal'` or [your own colours](#your-own-colours)                                                   |
| `theme`     | `'auto'`      | `'light'`, `'dark'`, or `'auto'` to follow the device                                                                               |
| `lang`      | `'en'`        | Language of the names, such as `'de'`. `'local'` shows the names people use there                                                   |
| `places`    | `true`        | Pins of restaurants, museums, stations and so on. `'signs'` shows them [as signs and dots](#places-as-signs-and-dots)               |
| `landmarks` | `true`        | Badges and 3D models. `false`, or an object with [options](#3d-landmarks). Off in `minimal`                                         |
| `buildings` | `true`        | Houses that rise when the map is tilted. `false`, or `{ color }`                                                                    |
| `tiles`     | OpenFreeMap   | Other tiles in the [OpenMapTiles schema](https://openmaptiles.org/schema/): their TileJSON, or an address with `{z}/{x}/{y}`        |
| `evenDrag`  | `true`        | A tilted map follows the hand evenly and glides on [as on Apple Maps](#a-map-that-follows-the-hand). `false` for MapLibre's own way |

### Your own colours

A look is a plain list of colours. Copy one and change what you like:

```js
import { createMap, looks } from 'humanlike-maps'

const mine = { ...looks.minimal.light, water: '#cfe6f5', park: '#dcefd5' }
createMap(maplibregl, { container: 'map', look: mine, theme: 'light' })
```

A colour can also change with the zoom level: `land: { 4: '#dfecb9', 12: '#f5f4eb' }`. All names are in
[index.d.ts](src/index.d.ts), all values in [looks.js](src/looks.js).

## Places as signs and dots

![Thessaloniki from the side in the Apple Maps style: shops, cafés and banks stand as round signs with their names on the roofs, all others are small dots](docs/pictures/places.webp)

```js
const map = createMap(maplibregl, {
  container: 'map',
  center: [22.9472, 40.6327],
  zoom: 16.8,
  pitch: 60,
  places: { as: 'signs', onClick: ({ name, at }) => console.log(name, at) }, // or only 'signs'
})
```

A few places carry a sign with their name, as large in the distance as in front. All others are small dots in the colour
of their kind. Both stand on the roof of their house, and what lies behind a taller house is not there. Four times a
second, also while the map moves, it is decided anew who carries a sign: the more important place first, each where it
finds room. The same view always shows the same signs, whichever way you came to it. Your own markers have the right
of way: signs and dots make room for them.

We took the rules and the sizes from the real Apple Maps, side by side in 17 views of five cities: there we counted 612
names, here it is 629.

`addPlaces(map)` gives you the object behind it, with `visible()`, `at(point)`, `update(options)`, `settled()` and
`remove()`. It also takes over the places of your own style, when their pictures are named like `pin|cafe|#f58220`:
`addPlaces(map, { layer: 'my-places' })`.

This is for `cupertino` and your own looks with round pins, in MapLibre GL JS 5 and 6. `material` and other libraries
keep their pins.

### A map that follows the hand

On a tilted map, MapLibre keeps the spot under your finger. The farther away you take hold of it, the faster the map runs
off. Apple Maps moves the ground evenly instead, wherever your finger is, and lets it glide on when you let go.
`createMap` does the same:

| Pulled by 100 pixels at zoom 16, tilted by 60 degrees | Far away | In the middle | Near |
| ----------------------------------------------------- | -------- | ------------- | ---- |
| Humanlike Maps                                        | 91 m     | 91 m          | 91 m |
| MapLibre alone                                        | 166 m    | 91 m          | 63 m |

For a map you make yourself, there is `evenDrag(map)`. It needs MapLibre GL JS 5 or 6.

## 3D landmarks

![Eight landmarks as 3D models on the map: the Parthenon, the Eiffel Tower, the Statue of Liberty, the Colosseum, Big Ben, the Golden Gate Bridge, the Taj Mahal and the Sydney Opera House](docs/pictures/landmarks.webp)

They are part of `createMap`. You can also put them on any other MapLibre map:

```js
import { addLandmarks } from 'humanlike-maps'

const landmarks = addLandmarks(map, {
  filter: ({ area }) => area === 'Paris',
  onClick: ({ name }) => console.log(name),
})

landmarks.flyTo('eiffel')
```

| Option    | Default             | What it does                                                              |
| --------- | ------------------- | ------------------------------------------------------------------------- |
| `as`      | goes with the look  | `'models'` with badges, or flat grey `'drawings'`                         |
| `filter`  | all of them         | Which ones to show                                                        |
| `onClick` | flies there         | What a click on a badge does. `false` for nothing                         |
| `theme`   | goes with the style | `'light'` or `'dark'`                                                     |
| `lang`    | goes with the style | Language of the names                                                     |
| `url`     | jsDelivr            | Where the folder [`landmarks/`](landmarks) lies, if you serve it yourself |
| `animate` | `true`              | `false` lets models appear at once                                        |

You get back an object with `ready`, `list()`, `flyTo(id)`, `update(options)`, `visible()`, `settled()` and `remove()`.
Only the landmarks in sight are loaded, about 40 KB each.

<details>
<summary>All places with landmarks</summary>

New York 37, Paris 31, London 27, Athens 26, Berlin 25, San Francisco 25, Delhi 21, Istanbul 21, Corfu 20, Rome 20, Crete 18, Thessaloniki 18, Nicosia 15, Paphos 15, Toulouse 15, Limassol 10, Washington 4, Igoumenitsa 2, and one each in Agra, Barcelona, Chambord, Chicago, Dubai, Giza, Marseille, Mont-Saint-Michel, Moscow, Nîmes, Pisa, Salisbury, Seattle, Shanghai, Singapore, St. Louis, Sydney, Taipei, Tokyo and Toronto.

</details>

### Landmarks for your own city

[`tools/landmark-maker/`](tools/landmark-maker) makes them with one command. It finds the famous buildings of a city, takes
their outlines from OpenStreetMap, and lets Claude shape each one after a free photo. Thirty landmarks cost 13 to 46 cents
and take 2 to 5 minutes. It also works without Claude, where volunteers have drawn a lot in 3D.

```sh
cd tools/landmark-maker
pip install -r requirements.txt
python3 city.py Lisbon --half
```

Look at the pictures before you publish them. Where a free photo exists, about 7 of 10 are recognised at once.

## Map UI kit

![The map UI kit on four phones: a place card in the Apple Maps style, directions in the Google Maps style, turn by turn guidance and search in dark mode](docs/pictures/ui.webp)

One script and one stylesheet with everything that lies on a map, in the style of Apple Maps or of Google Maps. It works
on any MapLibre map, with our styles or without.

```js
import MapUI from 'humanlike-maps/ui'
import 'humanlike-maps/ui.css'

const ui = MapUI({ map, maplibre: maplibregl, look: 'apple' }) // or 'google'
ui.pins([{ name: 'Paper Boat Coffee', kind: 'cafe', at: [23.7312, 37.9768], hours: 'Mo-Su 08:00-20:00' }], {
  onpick: (place) => ui.panel(ui.card(place)),
})
```

- **Places:** cards for shops, restaurants, hotels, museums and stations, pins with icons, prices, photos or numbers,
  clusters, search with suggestions, lists of results
- **Ways:** several routes to choose from, by car, on foot, by bicycle or by metro, with traffic, lanes, turns, guidance
  and arrival
- **Badges:** metro lines, road numbers, speed limits, opening hours, stars, weather
- **Tools:** how far you get in 5, 10 or 15 minutes, measuring, heights along a way, map layers, deliveries

[**See every part at work, with its code**](https://humanlike-co.github.io/humanlike-maps/ui/), and read
[the guide of the kit](ui/README.md). The photos in the picture have [these makers](docs/ui/photos/CREDITS.md).

## Two complete map websites

| [In the style of Apple Maps](https://maplab-a.pages.dev)                                                                        | [In the style of Google Maps](https://maplab-g.pages.dev)                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| [![A map website in the style of Apple Maps, showing Athens](sites/apple-style/public/preview.jpg)](https://maplab-a.pages.dev) | [![A map website in the style of Google Maps, showing Athens](sites/google-style/public/preview.jpg)](https://maplab-g.pages.dev) |

Search, place pages, directions with a preview of the drive, guides to the landmarks, satellite, globe, street photos,
travel time, saved places and printing. Light and dark, wide and on a phone, in English and Greek. Plain JavaScript on
free services, without a server of its own: build it, and put the folder anywhere.
[The code and how to start it](sites/README.md).

## Works with

Every look is also a ready style file, for anything that reads MapLibre styles:

```
https://cdn.jsdelivr.net/gh/humanlike-co/humanlike-maps@1/styles/cupertino-light.json
```

The others are `cupertino-dark`, `material-light`, `material-dark`, `minimal-light` and `minimal-dark`.

| Library                                  | Look and pins | Landmarks | 3D  | Example                                     |
| ---------------------------------------- | ------------- | --------- | --- | ------------------------------------------- |
| MapLibre GL JS 2.4 to 6                  | yes           | yes       | yes | [plain.html](examples/plain.html)           |
| Mapbox GL JS 1.13, the last free version | yes           | yes       | yes | [mapbox.html](examples/mapbox.html)         |
| Leaflet 1.9, with MapLibre inside        | yes           | yes       | no  | [leaflet.html](examples/leaflet.html)       |
| OpenLayers 10, with ol-mapbox-style      | yes           | no        | no  | [openlayers.html](examples/openlayers.html) |

Pins and cards of the UI kit on a map: [ui.html](examples/ui.html).

React, Next.js, Vue, Svelte and Angular work too, as it is a normal MapLibre map. MapLibre Native for iOS and Android
reads the same style files. We have not tested it there yet.

From MapLibre GL JS 5.20 on, the names are in the letters of the device. Everywhere else they are in Noto Sans.
`createMap` picks the right one. When you make a style yourself, say it:

```js
import { style } from 'humanlike-maps'

const germanAtNight = style('cupertino', { theme: 'dark', lang: 'de', fonts: 'noto' })
```

## Compared with Google Maps, Apple MapKit JS and Mapbox

|                     | Humanlike Maps | Google Maps JavaScript API    | Apple MapKit JS                | Mapbox GL JS        |
| ------------------- | -------------- | ----------------------------- | ------------------------------ | ------------------- |
| Key                 | none           | API key and a billing account | a token that your server gives | access token        |
| Free maps           | no limit       | 10,000 a month                | 250,000 a day                  | 50,000 a month      |
| After that          | free           | $7.00 for 1,000               | not listed                     | $5.00 for 1,000     |
| Serve it yourself   | yes            | no                            | no                             | no                  |
| Open source         | yes, MIT       | no                            | no                             | not since version 2 |
| Traffic and reviews | no             | yes                           | in part                        | traffic             |

First paid step for web maps, read on 28 December 2026 on the pages of
[Google](https://developers.google.com/maps/billing-and-pricing/pricing), [Apple](https://developer.apple.com/maps/web/)
and [Mapbox](https://www.mapbox.com/pricing). If you need live traffic, ratings or a contract, take one of them.

## Questions

### Is there a free Google Maps alternative without an API key?

Yes, this is one. The map data is from [OpenStreetMap](https://www.openstreetmap.org), the tiles come from
[OpenFreeMap](https://openfreemap.org) without a key or a limit, and `material` gives them the look people know from
Google Maps.

### How do I get the Apple Maps style on my own website?

Use the look `cupertino`, as in the [quick start](#quick-start). It is a free Apple Maps style for MapLibre, with round
landmark badges and 3D models. For the panels and buttons too, add the [UI kit](#map-ui-kit) with `look: 'apple'`.

### May I use it in a commercial product?

Yes. The code and styles are under the MIT licence, and the map services allow it. Leave the credits in the corner of the
map, OpenStreetMap asks for that.

### What does it cost, and who runs it?

Nothing, and nobody promises that it is always there. The map comes from three free services: tiles from
[OpenFreeMap](https://openfreemap.org), hills from [Mapterhorn](https://mapterhorn.com) and landmarks from
[jsDelivr](https://www.jsdelivr.com). OpenFreeMap lives on donations.

### Can I host the map tiles myself?

Yes. `tiles` takes your own tiles, and `landmarks: { url }` the address of a copy of [`landmarks/`](landmarks).
OpenFreeMap explains
[how to run it on your own server](https://github.com/hyperknot/openfreemap/blob/main/docs/self_hosting.md).

### Does it have directions, search and satellite pictures?

The [UI kit](#map-ui-kit) shows directions and search, and can ask free public services for them. The
[two websites](#two-complete-map-websites) also have satellite pictures and photos from the street. There is no live
traffic and there are no reviews, because no free source has them.

The public services are for small sites. [Nominatim](https://operations.osmfoundation.org/policies/nominatim/), which
finds places, allows one question a second for all visitors of a site together and none while someone types.
[FOSSGIS](https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/), which finds the way, allows about ten a
minute. For more, run your own: [the guide of the kit](ui/README.md#live-answers-from-free-services) says how to name it.

### Is my city in it?

The map is the whole world. The 370 landmarks are in the places above, and everything beyond them is as good as
OpenStreetMap is there. Where a house has no known height, it stands as a low block. Not every place has a name in every
language: the map then shows it in Latin letters if OpenStreetMap has it so, and otherwise as people write it there.

## Work on it

```sh
npm install
npm test
```

This builds the package and opens the maps in the Chrome on your computer. `npm run preview` makes
`preview/index.html`, the demo page as a plain file.

| Folder                           | What is in it                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------------- |
| [`src/`](src)                    | The code. The colours are in `looks.js`, how the map is drawn in `style.js`                 |
| [`styles/`](styles)              | The ready style files, made by `npm run build`                                              |
| [`landmarks/`](landmarks)        | Models, badges and drawings, with a [guide](landmarks/README.md)                            |
| [`ui/`](ui)                      | The map UI kit, with a [guide](ui/README.md)                                                |
| [`sites/`](sites)                | The two map websites, with a [guide](sites/README.md)                                       |
| [`tools/`](tools/landmark-maker) | The script that makes landmarks of any city, with a [guide](tools/landmark-maker/README.md) |
| [`examples/`](examples)          | One small page for each map library                                                         |
| [`docs/`](docs)                  | The demo pages                                                                              |

New landmarks, better colours and fixes are welcome. Please open an issue first if it is something large.

## Licence

The code, the styles, the UI kit and the websites are under the [MIT licence](LICENSE). The landmarks are built on
OpenStreetMap and under the [Open Database License](landmarks/README.md#licence). The icons and letters of the Google
style are Material Symbols, Roboto and Google Sans Flex, which Google gives to everyone under open licences. Pictures on
this page: [© OpenMapTiles](https://www.openmaptiles.org)
[© OpenStreetMap](https://www.openstreetmap.org/copyright).

[Credits](CREDITS.md): who made the icons, the free models, the textures and the photos in here.

Made by [Humanlike](https://humanlike.co).
