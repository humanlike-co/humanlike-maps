// Writes the styles as plain files, each with its own sheet of pins and road signs, for every library that reads
// MapLibre styles: styles/<look>-<theme>.json and styles/sprites/<look>-<theme>.png
import fs from 'node:fs'
import { createCanvas, Path2D } from '@napi-rs/canvas'
import { drawIcon } from '../src/icons.js'
import { looks } from '../src/looks.js'
import { PLACES, style } from '../src/style.js'

const out = new URL('../styles/', import.meta.url)
fs.mkdirSync(new URL('sprites/', out), { recursive: true })

/** The names of all pictures a look can ask for. */
export function picturesOf({ pins, signs, arrows, dots, text }) {
  return [
    ...(pins ? PLACES.map(({ icon, group }) => `${pins.drop ? 'drop' : 'pin'}|${icon}|${pins.icon[group]}`) : []),
    ...(signs ? [`sign|${signs.motorway}`, `sign|${signs.road}`] : []),
    ...(dots ? [`dot|${text.city}|ring`, `dot|${text.city}|full`] : []),
    ...(arrows ? [`arrow|${arrows}`] : []),
  ]
}

/** Lays the pictures side by side in rows. */
function sheet(names, scale) {
  const width = 256 * scale
  const icons = [...new Set(names)].map((name) => ({ name, ...drawIcon(name, { scale, createCanvas, Path: Path2D }) }))
  icons.sort((a, b) => b.image.height - a.image.height)
  const index = {}
  let [x, y, row] = [0, 0, 0]
  for (const { name, image, options } of icons) {
    if (x + image.width > width) [x, y, row] = [0, y + row, 0]
    index[name] = { x, y, width: image.width, height: image.height, ...options }
    x += image.width
    row = Math.max(row, image.height)
  }
  const canvas = createCanvas(width, y + row)
  for (const { name, image } of icons) canvas.getContext('2d').putImageData(image, index[name].x, index[name].y)
  return { index, png: canvas.toBuffer('image/png') }
}

for (const [look, themes] of Object.entries(looks)) {
  for (const [theme, colors] of Object.entries(themes)) {
    const pictures = picturesOf(colors)
    const file = style(look, { theme, fonts: 'noto', ...(!pictures.length && { sprite: false }) })
    fs.writeFileSync(new URL(`${look}-${theme}.json`, out), `${JSON.stringify(file)}\n`)
    for (const scale of pictures.length ? [1, 2] : []) {
      const { index, png } = sheet(pictures, scale)
      const name = `sprites/${look}-${theme}${scale === 2 ? '@2x' : ''}`
      fs.writeFileSync(new URL(`${name}.png`, out), png)
      fs.writeFileSync(new URL(`${name}.json`, out), `${JSON.stringify(index)}\n`)
    }
    console.log(`${look}-${theme}`, file.layers.length, 'layers,', pictures.length, 'pictures')
  }
}
