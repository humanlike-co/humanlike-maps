// The pictures of the signs, dots and names. Each is drawn once, then only put in its place.
import { SHAPES } from '../shapes.js'

export const RIM = 2.5 // pixels around the disc of a sign
export const DOT = { disc: 2.6, whole: 4.2 } // radius of a dot without its rim, and with it
export const LETTERS = 12 // pixels of the letters close up. All widths are measured in this size
export const LINE = 13 // from one line to the next
const WIDEST = 114 // pixels of a line
const LINES = 3
const FULL = 2 * Math.PI

const PAPER = {
  light: { halo: [255, 255, 255], strong: 0.8, icon: () => '#fff', shadow: 'rgba(60,50,30,.3)' },
  dark: {
    ...{ halo: [24, 31, 46], strong: 0.84, shadow: 'rgba(0,0,0,.34)' },
    icon: (color) => `color-mix(in srgb, ${color} 24%, #120c08)`,
  },
}
const rgba = (color, alpha) => `rgba(${[...color, alpha]})`
const font = (size) => `bold ${size}px -apple-system, system-ui, Roboto, sans-serif`

/** A canvas that counts in pixels of the page. `wide` and `tall` say how large it is there. */
function canvas(wide, tall, ratio) {
  const node = document.createElement('canvas')
  node.width = Math.ceil(wide * ratio)
  node.height = Math.ceil(tall * ratio)
  Object.assign(node, { wide, tall })
  const pen = node.getContext('2d')
  pen.scale(ratio, ratio)
  return pen
}

function circle(pen, radius, fill) {
  const middle = pen.canvas.wide / 2
  pen.fillStyle = fill
  pen.beginPath()
  pen.arc(middle, middle, radius, 0, FULL)
  pen.fill()
}

function disc(pen, radius, whole, color, paper, ratio) {
  pen.save()
  pen.shadowColor = paper.shadow
  pen.shadowBlur = radius * 0.28 * ratio
  pen.shadowOffsetY = radius * 0.1 * ratio
  circle(pen, whole - 0.3, '#000')
  pen.restore()
  // only the shadow stays: the rim lets the map shine through
  pen.globalCompositeOperation = 'destination-out'
  circle(pen, whole, '#000')
  pen.globalCompositeOperation = 'source-over'
  circle(pen, whole, rgba(paper.halo, paper.strong))
  const middle = pen.canvas.wide / 2
  const shine = pen.createLinearGradient(0, middle - radius, 0, middle + radius)
  shine.addColorStop(0, `color-mix(in srgb, ${color} 78%, #fff3cf)`)
  shine.addColorStop(1, color)
  circle(pen, radius, shine)
}

function drawSign({ shape, paint }, radius, paper, ratio) {
  const pen = canvas(34, 34, ratio)
  disc(pen, radius, radius + RIM, paint, paper, ratio)
  if (SHAPES[shape]) {
    pen.fillStyle = paper.icon(paint)
    pen.translate(17 - 0.61 * radius, 17 - 0.61 * radius)
    pen.scale(0.0813 * radius, 0.0813 * radius)
    pen.fill(new Path2D(SHAPES[shape]))
  } else circle(pen, 0.32 * radius, paper.icon(paint))
  return Object.assign(pen.canvas, { size: radius })
}

function drawDot(paint, paper, ratio) {
  const pen = canvas(13, 13, ratio)
  disc(pen, DOT.disc, DOT.whole, paint, paper, ratio)
  return pen.canvas
}

/** A name with a soft edge in the colour of the paper. On the left of its sign, it ends there. */
function drawName({ rows, wide }, ink, onLeft, size, paper, ratio) {
  const scale = size / LETTERS
  const [width, height] = [wide * scale + 8, rows.length * LINE * scale + 8]
  const write = (pen, how) => {
    pen.font = font(size)
    pen.textAlign = onLeft ? 'right' : 'left'
    rows.forEach((row, i) => pen[how](row, onLeft ? width - 4 : 4, 4 + (LINE * i + 10.6) * scale))
  }
  const edge = canvas(width, height, ratio)
  Object.assign(edge, { lineJoin: 'round', lineWidth: 4.4, strokeStyle: rgba(paper.halo, 1) })
  write(edge, 'strokeText')

  const pen = canvas(width, height, ratio)
  pen.save()
  pen.globalAlpha = paper.strong
  pen.shadowColor = paper.shadow
  pen.shadowBlur = 2.4 * ratio
  pen.shadowOffsetY = 1.1 * ratio
  pen.drawImage(edge.canvas, 0, 0, width, height)
  pen.restore()
  pen.fillStyle = ink
  write(pen, 'fillText')
  return Object.assign(pen.canvas, { size })
}

