// Fetches the icons that the kit does not have: Phosphor (MIT) for the Apple style, Material Symbols (Apache 2.0) for the Google style.
//   node tools/icons.mjs
import { writeFileSync } from 'node:fs'

const PHOSPHOR = 'https://cdn.jsdelivr.net/npm/@phosphor-icons/core@2.1.1/assets/'
// outlined and drawn for 24 pixels: the set for 48 pixels has thinner lines
const MATERIAL = 'https://fonts.gstatic.com/s/i/short-term/release/materialsymbolsoutlined/'
// our name → [Phosphor, Material Symbols]
const WANTED = {
  sidebar: ['bold/sidebar-simple-bold', 'left_panel_open'],
  guides: ['fill/squares-four-fill', 'grid_view-fill'],
  folded: [null, 'map-fill'],
  burger: ['bold/list-bold', 'menu'],
  apps: ['bold/dots-nine-bold', 'apps'],
  phone: ['fill/device-mobile-fill', 'mobile'],
  print: ['fill/printer-fill', 'print'],
  link: ['bold/link-bold', 'link'],
  out: ['bold/arrow-up-right-bold', 'open_in_new'],
  options: ['bold/sliders-horizontal-bold', 'tune'],
  lines: ['bold/funnel-simple-bold', 'filter_list'],
  globe: ['bold/globe-bold', 'language'],
  moon: ['fill/moon-fill', 'dark_mode-fill'],
  partly: ['fill/cloud-sun-fill', 'partly_cloudy_day-fill'],
  cloudmoon: ['fill/cloud-moon-fill', 'partly_cloudy_night-fill'],
  rain: ['fill/cloud-rain-fill', 'rainy-fill'],
  snow: ['fill/cloud-snow-fill', 'weather_snowy-fill'],
  fog: ['fill/cloud-fog-fill', 'foggy-fill'],
  storm: ['fill/cloud-lightning-fill', 'thunderstorm-fill'],
  contrast: ['fill/circle-half-fill', 'contrast'],
  addplace: ['fill/map-pin-plus-fill', 'add_location_alt'],
  editplace: ['fill/pencil-simple-fill', 'edit_location_alt'],
  downs: ['bold/caret-double-down-bold', 'keyboard_double_arrow_down'],
  figure: ['fill/person-simple-fill', 'emoji_people-fill'],
  terrain: ['fill/mountains-fill', 'landscape'],
  timelapse: ['bold/timer-bold', 'timelapse'],
  ring: ['bold/circle-bold', 'radio_button_unchecked'],
  goal: ['fill/map-pin-fill', 'location_on'],
  code: ['bold/code-bold', 'code'],
  addlist: ['bold/plus-bold', 'playlist_add'],
  starline: ['bold/star-bold', 'star'],
  flagline: ['bold/flag-bold', 'flag'],
  heartline: ['bold/heart-bold', 'favorite'],
  saved: ['fill/bookmark-simple-fill', 'bookmark-fill'],
  target: ['bold/crosshair-bold', 'my_location'],
  chain: ['bold/dots-three-vertical-bold', 'more_vert'],
  compassline: ['bold/compass-bold', 'explore'],
  whats: ['bold/question-bold', 'help'],
  bend: ['fill/arrow-bend-up-right-fill', 'directions-fill'],
  cycle: ['regular/bicycle', 'directions_bike'],
  here: ['bold/navigation-arrow-bold', 'my_location'],
  herenow: ['fill/navigation-arrow-fill', 'my_location-fill'],
  listed: ['bold/list-bullets-bold', 'format_list_bulleted'],
  spotpin: ['fill/map-pin-fill', 'location_on-fill'],
  arrow: ['bold/arrow-left-bold', 'arrow_back'],
  left: ['bold/caret-left-bold', 'chevron_left'],
  nearer: ['bold/plus-bold', 'add-bold'],
  farther: ['bold/minus-bold', 'remove-bold'],
}
// our own drawings: a thick arrow that turns right, a map of three folds
const OWN = { bend: 'M28 196V152C28 110 58 80 100 80H146V52c0-13 15-20 25-11l60 50c7 6 7 16 0 22l-60 50c-10 9-25 2-25-11V124H102c-17 0-28 11-28 28v44a23 23 0 0 1-46 0Z', folded: 'M32 68q0-8 7-11l41-17v146l-38 16q-10 4-10-6zM94 40l68 28v148l-68-28zM176 70l38-16q10-4 10 6v128q0 8-7 11l-41 17z' }
// the pin of a suggestion has a bigger dot than the one of the set
const DOT = 'M536.5-503.5Q560-527 560-560t-23.5-56.5Q513-640 480-640t-56.5 23.5Q400-593 400-560t23.5 56.5Q447-480 480-480t56.5-23.5Z'
const BIGGER = 'M480-448a112 112 0 1 0 0-224 112 112 0 0 0 0 224Z'
const get = async (url) => {
  const answer = await fetch(url)
  if (!answer.ok) throw new Error(`${answer.status} ${url}`)
  const svg = await answer.text()
  return [...svg.matchAll(/<path[^>]* ?d="([^"]+)"/g)].map(([, d]) => d).join('')
}
const out = {}
await Promise.all(Object.entries(WANTED).map(async ([name, [p, m]]) => {
  out[name] = await Promise.all([OWN[name] ?? get(`${PHOSPHOR}${p}.svg`), get(`${MATERIAL}${m.replace(/-(fill|bold)$/, '')}/${m.endsWith('-fill') ? 'fill1' : m.endsWith('-bold') ? 'wght700' : 'default'}/24px.svg`)]).catch((e) => { console.log(name, e.message); return null })
}))
if (out.goal) out.goal[1] = out.goal[1].replace(DOT, BIGGER)
const sorted = Object.fromEntries(Object.keys(WANTED).filter((n) => out[n]?.every(Boolean)).map((n) => [n, out[n]]))
writeFileSync(new URL('../shared/icons.json', import.meta.url), JSON.stringify(sorted, null, 1))
console.log(`${Object.keys(sorted).length} of ${Object.keys(WANTED).length} icons, ${Math.round(JSON.stringify(sorted).length / 1000)} kB`)
