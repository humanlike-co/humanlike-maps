// The houses of the map in 3D. They rise when the map is tilted.
import { canCut, housesSource } from './houses.js'
import { about, styleReady } from './images.js'

export const HOUSES_FROM = 14 // zoom level from which the tiles know how high the houses are
const TILT = 8 // degrees from which they stand
export const LAYER = 'buildings-3d' // and the name of its source
const COLORS = { light: '#ecebe5', dark: '#5b7593' }
const OPACITY = 0.94
const STANDING = ['!=', ['get', 'hide_3d'], true]
const lightOf = (theme) => ({
  anchor: 'viewport',
  position: [1.29, 247, 39],
  color: '#ffffff',
  intensity: theme === 'dark' ? 0.22 : 0.17,
})
const isLabel = ({ type }) => type === 'symbol'

const onMap = new WeakMap()
const replaced = new WeakMap()
const listeners = new WeakMap()

/** Raises the houses of a map while it is tilted. Called again for the same map, it changes the named options. */
export function addBuildings(map, options) {
  const there = onMap.get(map)
  if (there) return options ? there.update(options) : there
  const buildings = new Buildings(map, options)
  onMap.set(map, buildings)
  return buildings
}

/**
 * Landmarks stand in for some houses of the map.
 *
 * @param map
 * @param {() => Promise<{ points: [number, number][], ids: number[] }>} [houses] gives a point in each of those houses,
 *   and the ids of the ones that can go as a whole object. Nothing when there are no landmarks any more.
 */
export function replaceBuildings(map, houses) {
  replaced.set(map, houses)
  onMap.get(map)?.again()
  for (const listener of listeners.get(map) ?? []) listener()
}
/** Those houses. */
export const replacedHouses = async (map) => (await replaced.get(map)?.()) ?? { points: [], ids: [] }

/** Calls `listener` whenever landmarks stand in for other houses than before. Gives a function that ends it. */
export function onReplacedHouses(map, listener) {
  if (!listeners.has(map)) listeners.set(map, new Set())
  listeners.get(map).add(listener)
  return () => listeners.get(map).delete(listener)
}

/** How much of a tilt the raised houses of a map have behind them, from 0 to 1. 0 as well when it has none. */
export const risen = (map) => (onMap.get(map)?.raised ? Math.min(1, (map.getPitch() - TILT) / 12) : 0)

/** Gives the next style of a map its raised houses, so that they do not blink. */
export const keepBuildings = (map, style) => onMap.get(map)?.keep(style)

class Buildings {
  #map
  #options
  #raised = false
  #source
  #forget
  #events = {
    'style.load': () => this.#start(),
    styledata: () => this.#missing() && this.#start(),
    // a source says a little later where its tiles are. Not at once, as a change of style may be under way
    sourcedata: ({ sourceDataType }) =>
      sourceDataType === 'metadata' && queueMicrotask(() => this.#missing() && this.#start()),
    pitch: () => this.#raise(),
    remove: () => this.#forget?.(),
  }

  constructor(map, options = {}) {
    this.#map = map
    this.#options = { ...options }
    for (const [name, listener] of Object.entries(this.#events)) map.on(name, listener)
    this.#start()
  }

  /** `color`: the colour of the houses, otherwise the one that goes with the look. */
  update(options) {
    if (Object.entries(options).every(([key, value]) => this.#options[key] === value)) return this
    Object.assign(this.#options, options)
    this.#clear()
    this.#start()
    return this
  }

  remove() {
    for (const [name, listener] of Object.entries(this.#events)) this.#map.off(name, listener)
    this.#clear()
    this.#raised = false // for a listener that is still about to run
    onMap.delete(this.#map)
  }

  get raised() {
    return this.#raised
  }

  keep(style) {
    const map = this.#map
    if (!styleReady(map) || !map.getLayer(LAYER)) return
    const { source } = map.getLayer(LAYER)
    if (source === LAYER) style.sources[LAYER] = this.#source
    const { theme, houses } = style.metadata['humanlike-maps']
    const layer = this.#layer(source, theme, houses)
    layer.filter = map.getFilter(LAYER)
    layer.paint['fill-extrusion-opacity'] = map.getPaintProperty(LAYER, 'fill-extrusion-opacity')
    style.layers.splice(style.layers.findIndex(isLabel), 0, layer)
    style.light = lightOf(theme)
  }

  /** Draws them anew, as landmarks have come or gone. */
  again() {
    if (!styleReady(this.#map) || !this.#map.getLayer(LAYER)) return
    this.#clear()
    this.#start()
  }

  #start() {
    this.#raised = false
    this.#raise()
  }

  #missing() {
    return this.#raised && styleReady(this.#map) && !this.#map.getLayer(LAYER)
  }

  #clear() {
    const map = this.#map
    this.#forget?.()
    if (!styleReady(map)) return
    if (map.getLayer(LAYER)) map.removeLayer(LAYER)
    if (map.getSource(LAYER)) map.removeSource(LAYER)
  }

  #raise() {
    const map = this.#map
    const raised = map.getPitch() > TILT
    if (raised === this.#raised || !styleReady(map)) return
    if (map.getLayer(LAYER)) map.setPaintProperty(LAYER, 'fill-extrusion-opacity', raised ? OPACITY : 0)
    else if (raised) this.#add()
    this.#raised = raised
  }

  #add() {
    const map = this.#map
    const { layers, sources } = map.getStyle()
    const streets = Object.keys(sources).find((id) => sources[id].type === 'vector' && id !== LAYER)
    const source = streets && map.getSource(streets)
    if (!source?.tiles) return
    const { library = globalThis.maplibregl } = this.#options
    const own = canCut(library, source)
    if (own) this.#addSource(library, source)
    const { theme = 'light', houses } = about(map)
    map.setLight(lightOf(theme))
    map.addLayer(this.#layer(own ? LAYER : streets, theme, houses), layers.find(isLabel)?.id)
    if (!own) this.#hide()
  }

  #layer(source, theme, houses) {
    const grown = (field, fallback) => {
      const height = ['coalesce', ['get', field], fallback]
      return ['interpolate', ['linear'], ['zoom'], HOUSES_FROM, 0, HOUSES_FROM + 0.3, height]
    }
    return {
      id: LAYER,
      type: 'fill-extrusion',
      source,
      'source-layer': 'building',
      minzoom: HOUSES_FROM,
      filter: STANDING,
      paint: {
        'fill-extrusion-color': this.#options.color ?? houses ?? COLORS[theme],
        'fill-extrusion-height': grown('render_height', 5),
        'fill-extrusion-base': grown('render_min_height', 0),
        'fill-extrusion-opacity': OPACITY,
        'fill-extrusion-vertical-gradient': true,
      },
    }
  }

  /** Tiles with the houses alone, without those that landmarks stand in for. */
  #addSource(library, source) {
    const map = this.#map
    if (map.getSource(LAYER)) return
    this.#forget?.()
    const houses = housesSource(library, map, source, async () => (await replacedHouses(map)).points)
    this.#forget = houses.forget
    this.#source = houses.source
    map.addSource(LAYER, houses.source)
  }

  /** Where single houses cannot be taken out, those go that share their object in the tiles with few others. */
  async #hide() {
    const map = this.#map
    const { ids } = await replacedHouses(map)
    if (!ids.length || !styleReady(map) || !map.getLayer(LAYER)) return
    map.setFilter(LAYER, ['all', STANDING, ['match', ['id'], ids, false, true]])
  }
}
