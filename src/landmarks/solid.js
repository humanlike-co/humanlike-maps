// Turns a model into triangles for the graphics card.
//
// A model is a list of upright solids: [bottom, top, ring, hole, …]. A ring is a flat list x, y, x, y, … Bottom and top
// are one height each, or one for every corner. All in units of 5 cm. landmarks/README.md describes the whole file.
import { clamp, ease, RADIAN } from './math.js'
import { isRound, triangulate } from './triangles.js'

const UNIT = 1 / 20

/**
 * Bytes per corner: where it stands (3 floats); its place in the picture of the walls, and its light (3 floats);
 * its colour (4 bytes). The light also says what it is: -1 a roof, 0 to 1 a wall, 2 and more a steep roof.
 */
export const STRIDE = 28

const DEFAULT_STONE = '#e2d8c3'
const NO_PICTURE = [0, 0]
const STEEP = 0.42 // a roof that looks up less than this is painted like a wall

/** Ponds and lawns take the colours of the map: the fourth byte says so. */
const GROUND = { water: 90, lawn: 170 }

function readColor(text) {
  if (GROUND[text]) return { rgb: [140, 190, 160], ground: GROUND[text] }
  return { rgb: [1, 3, 5].map((i) => parseInt(text.slice(i, i + 2), 16)), ground: 0 }
}

/** All corners of a model, three for each triangle. */
export function solid({ parts, colors = [], paint, wear, faces, inner }, stone = DEFAULT_STONE) {
  const highest = Math.max(...parts.map(([, top]) => (Array.isArray(top) ? Math.max(...top) : top))) * UNIT
  const foot = Math.min(highest, 45) || 1
  // walls are a little darker near the ground
  const grounded = (light, z) => light * (0.8 + 0.2 * ease(clamp(z / foot, 0, 1)))

  const corners = cornerList()
  const palette = colors.map(readColor)
  const plain = readColor(stone)

  parts.forEach(([bottom, top, ...rings], index) => {
    const base = heights(bottom)
    const height = heights(top)
    const wallColor = paint ? palette[paint[2 * index]] : plain
    const roofColor = paint ? palette[paint[2 * index + 1]] : plain
    const picture = wallPicture(faces?.[wear?.[index] ?? -1])
    const hidden = inner?.[index]

    const flat = rings.flat().map((value) => value * UNIT)
    const holes = []
    for (let i = 1, at = rings[0].length / 2; i < rings.length; at += rings[i++].length / 2) holes.push(at)
    const slanted = Array.isArray(top)
    const { triangles, joined } = triangulate(flat, holes, slanted)
    // one step of a dome: it goes slowly from the light of a wall to that of a roof
    const isDome =
      slanted && holes.length === 1 && Math.min(holes[0], flat.length / 2 - holes[0]) > 7 && isRound(rings[0])

    if (floats(bottom, top)) {
      for (const i of triangles) corners.add(flat[2 * i], flat[2 * i + 1], base(i), NO_PICTURE, 0.5, wallColor.rgb, 0)
    }

    const triangleAt = (t) =>
      [0, 1, 2].map((k) => {
        const i = triangles[t + k]
        return [flat[2 * i], flat[2 * i + 1], height(i)]
      })
    for (let t = 0; t < triangles.length; t += 3) {
      const triangle = triangleAt(t)
      let normal = normalOf(triangle)
      if (isDome && joined) {
        // both halves of a panel get one light
        const other = normalOf(triangleAt(t % 6 ? t - 3 : t + 3))
        normal = normal.map((value, axis) => value + other[axis])
      }
      const across = Math.hypot(normal[0], normal[1]) || 1
      const up = normal[2] / (Math.hypot(...normal) || 1)
      if (up > (isDome ? 0.985 : STEEP)) {
        for (const [x, y, z] of triangle) corners.add(x, y, z, NO_PICTURE, -1, roofColor.rgb, roofColor.ground)
        continue
      }
      // a steep roof is painted like a wall
      const spots = picture.join(triangle.map(([x, y]) => picture.spot(x, y, normal[0] / across, normal[1] / across)))
      const flatter = isDome ? ease(clamp((up - 0.25) / 0.7, 0, 1)) : 0
      triangle.forEach(([x, y, z], k) => {
        const face = up > STEEP ? null : spots[k].face
        const side = spots[k].light + 0.08 * up
        const light = 2 + side + (0.72 - side) * flatter
        const color = face ? wallColor : roofColor
        corners.add(x, y, z, face ? picture.at(spots[k], z) : NO_PICTURE, light, color.rgb, face ? 255 : 0)
      })
    }

    let first = 0
    rings.forEach((ring, ringIndex) => {
      const count = ring.length / 2
      const outward = isCounterClockwise(ring) === (ringIndex === 0) ? 1 : -1
      for (let i = 0; i < count; i++) {
        if (hidden?.includes(first + i)) continue
        const j = (i + 1) % count
        const ax = ring[2 * i] * UNIT
        const ay = ring[2 * i + 1] * UNIT
        const bx = ring[2 * j] * UNIT
        const by = ring[2 * j + 1] * UNIT
        const [topA, topB] = [height(first + i), height(first + j)]
        const [baseA, baseB] = [base(first + i), base(first + j)]
        const length = Math.hypot(bx - ax, by - ay)
        if (length < 0.01 || Math.max(topA - baseA, topB - baseB) < 0.04) continue
        const nx = ((by - ay) / length) * outward
        const ny = (-(bx - ax) / length) * outward
        const [a, b] = picture.join([picture.spot(ax, ay, nx, ny), picture.spot(bx, by, nx, ny)])
        const corner = (x, y, z, spot, place, light) =>
          corners.add(x, y, z, place, light, wallColor.rgb, spot.face ? 255 : 0)
        const lowA = picture.at(a, baseA)
        const highB = picture.at(b, topB)
        const darkA = grounded(a.light, baseA)
        const brightB = grounded(b.light, topB)
        corner(ax, ay, baseA, a, lowA, darkA)
        corner(bx, by, baseB, b, picture.at(b, baseB), grounded(b.light, baseB))
        corner(bx, by, topB, b, highB, brightB)
        corner(ax, ay, baseA, a, lowA, darkA)
        corner(bx, by, topB, b, highB, brightB)
        corner(ax, ay, topA, a, picture.at(a, topA), grounded(a.light, topA))
      }
      first += count
    })
  })
  return { ...corners.finish(), foot }
}

