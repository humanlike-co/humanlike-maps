// Reads the places of a tile, and the roofs on which they stand. It runs beside the page, in a worker that gets nothing
// but the text of this one function. So all it needs is inside, also when a build tool has given everything new names.

/**
 * @returns `square` reads a whole tile, `roofs` only its houses, `clothe` says what the style makes of a place, and
 *   `eachCell` counts through the cells of a shape
 */
export function makeReader() {
  const CELLS = 512 // a tile as a net of heights: this many cells a side, some four metres each
  const LEVELS = [13, 14, 15, 16, 17, 18, 22] // zoom levels at which a style is asked whether it shows a place
  const BLOCKS = 48 // squares a side to find what is near
  const DOOR = 5 // metres from a wall in which a place still belongs to the house
  const TWIN = 45 // metres
  // these stand where they are marked, not in the next house
  const OPEN = 'park garden dog_park pitch stadium golf beach swimming_pool attraction castle monument historic railway'
  const isOpen = ({ class: kind }) => OPEN.split(' ').includes(kind)

  // -------------------------------------------------------------------------------------------------------------------
  // What the style says: https://maplibre.org/maplibre-style-spec/expressions, as far as layers of places need it

  const compare = {
    '==': (a, b) => a === b,
    '!=': (a, b) => a !== b,
    '<': (a, b) => a < b,
    '<=': (a, b) => a <= b,
    '>': (a, b) => a > b,
    '>=': (a, b) => a >= b,
  }
  const text = (value) => (value === null || value === undefined ? '' : String(value))

  function say(expression, tags, zoom, known = {}) {
    if (!Array.isArray(expression)) return expression
    const [name, ...rest] = expression
    const [first, second, third] = rest
    const value = (part) => say(part, tags, zoom, known)
    if (compare[name]) return compare[name](value(first), value(second))
    switch (name) {
      case 'literal':
        return first
      case 'get':
        return tags[value(first)]
      case 'has':
        return tags[value(first)] !== undefined
      case 'zoom':
        return zoom
      case 'let': {
        const more = { ...known }
        for (let i = 0; i + 1 < rest.length; i += 2) more[rest[i]] = say(rest[i + 1], tags, zoom, more)
        return say(rest[rest.length - 1], tags, zoom, more)
      }
      case 'var':
        return known[first]
      case '!':
        return !value(first)
      case 'all':
        return rest.every(value)
      case 'any':
        return rest.some(value)
      case 'coalesce':
        for (const part of rest) {
          const found = value(part)
          if (found !== null && found !== undefined) return found
        }
        return null
      case 'case':
        for (let i = 0; i + 1 < rest.length; i += 2) if (value(rest[i])) return value(rest[i + 1])
        return value(rest[rest.length - 1])
      case 'match': {
        const wanted = value(first)
        for (let i = 1; i + 1 < rest.length; i += 2) {
          const label = rest[i]
          if (Array.isArray(label) ? label.includes(wanted) : label === wanted) return value(rest[i + 1])
        }
        return value(rest[rest.length - 1])
      }
      case 'step': {
        const at = value(first)
        let found = second
        for (let i = 2; i < rest.length; i += 2) if (at >= rest[i]) found = rest[i + 1]
        return value(found)
      }
      case 'in':
        return Boolean(value(second)?.includes?.(value(first)))
      case '+':
        return rest.reduce((sum, part) => sum + Number(value(part) ?? 0), 0)
      case '*':
        return rest.reduce((all, part) => all * Number(value(part) ?? 0), 1)
      case '-':
        return rest.length > 1 ? value(first) - value(second) : -value(first)
      case '/':
        return value(first) / value(second)
      case 'to-number':
        return Number(value(first))
      case 'to-string':
        return text(value(first))
      case 'concat':
        return rest.map((part) => text(value(part))).join('')
      case 'format':
        return rest
          .map((part) => (part && typeof part === 'object' && !Array.isArray(part) ? '' : text(value(part))))
          .join('')
      case 'upcase':
        return text(value(first)).toUpperCase()
      case 'downcase':
        return text(value(first)).toLowerCase()
      case 'split':
        return text(value(first)).split(value(second))
      case 'join':
        return value(first).join(value(second))
      case 'slice':
        return value(first).slice(value(second), third === undefined ? undefined : value(third))
      default:
        throw new Error(`"${name}" in the layer of the places`)
    }
  }

  /** What the style makes of a place: from which zoom on it is there, how important, its name, colours and picture. */
  function clothe({ filter, name, order, color, icon }, tags) {
    const from = LEVELS.find((zoom) => say(filter, tags, zoom))
    if (from === undefined) return null
    const last = LEVELS[LEVELS.length - 1]
    const said = text(say(name, tags, last)).trim()
    if (!said) return null
    const [, shape, paint] = text(say(icon, tags, last)).split('|')
    return { from, name: said, order: Number(say(order, tags, last)) || 0, ink: say(color, tags, last), shape, paint }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // What a tile holds: https://github.com/mapbox/vector-tile-spec

  const letters = new TextDecoder()

  /** Calls `found(tags, type, rings, id)` for all objects of a layer. A ring is x, y, x, y and so on, in parts of the tile. */
  function eachObject(bytes, wanted, found) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const written = (from, to) => letters.decode(bytes.subarray(from, to))
    const signed = (value) => (value >> 1) ^ -(value & 1)
    let at = 0

    const number = () => {
      let value = 0
      let place = 1
      let byte
      do {
        byte = bytes[at++]
        value += (byte & 127) * place
        place *= 128
      } while (byte > 127)
      return value
    }
    /** Where the next piece ends, after its length has been read. */
    const end = () => {
      const size = number()
      return at + size
    }
    const skip = (kind) => {
      if (kind === 0) number()
      else if (kind === 2) at = end()
      else at += kind === 1 ? 8 : 4
    }

    const valueUpTo = (to) => {
      let value
      while (at < to) {
        const field = number() >> 3
        if (field === 1) {
          const last = end()
          value = written(at, last)
          at = last
        } else if (field === 2) {
          value = view.getFloat32(at, true)
          at += 4
        } else if (field === 3) {
          value = view.getFloat64(at, true)
          at += 8
        } else {
          value = number()
          if (field === 6) value = signed(value)
          if (field === 7) value = Boolean(value)
        }
      }
      return value
    }

    const ringsOf = ([from, to], extent) => {
      const rings = []
      let ring
      let x = 0
      let y = 0
      at = from
      while (at < to) {
        const command = number()
        const kind = command & 7
        if (kind === 7) continue // the ring is closed
        for (let left = command >> 3; left > 0; left--) {
          x += signed(number())
          y += signed(number())
          if (kind === 1) rings.push((ring = []))
          ring.push(x / extent, y / extent)
        }
      }
      return rings
    }

    const object = ([from, to], { keys, values, extent }) => {
      const tags = {}
      let type
      let id
      let shape = [0, 0]
      at = from
      while (at < to) {
        const tag = number()
        if (tag === 8) id = number()
        else if (tag === 24) type = number()
        else if (tag === 18) {
          for (const last = end(); at < last;) {
            const key = keys[number()]
            tags[key] = values[number()]
          }
        } else if (tag === 34) {
          const last = end()
          shape = [at, last]
          at = last
        } else skip(tag & 7)
      }
      found(tags, type, ringsOf(shape, extent), id)
    }

    const layer = (to) => {
      const all = { keys: [], values: [], extent: 4096 }
      const objects = []
      let name
      while (at < to) {
        const tag = number()
        const field = tag >> 3
        if (field === 5) all.extent = number()
        else if ((tag & 7) !== 2) skip(tag & 7)
        else {
          const last = end()
          if (field === 1) name = written(at, last)
          if (field === 1 && name !== wanted) break
          if (field === 2) objects.push([at, last])
          if (field === 3) all.keys.push(written(at, last))
          if (field === 4) all.values.push(valueUpTo(last))
          at = last
        }
      }
      if (name === wanted) for (const each of objects) object(each, all)
      at = to
    }

    while (at < bytes.length) {
      const tag = number()
      if (tag === 26) layer(end())
      else skip(tag & 7)
    }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Shapes

  /** Whether a spot lies in a house and in none of its courtyards. */
  function holds(rings, x, y) {
    let inside = false
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const [ay, by] = [ring[i + 1], ring[j + 1]]
        if (ay > y !== by > y && x < ((ring[j] - ring[i]) * (y - ay)) / (by - ay) + ring[i]) inside = !inside
      }
    }
    return inside
  }

  function areaOf(ring) {
    let area = 0
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      area += ring[j] * ring[i + 1] - ring[i] * ring[j + 1]
    }
    return area / 2
  }

  function boxOf(ring) {
    let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity]
    for (let i = 0; i < ring.length; i += 2) {
      west = Math.min(west, ring[i])
      east = Math.max(east, ring[i])
      north = Math.min(north, ring[i + 1])
      south = Math.max(south, ring[i + 1])
    }
    return [west, north, east, south]
  }

  /** Calls `visit` with the number of each cell whose middle lies in a shape. */
  function eachCell(rings, visit) {
    const [, north, , south] = boxOf(rings[0])
    const last = Math.min(CELLS - 1, Math.floor(south * CELLS - 0.5))
    for (let row = Math.max(0, Math.ceil(north * CELLS - 0.5)); row <= last; row++) {
      const y = (row + 0.5) / CELLS
      const walls = []
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const [ay, by] = [ring[i + 1], ring[j + 1]]
          if (ay > y !== by > y) walls.push(((ring[j] - ring[i]) * (y - ay)) / (by - ay) + ring[i])
        }
      }
      walls.sort((a, b) => a - b)
      for (let i = 0; i + 1 < walls.length; i += 2) {
        const to = Math.min(CELLS - 1, Math.floor(walls[i + 1] * CELLS - 0.5))
        for (let column = Math.max(0, Math.ceil(walls[i] * CELLS - 0.5)); column <= to; column++) {
          visit(row * CELLS + column)
        }
      }
    }
  }

  /** The nearest spot of a wall and a little farther in, and how far away the wall is. */
  function nearestWall(ring, x, y, most, further) {
    let found
    let best = most
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [ax, ay] = [ring[j], ring[j + 1]]
      const [dx, dy] = [ring[i] - ax, ring[i + 1] - ay]
      const along = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
      const [wx, wy] = [ax + dx * along, ay + dy * along]
      const away = Math.hypot(x - wx, y - wy)
      if (away >= best) continue
      best = away
      const more = (away + further) / (away || 1)
      found = [x + (wx - x) * more, y + (wy - y) * more, away]
    }
    return found
  }

  /** Remembers things by where they are: `near(box)` gives those in the blocks that a box touches. */
  function blocks() {
    const all = new Map()
    const line = (value) => Math.floor(value * BLOCKS)
    return {
      add(x, y, thing) {
        const key = line(x) * 1000 + line(y)
        if (all.has(key)) all.get(key).push(thing)
        else all.set(key, [thing])
      },
      near([west, north, east, south]) {
        const found = []
        for (let x = line(west); x <= line(east); x++) {
          for (let y = line(north); y <= line(south); y++) found.push(...(all.get(x * 1000 + y) ?? []))
        }
        return found
      },
    }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Houses

  /** Calls `found(tags, rings, box)` for each house, but not for those a landmark stands in for: `gone` has a spot in each. */
  function eachHouse(bytes, gone, found) {
    const give = (tags, rings) => {
      const box = boxOf(rings[0])
      const isGone = ([x, y]) => x > box[0] && x < box[2] && y > box[1] && y < box[3] && holds(rings, x, y)
      if (!gone.some(isGone)) found(tags, rings, box)
    }
    eachObject(bytes, 'building', (tags, type, rings) => {
      if (type !== 3) return
      let turn = 0
      let house
      for (const ring of rings) {
        // the outline of a house turns one way, its courtyards turn the other way and come after it
        const way = Math.sign(areaOf(ring))
        turn ||= way
        if (house && way !== turn) house.push(ring)
        else {
          if (house) give(tags, house)
          house = [ring]
        }
      }
      if (house) give(tags, house)
    })
  }

  /** A skyscraper is drawn in parts: a shop in its low part goes on top of the tower. */
  function moveToTowers(bytes, gone, places, metres) {
    const shops = blocks()
    const parts = blocks()
    const outlines = []
    for (const place of places) shops.add(place.x, place.y, place)
    eachHouse(bytes, gone, (tags, rings, box) => {
      const area = Math.abs(areaOf(rings[0]))
      if (tags.hide_3d) return void outlines.push({ rings, box, area })
      if ((tags.render_height ?? 0) < 45) return
      const [x, y] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]
      parts.add(x, y, { ring: rings[0], x, y, area, height: tags.render_height })
    })
    for (const { rings, box, area } of outlines) {
      const inside = shops.near(box).filter(({ x, y }) => holds(rings, x, y))
      if (!inside.length) continue
      const towers = parts.near(box).filter((part) => part.area > 0.08 * area && holds([rings[0]], part.x, part.y))
      if (!towers.length) continue
      const highest = towers.reduce((a, b) => (b.height > a.height ? b : a))
      for (const place of inside) {
        const isUp = ({ ring, height }) => height > 0.7 * highest.height && holds([ring], place.x, place.y)
        if (holds([highest.ring], place.x, place.y) || towers.some(isUp)) continue
        const wall = nearestWall(highest.ring, place.x, place.y, 9, 3 / metres)
        if (wall) [place.x, place.y] = wall
      }
    }
  }

  /**
   * How high everything in a tile is, and the places on their roofs.
   *
   * @param {Uint8Array} bytes the tile
   * @param {Float32Array} spots x and y of each place, in parts of the tile
   * @param {Uint8Array} open 1 for places in the open, such as a park
   * @param {number} metres side of the tile
   * @param {[number, number][]} gone a spot in each house that a landmark stands in for
   */
  function roofs(bytes, spots, open, metres, gone) {
    const count = spots.length / 2
    const heights = new Float32Array(count)
    const places = Float32Array.from(spots)
    const field = new Uint16Array(CELLS * CELLS) // tenths of a metre
    const reach = DOOR / metres
    const nearest = new Float32Array(count).fill(reach)
    const steps = new Map() // who is marked at the door goes one metre in
    const shops = blocks()
    for (let i = 0; i < count; i++) shops.add(spots[2 * i], spots[2 * i + 1], i)

    const build = ({ render_height: height = 5 }, rings, [west, north, east, south]) => {
      const tenths = Math.min(65535, Math.round(height * 10))
      eachCell(rings, (cell) => {
        if (field[cell] < tenths) field[cell] = tenths
      })
      const around = [west - reach, north - reach, east + reach, south + reach]
      for (const i of shops.near(around)) {
        const [x, y] = [spots[2 * i], spots[2 * i + 1]]
        if (x < around[0] || x > around[2] || y < around[1] || y > around[3]) continue
        if (holds(rings, x, y)) heights[i] = Math.max(heights[i], height)
        else if (!open[i] && !heights[i]) {
          const wall = nearestWall(rings[0], x, y, nearest[i], 1 / metres)
          if (!wall) continue
          nearest[i] = wall[2]
          steps.set(i, [wall[0], wall[1], height])
        }
      }
    }

    // some houses are drawn in parts, and their outline hides. Where most parts are missing it stands for the house
    const outlines = []
    eachHouse(bytes, gone, (tags, ...house) => {
      if (tags.hide_3d) outlines.push([tags, ...house])
      else build(tags, ...house)
    })
    const hasParts = ([, rings, [west, north, east, south]]) => {
      const step = Math.min(Math.max(east - west, south - north) / 5, 0.01)
      let [all, built] = [0, 0]
      for (let x = west + step / 2; x < Math.min(east, 1); x += step) {
        for (let y = north + step / 2; y < Math.min(south, 1); y += step) {
          if (x < 0 || y < 0 || !holds(rings, x, y)) continue
          all++
          if (field[Math.floor(y * CELLS) * CELLS + Math.floor(x * CELLS)]) built++
        }
      }
      return built >= all / 2
    }
    for (const house of outlines.filter((each) => !hasParts(each))) build(...house)

    for (const [i, [x, y, height]] of steps) {
      if (heights[i]) continue
      heights[i] = height
      places.set([x, y], 2 * i)
    }
    return { heights, places, field, tallest: field.reduce((a, b) => Math.max(a, b), 0) / 10 }
  }

  /** The places of a tile as the style wants them, on their roofs. `words` are the properties to keep. */
  function square(bytes, { layer, words, look, metres, gone }) {
    const list = []
    eachObject(bytes, layer, (all, type, [spot], id) => {
      if (type !== 1 || !spot) return
      const [x, y] = spot
      if (x < 0 || y < 0 || x >= 1 || y >= 1) return
      const tags = Object.fromEntries(words.filter((word) => all[word] !== undefined).map((word) => [word, all[word]]))
      list.push({ id, tags, x, y, spot, look: clothe(look, tags) })
    })
    // the same shop may be there twice, as a point and as a house
    const named = new Map()
    for (const place of list) {
      const { name } = place.tags
      const other = named.get(name)
      place.twin = Boolean(name && other && Math.hypot(other.x - place.x, other.y - place.y) * metres < TWIN)
      if (name && !place.twin) named.set(name, place)
    }
    moveToTowers(bytes, gone, list, metres)
    const spots = Float32Array.from(list.flatMap(({ x, y }) => [x, y]))
    const open = Uint8Array.from(list, ({ tags }) => (isOpen(tags) ? 1 : 0))
    return { list, spots, open, ...roofs(bytes, spots, open, metres, gone) }
  }

  return { square, roofs, clothe, eachCell }
}
