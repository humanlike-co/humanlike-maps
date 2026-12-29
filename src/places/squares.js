// The places around here with the houses they stand on, square by square as the tiles bring them.
import { replacedHouses } from '../buildings.js'
import { fetchTile } from '../houses.js'
import { EARTH, RADIAN } from '../landmarks/math.js'
import { read, readHere } from './worker.js'

export const ZOOM = 14 // of the tiles
const WORLD = 2 ** ZOOM // squares around the world
const CELLS = 512 // of a square, as in reader.js
const MOST = 36 // squares that are kept
const PAUSES = [400, 1200, 3600] // milliseconds before a lost tile is asked for again
const MODEL = 0.05 // metres: the unit in which the models of the landmarks are written
const FARTHEST = 1500 // cells: farther away nothing hides a place

const average = (value) => (Array.isArray(value) ? value.reduce((a, b) => a + b, 0) / value.length : value)

export class Squares {
  /** Metres of the tallest thing around here. */
  tallest = 0
  /** How many tiles are on their way. */
  busy = 0

  #map
  #all = new Map()
  #failed = -Infinity
  #changed
  #turn = 0

  constructor(map, changed) {
    this.#map = map
    this.#changed = changed
  }

  [Symbol.iterator]() {
    return this.#all.values()
  }

  /** `source`: the vector source, `layer`: the places in it, `words`: what to keep of each, `look`: what the style says. */
  use(wanted) {
    Object.assign(this, wanted)
  }

  clear() {
    this.#turn++
    this.#all.clear()
  }

