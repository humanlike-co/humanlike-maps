// Draws the signs and dots over the map with every frame. They fade, grow and shrink on the way.
import { clamp, ease } from '../landmarks/math.js'
import { DOT, LETTERS, LINE, Pictures, RIM } from './pictures.js'

export const DOTTED = 1
export const SIGN = 2
export const NAME = 5.2 // pixels from the disc to its name
const [COME, GO, FOLLOW] = [250, 200, 90] // milliseconds: to fade in or grow, to fade out or shrink, to a new size

const towards = (value, goal, step) =>
  Math.abs(goal - value) < 0.01 ? goal : value + (goal - value) * (1 - Math.exp(-step / FOLLOW))

export class Painter {
  /** Radius of the disc of a sign and size of its letters: where they go, and where they are. */
  disc = 0
  letters = 0
  #disc = 0
  #letters = 0

  #canvas = document.createElement('canvas')
  #pictures = new Pictures()
  #pen = this.#canvas.getContext('2d')
  #signs = new Map() // the last picture of each kind of sign
  #theme
  #ratio
  #risen = 0
  #last = 0

  constructor(map) {
    this.#canvas.className = 'place-signs'
    this.#canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none'
    map.getCanvas().after(this.#canvas)
  }

  remove() {
    this.#canvas.remove()
  }

  use(theme) {
    this.#theme = theme
    this.#ratio = undefined
  }

  /**
   * One frame.
   *
   * @param {Set} places those to draw. Who has faded out goes from here
   * @param sight the camera
   * @param {{ ratio: number, still: boolean, risen: number, animate: boolean }} now
   * @returns whether something is still on its way
   */
  paint(places, sight, { ratio, still, risen, animate }) {
    const now = performance.now()
    const step = animate ? clamp(now - this.#last, 0, 60) : Infinity
    const come = step / COME
    const go = step / GO
    this.#last = now
    this.#fit(sight, ratio)
    const pictures = this.#pictures
    pictures.begin()
    this.#disc = this.#disc ? towards(this.#disc, this.disc, step) : this.disc
    this.#letters = this.#letters ? towards(this.#letters, this.letters, step) : this.letters
    this.#risen = places.size ? towards(this.#risen, risen, step) : risen
    let busy = this.#disc !== this.disc || this.#letters !== this.letters || this.#risen !== risen

    const [dots, signs] = [[], []]
    for (const place of places) {
      const { look } = place
      const isNew = place.size < 1 || place.name < 1 || place.alpha < 1
      if (place.is === SIGN && look && isNew && !this.#isDrawn(place, still)) {
        // a sign comes when its pictures are there
        busy = true
        if (!place.alpha) continue
        place.size = Math.max(0, place.size - come)
        place.name = Math.max(0, place.name - come)
      }
      if (!place.alpha && place.is) {
        // out of nothing all of it fades in together
        place.size = place.name = place.is === SIGN ? 1 : 0
        place.before = undefined
        place.drawn = place.height
      }
      place.alpha = clamp(place.alpha + (place.is ? come : -go), 0, 1)
      if (place.is === SIGN) {
        place.size = Math.min(1, place.size + come)
        place.name = Math.min(1, place.name + come)
      } else if (place.is === DOTTED) {
        // the name goes at once, the picture shrinks
        place.name = 0
        place.before = undefined
        place.size = Math.max(0, place.size - go)
      }
      if (place.before && (place.before.name -= go) <= 0) place.before = undefined
      place.drawn = towards(place.drawn, place.height, step)
      if (!place.alpha) {
        places.delete(place)
        place.said = undefined
        continue
      }
      if (!look) continue
      const grows = place.is === SIGN ? place.size < 1 || place.name < 1 : place.size > 0
      if (place.alpha < 1 || place.before || (place.is && grows) || place.drawn !== place.height) busy = true

      const spot = sight.spot(place.x, place.y, place.drawn * this.#risen * place.square.unit)
      place.pixel = spot
      if (!spot || spot[0] < -140 || spot[0] > sight.width + 140 || spot[1] < -30 || spot[1] > sight.height + 30)
        continue
      if (place.size > 0) signs.push(place)
      else dots.push(place)
    }

    const pen = this.#pen
    const near = still ? (value) => Math.round(value * ratio) / ratio : (value) => value
    const put = (picture, x, y, scale = 1) => {
      if (!picture) return
      const [wide, tall] = [picture.wide * scale, picture.tall * scale]
      pen.drawImage(picture, near(x - wide / 2), near(y - tall / 2), wide, tall)
    }
    for (const { alpha, look, pixel } of dots) {
      pen.globalAlpha = ease(alpha)
      put(pictures.dot(look), ...pixel)
    }
    signs.sort((a, b) => a.pixel[1] - b.pixel[1])
    for (const place of signs) {
      const { look, size, side, pixel: spot, before } = place
      const [x, y] = spot
      const alpha = ease(place.alpha)
      const grown = ease(size)
      const radius = DOT.whole + (this.#disc + RIM - DOT.whole) * grown
      if (grown < 1) {
        pen.globalAlpha = alpha
        put(pictures.dot(look), x, y, radius / DOT.whole)
      }
      const sign = this.#sign(look, still)
      pen.globalAlpha = alpha * grown
      put(sign, x, y, sign ? radius / (sign.size + RIM) : 1)
      const write = (onLeft, strength) => {
        const name = strength > 0 && this.#name(place, onLeft, still)
        if (!name) return
        const scale = this.#letters / name.size
        const away = this.#disc + NAME
        const left = onLeft ? x - away - (place.lines.wide * this.#letters) / LETTERS : x + away
        pen.globalAlpha = alpha * ease(strength)
        const [wide, tall] = [name.wide * scale, name.tall * scale]
        pen.drawImage(name, near(left - 4 * scale), near(y - tall / 2), wide, tall)
      }
      if (before) write(before.side, before.name)
      write(side, place.name)
    }
    pen.globalAlpha = 1
    return busy || pictures.open
  }

  /** What a sign covers, when it stands at a spot: [left, top, right, bottom]. */
  boxOf({ lines }, onLeft, [x, y]) {
    const scale = this.letters / LETTERS
    const rim = this.disc + RIM
    const long = this.disc + NAME + lines.wide * scale
    const half = Math.max(rim, (lines.rows.length * LINE * scale) / 2 + 1)
    return onLeft ? [x - long, y - half, x + rim, y + half] : [x - rim, y - half, x + long, y + half]
  }

  #fit({ width, height }, ratio) {
    const canvas = this.#canvas
    const [wide, tall] = [Math.round(width * ratio), Math.round(height * ratio)]
    if (this.#ratio !== ratio) {
      this.#ratio = ratio
      this.#signs.clear()
      this.#pictures.use({ theme: this.#theme, ratio })
    }
    if (canvas.width !== wide || canvas.height !== tall) {
      Object.assign(canvas, { width: wide, height: tall })
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
    } else {
      this.#pen.setTransform(1, 0, 0, 1, 0, 0)
      this.#pen.clearRect(0, 0, wide, tall)
    }
    this.#pen.setTransform(ratio, 0, 0, ratio, 0, 0)
    this.#pen.imageSmoothingQuality = 'high'
  }

  #isDrawn = (place, still) =>
    Boolean(this.#pictures.dot(place.look) && this.#sign(place.look, still) && this.#name(place, place.side, still))

  // While the map moves, the pictures at hand serve, a little larger or smaller. Once it rests each is drawn in its size.

  #sign(look, still) {
    const key = `${look.shape}|${look.paint}`
    const old = this.#signs.get(key)
    if (old && (old.size === this.disc || !still)) return old
    const sign = this.#pictures.sign(look, this.disc)
    if (sign) this.#signs.set(key, sign)
    return sign ?? old
  }

  #name(place, onLeft, still) {
    const { era } = this.#pictures
    const { said } = place
    const old = said?.era === era && said.onLeft === onLeft && said.text === place.look.name ? said.picture : undefined
    if (old && (old.size === this.letters || !still)) return old
    const picture = this.#pictures.name(place, onLeft, this.letters)
    if (picture) place.said = { picture, onLeft, era, text: place.look.name }
    return picture ?? old
  }
}
