// The houses of the map, one by one.
//
// A tile of the map joins all houses of one height to a single object, often thousands of them. A landmark takes the
// place of its own house, and must not take all the others away with it. So the raised houses have tiles of their own:
// the same ones, read once more, with nothing in them but houses, and without those few. MapLibre GL JS lets us do that.

const PROTOCOL = 'raised-houses'
const known = new Map() // which source an address of this kind belongs to
const libraries = new WeakSet()
let last = 0

/** Whether single houses can be taken out of the tiles of a source. */
export const canCut = (library, { tiles }) =>
  typeof library?.addProtocol === 'function' &&
  tiles.every((each) => /^https?:/.test(each) && !each.replace(/\{[zxy]\}/g, '').includes('{'))

/**
 * A source with nothing but the houses of another one.
 *
 * @param library MapLibre GL JS
 * @param map
 * @param source the vector source of the map, once it knows its tiles
 * @param {() => Promise<[number, number][]>} leftOut a point in each house that has to go, on the square world
 * @returns the source for `map.addSource`, and a function that forgets it
 */
export function housesSource(library, map, { tiles, scheme = 'xyz', maxzoom }, leftOut) {
  if (!libraries.has(library)) library.addProtocol(PROTOCOL, answer)
  libraries.add(library)
  const id = ++last
  known.set(id, { map, tiles, scheme, leftOut })
  const address = `${PROTOCOL}://${id}/{z}/{x}/{y}`
  return {
    source: { type: 'vector', tiles: [address], scheme, minzoom: Math.min(14, maxzoom), maxzoom },
    forget: () => known.delete(id),
  }
}

/** Up to MapLibre GL JS 3 the library gives a function to call, from version 4 on it waits for a promise. */
function answer({ url }, how) {
  if (typeof how !== 'function') return read(url, how?.signal).then((data) => ({ data }))
  const stop = new AbortController()
  read(url, stop.signal).then((data) => how(null, data), how)
  return { cancel: () => stop.abort() }
}

async function read(url, signal) {
  const [id, z, x, y] = url.split('/').slice(-4).map(Number)
  if (!known.has(id)) return new ArrayBuffer(0)
  const { map, leftOut, ...source } = known.get(id)
  const [tile, points] = await Promise.all([fetchTile(map, source, [z, x, y], signal), leftOut()])
  if (!tile.length) return new ArrayBuffer(0)
  const size = 2 ** z
  const row = source.scheme === 'tms' ? size - 1 - y : y
  const near = points
    .map((point) => [point[0] * size - x, point[1] * size - row])
    .filter((point) => point.every((each) => each > -0.1 && each < 1.1))
  return cutHouses(tile, near)
}

/** The bytes of a tile. None where there is no such tile, as in the middle of the sea. */
export async function fetchTile(map, { tiles }, [z, x, y], signal) {
  const address = tiles[(x + y) % tiles.length].replace(/\{([zxy])\}/g, (_, key) => ({ z, x, y })[key])
  // what the page wants to add to each request, such as a key for its own tiles
  const request = (await map._requestManager?.transformRequest?.(address, 'Tile')) ?? { url: address }
  const { headers, credentials } = request
  const tile = await fetch(request.url, { headers, credentials, signal })
  if (tile.status === 204 || tile.status === 404) return new Uint8Array(0)
  if (!tile.ok) throw new Error(`${tile.status} ${address}`)
  return new Uint8Array(await tile.arrayBuffer())
}

// ---------------------------------------------------------------------------------------------------------------------
// Inside a tile. How it is written: https://github.com/mapbox/vector-tile-spec

const LAYER = 3 // of a tile
const [NAME, OBJECT, KEY, EXTENT] = [1, 2, 3, 5] // of a layer
const [TAGS, GEOMETRY] = [2, 4] // of an object
const [MOVE, LINE, CLOSE] = [1, 2, 7] // of a geometry

/**
 * A tile with nothing but the houses of another one, without those in which one of the points lies.
 *
 * Some houses are drawn in parts, and their outline says `hide_3d`. Where most of the parts are missing, as at the
 * Louvre, the outline stands for the house and says that no more.
 *
 * @param {Uint8Array} tile
 * @param {[number, number][]} points places in the tile, from 0 to 1
 * @returns {ArrayBuffer}
 */
