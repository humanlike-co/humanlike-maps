// Cuts the top of a solid into triangles.
import earcut from 'earcut'

/**
 * `flat` is a list of corners x, y, x, y, … and `holes` says with which corner each hole begins.
 *
 * On a slanted top, the long and thin triangles of earcut would show as dents. So the steps of a dome are joined corner
 * by corner, and all other slopes get triangles as wide as possible.
 */
export function triangulate(flat, holes, slanted) {
  const panels = slanted && holes.length === 1 ? joinRings(flat, holes[0]) : null
  if (panels) return { triangles: panels, joined: true }
  const triangles = earcut(flat, holes)
  return { triangles: slanted ? widen(triangles, flat) : triangles, joined: false }
}

/** Whether an outline is about a circle. */
export function isRound(ring) {
  const count = ring.length / 2
  let [x, y] = [0, 0]
  for (let i = 0; i < count; i++) {
    x += ring[2 * i] / count
    y += ring[2 * i + 1] / count
  }
  let [nearest, farthest] = [Infinity, 0]
  for (let i = 0; i < count; i++) {
    const distance = Math.hypot(ring[2 * i] - x, ring[2 * i + 1] - y)
    nearest = Math.min(nearest, distance)
    farthest = Math.max(farthest, distance)
  }
  return farthest < 1.3 * nearest
}

/** Twice the area of a triangle, above 0 when it turns to the left. */
const turning = (flat) => (a, b, c) =>
  (flat[2 * b] - flat[2 * a]) * (flat[2 * c + 1] - flat[2 * a + 1]) -
  (flat[2 * c] - flat[2 * a]) * (flat[2 * b + 1] - flat[2 * a + 1])

/** Two outlines with as many corners, one step of a dome: two triangles for each side. */
function joinRings(flat, count) {
  if (flat.length !== 4 * count) return null
  const turn = turning(flat)
  const twiceArea = (from) => {
    let sum = 0
    for (let i = 0; i < count; i++) {
      const [a, b] = [2 * (from + i), 2 * (from + ((i + 1) % count))]
      sum += flat[a] * flat[b + 1] - flat[b] * flat[a + 1]
    }
    return sum
  }
  const [outer, inner] = [twiceArea(0), twiceArea(count)]
  const direction = outer * inner > 0 ? 1 : -1

  // the corner of the inner outline that lies next to the first one of the outer
  let start = 0
  let nearest = Infinity
  for (let i = 0; i < count; i++) {
    const distance = Math.hypot(flat[0] - flat[2 * (count + i)], flat[1] - flat[2 * (count + i) + 1])
    if (distance >= nearest) continue
    nearest = distance
    start = i
  }
  const opposite = (i) => count + ((((start + direction * i) % count) + count) % count)

  const triangles = []
  let covered = 0
  for (let i = 0; i < count; i++) {
    const lower = [i, (i + 1) % count, opposite(i + 1)]
    const upper = [i, opposite(i + 1), opposite(i)]
    triangles.push(...lower, ...upper)
    covered += Math.abs(turn(...lower)) + Math.abs(turn(...upper))
  }
  // only good when they cover the ring between the outlines, no more and no less
  const ring = Math.abs(Math.abs(outer) - Math.abs(inner))
  return Math.abs(covered - ring) < 0.002 * Math.abs(outer) ? triangles : null
}

/** Turns inner edges until no triangle has the corner of a neighbour inside its circle (Delaunay). */
function widen(triangles, flat) {
  if (triangles.length < 6) return triangles
  const turn = turning(flat)
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]]
    if (turn(a, b, c) < 0) write(triangles, t, a, c, b)
  }
  const corners = flat.length / 2
  for (let round = 0, busy = true; busy && round < 200; round++) {
    busy = false
    const opposite = new Map() // for each edge seen so far, where the third corner of its triangle stands in the list
    const turned = new Set()
    for (let t = 0; t < triangles.length; t += 3) {
      for (let k = 0; k < 3 && !turned.has(t); k++) {
        const third = t + ((k + 2) % 3)
        const a = triangles[t + k]
        const b = triangles[t + ((k + 1) % 3)]
        const c = triangles[third]
        const edge = a < b ? a * corners + b : b * corners + a
        const other = opposite.get(edge)
        if (other === undefined) {
          opposite.set(edge, third)
          continue
        }
        const u = other - (other % 3)
        const d = triangles[other]
        if (u === t || turned.has(u) || !isInCircle(flat, a, b, c, d)) continue
        if (turn(c, a, d) < 1e-4 || turn(c, d, b) < 1e-4) continue
        write(triangles, t, c, a, d)
        write(triangles, u, c, d, b)
        turned.add(t).add(u)
        busy = true
      }
    }
  }
  return triangles
}

function write(triangles, t, a, b, c) {
  triangles[t] = a
  triangles[t + 1] = b
  triangles[t + 2] = c
}

/** Whether d lies inside the circle through a, b and c. */
function isInCircle(flat, a, b, c, d) {
  const [x, y] = [flat[2 * d], flat[2 * d + 1]]
  const ax = flat[2 * a] - x
  const ay = flat[2 * a + 1] - y
  const bx = flat[2 * b] - x
  const by = flat[2 * b + 1] - y
  const cx = flat[2 * c] - x
  const cy = flat[2 * c + 1] - y
  const aa = ax * ax + ay * ay
  const bb = bx * bx + by * by
  const cc = cx * cx + cy * cy
  const inside = aa * (bx * cy - cx * by) - bb * (ax * cy - cx * ay) + cc * (ax * by - bx * ay)
  return inside >= 1e-6 * (aa + bb + cc)
}