/** The height in metres at each corner. */
const heights = (value) => (Array.isArray(value) ? (corner) => value[corner] * UNIT : () => value * UNIT)

/** Whether a solid needs an underside. A slanted roof piece starts at its own lower edge, where one would shine through. */
function floats(bottom, top) {
  if (!Array.isArray(bottom)) return bottom > 10 && (!Array.isArray(top) || Math.min(...top) - bottom > 3)
  return bottom.every((low, corner) => low > 10 && (Array.isArray(top) ? top[corner] : top) - low > 2)
}

/** Finds the place of a wall in the picture of the walls. */
function wallPicture(face) {
  // light from the north west
  const lit = (nx, ny) => 0.8 + 0.1 * (-0.75 * nx + 0.35 * ny)
  if (!face) {
    return {
      spot: (x, y, nx, ny) => ({ light: lit(nx, ny), along: 0, face: null }),
      join: (spots) => spots,
      at: () => NO_PICTURE,
    }
  }
  const [cx, cy, degrees] = face.at
  const [cos, sin] = [Math.cos(degrees * RADIAN), Math.sin(degrees * RADIAN)]

  /** For a spot of a wall that looks to (nx, ny): its light, how far it is from the middle, and which picture. */
  const spot = (x, y, nx, ny) => {
    const [dx, dy] = [x - cx, y - cy]
    const [X, Y] = [dx * cos + dy * sin, -dx * sin + dy * cos]
    if (face.round) {
      const radius = Math.hypot(dx, dy) || 1
      const outside = (dx * nx + dy * ny) / radius > 0.3
      const light = outside ? lit(dx / radius, dy / radius) : lit(nx, ny)
      return { light, along: Math.atan2(X, -Y) * face.round, face: face.front }
    }
    const [NX, NY] = [nx * cos + ny * sin, -nx * sin + ny * cos]
    const side = face.side && Math.abs(NX) > Math.abs(NY) * 1.001
    // `look` = where the pictures were taken from. A wall that looks the other way takes the colours right behind it,
    // not those of the mirrored place.
    const away = face.look && (side ? NX * face.look[1] : NY * face.look[0]) < 0
    return { light: lit(nx, ny), along: (NX * Y - NY * X) * (away ? -1 : 1), face: side ? face.side : face.front }
  }

  /** Round walls close behind the tower, and a slanted wall longer than its picture starts it again. */
  const join = (spots) => {
    const width = spots[0].face?.[4]
    if (!width) return spots
    const [start, ...rest] = spots
    if (face.round) {
      for (const each of rest) {
        if (each.along - start.along > width / 2) each.along -= width
        else if (start.along - each.along > width / 2) each.along += width
      }
    }
    const middle = spots.reduce((sum, each) => sum + each.along, 0) / spots.length
    const shift = Math.round(middle / width) * width
    for (const each of spots) each.along -= shift
    return spots
  }

  /** Place in the picture, for a height above the ground. */
  const at = ({ along, face: area }, z) => {
    if (!area) return NO_PICTURE
    const [left, top, right, bottom, width] = area
    return [
      left + clamp(along / width + 0.5, 0, 1) * (right - left),
      top + clamp(1 - z / face.h, 0, 1) * (bottom - top),
    ]
  }
  return { spot, join, at }
}

/** Where a triangle looks to, always the upper side. The larger the triangle, the longer the arrow. */
function normalOf([a, b, c]) {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  const z = ux * vy - uy * vx
  const turn = z < 0 ? -1 : 1
  return [(uy * vz - uz * vy) * turn, (uz * vx - ux * vz) * turn, z * turn]
}

function isCounterClockwise(ring) {
  let area = 0
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length
    area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1]
  }
  return area > 0
}

/** A growing list of corners in the layout of STRIDE. Written out by hand: a model has up to 100,000 of them. */
function cornerList() {
  let room = 1 << 14
  let count = 0
  let floats = new Float32Array((room * STRIDE) / 4)
  let bytes = new Uint8Array(floats.buffer)
  const grow = () => {
    room *= 2
    const larger = new Float32Array((room * STRIDE) / 4)
    larger.set(floats)
    floats = larger
    bytes = new Uint8Array(floats.buffer)
  }
  return {
    add(x, y, z, place, light, rgb, mark) {
      if (count === room) grow()
      const f = (count * STRIDE) / 4
      floats[f] = x
      floats[f + 1] = y
      floats[f + 2] = z
      floats[f + 3] = place[0]
      floats[f + 4] = place[1]
      floats[f + 5] = light
      const b = count * STRIDE + 24
      bytes[b] = rgb[0]
      bytes[b + 1] = rgb[1]
      bytes[b + 2] = rgb[2]
      bytes[b + 3] = mark
      count++
    },
    finish: () => ({ data: bytes.subarray(0, count * STRIDE), count }),
  }
}
