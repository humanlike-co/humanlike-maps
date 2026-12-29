// Puts the kit together: src/*.js become map-ui.js (one plain script) and map-ui.mjs (for import). The page in docs/ui
// gets its own copy. Runs with `npm run build` in the folder above.
import fs from 'node:fs'

const here = (file) => new URL(file, import.meta.url)
const read = (file) => fs.readFileSync(here(file), 'utf8')
const files = fs.readdirSync(here('src')).sort()
const code = files.filter((file) => file.endsWith('.js')).map((file) => read(`src/${file}`)).join('\n')
const head = `/*! map-ui 1.0: pins, badges, cards, routes, guidance and controls for MapLibre maps, in an Apple or a Google like look. MIT.
    Icons: Phosphor (MIT), Material Symbols (Apache 2.0). Not made or approved by Apple or Google. */
`
const script = `${head}(function (root) {
'use strict'
${code}
root.MapUI = MapUI; if (typeof module === 'object' && module.exports) module.exports = MapUI
})(typeof globalThis === 'object' ? globalThis : this)
`
const css = read('src/map-ui.css')
for (const [file, text] of [
  ['map-ui.js', script],
  ['map-ui.mjs', `${head}${code}\nexport { MapUI }\nexport default MapUI\n`],
  ['map-ui.css', css],
  ['../docs/ui/map-ui.js', script],
  ['../docs/ui/map-ui.css', css],
])
  fs.writeFileSync(here(file), text)
console.log('ui/map-ui.js', Math.round(script.length / 1024), 'KB')