  has = ([x, y]) => Boolean(this.#all.get(`${x}/${y}`)?.spots)

  /** Asks for the squares in sight, the nearest first, and lets go of those left behind. */
  want(list, now) {
    for (const [x, y] of list) {
      const square = this.#all.get(`${x}/${y}`)
      if (square) square.used = now
      else if (now - this.#failed > 3000) this.#ask(x, y)
    }
    const left = [...this.#all.values()].filter(({ spots, used }) => spots && now - used > 2000)
    left.sort((a, b) => a.used - b.used)
    for (const { key } of left.slice(0, Math.max(0, this.#all.size - MOST))) this.#all.delete(key)
    this.tallest = Math.max(0, ...[...this].map(({ tallest }) => tallest))
  }

  async #ask(x, y) {
    const { tiles } = this.source
    if (!tiles) return // the map itself does not know yet where they are
    const key = `${x}/${y}`
    const turn = this.#turn
    const latitude = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / WORLD)))
    const metres = (EARTH * Math.cos(latitude)) / WORLD
    const square = { key, x, y, metres, unit: 1 / (metres * WORLD), places: [], tallest: 0, used: performance.now() }
    this.#all.set(key, square)
    this.busy++
    try {
      const { layer, words, look } = this
      const [bytes, gone] = await Promise.all([this.#fetch(x, y), this.#gone(square)])
      const { list, ...found } = await read('square', bytes, { layer, words, look, metres, gone })
      if (turn !== this.#turn) return
      square.places = list.map(({ id, tags, spot, look: own, twin }) => ({
        ...{ id, tags, spot, twin, square, look: look === this.look ? own : undefined },
        ...{ is: 0, alpha: 0, size: 0, name: 0, side: 0 },
      }))
      this.#stand(square, found)
      Object.assign(square, { spots: found.spots, open: found.open })
    } catch (error) {
      if (turn !== this.#turn) return
      this.#all.delete(key)
      this.#failed = performance.now()
      setTimeout(this.#changed, 3100)
      console.warn(`humanlike-maps: no places for ${key}: ${error.message}`)
    } finally {
      this.busy--
      this.#changed()
    }
  }

  async #fetch(x, y) {
    const row = this.source.scheme === 'tms' ? WORLD - 1 - y : y
    for (let turn = 0; ; turn++) {
      try {
        return await fetchTile(this.#map, this.source, [ZOOM, x, row], AbortSignal.timeout?.(15000))
      } catch (error) {
        if (turn === PAUSES.length) throw error
        await new Promise((go) => setTimeout(go, PAUSES[turn]))
      }
    }
  }

  /** A spot in each house of a square that a landmark stands in for. */
  async #gone({ x, y }) {
    const { points } = await replacedHouses(this.#map)
    const near = ([a, b]) => a > -0.1 && a < 1.1 && b > -0.1 && b < 1.1
    return points.map((point) => [point[0] * WORLD - x, point[1] * WORLD - y]).filter(near)
  }

  /** Other landmarks than before stand in for other houses. */
  async again() {
    const turn = this.#turn
    await Promise.all(
      [...this].map(async (square) => {
        const { spots, open, metres } = square
        if (!spots) return
        this.busy++
        try {
          const [bytes, gone] = await Promise.all([this.#fetch(square.x, square.y), this.#gone(square)])
          const found = await read('roofs', bytes, spots, open, metres, gone)
          if (turn === this.#turn) this.#stand(square, found)
        } catch {
          // the roofs stay as they were
        } finally {
          this.busy--
          this.#changed()
        }
      }),
    )
  }

  #stand(square, { heights, places, field, tallest }) {
    Object.assign(square, { field, tallest, landmarks: new Set() })
    square.places.forEach((place, i) => {
      place.x = (square.x + places[2 * i]) / WORLD
      place.y = (square.y + places[2 * i + 1]) / WORLD
      place.height = heights[i]
      if (!place.alpha) place.drawn = heights[i]
    })
  }

  /**
   * Landmarks are models of their own, none of the houses in the tiles. Once they are there they count as houses, and
   * places inside stand on their roof.
   */
  addLandmarks(landmarks) {
    for (const { id, x, y, height, unit, model } of landmarks) {
      if (!model?.parts) continue
      for (const square of this) {
        if (!square.field || square.landmarks.has(id)) continue
        square.landmarks.add(id)
        const metre = unit * WORLD // in parts of the square
        const [left, top] = [x * WORLD - square.x, y * WORLD - square.y]
        const [west, south, wide, high] = model.area
        const [from, to] = [left + west * metre, left + (west + wide) * metre]
        const [upper, lower] = [top - south * metre, top - (south + high) * metre]
        if (Math.max(from, to) < 0 || Math.min(from, to) > 1) continue
        if (Math.max(upper, lower) < 0 || Math.min(upper, lower) > 1) continue
        this.#raise(square, height, model.parts, ([east, north]) => [
          left + east * MODEL * metre,
          top - north * MODEL * metre,
        ])
      }
    }
  }

  #raise(square, height, parts, place) {
    const { field } = square
    const under = new Set()
    for (const [, tops, ...rings] of parts) {
      const tenths = Math.round(average(tops) * MODEL * 10)
      if (!(tenths > 0)) continue
      const own = rings.map((ring) => {
        const moved = new Array(ring.length)
        for (let i = 0; i < ring.length; i += 2) [moved[i], moved[i + 1]] = place([ring[i], ring[i + 1]])
        return moved
      })
      readHere().eachCell(own, (cell) => {
        if (field[cell] >= tenths) return
        field[cell] = tenths
        under.add(cell)
      })
    }
    if (!under.size) return
    square.tallest = Math.max(square.tallest, height)
    this.tallest = Math.max(this.tallest, height)
    for (const each of square.places) {
      const [column, row] = [each.x * WORLD - square.x, each.y * WORLD - square.y]
      const cell = Math.floor(row * CELLS) * CELLS + Math.floor(column * CELLS)
      if (!under.has(cell)) continue
      each.height = field[cell] / 10
      if (!each.alpha) each.drawn = each.height
    }
  }

  /**
   * Whether something taller stands between a place and the eye: one walks along the line, cell by cell.
   *
   * @param {{ x: number, y: number, height: number }} place
   * @param {[number, number, number]} eye
   * @param {number} risen how much of their height the houses have, from 0 to 1
   * @param {number} more metres that a place may be lower
   */
  hides({ x, y, height }, eye, risen, more = 0) {
    const whole = CELLS * WORLD
    const [fromX, fromY] = [x * whole, y * whole]
    const [wayX, wayY] = [eye[0] * whole - fromX, eye[1] * whole - fromY]
    const way = Math.hypot(wayX, wayY)
    if (way < 2) return false
    const unit = 1 / (EARTH * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * y)))))
    const start = height * risen + 1 + more
    const slope = (eye[2] / unit - start) / way // metres higher with every cell
    const end = Math.min(way, (this.tallest * risen - start) / slope, FARTHEST)
    const [stepX, stepY] = [wayX / way, wayY / way]
    let [column, row] = [-1, -1]
    let field
    for (let step = 1.6; step < end; step++) {
      const [cellX, cellY] = [Math.floor(fromX + stepX * step), Math.floor(fromY + stepY * step)]
      if (cellX >> 9 !== column || cellY >> 9 !== row) {
        column = cellX >> 9
        row = cellY >> 9
        field = this.#all.get(`${column}/${row}`)?.field
      }
      if (field && (field[(cellY & 511) * CELLS + (cellX & 511)] / 10) * risen > start + slope * step) return true
    }
    return false
  }
}

/** Longitude and latitude of a place, from its spot in a square. */
export function whereIs({ square, spot: [x, y] }) {
  const [east, south] = [(square.x + x) / WORLD, (square.y + y) / WORLD]
  return [east * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * south))) / RADIAN]
}
