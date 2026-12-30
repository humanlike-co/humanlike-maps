// Places the way Apple Maps shows them. A few carry a sign, a round picture with the name, as large in the distance as
// in front. All others are small dots in the colour of their kind. Both stand on the roof of their house, and what lies
// behind a taller house is not there.
//
// Four times a second, also while the map moves, it is decided anew who carries a sign: the more important place first,
// each where it finds room. A sign that lost its room shrinks into its dot, a dot that found room grows into a sign. A
// view always ends the same, whichever way one came to it.
import { HOUSES_FROM, onReplacedHouses, risen } from '../buildings.js'
import { styleReady } from '../images.js'
import { landmarksOf } from '../landmarks/index.js'
import { clamp, worldX, worldY } from '../landmarks/math.js'
import { Crowd, Net, touches } from './boxes.js'
import { Markers } from './markers.js'
import { keepNames, Names } from './names.js'
import { DOTTED, Painter, SIGN } from './paint.js'
import { DOT, LETTERS, linesOf } from './pictures.js'
import { Sight } from './sight.js'
import { Squares, whereIs, ZOOM } from './squares.js'
import { readHere } from './worker.js'

// All measured on the real one, with a mouse on a Mac and a finger on an iPhone
const DISCS = [8.06, 8.31, 8.56, 9.81, 10.19] // pixels: radius of a sign at zoom 14, 15, 16, 17, 18 and closer
const GROWTH = [0.887, 0.918, 0.948, 1] // of the letters at zoom 15, 16, 17, 18
const DOTS_FROM = 16.05 // zoom level of the first dots
const FARTHEST = 14.6 // how far out places count, as the zoom level in which one sees them
// pixels a sign wants free around it: from above, and tilted close up. How much less is enough for one that is there
// while the map moves: so they lie evenly spread, and nothing flickers
const SPACE = { above: [18, 12], tilted: [5, 3.5], less: [4, 3] }
// A sign that would be pushed aside before one has come this much nearer is not shown in the first place: so coming
// nearer only adds signs, and going away only takes them.
const LASTING = 2
const EARLIER = 1.5 // zoom levels. The style thins places out by zoom, here the free space does that
// pixels to the sides, above and below the picture in which signs stand ready, and have a say in who finds room inside
const EDGES = { above: [400, 250, 250], tilted: [160, 16, 100] }

const AGAIN = 250 // milliseconds from one decision to the next
const REST = 100 // so long a map has to stand still to be decided finally
const PATIENCE = 1500 // the first signs of a view wait so long for all that is still coming, so nothing changes places
const LATE = 6000 // what has not come by then is not waited for

const CAMERA = 'place-signs' // name of the layer that tells the camera
const HIDDEN = 24 // zoom level from which the layer of the style shows: never
const DEFAULTS = { layer: 'place-pins', theme: undefined, animate: true, onClick: undefined }
const KEPT = ['class', 'subclass', 'name', 'name:en', 'name:latin', 'name:nonlatin'] // properties that a click tells

const onMap = new WeakMap()

/** Whether a map library has all that this needs: MapLibre GL JS from version 5 on. */
const canShow = (map) => Boolean(map.getLayersOrder && map.getPixelRatio && map.getProjection && map.setLayerZoomRange)

/**
 * Shows the places of a map as signs and dots. They take over a layer of the style, with its filter, pictures
 * (`pin|cafe|#f58220`), names, colours and order. In a library that cannot do it, that layer stays as it is.
 * Called again for the same map, it gives them back, and changes only the options that are named.
 */
export function addPlaces(map, options) {
  const there = onMap.get(map)
  if (there) return options ? there.update(options) : there
  const places = new Places(map, options)
  onMap.set(map, places)
  return places
}

/** Gives the next style of a map what the signs need, so that nothing blinks. */
export const keepPlaces = (map, style) => onMap.get(map)?.keep(style)

