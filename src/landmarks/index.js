// Landmarks on a map: a round badge with its name from afar, a clay model from close, and real 3D once the map is
// tilted. Or, for the `material` look, a flat grey drawing.
import { LANDMARKS } from '../addresses.js'
import { replaceBuildings } from '../buildings.js'
import { about, onMissingImage, styleReady } from '../images.js'
import { clearPicture, landmarkFiles, pixels } from './files.js'
import { ModelLayer } from './layer.js'
import { clamp, EARTH, metre, RADIAN, worldX, worldY } from './math.js'
import { leaveOutRoads } from './roads.js'
import { isTilted, Signs } from './signs.js'
import {
  BADGE_TEXT,
  badgeLayers,
  collection,
  drawingLayer,
  fromAfar,
  inOrder,
  middle,
  pinLayer,
  pinProperties,
  roomLayer,
} from './symbols.js'

/** `as`, `theme` and `lang` follow the style, when it is one of this package and you say nothing else. */
const DEFAULTS = {
  as: 'models',
  theme: 'light',
  lang: 'en',
  animate: true,
  url: LANDMARKS,
  placesLayer: 'place-pins',
  from: 13.8, // zoom level of the first badges
}
const BADGE = 128 // pixels of a badge, shown 57 wide
const LAYERS = [
  'landmark-names',
  'landmark-names-far',
  'landmark-pins',
  'landmark-room',
  'landmark-drawings',
  'landmarks',
]
const CLICKABLE = ['landmark-names', 'landmark-names-far', 'landmark-pins', 'landmark-drawings']

const onMap = new WeakMap()

/**
 * Puts the landmarks on a map, and keeps them there when its style changes.
 * Called again for the same map, it gives them back, and changes only the options that are named.
 */
export function addLandmarks(map, options) {
  const there = onMap.get(map)
  if (there) return options ? there.update(options) : there
  const landmarks = new Landmarks(map, options)
  onMap.set(map, landmarks)
  return landmarks
}

/** The landmarks of a map, when it has them. */
export const landmarksOf = (map) => onMap.get(map)

class Landmarks {
  /** Every landmark, and those to show: the chosen one first, then the more famous ones. */
  landmarks = []
  ranked = []
  /** The map's own matrix, from the last frame. */
  matrix = null

  #models = new ModelLayer(this)
  #signs = new Signs(this)
  #below = {}
  #events = []
  #wanted
  #hidden = ''
  #drawing = false
  #standing
  #chosen