export function cutHouses(tile, points) {
  const text = ({ from, to }) => new TextDecoder().decode(tile.subarray(from, to))
  const isHouses = ({ from, to }) =>
    fields(tile, from, to).some((each) => each.field === NAME && text(each) === 'building')
  const layer = fields(tile).find((each) => each.field === LAYER && isHouses(each))
  if (!layer) return new ArrayBuffer(0)

  const parts = fields(tile, layer.from, layer.to)
  const hide = parts.filter(({ field }) => field === KEY).findIndex((key) => text(key) === 'hide_3d')
  if (!points.length && hide < 0) return tile.slice(layer.start, layer.to).buffer

  const extent = parts.find(({ field }) => field === EXTENT)?.value ?? 4096
  const objects = new Map()
  for (const part of parts) if (part.field === OBJECT) objects.set(part, objectOf(tile, part, hide))
  const near = lookup([...objects.values()].flatMap(({ houses }) => houses))
  const places = points.map(([x, y]) => [x * extent, y * extent])
  const gone = new Set(places.flatMap(([x, y]) => near(x, y).filter((house) => holds(house, x, y))))
  const isDrawn = ([x, y]) => near(x, y).some((house) => !house.hidden && holds(house, x, y))
  const hasParts = (outline) => {
    const spots = spotsIn(outline)
    return spots.filter(isDrawn).length >= spots.length / 2
  }

  const kept = parts.map((part) => {
    const object = objects.get(part)
    if (!object) return [tile.subarray(part.start, part.to)]
    const { hidden, houses } = object
    const stay = houses.filter((house) => !gone.has(house) && !(hidden && hasParts(house)))
    if (!stay.length) return []
    if (!hidden && stay.length === houses.length) return [tile.subarray(part.start, part.to)]
    return message(OBJECT, written(tile, object, stay, hide))
  })
  return joined(message(LAYER, kept.flat())).buffer
}

/** One object of the layer and its houses, each an outline and its courtyards. */
function objectOf(tile, { from, to }, hide) {
  const parts = fields(tile, from, to)
  const content = (wanted, read) => parts.filter(({ field }) => field === wanted).flatMap((part) => read(tile, part))
  const tags = content(TAGS, numbers)
  const hidden = tags.some((key, i) => i % 2 === 0 && key === hide)
  const houses = []
  let turn = 0
  for (const ring of content(GEOMETRY, ringsOf)) {
    const way = Math.sign(areaOf(ring))
    turn ||= way
    // the outline of a house turns one way, its courtyards turn the other way and come after it
    if (way && way === turn) houses.push({ rings: [ring], box: boxOf(ring), hidden })
    else houses.at(-1)?.rings.push(ring)
  }
  return { parts, tags, hidden, houses }
}

/** Gives a function that knows which houses may stand at a place: each is noted in all squares that it touches. */
function lookup(houses) {
  const squares = new Map()
  const line = (value) => Math.floor(value / 64)
  for (const house of houses) {
    const { west, north, east, south } = house.box
    for (let x = line(west); x <= line(east); x++) {
      for (let y = line(north); y <= line(south); y++) {
        const key = x * 1000 + y
        if (squares.has(key)) squares.get(key).push(house)
        else squares.set(key, [house])
      }
    }
  }
  return (x, y) => squares.get(line(x) * 1000 + line(y)) ?? []
}

/** Some places in a house, evenly spread. */
function spotsIn(house) {
  const { west, north, east, south } = house.box
  const step = Math.min(Math.max(east - west, south - north) / 5, 40)
  const spots = []
  for (let x = west + step / 2; x < east; x += step) {
    for (let y = north + step / 2; y < south; y += step) if (holds(house, x, y)) spots.push([x, y])
  }
  return spots
}

/** Whether a place lies in a house or its courtyards. */
function holds({ box, rings: [ring] }, x, y) {
  if (x < box.west || x > box.east || y < box.north || y > box.south) return false
  let inside = false
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ay = ring[i + 1]
    const by = ring[j + 1]
    if (ay > y !== by > y && x < ((ring[j] - ring[i]) * (y - ay)) / (by - ay) + ring[i]) inside = !inside
  }
  return inside
}

