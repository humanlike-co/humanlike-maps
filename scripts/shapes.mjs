// Takes the shapes of the place icons out of Maki (public domain) and writes src/shapes.js.
import fs from 'node:fs'
import { PLACES } from '../src/style.js'

const folder = new URL('../node_modules/@mapbox/maki/icons/', import.meta.url)
const shapes = {}
for (const icon of [...new Set(PLACES.map((place) => place.icon))].sort()) {
  const svg = fs.readFileSync(new URL(`${icon}.svg`, folder), 'utf8')
  const paths = [...svg.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((match) =>
    match[1].replace(/&#x[0-9a-f]+;|\s+/gi, ' '),
  )
  shapes[icon] = paths.join(' ')
}
fs.writeFileSync(
  new URL('../src/shapes.js', import.meta.url),
  `// Made by scripts/shapes.mjs. Shapes of the place icons on 15 by 15 pixels, from Maki by Mapbox (CC0).\n` +
    `export const SHAPES = ${JSON.stringify(shapes, null, 2)}\n`,
)
console.log(Object.keys(shapes).length, 'shapes')
