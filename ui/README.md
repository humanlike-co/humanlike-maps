# Map UI kit in the style of Apple Maps and Google Maps

Pins, badges, place cards, directions, chosen routes, guidance and controls for a MapLibre map, in an Apple like or a
Google like look, light and dark, wide and on a phone. One script and one stylesheet, nothing else to install.

[**See every part at work, with its code**](https://humanlike-co.github.io/humanlike-maps/ui/)

![A place card, pins and directions in both looks](../docs/pictures/ui.webp)

## Use it

Copy [`map-ui.js`](map-ui.js) or [`map-ui.mjs`](map-ui.mjs), and [`map-ui.css`](map-ui.css). It works on any MapLibre style, not only on [ours](../README.md).

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/maplibre-gl@5/dist/maplibre-gl.css">
<link rel="stylesheet" href="map-ui.css">
<div id="map" style="height: 480px"></div>
<script src="https://cdn.jsdelivr.net/npm/maplibre-gl@5/dist/maplibre-gl.js"></script>
<script src="map-ui.js"></script>
<script>
  const map = new maplibregl.Map({ container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty', center: [23.729, 37.9755], zoom: 14, attributionControl: false })
  const ui = MapUI({ map, look: 'apple' })                    // or 'google' (also called 'cupertino' and 'material'); theme: 'dark'; units: 'miles'
  ui.credit([['© OpenStreetMap', 'https://www.openstreetmap.org/copyright'], ['OpenFreeMap', 'https://openfreemap.org']])
  ui.slot('ctrl').append(ui.locateButton(), ui.tiltButton())

  const places = [{ id: 'a', name: 'Paper Boat Coffee', kind: 'cafe', at: [23.7312, 37.9768], hours: 'Mo-Su 08:00-20:00', phone: '+30 210 0000000' }]
  const pins = ui.pins(places, { onpick: (place) => ui.panel(ui.card(place, { directions: (place) => showWay(place) })) })

  async function showWay(to) {
    const from = { name: 'Syntagma', at: [23.7348, 37.9756] }, routes = await MapUI.ask.route({ from: from.at, to: to.at, mode: 'walk' }).catch(() => [])
    if (!routes.length) return                                // the service does not answer: the card stays
    ui.clear()                                                // pins and card make room for the way
    const lines = ui.routes(routes, { from, to, onpick: panel })   // the first one is chosen, a tap on another chooses that
    function panel(route) { ui.panel(ui.directions({ from, to, mode: 'walk', routes, selected: route.id }, { route: (r) => { lines.select(r.id); panel(r) } })) }
    panel(routes[0])
  }
</script>
```

React:

```jsx
import { useEffect, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import MapUI from './map-ui.mjs'
import './map-ui.css'

// for Vite; webpack and Next.js have a line of their own in the main guide, maplibre-gl@5 needs none
maplibregl.setWorkerUrl(workerUrl)

export function ShopMap({ places, onpick }) {
  const box = useRef(null)
  useEffect(() => {
    const map = new maplibregl.Map({ container: box.current, style: 'https://tiles.openfreemap.org/styles/liberty', center: [23.729, 37.9755], zoom: 14 })
    const ui = MapUI({ map, maplibre: maplibregl, look: 'google' })
    ui.pins(places, { onpick: (place) => { ui.panel(ui.card(place)); onpick?.(place) } })
    return () => { ui.destroy(); map.remove() }
  }, [places])
  return <div ref={box} style={{ height: 480 }} />
}
```

## The parts

Each one is a function that gives a plain element: put it in the panel with `ui.panel(…)`, on the map with
`ui.put(…, [lng, lat])`, or anywhere on your page. Without a map, `MapUI({ look: 'apple' })` still makes all the cards
and badges; put them inside an element that went through `ui.scope(element)`.

| Part | Calls |
|---|---|
| Place cards: shop, café, restaurant, hotel, museum, station, charging, parking, pharmacy, park | `ui.card(place, actions)`, `ui.mini`, `ui.row`, `ui.loading` |
| Pins: icon, number, price, photo, person, vehicle | `ui.pins(places, { onpick })`, `ui.pin`, `ui.dot`, `ui.callout`, `ui.clusters`, `ui.reveal`, `ui.room` |
| Badges: metro lines, road numbers, speed, open or closed, stars, free places, weather, lanes, turns | `ui.badge.*`, `ui.turn` |
| Directions | `ui.routes(routes)`, `ui.directions`, `ui.stepsCard`, `ui.metro` |
| Guidance on the way | `ui.guide(route)`, `ui.nextTurn`, `ui.arrivalBar`, `ui.report`, `ui.track` |
| Search and lists | `ui.search`, `ui.results`, `ui.trackCard` |
| Tools | `ui.reach`, `ui.measure`, `ui.profile`, `ui.layersCard` |
| Buttons | `ui.zoomButtons`, `ui.compass`, `ui.tiltButton`, `ui.locateButton`, `ui.layersButton`, `ui.floors`, `ui.pills`, `ui.scale`, `ui.legend`, `ui.lookTile` |

Actions you give are called with the place: `directions`, `call`, `website`, `tickets`, `order`, `book`, `menu`, `near`
and so on. Those you leave out do the usual thing (a phone number rings, a page opens) or write nothing.
`ui.clear()` empties the map, `ui.destroy()` takes the kit away. Layers come back by themselves after `map.setStyle`.

Colours, corners and letters are variables on `.mu`, for example `.mu { --mu-tint: #d6336c }`.

## In a page with panels of its own

The two websites in [`sites/`](../sites) are made this way: their panels are their own, pins, ways and guidance come from here.

| `MapUI({ … })` takes | What it does |
|---|---|
| `phone: 700`, `width: () => innerWidth` | Below which width it is a phone, and what is measured. `onsize(size)` tells of a change |
| `margins: (size) => ({ top, right, bottom, left })` | The room around what the map moves to |
| `rooms: () => elements` | Your own buttons on the map: names and bubbles keep away from them |
| `covered: () => ({ left, bottom })` | What your panels cover: on the way the car stays in the middle of the rest |
| `pad: false` | The map does not make room for the kit's panel by itself |

| Call | What it does |
|---|---|
| `ui.pins(list, { crowded: true })` | Many pins: one that lies on another is a small dot until there is room |
| `ui.routes(routes, { from, to, names: true, fit: { pitch: 0 } })` | Names beside both ends, and how the map moves there; `fit: false` leaves it where it is |
| `ui.stop('start', '', 'Syntagma')` | One end of a way, with its name. It changes sides at the edge of the map |
| `ui.guide(route, { report: false })` | Guidance without the button for reports |
| `ui.instead(['Syntagma'], ['place-pins'])` | The map's own names of places you draw yourself step back, in the layers you name. It gives a function that brings them back |
| `ui.sift(['place-pins'], [['!=', ['get', 'class'], 'bank']])`, `ui.hide(['place-pins'])` | More conditions for what a layer shows, or the whole layer away, until you call the function they give |
| `ui.again()` | Puts pins and lines back after a change of look that sends no `style.load` |
| `MapUI.fromTags(tags, at, spell)`, `MapUI.tagsOf(answer)` | OpenStreetMap's tags, or an answer of Nominatim, as a place for `ui.card`. `spell` writes the address, for example `(text) => text` for Greek letters |
| `MapUI.polite(url)` | Asks a free service, at most once a second for each server |
| `ui.week(hours)` | `{ today, week }`: the hours of the seven coming days, Monday first, with seasons and single dates (`Apr-Oct Mo-Su 08:00-20:00; Dec 25 off`). `week` is `null` when the text cannot be read; `MapUI.hoursText(hours)` then gives it in plain words |

`--pane` and `--sheet` on `.mu-ui` hold the width and the height that the kit's own panel takes.

## Live answers from free services

`MapUI.ask` leaves a second between two questions to the same server, and leaves a server alone that refuses: for 20
seconds first, then longer each time. It is for trying out and small sites; for more, run your own and give its address as
`server`.

| Call | Server | Gives |
|---|---|---|
| `ask.route` | OSRM of FOSSGIS | Ways by car, on foot, by bicycle, with turns |
| `ask.reach`, `ask.heights` | Valhalla of FOSSGIS | How far one gets, heights along a way |
| `ask.near` | Nominatim | Shops around, with hours and phones |
| `ask.place` | Nominatim | Hours, phone, address of one place |
| `ask.search` | A [Photon](https://github.com/komoot/photon) of your own, always given as `server` | Search as you type |

**Before a page with these goes online, read what the servers allow.** The limits are for all visitors of a site together:

- **Nominatim:** at most one question a second, never while someone types, OpenStreetMap named. It can be closed to a site
  at any time. The whole [usage policy](https://operations.osmfoundation.org/policies/nominatim/).
- **FOSSGIS:** about ten questions a minute, no busy sites, a link to [report mistakes](https://www.openstreetmap.org/fixthemap)
  and an e-mail address of the people who run the site. The whole [terms of use](https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/), in German.
- **Photon:** its public server, `https://photon.komoot.io`, is for very occasional searches and refuses some addresses.

Always name OpenStreetMap on the map. Traffic, lanes and departures come from none of these: on the page they are examples.

## Whose work it is

The kit is our own, under the [MIT licence](../LICENSE). Icons: [Phosphor](https://phosphoricons.com) (MIT) and
[Material Symbols](https://fonts.google.com/icons) (Apache 2.0), both texts are in [`licences/`](licences). The photos of the
page and their makers are in [`docs/ui/photos/CREDITS.md`](../docs/ui/photos/CREDITS.md). It is not made or approved by Apple
or Google, and no logo, map or picture of theirs is in it.

## Change it

The code is in [`src/`](src), in the order of the file names. `npm run build` in the folder above joins it, and
`node ui/test/hours.mjs` checks how it reads opening hours.
