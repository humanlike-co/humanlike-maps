// Dragging as on Apple Maps, measured there with a mouse on a Mac and with a finger on an iPhone.
//
// On a tilted map the ground follows the hand evenly, wherever one takes hold of it: as many metres as a pixel holds in
// the middle of the picture. A map library keeps the spot under the finger instead. Towards the horizon a finger's
// breadth is a kilometre there, and the map runs off.
// Let go, the map glides on as fast as the hand was, and loses the same share of its speed in every moment.
import { RADIAN, worldX, worldY } from './landmarks/math.js'

const GLIDE = { flat: 0.2, tilted: 0.4 } // seconds until 37 of 100 of the speed are left
const [SLOWEST, END] = [200, 10] // pixels a second: a slower hand leaves the map where it is, and here a glide ends
const NEWEST = 0.8 // the share of the last movement in the speed of the hand. The rest say those before it
const [SAME, LONG] = [2.02, 7] // milliseconds: closer together it is one event, and how long a movement is at least
const RESTING = 60 // milliseconds without a movement after which a finger rests. Browsers send nothing for that
const KEPT = 200 // places of the hand

const onMap = new WeakSet()

/** Lets a map follow the hand evenly. Map libraries it does not know keep their own way. */
export function evenDrag(map) {
  const handlers = map.handlers ?? map._handlerManager // of MapLibre GL JS 5, and of 6
  if (onMap.has(map) || !handlers) return
  onMap.add(map)
  const box = map.getCanvasContainer()
  const hand = followHand(box)
  map.on('remove', hand.forget)
  // who takes hold of the picture of a landmark moves the map, not the picture
  box.addEventListener('dragstart', (event) => event.preventDefault())
  followGround(map, handlers, box)
  glideOn(map, handlers, hand)
}

/** The middle of the map after the hand has moved by some pixels. */
export function movedCenter({ zoom, bearing, center: [lng, lat] }, x, y) {
  const size = 512 * 2 ** zoom
  const [cos, sin] = [Math.cos(bearing * RADIAN), Math.sin(bearing * RADIAN)]
  const east = worldX(lng) - (x * cos - y * sin) / size
  const south = Math.min(1, Math.max(0, worldY(lat) - (x * sin + y * cos) / size))
  return [east * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * south))) / RADIAN]
}

/**
 * How fast a hand was when it let go, in pixels a second.
 *
 * @param {[number, number, number][]} places time, x and y of each movement
 * @param {[number, number, number]} [release]
 * @param {boolean} [finger]
 */
export function speedOf(places, release, finger = false) {
  const speed = [0, 0]
  if (!places.length) return speed
  const last = places.at(-1)
  let from = places[0]
  const add = (to) => {
    const time = to[0] - from[0]
    if (time < SAME) return
    for (const axis of [0, 1]) {
      const now = ((to[axis + 1] - from[axis + 1]) / time) * 1000
      speed[axis] = speed[axis] ? NEWEST * now + (1 - NEWEST) * speed[axis] : now
    }
    from = to
  }
  for (const place of places.slice(1)) if (place === last || place[0] - from[0] >= LONG) add(place)
  if (release && finger && release[0] - last[0] > RESTING) return [0, 0]
  // a mouse that let go later than its last movement stood still in between
  if (release && !finger) {
    from = last
    add(release)
  }
  return speed
}

/** How a map glides on after a speed in pixels a second: for how many seconds, how far, and how along the way. */
export function glideOf(speed, tilted) {
  if (!(speed > SLOWEST)) return null
  const share = tilted ? GLIDE.tilted : GLIDE.flat
  const seconds = share * Math.log(speed / END)
  const whole = 1 - END / speed
  return { seconds, pixels: speed * share * whole, easing: (part) => (1 - Math.exp((-part * seconds) / share)) / whole }
}

