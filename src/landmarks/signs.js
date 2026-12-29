// While the map is tilted, each badge stands with its name above the top of its model. These are small elements of the
// page, moved with every frame. Where two would touch, the more famous one stays.
import { clamp, ease, worldX, worldY } from './math.js'

const CSS = `
.landmark-signs { position: absolute; inset: 0; overflow: hidden; pointer-events: none; opacity: 0; transition: opacity .25s }
.landmark-signs.on { opacity: 1 }
.landmark-sign { position: absolute; left: 0; top: 0; width: 108px; margin: 0; padding: 0; border: 0; background: none; text-align: center; visibility: hidden; opacity: 0; transition: opacity .2s, visibility .2s; will-change: transform; font: 600 10.5px/11.5px -apple-system, system-ui, Roboto, sans-serif; letter-spacing: .03em }
.landmark-signs.on .landmark-sign.on { visibility: visible; opacity: 1 }
button.landmark-sign.on { pointer-events: auto; cursor: pointer }
.landmark-sign img { display: block; width: 57px; height: 57px; margin: 0 auto 1px }
.landmark-sign span { display: inline-block; max-width: 84px }`

// both in lengths of the way from the eye to the middle of the map
const FARTHEST = 8 // beyond it stand the landmarks of other cities
const SEEN = 4.8 // the map itself draws no pictures and names beyond 5
const WIDTH = 108
const ROOM = 84 // side of the empty pictures that keep other names away
const SMALL = 26 // metres: signs of places keep away from models of this size, and stand on larger ones

export const isTilted = (map) => map.getPitch() > 18

export class Signs {
  boxes = []
  #view
  #board
  #shown = false
  #room = ''
  #next = 0
  #later
  #elements = new Map()

  constructor(view) {
    this.#view = view
  }

