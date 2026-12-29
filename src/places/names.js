// The names the map writes by itself, and the signs of places between them. Names of towns, quarters and landmarks go
// first. Those of streets lie on the ground: they make room for the signs, and on a tilted map the houses stand before
// them.
import { LAYER as HOUSES } from '../buildings.js'
import { onMissingImage } from '../images.js'
import { landmarksOf } from '../landmarks/index.js'
import { clamp, RADIAN } from '../landmarks/math.js'
import { isTilted } from '../landmarks/signs.js'
import { Sight } from './sight.js'

const ROOM = 'place-room' // name of the source, the layer and its pictures
const BEYOND = 100 // pixels around the screen in which a map library places names as well
const SEEN = 40 // so many times the way to the middle of the map: farther away nothing is kept free

export class Names {
  #map
  #before
  #streets = [] // the layers of their names, and which layer follows each
  #low = false
  #room = ''

  constructor(map) {
    this.#map = map
    onMissingImage(map, (id) => {
      const [name, width, height] = id.split('|')
      if (name !== ROOM || map.hasImage(id)) return
      const [wide, tall] = [width / 4, height / 4]
      map.addImage(id, { width: wide, height: tall, data: new Uint8Array(4 * wide * tall) }, { pixelRatio: 0.25 })
    })
  }

