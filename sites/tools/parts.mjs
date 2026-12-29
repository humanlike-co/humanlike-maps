// Fetches the newest parts these sites are made of, from the folders beside this one:
//   the map styles and landmarks   ..                         → shared/parts/humanlike-maps.mjs, <site>/public/landmarks/
//   the cards, pins and routes     ../ui                       → shared/parts/map-ui.mjs, map-ui.css
// usage: node tools/parts.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const kit = path.join(here, '../ui')
const maps = path.join(here, '..')
const parts = path.join(here, 'shared/parts')

fs.mkdirSync(parts, { recursive: true })
fs.copyFileSync(`${maps}/dist/humanlike-maps.mjs`, `${parts}/humanlike-maps.mjs`)
fs.copyFileSync(`${kit}/map-ui.mjs`, `${parts}/map-ui.mjs`)
fs.copyFileSync(`${kit}/map-ui.css`, `${parts}/map-ui.css`)

// A page that is opened as a file may not fetch other files, but it may load scripts. So each landmark becomes two small
// scripts that hand over their files: one with its signs, one with its 3D model. It works on a server in the same way.
const text = (file) => fs.readFileSync(`${maps}/landmarks/${file}`, 'utf8')
const picture = (file) => `data:image/${path.extname(file).slice(1)};base64,${fs.readFileSync(`${maps}/landmarks/${file}`).toString('base64')}`
const list = JSON.parse(text('index.json'))
const write = (site, name, files) => {
  if (!Object.keys(files).length) return // a few have no sign, only a model
  const folder = path.join(here, site, 'public/landmarks')
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(`${folder}/${name}.js`, `landmarkFiles(${JSON.stringify(files)})\n`)
}
const SITES = ['apple-style', 'google-style']
for (const { id } of list) {
  const both = (folder, end) => Object.fromEntries(
    [`${folder}/${id}.${end}`, `${folder}/${id}-dark.${end}`].filter((f) => fs.existsSync(`${maps}/landmarks/${f}`)).map((f) => [f, picture(f)]),
  )
  write('apple-style', `${id}.sign`, both('badges', 'webp'))
  write('google-style', `${id}.sign`, both('drawings', 'png'))
  for (const site of SITES) write(site, `${id}.model`, { [`models/${id}.json`]: text(`models/${id}.json`) })
}
// which houses the 3D models stand in for
for (const site of SITES) write(site, 'houses', { 'houses.json': JSON.stringify(JSON.parse(text('houses.json'))) })
fs.writeFileSync(`${parts}/landmarks.json`, JSON.stringify(list))
console.log(list.length, 'landmarks, map styles and kit are the newest now')