  /** Called with every frame. */
  update() {
    const { map, options, matrix, ranked } = this.#view
    const on = isTilted(map) && Boolean(matrix)
    if (on !== this.#shown) this.#switch(on)
    this.boxes = []
    if (!on) return

    const canvas = map.getCanvas()
    const [width, height] = [canvas.clientWidth, canvas.clientHeight]
    const zoom = map.getZoom()
    const scale = clamp(0.66 + (zoom - 14) * 0.17, 0.66, 1)
    const raised = ease(clamp(map.getPitch() / 30, 0, 1))
    const sight = { matrix, raised, width, height, farthest: FARTHEST * depth(matrix, map.getCenter()) }
    const taken = []
    const spots = []

    for (const landmark of ranked) {
      if (landmark.badge === false) continue
      const place = zoom >= Math.min(options.from, landmark.from) && standing(landmark, sight)
      let element = this.#elements.get(landmark.id)
      let free = false
      if (place) {
        element ??= this.#create(landmark)
        const tall = (element.tall ||= element.node.offsetHeight || 80)
        const bottom = Math.max(place.top - 7, tall * scale + 4)
        const box = [place.x - 40 * scale, bottom - tall * scale, place.x + 40 * scale, bottom]
        free = !taken.some((other) => other[0] < box[2] && other[2] > box[0] && other[1] < box[3] && other[3] > box[1])
        if (free) {
          taken.push(box)
          spots.push({ id: landmark.id, x: place.x, y: bottom - (tall * scale) / 2, scale, foot: bottom })
          const left = (place.x - WIDTH / 2).toFixed(1)
          element.node.style.transform = `translate(${left}px,${(bottom - tall).toFixed(1)}px) scale(${scale.toFixed(3)})`
          element.node.style.transformOrigin = `${WIDTH / 2}px ${tall}px`
        }
      }
      if (element) element.node.classList.toggle('on', free)
    }

    const small = ranked.filter(({ visible, state, size }) => visible && state === 'ready' && size <= SMALL)
    for (const { x, y, scale } of small.flatMap((each) => squares(each, matrix, width, height))) {
      const half = (ROOM / 2) * scale
      taken.push([x - half, y - half, x + half, y + half])
    }
    this.boxes = taken

    if (map.isMoving()) return
    for (const landmark of ranked) {
      if (!landmark.visible || landmark.state !== 'ready') continue
      const covered = landmark.line ? alongRoad : squares
      spots.push(...covered(landmark, matrix, width, height))
    }
    this.#keepRoom(spots)
  }

  #switch(on) {
    const { map } = this.#view
    if (!this.#board) {
      const style = document.createElement('style')
      style.textContent = CSS
      this.#board = document.createElement('div')
      this.#board.className = 'landmark-signs'
      this.#board.append(style)
      // right on the picture of the map, so the markers and popups of the page lie above the signs
      map.getCanvas().after(this.#board)
    }
    this.#shown = on
    this.#board.classList.toggle('on', on)
    for (const id of ['landmark-names', 'landmark-names-far', 'landmark-pins']) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'none' : 'visible')
    }
    this.#view.order(on)
    if (!on) this.#keepRoom([])
  }

  #create(landmark) {
    const { files, options, colors, click } = this.#view
    const node = document.createElement(options.onClick ? 'button' : 'div')
    node.className = 'landmark-sign'
    node.style.color = colors.text
    const around = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => [x, y])).filter(([x, y]) => x || y)
    node.style.textShadow = around.map(([x, y]) => `${x}px ${y}px 1px ${colors.halo}`).join()
    if (options.onClick) node.addEventListener('click', () => click(landmark.id))
    const image = document.createElement('img')
    image.alt = ''
    files.picture(this.#view.badgePath(landmark)).then(
      (picture) => (image.src = picture.src),
      () => image.remove(),
    )
    const name = document.createElement('span')
    name.textContent = landmark.label
    node.append(image, name)
    this.#board.append(node)
    const element = { node, tall: 0 }
    this.#elements.set(landmark.id, element)
    return element
  }

  /** The map's own names make room for the signs and for the models: empty pictures of the map lie under them. */
  #keepRoom(spots) {
    const { map, matrix } = this.#view
    const source = map.getSource('landmark-room')
    if (!source) return
    const near = (value) => Math.round(value / 3)
    const zoom = spots.length ? map.getZoom().toFixed(1) : ''
    const room = spots.map(({ id, x, y, scale }) => `${id} ${near(x)} ${near(y)} ${scale.toFixed(1)}`).join() + zoom
    if (room === this.#room) return
    // new empty pictures make the map set all its names again: four times a second is enough
    const now = performance.now()
    if (spots.length && now < this.#next) {
      this.#later ??= setTimeout(() => {
        this.#later = undefined
        map.triggerRepaint()
      }, this.#next - now)
      return
    }
    this.#next = now + 250
    this.#room = room
    // the map draws pictures smaller the farther away they are, so these are made larger by as much
    const middle = spots.length ? depth(matrix, map.getCenter()) : 1
    const inSight = (place) => depth(matrix, place) > 0 && depth(matrix, place) < SEEN * middle
    source.setData({
      type: 'FeatureCollection',
      features: spots.map(({ x, y, scale, foot }) => {
        let place = map.unproject([x, y])
        // the middle of a sign may lie too far back for a picture, or in the sky: then its lower part has to do
        for (let down = y; down < foot + 12 && !inSight(place); down += 6) place = map.unproject([x, down + 6])
        return {
          type: 'Feature',
          properties: { scale: scale / clamp(0.5 + (0.5 * middle) / depth(matrix, place), 0.5, 4) },
          geometry: { type: 'Point', coordinates: place.toArray() },
        }
      }),
    })
  }

  /** Forgets everything on the screen: after a new style, or when the landmarks go. */
  clear() {
    clearTimeout(this.#later)
    this.#later = undefined
    this.#next = 0
    for (const { node } of this.#elements.values()) node.remove()
    this.#elements.clear()
    this.#board?.remove()
    this.#board = undefined
    this.#shown = false
    this.#room = ''
    this.boxes = []
  }
}

/** How far away from the camera a place on the ground is. */
const depth = (m, { lng, lat }) => m[3] * worldX(lng) + m[7] * worldY(lat) + m[15]

/** A place of the world on the screen, or nothing when it is behind the camera. */
function onScreen(m, x, y, z, width, height) {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15]
  if (w <= 0) return null
  return [
    (((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2) * width,
    ((1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2) * height,
  ]
}

/** Where the sign of a landmark stands: above its top, while its foot is in the picture. */
function standing({ x, y, unit, top, state, at: [lng, lat] }, { matrix, raised, width, height, farthest }) {
  if (depth(matrix, { lng, lat }) > farthest) return null
  const [east, north, up] = top
  const [X, Y] = [x + east * unit, y - north * unit]
  const tip = onScreen(matrix, X, Y, state === 'ready' ? up * unit * raised : 0, width, height)
  const foot = onScreen(matrix, X, Y, 0, width, height)
  if (!tip || !foot || tip[0] < -20 || tip[0] > width + 20 || foot[1] < 0 || tip[1] > height + 10) return null
  return { x: tip[0], top: tip[1] }
}

/** Small squares on the water below a bridge, where the name of its road would lie. */
function alongRoad({ id, x, y, unit, line: [x0, y0, x1, y1] }, matrix, width, height) {
  const spots = []
  for (let step = 0; step <= 200; step++) {
    const [east, north] = [x0 + ((x1 - x0) * step) / 200, y0 + ((y1 - y0) * step) / 200]
    const spot = onScreen(matrix, x + east * unit, y - north * unit, 0, width, height)
    if (!spot || spot[0] < -20 || spot[1] < -20 || spot[0] > width + 20 || spot[1] > height + 20) continue
    const last = spots[spots.length - 1]
    if (last && Math.hypot(spot[0] - last.x, spot[1] - last.y) <= 30) continue
    spots.push({ id: id + step, x: spot[0], y: spot[1], scale: 0.3 })
  }
  return spots
}

/** The part of the screen a model covers, as a few squares. Very wide sites keep the names inside them. */
function squares({ id, x, y, unit, size, height: tall, model }, matrix, width, height) {
  if (size > 340 && tall < 0.35 * size) return []
  const [x0, y0, w, h] = model.area
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let corner = 0; corner < 8; corner++) {
    const east = x0 + (corner & 1 ? w : 0)
    const north = y0 + (corner & 2 ? h : 0)
    const up = corner & 4 ? tall : 0
    const spot = onScreen(matrix, x + east * unit, y - north * unit, up * unit, width, height)
    if (!spot) return []
    left = Math.min(left, spot[0])
    right = Math.max(right, spot[0])
    top = Math.min(top, spot[1])
    bottom = Math.max(bottom, spot[1])
  }
  const inset = (right - left) * 0.1
  left = Math.max(left + inset, 0)
  right = Math.min(right - inset, width)
  top = Math.max(top, 0)
  bottom = Math.min(bottom, height)
  const [wide, high] = [right - left, bottom - top]
  const side = Math.min(wide, high)
  if (side < 14) return []
  const count = Math.min(9, Math.ceil(Math.max(wide, high) / side))
  return Array.from({ length: count }, (_, index) => {
    const share = count > 1 ? index / (count - 1) : 0.5
    return {
      id: id + index,
      x: wide > high ? left + side / 2 + (wide - side) * share : (left + right) / 2,
      y: wide > high ? (top + bottom) / 2 : top + side / 2 + (high - side) * share,
      scale: side / ROOM,
    }
  })
}