  /** Looks at a new style. `before` is the layer of the places. */
  start(before) {
    const map = this.#map
    const { layers } = map.getStyle()
    this.#before = before
    this.#low = false
    this.#room = ''
    const isFlat = ({ layout = {} }) =>
      !['text', 'icon'].some((each) => layout[`${each}-rotation-alignment`] === 'viewport')
    // road signs with a number stand upright: they stay above the houses
    this.#streets = layers.flatMap((layer, i) => {
      const alongStreets =
        /^transportation/.test(layer['source-layer']) && layer.layout?.['symbol-placement'] === 'line'
      return layer.type === 'symbol' && alongStreets && isFlat(layer) ? [[layer.id, layers[i + 1]?.id]] : []
    })
    if (!map.getSource(ROOM)) map.addSource(ROOM, SOURCE)
    if (!map.getLayer(ROOM)) map.addLayer(LAYER, before)
  }

  /** Leaves the map as it was. */
  remove() {
    const map = this.#map
    this.#lift()
    if (map.getLayer(ROOM)) map.removeLayer(ROOM)
    if (map.getSource(ROOM)) map.removeSource(ROOM)
  }

  /** Puts the names of the streets under the houses while the map is tilted, and above them again. */
  sort() {
    const map = this.#map
    const down = isTilted(map) && Boolean(map.getLayer(HOUSES))
    if (!down) return this.#lift()
    const order = map.getLayersOrder()
    const houses = order.indexOf(HOUSES)
    for (const [id] of this.#streets) if (order.indexOf(id) > houses) map.moveLayer(id, HOUSES)
    this.#low = true
  }

  #lift() {
    const map = this.#map
    if (!this.#low) return
    this.#low = false
    for (const [id, next] of [...this.#streets].reverse()) {
      if (map.getLayer(id)) map.moveLayer(id, map.getLayer(next) ? next : this.#before)
    }
    landmarksOf(map)?.order(isTilted(map)) // the models lie just below these names, and came up with them
  }

  /**
   * Where the names of the map are now, as boxes: those a sign keeps away from, and those of the streets, which are only
   * in the way of dots. The library knows them for the moment in which it has placed them, so they move along.
   *
   * @param {(x: number, y: number) => boolean} isBare whether no house stands before a spot of the ground
   */
  boxes(sight, isBare) {
    const placement = this.#map.style?.placement
    const index = placement?.collisionIndex
    const { boxKeys, bboxes, circles } = index?.grid ?? {}
    const matrix = matrixOf(index)
    const [fixed, loose] = [[], []]
    if (!boxKeys || !bboxes || !circles || !matrix) return { fixed, loose }

    const then = new Sight(matrix, sight.width, sight.height)
    const still = sight.isLike(matrix)
    const move = (x, y) => {
      if (still) return [x, y]
      const place = then.ground(x, y)
      return place && sight.spot(place[0], place[1])
    }
    const streets = new Set(this.#streets.map(([id]) => id))
    const known = new Map()
    const isStreet = (key) => {
      if (!known.has(key)) {
        const { featureIndex, bucketIndex } = placement.retainedQueryData?.[key] ?? {}
        known.set(key, Boolean(featureIndex?.bucketLayerIDs?.[bucketIndex]?.some((id) => streets.has(id))))
      }
      return known.get(key)
    }

    boxKeys.forEach((key, i) => {
      // what may overlap is no name: the empty pictures under our own signs and under the landmarks
      if ((key?.overlapMode ?? 'never') !== 'never' || isStreet(key?.bucketInstanceId)) return
      const [left, top, right, bottom] = [0, 1, 2, 3].map((side) => bboxes[4 * i + side] - BEYOND)
      const middle = move((left + right) / 2, (top + bottom) / 2)
      if (middle) fixed.push(around(middle, (right - left) / 2, (bottom - top) / 2))
    })
    for (let i = 0; i + 2 < circles.length; i += 3) {
      const middle = move(circles[i] - BEYOND, circles[i + 1] - BEYOND)
      const radius = circles[i + 2] * 0.8
      if (middle && isBare(...middle)) loose.push(around(middle, radius, radius))
    }
    return { fixed, loose }
  }

  /**
   * Keeps the names of streets away from the signs: under each lies an empty picture of its size. The map draws pictures
   * smaller the farther away they are, so these are larger by as much.
   */
  keepRoom(boxes, sight, middle) {
    const source = this.#map.getSource(ROOM)
    if (!source) return
    const size = 512 * 2 ** this.#map.getZoom()
    const features = []
    const key = []
    for (const [left, top, right, bottom] of boxes) {
      const place = sight.ground((left + right) / 2, (top + bottom) / 2)
      if (!place || place[2] > SEEN * middle) continue
      const [x, y, depth] = place
      const [wide, tall] = [8 * Math.round((right - left) / 8), 4 * Math.round((bottom - top) / 4)]
      const scale = 1 / clamp(0.5 + (0.5 * middle) / depth, 0.5, 4)
      key.push([Math.round((x * size) / 5), Math.round((y * size) / 5), wide, tall, scale.toFixed(1)].join(' '))
      const coordinates = [x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RADIAN]
      features.push({
        type: 'Feature',
        properties: { icon: `${ROOM}|${wide}|${tall}`, scale },
        geometry: { type: 'Point', coordinates },
      })
    }
    const room = key.sort().join()
    if (room === this.#room) return
    this.#room = room
    source.setData({ type: 'FeatureCollection', features })
  }
}

const SOURCE = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }
const LAYER = {
  id: ROOM,
  type: 'symbol',
  source: ROOM,
  layout: {
    'icon-image': ['get', 'icon'],
    'icon-size': ['get', 'scale'],
    'icon-overlap': 'cooperative',
    'icon-padding': 1,
  },
}

/** The next style of a map gets them at once, so that nothing blinks. */
export function keepNames(style, before) {
  style.sources[ROOM] = SOURCE
  const at = style.layers.findIndex(({ id }) => id === before)
  style.layers.splice(at, 0, LAYER)
}

const around = ([x, y], wide, tall) => [x - wide, y - tall, x + wide, y + tall]

/** The camera at the moment in which the names were placed: MapLibre GL JS 5 and 6 keep it in different ways. */
function matrixOf(index) {
  try {
    return index.projectedCamera?.mercatorMatrix ?? index.transform.getProjectionDataForCustomLayer(false).mainMatrix
  } catch {
    return null // while the graphics card begins anew
  }
}