  constructor(map, options) {
    this.map = map
    this.#wanted = { onClick: (landmark) => this.flyTo(landmark.id), ...options }
    this.options = { ...DEFAULTS, ...this.#wanted }
    this.files = landmarkFiles({
      url: this.options.url,
      fetch: this.options.fetch ?? ((address) => globalThis.fetch(address)),
    })
    onMissingImage(map, (name) => this.#picture(name))
    this.#listen()
    /** Resolves when the list of landmarks is there. */
    this.ready = this.#load()
    this.ready.catch((error) => console.warn(error.message))
    replaceBuildings(map, this.#houses)
  }

  get colors() {
    return BADGE_TEXT[this.options.theme] ?? BADGE_TEXT.light
  }

  /** Changes some options, for example `{ theme: 'dark' }` or `{ as: 'drawings' }`. */
  update(options) {
    Object.assign(this.#wanted, options)
    this.#draw()
    return this
  }

  /** Takes everything off the map again. */
  remove() {
    for (const [name, ...rest] of this.#events) this.map.off(name, ...rest)
    this.#events = []
    replaceBuildings(this.map)
    this.#models.clear()
    this.#signs.clear()
    onMap.delete(this.map)
    const tidy = () => {
      if (onMap.has(this.map)) return // somebody has put them on again
      this.#clear()
      leaveOutRoads(this.map, [])
    }
    if (styleReady(this.map)) tidy()
    else this.map.once('style.load', tidy)
  }

  /** All landmarks with their names, places and areas. */
  list() {
    return this.landmarks.map(({ id, name, names, area, at, rank, size, height, view }) => ({
      ...{ id, name, names: names ?? {}, area, at, rank, size, height },
      view: { bearing: view[0], pitch: view[1] },
    }))
  }

  /** The ids of the models one can see now. */
  visible() {
    return this.landmarks.filter(({ visible, state }) => visible && state === 'ready').map(({ id }) => id)
  }

  /** Resolves once every model in sight is drawn. */
  async settled() {
    await this.ready
    await new Promise((go) => setTimeout(go, 60))
    if (this.options.as === 'models') await this.#models.settled()
  }

  /** Flies to a landmark, to the side from which it is seen best. */
  async flyTo(id, options = {}) {
    await this.ready
    const landmark = this.landmarks.find((each) => each.id === id)
    if (!landmark) throw new Error(`humanlike-maps has no landmark "${id}"`)
    this.#choose(id)
    const { map } = this
    const { at, size, height, view } = landmark
    const canvas = map.getCanvas()
    const wide = Math.max(size, height * 1.25, 38)
    const share = wide > 1000 ? 0.62 : 0.42 // how much of the width it fills
    const metres = EARTH * Math.cos(at[1] * RADIAN)
    const flat = this.options.as === 'drawings'
    map.flyTo({
      center: flat ? middle(landmark) : at,
      zoom: Math.min(19, Math.log2((metres * canvas.clientWidth * share) / (512 * wide))),
      bearing: flat ? 0 : ((view[0] + 540) % 360) - 180,
      pitch: flat ? 0 : view[1],
      offset: [0, flat ? 0 : canvas.clientHeight * 0.14],
      duration: 1600,
      ...options,
    })
  }

  // What follows is used by the other files of this folder

  bounds() {
    const bounds = this.map.getBounds()
    return {
      west: worldX(bounds.getWest()),
      east: worldX(bounds.getEast()),
      north: worldY(bounds.getNorth()),
      south: worldY(bounds.getSouth()),
    }
  }

  /**
   * From straight above, the names of streets lie on the models: a road across a bridge keeps its name.
   * On a tilted map the models stand before them.
   */
  order(tilted) {
    const { map } = this
    const { flat, standing } = this.#below
    if (flat !== standing && map.getLayer('landmarks')) map.moveLayer('landmarks', tilted ? standing : flat)
  }

  /** What no other sign may cover on a tilted map, as boxes on the screen: the signs, and models as small as a statue. */
  boxes() {
    return this.#signs.boxes
  }

  /** The landmarks that stand on the map as models now. */
  standing() {
    return this.#shown().filter(({ state }) => state === 'ready')
  }

  /** Bridges take the place of their own roads, once their models are there. */
  replaceRoads() {
    if (!styleReady(this.map)) return
    leaveOutRoads(
      this.map,
      this.#shown().filter(({ over, state }) => over && state === 'ready'),
    )
  }

  badgePath = ({ id }) => `badges/${id}${this.options.theme === 'dark' ? '-dark' : ''}.webp`

  click = (id) => {
    const [landmark] = this.list().filter((each) => each.id === id)
    if (landmark && this.options.onClick) this.options.onClick(landmark)
  }

  async #load() {
    const list = await this.files.list()
    this.landmarks = list.map((entry) => {
      const [lon, lat] = entry.at
      const wide = Math.max(entry.size, entry.height * 1.25)
      return {
        ...entry,
        x: worldX(lon),
        y: worldY(lat),
        unit: metre(lat),
        // large ones show from farther away
        from: entry.from ?? clamp(14.4 - Math.max(0, Math.log2(wide / 260)), 12, 14.4),
        top: [0, 0, entry.height],
      }
    })
    this.#draw()
  }

  #listen() {
    const { map } = this
    const on = (...event) => {
      this.#events.push(event)
      map.on(...event)
    }
    on('style.load', () => this.#draw())
    // `map.setStyle` may change a style piece by piece, and then takes away what is not in the new one
    on('styledata', () => this.#gone() && this.#draw())
    on('render', () => this.options.as === 'models' && this.landmarks.length && this.#signs.update())
    on('move', () => this.#hideTwins())
    // a phone may take the graphics memory away: until it is back the map has no style, then `style.load` comes again
    on('webglcontextlost', () => {
      this.#models.forget()
      this.#signs.clear()
    })
    for (const id of CLICKABLE) {
      on('click', id, (event) => this.click(event.features[0].properties.id))
      on('mouseenter', id, () => this.options.onClick && (map.getCanvas().style.cursor = 'pointer'))
      on('mouseleave', id, () => (map.getCanvas().style.cursor = ''))
    }
  }

  /** The landmark one flies to keeps its name, whatever stands beside it. */
  #choose(id) {
    const { map } = this
    this.#chosen = id
    this.#rank()
    if (!styleReady(map)) return
    for (const layer of ['landmark-names', 'landmark-names-far', 'landmark-drawings']) {
      if (map.getLayer(layer)) map.setLayoutProperty(layer, 'symbol-sort-key', inOrder(id))
    }
    if (map.getLayer('landmark-names-far')) map.setFilter('landmark-names-far', fromAfar(id))
  }

  #rank() {
    const first = ({ id }) => id === this.#chosen
    this.ranked = this.landmarks
      .filter(({ off }) => !off)
      .sort((a, b) => first(b) - first(a) || a.rank - b.rank || b.size - a.size)
  }

  /** Follows the style, unless you said otherwise: its theme and language, and which landmarks to show. */
  #prepare() {
    const { theme, lang, landmarks: as } = about(this.map)
    const said = Object.fromEntries(Object.entries({ as, theme, lang, ...this.#wanted }).filter(([, value]) => value))
    this.options = { ...DEFAULTS, ...said, onClick: this.#wanted.onClick, animate: this.#wanted.animate ?? true }
    const { filter } = this.options
    for (const landmark of this.landmarks) {
      const code = this.options.lang === 'local' ? landmark.local : this.options.lang
      landmark.title = landmark.names?.[code] ?? landmark.name
      landmark.label = landmark.title.toLocaleUpperCase(landmark.names?.[code] ? code : 'en')
      landmark.off = filter ? !filter(landmark) : false
    }
    this.#rank()
  }

  /** Whether the layers were taken away from a style that is ready. */
  #gone() {
    if (this.#drawing || !this.landmarks.length) return false
    const id = this.options.as === 'drawings' ? 'landmark-drawings' : 'landmark-names'
    try {
      return !this.map.getLayer(id) && styleReady(this.map)
    } catch {
      return false
    }
  }

  #draw() {
    if (this.#drawing || !this.landmarks.length || !styleReady(this.map)) return
    this.#drawing = true
    try {
      this.#clear()
      this.#signs.clear()
      this.#hidden = ''
      this.#prepare()
      if (this.options.as === 'drawings') this.#addDrawings()
      else this.#addModels()
      this.#hideTwins()
      this.#replaceHouses()
      this.replaceRoads()
    } finally {
      this.#drawing = false
    }
  }

  /** Other landmarks than before stand in for other houses. */
  #replaceHouses() {
    const standing = this.#shown()
      .map(({ id }) => id)
      .sort()
      .join()
    if (this.#standing !== undefined && this.#standing !== standing) replaceBuildings(this.map, this.#houses)
    this.#standing = standing
  }

  #houses = async () => {
    const there = await this.ready.then(
      () => true,
      () => false,
    )
    const houses = there ? await this.files.houses() : {}
    const mine = this.#shown().filter(({ id }) => houses[id])
    return {
      points: mine.flatMap(({ id, x, y, unit }) =>
        (houses[id].points ?? []).map(([east, north]) => [x + east * unit, y - north * unit]),
      ),
      ids: [...new Set(mine.flatMap(({ id }) => houses[id].ids ?? []))],
    }
  }

  /** The landmarks that stand on the map as models. */
  #shown() {
    return this.options.as === 'models' ? this.ranked : []
  }

  #clear() {
    const { map } = this
    this.#below = {}
    for (const id of LAYERS) if (map.getLayer(id)) map.removeLayer(id)
    for (const id of LAYERS) if (map.getSource(id)) map.removeSource(id)
  }

  #addModels() {
    const { map, options, ranked } = this
    const layers = map.getStyle().layers
    const places = layers.findIndex(({ id }) => id === options.placesLayer)
    const labels = layers.find(({ type }) => type === 'symbol')?.id
    const above = layers.slice(places + 1)
    const badges = ranked.filter(({ badge }) => badge !== false)

    const street = layers.findIndex((each) => each.type === 'symbol' && each['source-layer'] === 'transportation_name')
    const standing = places < 0 ? labels : options.placesLayer
    this.#below = { standing, flat: street >= 0 && street < places ? layers[street].id : standing }
    map.addLayer(this.#models, isTilted(map) ? standing : this.#below.flat)
    map.addSource(
      'landmark-names',
      collection(badges, ({ id, label, from }) => ({ label, from, icon: `landmark|${id}|${options.theme}` })),
    )
    map.addSource('landmark-room', collection([]))
    const { names, far } = badgeLayers({ ...options, font: this.#font('semibold'), chosen: this.#chosen })
    // names of towns and cities go first, seen from afar
    map.addLayer(far, places < 0 ? undefined : (above.find(({ id }) => /^(town|city)/.test(id)) ?? above[0])?.id)
    map.addLayer(roomLayer)
    this.#addPins(layers[places])
    map.addLayer(names) // on top of all others, so that it finds its place first
  }

  #addDrawings() {
    const { map, options, ranked } = this
    const layers = map.getStyle().layers
    const below = ({ names, local, title }) => {
      const there = names?.[local]
      return there && there !== title ? `\n${there}` : ''
    }
    map.addSource(
      'landmark-drawings',
      collection(
        ranked.filter(({ drawing }) => drawing),
        (landmark) => ({
          label: landmark.title,
          below: below(landmark),
          icon: `drawing|${landmark.id}|${options.theme}`,
        }),
      ),
    )
    this.#addPins(layers.find(({ id }) => id === options.placesLayer))
    map.addLayer(drawingLayer({ ...options, font: this.#font('regular'), chosen: this.#chosen }))
  }

  #addPins(places) {
    if (!places) return
    this.map.addSource('landmark-pins', collection(this.ranked, pinProperties))
    this.map.addLayer(pinLayer(places))
  }

  /** Letters of the device, or those the style itself brings along. */
  #font(weight) {
    if (this.options.font) return this.options.font
    if (this.map.getStyle().glyphs) return [weight === 'regular' ? 'Noto Sans Regular' : 'Noto Sans Bold']
    return this.options.as === 'drawings'
      ? [weight, 'Roboto', 'sans-serif']
      : [weight, '-apple-system', 'system-ui', 'Roboto', 'sans-serif']
  }

  /** The map's own pins for the same places step back. Only for landmarks around here: names repeat in the world. */
  #hideTwins() {
    const { map, options } = this
    if (!map.style || map.getZoom() < 10 || !map.getLayer(options.placesLayer)) return
    const { lng, lat } = map.getCenter()
    const near = this.ranked.filter(({ at }) => Math.abs(at[1] - lat) < 0.35 && Math.abs(at[0] - lng) < 0.45)
    const key = near.map(({ id }) => id).join()
    if (key === this.#hidden) return
    const twins = [
      ...new Set(near.flatMap(({ name, names, aliases = [] }) => [name, ...Object.values(names ?? {}), ...aliases])),
    ]
    const isTwin = (field) => ['match', ['coalesce', ['get', field], ''], twins, true, false]
    const marked = ['any', isTwin('name'), isTwin('name:latin'), isTwin('name:en')]
    const filter = map.getFilter(options.placesLayer)
    const own = this.#hidden ? filter?.[1] : filter // what the style itself asks for
    this.#hidden = key
    map.setFilter(options.placesLayer, twins.length ? ['all', own ?? true, ['!', marked]] : own)
  }

  /** The map asks for a badge or a drawing: it gets a clear one at once, and the real one when it is there. */
  #picture(name) {
    const { map } = this
    const [kind, id, theme] = name.split('|')
    if ((kind !== 'landmark' && kind !== 'drawing') || map.hasImage(name)) return
    if (id === 'room') return void map.addImage(name, clearPicture(84))
    const suffix = theme === 'dark' ? '-dark' : ''
    const landmark = this.landmarks.find((each) => each.id === id)
    const [width, height] = kind === 'landmark' ? [BADGE, BADGE] : (landmark?.drawing ?? [1, 1])
    map.addImage(name, clearPicture(width, height), { pixelRatio: kind === 'landmark' ? BADGE / 57 : 2 })
    const path = kind === 'landmark' ? `badges/${id}${suffix}.webp` : `drawings/${id}${suffix}.png`
    this.files.picture(path).then(
      (image) => {
        const put = () => {
          if (!map.hasImage(name)) return
          map.updateImage(name, pixels(image, width, height))
          map.triggerRepaint() // a map that stands still would only show it with the next move
        }
        if (map.style) put()
        else map.once('style.load', put)
      },
      (error) => console.warn(error.message),
    )
  }
}