// ---------------------------------------------------------------------------------------------------------------------
// The lines of a name

let ruler
const widths = new Map()

function widthOf(word) {
  if (!widths.has(word)) {
    if (!ruler) {
      ruler = canvas(1, 1, 1)
      ruler.font = font(LETTERS)
    }
    if (widths.size > 8000) widths.clear()
    widths.set(word, ruler.measureText(word).width)
  }
  return widths.get(word)
}
const lineWidth = (words) => words.reduce((sum, word) => sum + widthOf(word), 0) + (words.length - 1) * widthOf(' ')

/** The words in so many lines that the longest is as short as can be. */
function balanced(words, count) {
  let best
  const cut = (from, left, lines) => {
    if (!left) {
      if (from < words.length) return
      const wide = Math.max(...lines.map(lineWidth))
      if (!best || wide < best.wide) best = { wide, lines }
      return
    }
    for (let to = from + 1; to <= words.length - left + 1; to++) cut(to, left - 1, [...lines, words.slice(from, to)])
  }
  cut(0, count, [])
  return best
}

function filled(words) {
  const lines = [[]]
  for (const word of words) {
    const line = lines.at(-1)
    if (!line.length || lineWidth([...line, word]) <= WIDEST) line.push(word)
    else if (lines.length < LINES) lines.push([word])
    else {
      line.push('…')
      break
    }
  }
  return lines
}

/** Breaks a name into lines, and says how wide they are. */
export function linesOf(name) {
  const words = name.split(/\s+/)
  let lines = [words]
  if (lineWidth(words) > WIDEST && words.length > 1) {
    let best
    for (let count = 2; count <= Math.min(LINES, words.length) && words.length < 12; count++) {
      best = balanced(words, count)
      if (best.wide <= WIDEST) break
    }
    lines = best?.lines ?? filled(words)
  }
  return { rows: lines.map((line) => line.join(' ')), wide: Math.ceil(Math.max(...lines.map(lineWidth))) }
}

// ---------------------------------------------------------------------------------------------------------------------

const KEPT = 3e6 // pixels of pictures at most: 12 MB, also after hours of use
const AT_ONCE = 5 // new pictures in one frame, so that no movement stops for them

export class Pictures {
  /** Counts how often all began anew. */
  era = 0
  /** Whether something is still to be drawn. */
  open = false

  #all = new Map()
  #size = 0
  #left = 0
  #paper
  #ratio

  /** All pictures anew: in other colours, or for another screen. */
  use({ theme, ratio }) {
    this.#paper = PAPER[theme] ?? PAPER.light
    this.#ratio = ratio
    this.#all.clear()
    this.#size = 0
    this.era++
  }

  /** Before each frame. */
  begin() {
    this.#left = AT_ONCE
    this.open = false
  }

  dot = ({ paint }) => this.#get(`dot|${paint}`, () => drawDot(paint, this.#paper, this.#ratio))

  sign = (look, radius) =>
    this.#get(`sign|${look.shape}|${look.paint}|${radius}`, () => drawSign(look, radius, this.#paper, this.#ratio))

  name(place, onLeft, size) {
    const left = onLeft && place.lines.rows.length > 1 // one line looks the same on both sides
    return this.#get(`name|${place.look.name}|${place.look.ink}|${left}|${size}`, () =>
      drawName(place.lines, place.look.ink, left, size, this.#paper, this.#ratio),
    )
  }

  /** Nothing when this frame has drawn enough: then the next one goes on. */
  #get(key, draw) {
    const there = this.#all.get(key)
    if (there) return there
    if (this.#left-- <= 0) {
      this.open = true
      return null
    }
    const picture = draw()
    this.#all.set(key, picture)
    this.#size += picture.width * picture.height
    if (this.#size > KEPT) this.#tidy()
    return picture
  }

  /** The oldest go first. */
  #tidy() {
    for (const [key, { width, height }] of this.#all) {
      if (this.#size <= 0.7 * KEPT) break
      this.#all.delete(key)
      this.#size -= width * height
    }
  }
}
