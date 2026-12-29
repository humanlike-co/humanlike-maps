// Pins, road signs, dots and arrows, drawn when the map asks for them: no picture files are needed.
//
// The name of a picture says how it looks:
//   pin|cafe|#f58220       a round pin with an icon
//   drop|cafe|#ff8022      the same in the shape of a drop
//   sign|#1a7bf2|#ffffff   a road sign with its colour and its edge
//   dot|#37393b|ring       a town, or `full` for a large city
//   arrow|#b1b3b5          a one-way street
import { onMissingImage } from './images.js'
import { SHAPES } from './shapes.js'

const FULL_CIRCLE = 2 * Math.PI
const SIZES = { pin: [26, 26], drop: [26, 30], sign: [20, 16], dot: [10, 10], arrow: [16, 8] }

/** Lets a map draw its own pins, road signs, dots and arrows. */
export function addIcons(map) {
  onMissingImage(map, (name) => {
    if (map.hasImage(name)) return
    const icon = drawIcon(name)
    if (icon) map.addImage(name, icon.image, icon.options)
  })
}

/** Draws one picture. Outside of a browser, give it a canvas and a Path2D of your own. */
export function drawIcon(name, { scale = 3, createCanvas = pageCanvas, Path = globalThis.Path2D } = {}) {
  const [kind, first, second] = name.split('|')
  if (!Object.hasOwn(SIZES, kind)) return null
  const [width, height] = SIZES[kind]
  const canvas = createCanvas(width * scale, height * scale)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.scale(scale, scale)
  DRAW[kind](context, first, second, { scale, Path })
  return {
    image: context.getImageData(0, 0, canvas.width, canvas.height),
    options: { pixelRatio: scale, ...(kind === 'sign' && stretchable(scale)) },
  }
}

function pageCanvas(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

const DRAW = {
  pin(context, icon, color, { scale, Path }) {
    shadow(context, 'rgba(0,0,0,.28)', 2.5 * scale, 0.8 * scale)
    disc(context, 13, 13, 10.2, '#fff')
    shadow(context, 'transparent', 0, 0)
    const shine = context.createLinearGradient(0, 3, 0, 23)
    shine.addColorStop(0, lighter(color, 0.18))
    shine.addColorStop(1, color)
    disc(context, 13, 13, 9.4, shine)
    glyph(context, icon, '#fff', Path)
  },

  drop(context, icon, color, { scale, Path }) {
    shadow(context, 'rgba(0,0,0,.3)', 2 * scale, 0.7 * scale)
    context.fillStyle = '#fff'
    context.beginPath()
    context.arc(13, 13, 11, Math.PI * 0.82, Math.PI * 0.18)
    context.quadraticCurveTo(17.95, 23.45, 13, 27.5)
    context.quadraticCurveTo(8.05, 23.45, 3.76, 18.94)
    context.fill()
    shadow(context, 'transparent', 0, 0)
    disc(context, 13, 13, 9.6, color)
    glyph(context, icon, brightness(color) > 158 ? '#17202f' : '#fff', Path)
  },

  sign(context, color, edge) {
    plate(context, 0, 4, edge)
    plate(context, 1, 3.2, color)
    context.strokeStyle = edge
    context.lineWidth = 0.9
    context.beginPath()
    context.roundRect(2.2, 2.2, 15.6, 11.6, 2.2)
    context.stroke()
  },

  dot(context, color, kind) {
    if (kind === 'full') return disc(context, 5, 5, 2, color)
    disc(context, 5, 5, 2.7, '#fff')
    context.strokeStyle = color
    context.lineWidth = 1.7
    context.stroke()
  },

  arrow(context, color) {
    context.strokeStyle = context.fillStyle = color
    context.lineWidth = 1.5
    context.beginPath()
    context.moveTo(1, 4)
    context.lineTo(11, 4)
    context.stroke()
    context.beginPath()
    context.moveTo(15, 4)
    context.lineTo(9.5, 1)
    context.lineTo(9.5, 7)
    context.fill()
  },
}

/** A road sign grows with its number: these parts stretch, the corners stay. */
const stretchable = (scale) => ({
  stretchX: [[7 * scale, 13 * scale]],
  stretchY: [[6 * scale, 10 * scale]],
  content: [4 * scale, 3 * scale, 16 * scale, 13 * scale],
})

function shadow(context, color, blur, down) {
  context.shadowColor = color
  context.shadowBlur = blur
  context.shadowOffsetY = down
}

function disc(context, x, y, radius, fill) {
  context.fillStyle = fill
  context.beginPath()
  context.arc(x, y, radius, 0, FULL_CIRCLE)
  context.fill()
}

function plate(context, inset, radius, fill) {
  context.fillStyle = fill
  context.beginPath()
  context.roundRect(inset, inset, 20 - 2 * inset, 16 - 2 * inset, radius)
  context.fill()
}

function glyph(context, icon, color, Path) {
  if (!SHAPES[icon]) return disc(context, 13, 13, 3, color)
  context.translate(7, 7)
  context.scale(0.8, 0.8)
  context.fillStyle = color
  context.fill(new Path(SHAPES[icon]))
}

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

function brightness(hex) {
  const [red, green, blue] = channels(hex)
  return red * 0.3 + green * 0.59 + blue * 0.11
}

function lighter(hex, white) {
  return `rgb(${channels(hex).map((value) => Math.round(value * (1 - white) + 255 * white))})`
}