/** Remembers where the hand was. */
function followHand(box) {
  let places = []
  let held
  let finger
  let release
  const place = ({ timeStamp, clientX, clientY }) => [timeStamp, clientX, clientY]
  const down = (event) => {
    if (!event.isPrimary) return
    held = event.pointerId
    finger = event.pointerType === 'touch'
    places = [place(event)]
    release = undefined
  }
  const move = (event) => {
    if (event.pointerId !== held) return
    places.push(...(event.getCoalescedEvents?.() ?? []).map(place), place(event))
    if (places.length > KEPT) places = places.slice(-KEPT / 2)
  }
  const up = (event) => {
    if (event.pointerId !== held) return
    release = place(event)
    held = undefined
  }
  box.addEventListener('pointerdown', down, true)
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', up, true)
  return {
    speed: () => speedOf(places, release, finger),
    forget() {
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
    },
  }
}

/** A map with padding has its centre lower down and nearer to the eye: how much more ground a pixel holds in the middle. */
function ratio(map) {
  const { top = 0, bottom = 0 } = map.getPadding()
  const field = map.getVerticalFieldOfView?.() ?? 36.87
  const distance = map.getCanvas().clientHeight / 2 / Math.tan((field / 2) * RADIAN) // from the eye to the middle
  return 1 / Math.max(0.25, 1 - ((top - bottom) / 2 / distance) * Math.tan(map.getPitch() * RADIAN))
}

const isEven = (map, { zoomDelta, bearingDelta, pitchDelta, rollDelta }) =>
  !zoomDelta &&
  !bearingDelta &&
  !pitchDelta &&
  !rollDelta &&
  map.getPitch() > 0.5 &&
  !map.getTerrain?.() &&
  isPlane(map)
const isPlane = (map) => map.getProjection?.()?.type !== 'globe'

function moved(map, { x, y }) {
  const { lng, lat } = map.getCenter()
  const more = ratio(map)
  return movedCenter({ zoom: map.getZoom(), bearing: map.getBearing(), center: [lng, lat] }, x * more, y * more)
}

function followGround(map, handlers, box) {
  if (handlers._handleMapControls && handlers._panByPixels) {
    // MapLibre GL JS 6
    const usual = handlers._handleMapControls
    handlers._handleMapControls = function (frame) {
      const { deltas, panDelta, state } = frame
      if (!panDelta || !isEven(map, deltas)) return usual.call(this, frame)
      const middle = map.project(map.getCenter())
      const pixels = middle.sub(map.project(moved(map, panDelta)))
      return this._panByPixels(state, this._camera._projectState(state), pixels)
    }
    return
  }
  // MapLibre GL JS 5 has a helper for its camera, a new one for each projection: so it is looked after at every touch
  const known = new WeakSet()
  const change = () => {
    const helper = map.cameraHelper
    const usual = helper?.handleMapControlsPan
    if (!usual || known.has(helper)) return
    known.add(helper)
    helper.handleMapControlsPan = function (deltas, view, spot) {
      if (!deltas.panDelta || !isEven(map, deltas)) return usual.call(this, deltas, view, spot)
      const { lng, lat } = view.center
      const more = ratio(map)
      const { x, y } = deltas.panDelta
      const at = movedCenter({ zoom: view.zoom, bearing: view.bearing, center: [lng, lat] }, x * more, y * more)
      view.setCenter(new view.center.constructor(...at))
    }
  }
  change()
  box.addEventListener('pointerdown', change, true)
}

function glideOn(map, handlers, hand) {
  const inertia = handlers._inertia
  const usual = inertia?._onMoveEnd
  if (!usual) return
  inertia._onMoveEnd = function (options) {
    const all = (this._inertiaBuffer ?? []).map(({ settings }) => settings)
    const turns = ({ zoomDelta, bearingDelta, pitchDelta, rollDelta }) =>
      zoomDelta || bearingDelta || pitchDelta || rollDelta
    if (!all.some(({ panDelta }) => panDelta) || all.some(turns) || !isPlane(map)) return usual.call(this, options)
    this.clear()
    const [x, y] = hand.speed()
    const speed = Math.hypot(x, y)
    const glide = glideOf(speed, map.getPitch() > 0.01)
    if (!glide) return undefined
    const share = glide.pixels / speed
    return {
      center: moved(map, { x: x * share, y: y * share }),
      duration: glide.seconds * 1000,
      easing: glide.easing,
      noMoveStart: true,
    }
  }
}