/** The content of an object with only some of its houses, which do not hide any more. */
function written(tile, { parts, tags }, houses, hide) {
  return parts.flatMap(({ field, start, to }) => {
    if (field === GEOMETRY) return message(GEOMETRY, [geometryOf(houses.flatMap(({ rings }) => rings))])
    if (field !== TAGS) return [tile.subarray(start, to)]
    const out = []
    for (let i = 0; i < tags.length; i += 2) if (tags[i] !== hide) write(out, tags[i], tags[i + 1])
    return message(TAGS, [Uint8Array.from(out)])
  })
}

/** The fields of a message: where each begins, its content, and its value when that is a number. */
function fields(bytes, from = 0, to = bytes.length) {
  const all = []
  const reader = { bytes, at: from }
  while (reader.at < to) {
    const start = reader.at
    const tag = number(reader)
    const kind = tag & 7
    const value = kind === 0 || kind === 2 ? number(reader) : undefined
    const content = reader.at
    if (kind === 2) reader.at += value
    else if (kind !== 0) reader.at += kind === 1 ? 8 : 4
    all.push({ field: tag >> 3, start, from: content, to: reader.at, value })
  }
  return all
}

/** Seven bits in each byte, the lowest first. */
function number(reader) {
  let value = 0
  let place = 1
  let byte
  do {
    byte = reader.bytes[reader.at++]
    value += (byte & 127) * place
    place *= 128
  } while (byte > 127)
  return value
}
const signed = (value) => (value % 2 ? -(value + 1) / 2 : value / 2)

function numbers(bytes, { from, to }) {
  const all = []
  const reader = { bytes, at: from }
  while (reader.at < to) all.push(number(reader))
  return all
}

/** Each ring as x, y, x, y and so on. */
function ringsOf(bytes, { from, to }) {
  const rings = []
  const reader = { bytes, at: from }
  let x = 0
  let y = 0
  while (reader.at < to) {
    const command = number(reader)
    if ((command & 7) === CLOSE) continue
    if ((command & 7) === MOVE) rings.push([])
    const ring = rings.at(-1)
    for (let left = command >> 3; left > 0; left--) {
      x += signed(number(reader))
      y += signed(number(reader))
      ring.push(x, y)
    }
  }
  return rings
}

function areaOf(ring) {
  let area = 0
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    area += ring[j] * ring[i + 1] - ring[i] * ring[j + 1]
  }
  return area
}

function boxOf(ring) {
  let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < ring.length; i += 2) {
    west = Math.min(west, ring[i])
    east = Math.max(east, ring[i])
    north = Math.min(north, ring[i + 1])
    south = Math.max(south, ring[i + 1])
  }
  return { west, north, east, south }
}

function geometryOf(rings) {
  const out = []
  let x = 0
  let y = 0
  const step = (value) => write(out, value < 0 ? -value * 2 - 1 : value * 2)
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) {
      if (i === 0) write(out, MOVE + 8)
      if (i === 2) write(out, LINE + 8 * (ring.length / 2 - 1))
      step(ring[i] - x)
      step(ring[i + 1] - y)
      x = ring[i]
      y = ring[i + 1]
    }
    write(out, CLOSE + 8)
  }
  return Uint8Array.from(out)
}

function write(out, ...values) {
  for (let value of values) {
    for (; value > 127; value = Math.floor(value / 128)) out.push((value % 128) + 128)
    out.push(value)
  }
}

/** The pieces of a message with its number and length before them. */
function message(field, pieces) {
  const head = []
  write(head, field * 8 + 2)
  write(head, size(pieces))
  return [Uint8Array.from(head), ...pieces]
}
const size = (pieces) => pieces.reduce((sum, piece) => sum + piece.length, 0)

function joined(pieces) {
  const whole = new Uint8Array(size(pieces))
  let at = 0
  for (const piece of pieces) {
    whole.set(piece, at)
    at += piece.length
  }
  return whole
}
