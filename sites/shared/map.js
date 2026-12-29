// The map of a site: the look, and everything one can lay over it (satellite, trains, cycle ways, hills, street photos).
import maplibregl from 'maplibre-gl'
import { createMap, setLook } from './parts/humanlike-maps.mjs'
import { landmarkFetch } from './landmarks.js'
import { say } from './view.js'

export { maplibregl }

// Satellite pictures that are free and need no key. They are sharp in some countries only (17 levels in France, 12 in
// Greece). For sharp ones everywhere put the address of a provider with your key in VITE_SATELLITE, see README.md.
const OWN = import.meta.env.VITE_SATELLITE
const SATELLITE = OWN
  ? [{ tiles: [OWN], tileSize: Number(import.meta.env.VITE_SATELLITE_SIZE ?? 256), maxzoom: 19, attribution: import.meta.env.VITE_SATELLITE_CREDIT ?? '' }]
  : [
      { tiles: ['https://tiles.versatiles.org/tiles/satellite/{z}/{x}/{y}'], tileSize: 512, maxzoom: 17, attribution: '<a href="https://versatiles.org/sources/">VersaTiles</a>' },
      { tiles: ['https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, minzoom: 9, maxzoom: 16, bounds: [-125, 24.3, -66.8, 49.5], attribution: '<a href="https://www.usgs.gov">USGS</a>' },
    ]
export const STREET_TILES = 'https://api.panoramax.xyz/api/map/{z}/{x}/{y}.mvt'

// MapLibre asks for each thing once. One lost answer about where the tiles are, and the map stays empty for the whole
// visit. So what did not come is asked for again, after longer and longer pauses, and at once when the network is back.
const PAUSES = [1, 3, 8, 20, 30] // seconds
const lost = ({ status } = {}) => !status || status === 408 || status === 429 || status > 499 // 404 is an answer: there is no such tile

function askAgain(map) {
  if (map.asksAgain) return // the map styles may do it too
  map.asksAgain = true
  const failed = new Map() // source → its tiles that did not come; none while it does not even know where they are
  let tries = 0, clock
  const later = (after = tries) => { clearTimeout(clock); tries = after; clock = setTimeout(ask, 1000 * PAUSES[Math.min(tries, PAUSES.length - 1)]) }
  const ask = () => {
    tries++
    for (const [id, tiles] of failed) {
      const source = map.getSource(id)
      if (!source) failed.delete(id)
      else if (source.tiles) map.refreshTiles(id, [...tiles.values()])
      else if (source.loaded()) source.setUrl(source.url) // it calls itself loaded when it has given up
    }
    if (failed.size) later()
  }
  const online = () => { if (failed.size) { tries = 0; ask() } }
  map.on('error', ({ sourceId, tile, error }) => {
    const source = sourceId && map.getSource(sourceId)
    if (!source || !lost(error) || !(tile ? source.tiles : source.url && source.setUrl && !source.tiles)) return
    if (!failed.size) later(0)
    if (!failed.has(sourceId)) failed.set(sourceId, new Map())
    if (tile) failed.get(sourceId).set(tile.tileID.key, tile.tileID.canonical)
  })
  map.on('sourcedata', ({ sourceId, tile, sourceDataType }) => {
    const tiles = failed.get(sourceId)
    if (!tiles || !(tile ? tiles.delete(tile.tileID.key) : sourceDataType === 'metadata')) return
    if (!tiles.size) failed.delete(sourceId)
    if (!failed.size) clearTimeout(clock)
  })
  map.on('moveend', () => { if (failed.size) later(0) }) // a tile that was left behind may be in sight again
  addEventListener('online', online)
  map.on('remove', () => { removeEventListener('online', online); clearTimeout(clock) })
}

// Without WebGL a browser cannot draw this map: it is switched off by hand, or the computer is old or far away. Then the
// page says so, instead of standing there empty, and leads to a map that is made of finished pictures.
function cannotDraw({ center: [lon, lat], zoom }) {
  const place = `${Math.min(19, Math.round(zoom) + 1)}/${lat.toFixed(5)}/${lon.toFixed(5)}`
  const words = document.createElement('main')
  words.style.cssText = 'position: absolute; inset: 0; display: grid; place-content: safe center; gap: 12px; padding: 24px; overflow: auto'
  words.innerHTML = `<h1 style="font-size: 22px; line-height: 28px">This browser can’t draw the map</h1>
    <p style="max-width: 30em">It needs WebGL, which is missing here or switched off. Turn on graphics acceleration in the settings of the browser, or open this page in another one.</p>
    <p><a href="https://www.openstreetmap.org/#map=${place}" style="color: var(--link, var(--tint)); text-decoration: underline">See this place on openstreetmap.org</a></p>`
  document.body.replaceChildren(words)
}

/** Makes the map. `view` = { center, zoom, bearing, pitch }, `onLandmark(landmark)` hears clicks on a landmark. */
export function makeMap({ container, look, theme, lang, view, onLandmark }) {
  const landmarks = { url: './landmarks/', fetch: landmarkFetch, onClick: onLandmark }
  // in a small frame on someone's page the wheel and one finger move that page; with ⌘ or Ctrl, or two fingers, they move the map
  const framed = window !== window.top && innerHeight < 600
  let map
  try {
    map = createMap(maplibregl, { container, look, theme, lang, landmarks, places: 'signs', ...view, attributionControl: false, dragRotate: true, maxZoom: 19.4, cooperativeGestures: framed })
  } catch (error) {
    if (/webgl/i.test(error.message)) cannotDraw(view)
    throw error
  }
  askAgain(map)
  let silent = 0
  map.on('error', ({ sourceId, tile, error }) => {
    if (sourceId === 'osm' && !tile && ++silent % 3 === 0) say('The map is not loading. Trying again.')
    // a tile that is not there is no news: the map shows the coarser one
    if (!/404|AJAXError|Failed to fetch|Load failed/.test(`${error?.message}${error?.status}`)) console.warn(error)
  })
  return { map, landmarks }
}

/**
 * What the map shows: { kind: 'standard' | 'hybrid' | 'satellite', theme, lang, transit, bike, terrain, street, globe, labels }.
 * `layers.set({ kind: 'hybrid' })` changes what is named and tells `onchange`.
 */
export function mapLayers(map, ui, { look, landmarks, start, onchange }) {
  const now = { kind: 'standard', theme: 'light', lang: 'en', transit: false, bike: false, terrain: false, street: false, globe: false, labels: true, ...start }
  const drops = {}
  const photo = () => now.kind !== 'standard'
  const dark = () => photo() || now.theme === 'dark'
  const layers = () => map.getStyle().layers
  const beforeNames = () => layers().find((l) => l.type === 'symbol')?.id
  const beforeRoads = () => layers().find((l) => l.type === 'line' && /-edge$|^path$/.test(l.id))?.id ?? beforeNames()

  /** Adds sources and layers, and gives back the function that takes them off again. */
  const lay = (sources, list, before) => {
    for (const [id, source] of Object.entries(sources)) if (!map.getSource(id)) map.addSource(id, source)
    for (const layer of list) map.addLayer(layer, before && map.getLayer(before) ? before : undefined)
    return () => {
      for (const { id } of list) if (map.getLayer(id)) map.removeLayer(id)
      for (const id of Object.keys(sources)) if (map.getSource(id)) map.removeSource(id)
    }
  }
  const osm = { source: 'osm', 'source-layer': 'transportation', type: 'line', layout: { 'line-join': 'round', 'line-cap': 'round' } }
  const wide = (a, b, c) => ['interpolate', ['exponential', 1.4], ['zoom'], 10, a, 14, b, 18, c]

  const parts = {
    // pictures from above, under the roads and names
    photo: () => {
      const hidden = []
      const hide = (id) => { if (map.getLayoutProperty(id, 'visibility') === 'none') return; hidden.push(id); map.setLayoutProperty(id, 'visibility', 'none') }
      const ours = (id) => /^(mu-|site-)/.test(id)
      const faded = []
      for (const { id, type } of layers()) {
        if (ours(id)) continue
        if (type !== 'line' && type !== 'symbol') hide(id)
        else if (now.kind === 'satellite' || !now.labels) hide(id)
        else if (type === 'line') { faded.push(id); map.setPaintProperty(id, 'line-opacity', /border|region/.test(id) ? 0.6 : /edge|path|rail|river|ferry/.test(id) ? 0.12 : 0.34) }
      }
      const undo = lay(
        Object.fromEntries(SATELLITE.map((source, i) => [`site-photo-${i}`, { type: 'raster', ...source }])),
        SATELLITE.map((_, i) => ({ id: `site-photo-${i}`, type: 'raster', source: `site-photo-${i}`, paint: { 'raster-fade-duration': 150 } })),
        layers()[0]?.id,
      )
      return () => {
        undo()
        for (const id of hidden) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible')
        for (const id of faded) if (map.getLayer(id)) map.setPaintProperty(id, 'line-opacity', undefined)
      }
    },
    transit: () => {
      const rail = ['match', ['get', 'class'], ['rail', 'transit'], true, false]
      const colour = ['match', ['get', 'subclass'], 'subway', dark() ? '#ff7a70' : '#d9342b', 'tram', dark() ? '#7fdc9a' : '#1f9d4d', 'light_rail', dark() ? '#7fdc9a' : '#1f9d4d', dark() ? '#a9bdf5' : '#4a5fae']
      const main = ['!', ['in', ['coalesce', ['get', 'service'], ''], ['literal', ['yard', 'siding', 'spur']]]]
      return lay({}, [
        { ...osm, id: 'site-rail-edge', filter: ['all', rail, main], paint: { 'line-color': dark() ? '#11161f' : '#fff', 'line-width': wide(3, 6, 11) } },
        { ...osm, id: 'site-rail', filter: ['all', rail, main], paint: { 'line-color': colour, 'line-width': wide(1.6, 3.4, 7) } },
      ], beforeNames())
    },
    bike: () => {
      const way = ['any', ['==', ['get', 'subclass'], 'cycleway'], ['==', ['get', 'bicycle'], 'designated']]
      const quiet = ['all', ['!', way], ['match', ['get', 'subclass'], ['path', 'track', 'bridleway', 'pedestrian', 'living_street'], true, false], ['!=', ['get', 'bicycle'], 'no']]
      return lay({}, [
        { ...osm, id: 'site-bike-quiet', filter: quiet, minzoom: 12, paint: { 'line-color': dark() ? '#69c98a' : '#3a9a5d', 'line-width': wide(1, 1.6, 3), 'line-dasharray': [1.4, 2] } },
        { ...osm, id: 'site-bike-edge', filter: way, paint: { 'line-color': dark() ? '#11161f' : '#fff', 'line-width': wide(2.4, 4.6, 8) } },
        { ...osm, id: 'site-bike', filter: way, paint: { 'line-color': dark() ? '#4fd486' : '#0b8043', 'line-width': wide(1.4, 2.8, 5) } },
      ], beforeNames())
    },
    terrain: () => lay(
      { 'site-hills': { type: 'raster-dem', tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'], encoding: 'terrarium', tileSize: 512, maxzoom: 12, attribution: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>' } },
      [{ id: 'site-hills', type: 'hillshade', source: 'site-hills', paint: { 'hillshade-exaggeration': 0.55, 'hillshade-shadow-color': dark() ? '#000' : '#5d5548', 'hillshade-highlight-color': dark() ? '#4a5a70' : '#fff', 'hillshade-accent-color': dark() ? '#1c2531' : '#8c8371' } }],
      beforeRoads(),
    ),
    // where people have taken street photos
    street: () => lay({ 'site-street': { type: 'vector', tiles: [STREET_TILES], minzoom: 6, maxzoom: 15, attribution: '<a href="https://panoramax.fr">Panoramax</a>' } }, [
      { id: 'site-street-line', type: 'line', source: 'site-street', 'source-layer': 'sequences', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#19a7ce', 'line-opacity': 0.75, 'line-width': wide(1.6, 4, 7) } },
      { id: 'site-street-dot', type: 'circle', source: 'site-street', 'source-layer': 'pictures', minzoom: 15, paint: { 'circle-color': '#19a7ce', 'circle-radius': 4.5, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } },
    ], beforeNames()),
    globe: () => { map.setProjection({ type: 'globe' }); return () => map.setProjection({ type: 'mercator' }) },
  }
  // setLook takes off the layers that are not its own, at once or when its letters are there. A layer that nobody sees
  // tells when that has happened, and then everything of ours comes back.
  const MARK = 'site-mark'
  let watching = false
  const back = () => {
    if (map.getLayer(MARK)) return
    map.off('styledata', back)
    watching = false
    ui.again()
  }
  const restyle = (change) => {
    if (map.isStyleLoaded() || map.style?._loaded) {
      if (!map.getLayer(MARK)) map.addLayer({ id: MARK, type: 'background', layout: { visibility: 'none' } })
      if (!watching) { watching = true; map.on('styledata', back) }
    }
    change()
  }
  // borders of regions say something from the size of a country on, not on the globe
  ui.keep(() => { if (map.getLayer('region')) map.setLayerZoomRange('region', 4.6, 10); return () => {} })
  const turn = (name, on) => {
    if (on && !drops[name]) drops[name] = ui.keep(parts[name])
    if (!on && drops[name]) { drops[name](); delete drops[name] }
  }
  const parse = (name) => { if (drops[name]) { turn(name, false); turn(name, true) } }

  const api = {
    now,
    dark,
    set(change = {}) {
      const before = { ...now, photo: photo(), dark: dark() }
      Object.assign(now, change)
      const other = before.photo !== photo() || before.dark !== dark() || before.lang !== now.lang
      ui.setTheme(dark() ? 'dark' : 'light')
      if (other) {
        restyle(() => setLook(map, { theme: dark() ? 'dark' : 'light', lang: now.lang, landmarks: photo() ? false : landmarks, buildings: !photo(), places: photo() ? now.kind === 'hybrid' : 'signs' }))
      }
      turn('photo', false)
      if (photo()) turn('photo', true)
      for (const name of ['transit', 'bike', 'terrain', 'street', 'globe']) turn(name, now[name] && !(name === 'terrain' && (photo() || look === 'cupertino')))
      if (other) for (const name of ['transit', 'bike', 'terrain']) parse(name)
      onchange?.(now)
    },
  }
  return api
}