class Places {
  #map
  #options
  #names
  #painter
  #squares
  #live = new Set() // the places one sees, with those that fade out
  #events = []
  #forget
  #markers
  #frame = 0

  #layer // what the style says about the places
  #from // the zoom level of that layer
  #sight // the camera of the last frame
  #decidedFor // the matrix, and the names of the map, of the last decision
  #placement
  #round = 0
  #decided = -Infinity
  #movedAt = 0
  #waiting // since when there is nothing to see yet
  #roomed = -Infinity
  #dirty = true
  #fading = false

  constructor(map, options) {
    this.#map = map
    this.#options = { ...DEFAULTS, ...options }
    if (!canShow(map)) return
    this.#names = new Names(map)
    this.#painter = new Painter(map)
    this.#squares = new Squares(map, () => this.#wake())
    this.#listen()
    this.#start()
  }

  /** Changes some options, for example `{ theme: 'dark' }`. */
  update(options) {
    Object.assign(this.#options, options)
    if (this.#painter) this.#start()
    return this
  }

  /** Gives the map its own pins back. */
  remove() {
    onMap.delete(this.#map)
    this.#stop()
    if (!this.#painter || !styleReady(this.#map)) return
    this.#names.remove()
    this.#give()
  }

  /** The places one sees now: `sign` says who carries a sign, `point` where it is on the screen. */
  visible() {
    const { width = 0, height = 0 } = this.#sight ?? {}
    const isInside = ({ is, look, pixel }) =>
      is && look && pixel?.[0] > 0 && pixel[1] > 0 && pixel[0] < width && pixel[1] < height
    return [...this.#live].filter(isInside).map(told)
  }

  /** The place at a spot of the screen, or nothing. `reach` is how many pixels beside it still count. */
  at(point, reach = 4) {
    const [x, y] = Array.isArray(point) ? point : [point.x, point.y]
    const covers = (place) => {
      if (!place.is || !place.pixel || !place.look) return false
      const half = DOT.whole
      const [left, top] = place.pixel
      const dot = [left - half, top - half, left + half, top + half]
      return touches(
        [x, y, x, y],
        [place.is === SIGN ? this.#painter.boxOf(place, place.side, place.pixel) : dot],
        reach,
        reach,
      )
    }
    const found = [...this.#live].filter(covers)
    const away = ({ is, pixel }) => (is === SIGN ? 0 : 1 + Math.hypot(pixel[0] - x, pixel[1] - y))
    found.sort((a, b) => away(a) - away(b))
    return found.length ? told(found[0]) : null
  }

  /** Resolves once all places in sight are there and stand still. */
  async settled() {
    if (!this.#layer) return
    this.#map.triggerRepaint()
    for (let quiet = 0; quiet < 5;) {
      await new Promise((go) => setTimeout(go, 60))
      quiet = this.#squares.busy || this.#dirty || this.#fading ? 0 : quiet + 1
      if (!this.#layer || !onMap.has(this.#map)) return
    }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // The layer of the style

  keep(style) {
    const { layer } = this.#options
    const pins = style.layers.find(({ id }) => id === layer)
    if (!this.#layer || !pins) return
    this.#from = pins.minzoom ?? 0
    Object.assign(pins, { minzoom: HIDDEN, maxzoom: HIDDEN })
    keepNames(style, layer)
  }

  /** All places are in the tiles of zoom 14. On a map with hills the houses would stand higher than we think. */
  #fits() {
    const map = this.#map
    const layer = map.getLayer(this.#options.layer)
    const source = layer?.type === 'symbol' && map.getSource(layer.source)
    return source?.type === 'vector' && source.maxzoom === ZOOM && !map.getTerrain?.()
  }

  /** Takes the layer over, or looks at it again. */
  #start() {
    const map = this.#map
    if (!this.#events.length || !styleReady(map)) return // an event may still come after the end
    if (!this.#fits()) {
      if (this.#layer) {
        this.#names.remove()
        this.#give()
      }
      this.#layer = undefined
      return this.#wake()
    }
    const { layers, metadata } = map.getStyle()
    const layer = layers.find(({ id }) => id === this.#options.layer)
    if (layer.minzoom !== HIDDEN) {
      this.#from = layer.minzoom ?? 0
      map.setLayerZoomRange(layer.id, HIDDEN, HIDDEN) // so its filter and visibility still say what the page wants
    }
    this.#layer = layer.id
    if (!map.getLayer(CAMERA)) map.addLayer(this.#camera, layer.id)
    this.#names.start(layer.id)
    this.#squares.use({ source: map.getSource(layer.source), layer: layer['source-layer'] })
    const theme = this.#options.theme ?? metadata?.['humanlike-maps']?.theme ?? 'light'
    this.#read(theme)
    this.#wake()
  }

  /** The names, colours and pictures the style wants for the places. */
  #read(theme) {
    const map = this.#map
    const id = this.#layer
    const layout = (name) => map.getLayoutProperty(id, name)
    const look = {
      filter: map.getFilter(id) ?? true,
      name: layout('text-field'),
      icon: layout('icon-image'),
      order: layout('symbol-sort-key') ?? 0,
      color: map.getPaintProperty(id, 'text-color') ?? '#333333',
    }
    this.#squares.shown = layout('visibility') !== 'none'
    const key = JSON.stringify([look, theme])
    if (key === this.#squares.key) return
    const words = [...new Set([...KEPT, ...wordsIn(Object.values(look))])]
    // a place may have to tell more than it was asked for before
    if (words.some((word) => !this.#squares.words?.includes(word))) this.#squares.clear()
    this.#squares.use({ key, look, words, theme })
    this.#painter.use(theme)
    for (const { places } of this.#squares) for (const place of places) place.look = undefined
    for (const place of this.#live) this.#dress(place) // the others when their turn comes
  }

  /** The layer shows its pins again. */
  #give() {
    const map = this.#map
    if (map.getLayer(CAMERA)) map.removeLayer(CAMERA)
    if (map.getLayer(this.#layer)) map.setLayerZoomRange(this.#layer, this.#from, HIDDEN)
  }

  /** A layer that draws nothing: it is told the camera of every frame. */
  #camera = {
    id: CAMERA,
    type: 'custom',
    render: (_, args) => {
      const matrix = args.defaultProjectionData?.mainMatrix ?? args
      const { clientWidth, clientHeight } = this.#map.getCanvas()
      this.#sight = new Sight(Array.from(matrix), clientWidth, clientHeight)
    },
  }

  #listen() {
    const map = this.#map
    const on = (name, listener) => {
      this.#events.push([name, listener])
      map.on(name, listener)
    }
    const look = () => {
      if (map.style && this.#fits() !== Boolean(this.#layer && map.getLayer(CAMERA))) this.#start()
    }
    on('style.load', () => this.#start())
    // `map.setStyle` may change a style piece by piece, and then takes away what is not in the new one
    on('styledata', look)
    on('sourcedata', ({ sourceDataType }) => sourceDataType === 'metadata' && queueMicrotask(look))
    on('terrain', () => this.#start())
    on('render', () => this.#sight && this.#draw(true))
    on('click', (event) => {
      const place = this.#options.onClick && this.at(event.point)
      if (place) this.#options.onClick(place, event)
    })
    let isOver = false
    on('mousemove', ({ point }) => {
      if (!this.#options.onClick || map.isMoving()) return
      const isNow = Boolean(this.at(point, 0))
      if (isNow !== isOver) map.getCanvas().style.cursor = isNow ? 'pointer' : ''
      isOver = isNow
    })
    on('remove', () => this.#stop())
    this.#forget = onReplacedHouses(map, () => this.#squares.again())
    this.#markers = new Markers(map, () => this.#wake())
  }

  #stop() {
    for (const [name, listener] of this.#events) this.#map.off(name, listener)
    this.#events = []
    this.#forget?.()
    this.#markers?.remove()
    cancelAnimationFrame(this.#frame)
    this.#painter?.remove()
    this.#squares?.clear()
    this.#live.clear()
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Frame by frame

  #wake() {
    this.#dirty = true
    if (this.#events.length) this.#map.triggerRepaint()
  }

  #draw(isMapFrame) {
    const map = this.#map
    const now = performance.now()
    const { placement } = map.style ?? {}
    if (isMapFrame && (!this.#sight.isLike(this.#decidedFor) || this.#placement !== placement)) this.#dirty = true
    if (this.#dirty && now - this.#decided >= AGAIN) this.#decide(now)
    this.#fading = this.#painter.paint(this.#live, this.#sight, {
      ratio: map.getPixelRatio(),
      still: !map.isMoving(),
      risen: this.#risen(),
      animate: this.#options.animate !== false,
    })
    if ((this.#fading || this.#dirty) && !this.#frame) this.#frame = requestAnimationFrame(this.#between)
  }

  /** Between two pictures of the map fades go on, and the last decision after a movement is made. */
  #between = () => {
    this.#frame = 0
    if (this.#map.style) this.#draw(false)
  }

  /** How much of their height the houses have. */
  #risen() {
    return risen(this.#map) > 0 ? clamp((this.#map.getZoom() - HOUSES_FROM) / 0.3, 0, 1) : 0
  }

  #dress(place) {
    const { look } = this.#squares
    place.look = readHere().clothe(look, place.tags)
    place.lines = place.look && this.#live.has(place) ? linesOf(place.look.name) : undefined
    return place.look
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Who carries a sign, who is a dot, who is not there

  #decide(now) {
    const map = this.#map
    const sight = this.#sight
    // new colours are on their way: until they are there, all stays as it is
    if (!styleReady(map) || !map.getLayersOrder().length) return void (this.#decided = now - AGAIN + 60)
    if (!sight.isLike(this.#decidedFor)) this.#movedAt = now
    this.#decided = now
    this.#decidedFor = sight.matrix
    this.#placement = map.style?.placement
    this.#dirty = false
    const round = ++this.#round
    if (this.#layer) this.#read(this.#squares.theme)
    if (this.#layer && this.#squares.shown && map.getZoom() >= this.#from) {
      if (!this.#spread(now, sight, round)) return void (this.#round = round - 1)
    } else this.#names.keepRoom([])
    for (const place of this.#live) if (place.round !== round) place.is = 0
  }

  #spread(now, sight, round) {
    const map = this.#map
    const squares = this.#squares
    const [zoom, pitch] = [map.getZoom(), map.getPitch()]
    this.#names.sort()

    // a map with padding has its centre elsewhere: sizes go by the zoom in the middle of the picture
    const { lng, lat } = map.getCenter()
    const middle = sight.depth(worldX(lng), worldY(lat))
    // the map has jumped since its last picture, and its new middle lies behind the old camera: the next picture decides
    if (!(middle > 0)) {
      this.#decided = now - AGAIN + 60
      this.#dirty = true
      return false
    }
    const front = sight.ground(sight.width / 2, sight.height / 2)
    const seen = front ? zoom - Math.log2(front[2] / middle) : zoom
    const { disc, letters } = sizesAt(seen, pitch)
    Object.assign(this.#painter, { disc, letters })

    const around = squaresAround(sight, middle * 2 ** Math.max(0.7, zoom - FARTHEST))
    squares.want(around, now)
    // shops, houses and streets are there. The sea has none of them
    const isWhole =
      tilesLoaded(map) &&
      !squares.busy &&
      around
        .filter(([, , , inside]) => inside)
        .slice(0, 6)
        .every(squares.has)
    if (this.#live.size) this.#waiting = undefined
    else {
      this.#waiting ??= now
      if (now - this.#waiting < PATIENCE && !isWhole) {
        this.#decided = now - AGAIN + 60
        this.#dirty = true
        return false
      }
    }

    const height = this.#risen()
    if (height) squares.addLandmarks(landmarksOf(map)?.standing() ?? [])
    const isAbove = pitch < 20
    const all = this.#inReach(sight, { zoom, middle, height, isAbove, round })

    // While the map moves, whoever is there may stand a little closer and a little lower behind a roof, so nothing
    // flickers. At rest nobody has a right to stay: that is why a view always ends the same.
    const isMoving = map.isMoving()
    const atRest = !isMoving && now - this.#movedAt > REST
    const eye = sight.eye()
    const isSeen = (place) => {
      place.seen ??= !height || !squares.hides(place, eye, height, atRest ? 0 : 1.5 * place.is)
      return place.seen
    }
    const isBare = (x, y) => {
      if (!height || pitch < 18) return true
      const place = sight.ground(x, y)
      return Boolean(place) && !squares.hides({ x: place[0], y: place[1], height: 0 }, eye, height)
    }
    const { fixed, loose } = this.#names.boxes(sight, isBare)
    fixed.push(...(landmarksOf(map)?.boxes() ?? []))

    const near = clamp((pitch - 20) / 40, 0, 1) * (0.5 + 0.5 * clamp(seen - 16, 0, 1))
    const space = SPACE.above.map((value, i) => value + (SPACE.tilted[i] - value) * near)
    const own = this.#markers.room()
    const taken = new Net()
    const crowd = new Crowd()
    for (const place of all) {
      if (place.zoom < place.look.from - EARLIER || !isSeen(place)) continue
      const had = place.is === SIGN && !atRest
      const [gapX, gapY] = had ? space.map((value, i) => value - SPACE.less[i]) : space
      const [edgeX, edgeY] = had ? [-2, -2] : [3, 2]
      place.lines ??= linesOf(place.look.name)
      let best = Infinity
      let side
      // the name stands on the right, or on the left where only there is room
      for (const onLeft of had ? [place.side, !place.side] : [false, true]) {
        const box = this.#painter.boxOf(place, onLeft, place.pixel)
        if (touches(box, fixed, edgeX, edgeY) || own.touches(box, edgeX, edgeY)) continue
        const from = crowd.room(place.plan, this.#painter.boxOf(place, onLeft, place.plan), gapX, gapY)
        if (from < best) [best, side] = [from, onLeft]
        if (best <= 1) break
      }
      if (best <= LASTING) crowd.add(place.plan, this.#painter.boxOf(place, side, place.plan), best)
      if (best > 1) continue
      place.next = SIGN
      place.turn = side
      taken.add(this.#painter.boxOf(place, side, place.pixel))
    }
    if (seen >= DOTS_FROM) this.#addDots(all, { atRest, isSeen, taken, own, fixed, loose })

    for (const place of all) {
      if (place.next && !place.is) this.#live.add(place)
      if (place.next === SIGN) {
        if (place.is === SIGN && place.turn !== place.side) {
          place.before = { side: place.side, name: place.name }
          place.name = 0
        }
        place.side = place.turn
      }
      place.is = place.next
    }
    if (!isMoving || now - this.#roomed > 600) {
      this.#roomed = now
      this.#names.keepRoom(taken.boxes, sight, middle)
    } else this.#dirty = true
    if (!atRest || (!isWhole && now - this.#movedAt < LATE)) this.#dirty = true
    return true
  }

  /** The places on the screen and just beyond its edges, the more important ones first. */
  #inReach(sight, { zoom, middle, height, isAbove, round }) {
    const [aside, above, below] = isAbove ? EDGES.above : EDGES.tilted
    const all = []
    for (const { places, unit } of this.#squares) {
      for (const place of places) {
        if (place.look === null || place.twin) continue
        const { x, y } = place
        const spot = sight.spot(x, y, place.height * height * unit)
        if (!spot || spot[0] < -aside || spot[0] > sight.width + aside) continue
        if (spot[1] < -above || spot[1] > sight.height + below) continue
        const seenFrom = zoom + Math.log2(middle / sight.depth(x, y, place.height * height * unit))
        if (seenFrom < FARTHEST || !(place.look ?? this.#dress(place))) continue
        // From above it is decided on the ground plan: roofs lean away from the middle there, and neighbours would
        // shift against each other with every step
        const plan = (isAbove && sight.spot(x, y)) || spot
        Object.assign(place, { pixel: spot, plan, zoom: seenFrom, round, next: 0, seen: undefined })
        all.push(place)
      }
    }
    return all.sort((a, b) => a.look.order - b.look.order || a.x - b.x)
  }

  #addDots(all, { atRest, isSeen, taken, own, fixed, loose }) {
    const spots = new Set()
    const isDot = ({ is }) => is === DOTTED
    const inOrder = atRest ? all : [...all.filter(isDot), ...all.filter((place) => !isDot(place))]
    for (const place of inOrder) {
      if (place.next || !isSeen(place)) continue
      const [x, y] = place.pixel
      const spot = [x, y, x, y]
      if (taken.touches(spot, 3.5, 3) || own.touches(spot, 2, 2)) continue
      if (touches(spot, fixed, 1, 1) || touches(spot, loose, 2, 2)) continue
      const key = `${Math.round(x / 4)}/${Math.round(y / 4)}`
      if (spots.has(key)) continue
      spots.add(key)
      place.next = DOTTED
    }
  }
}

/** Sizes grow in steps with the zoom, on a tilted map a little earlier. */
function sizesAt(zoom, pitch) {
  const step = Math.floor(zoom - 0.05 + (pitch > 5 ? 0.08 : 0)) - 14
  const at = clamp(zoom - 15, 0, GROWTH.length - 1.001)
  const [from, to] = GROWTH.slice(Math.floor(at))
  return {
    disc: DISCS[clamp(step, 0, DISCS.length - 1)],
    letters: Math.round(8 * LETTERS * (from + (to - from) * (at % 1))) / 8,
  }
}

/**
 * The squares in sight and those just beyond the edges, the nearest first: [x, y, how far away, whether it is in sight].
 */
function squaresAround(sight, reach) {
  const size = 2 ** ZOOM
  const all = new Map()
  for (let row = 0; row <= 10; row++) {
    for (let column = -2; column <= 14; column++) {
      const place = sight.ground((column / 12) * sight.width, (row / 8) * sight.height)
      if (!place || place[2] > reach) continue
      const [x, y] = [Math.floor(place[0] * size), Math.floor(place[1] * size)]
      if (y < 0 || y >= size) continue
      const isInside = column >= 0 && column <= 12 && row <= 8
      const there = all.get(`${x}/${y}`)
      if (there) {
        there[2] = Math.min(there[2], place[2])
        there[3] ||= isInside
      } else all.set(`${x}/${y}`, [(x + size) % size, y, place[2], isInside])
    }
  }
  return [...all.values()].sort((a, b) => a[2] - b[2]).slice(0, 24)
}

/** The properties that an expression reads. */
function wordsIn(expression) {
  if (!Array.isArray(expression)) return []
  const [name, word] = expression
  if ((name === 'get' || name === 'has') && typeof word === 'string') return [word]
  return expression.flatMap(wordsIn)
}

function tilesLoaded(map) {
  try {
    return map.areTilesLoaded()
  } catch {
    return false // while the graphics card begins anew there are none to ask
  }
}

/** What the page gets to know about a place. */
function told(place) {
  const { id, look, tags, is, pixel } = place
  const { class: kind, subclass } = tags
  return {
    id,
    name: look.name,
    class: kind,
    subclass,
    at: whereIs(place),
    sign: is === SIGN,
    point: pixel,
    properties: tags,
  }
}
