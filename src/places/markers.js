// What the page itself puts on the map: MapLibre's markers, with all that hangs on them. Signs and dots make room.
import { Net } from './boxes.js'

const PINS = '.maplibregl-marker'

export class Markers {
  #map
  #said
  #watch

  /** `onChange` hears of markers that come, go or look different while the map stands still. */
  constructor(map, onChange) {
    this.#map = map
    this.#watch = new MutationObserver(() => {
      if (!map.isMoving() && this.#said !== String(this.#read())) onChange()
    })
    const what = { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] }
    this.#watch.observe(map.getCanvasContainer(), what)
  }

  #read() {
    const { left, top } = this.#map.getCanvas().getBoundingClientRect()
    const boxes = []
    for (const marker of this.#map.getCanvasContainer().querySelectorAll(PINS)) {
      for (const each of [marker, ...marker.querySelectorAll(':not(svg *)')]) {
        const box = each.getBoundingClientRect()
        const isThere = box.width && box.height
        if (isThere) boxes.push([box.left - left, box.top - top, box.right - left, box.bottom - top])
      }
    }
    return boxes
  }

  /** The room they take now, on the screen. */
  room() {
    const boxes = this.#read()
    this.#said = String(boxes)
    const room = new Net()
    for (const box of boxes) room.add(box)
    return room
  }

  remove() {
    this.#watch.disconnect()
  }
}
