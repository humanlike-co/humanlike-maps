// A whole map in one call.
import { askAgain } from './again.js'
import { addBuildings, keepBuildings } from './buildings.js'
import { evenDrag } from './drag.js'
import { addIcons } from './icons.js'
import { styleReady } from './images.js'
import { addLandmarks } from './landmarks/index.js'
import { looks } from './looks.js'
import { addPlaces, keepPlaces } from './places/index.js'
import { makeSteady } from './steady.js'
import { style } from './style.js'

const DEFAULTS = {
  look: 'cupertino',
  theme: 'auto',
  lang: 'en',
  places: true,
  landmarks: undefined, // all looks but the minimal one have them
  buildings: true,
  tiles: undefined,
  evenDrag: true, // the ground follows the hand as on Apple Maps
}
const settingsOf = new WeakMap()
const partsOf = new WeakMap()

/**
 * Makes a map with one of the looks, its pins and its landmarks.
 *
 * @param {object} library MapLibre GL JS, or its `Map` class
 * @param {object} options the options of this package and all those of `new Map()`
 * @returns the map
 */
export function createMap(library, options = {}) {
  const MapClass = library.Map ?? library
  const [own, rest] = split(options)
  const [major, minor] = versionOf(MapClass)
  makeSteady(library)
  const map = new MapClass({
    ...(major > 1 && { maxPitch: 68 }), // from 69 on the horizon comes into the picture, with nothing above it
    canvasContextAttributes: { antialias: true }, // smooth edges for the models
    antialias: true, // the same for MapLibre GL JS 4
    attributionControl: { compact: true }, // as in MapLibre GL JS, but without its own name before the credits
    ...rest,
  })
  addIcons(map)
  askAgain(map)
  if (own.evenDrag ?? DEFAULTS.evenDrag) evenDrag(map)
  if (rest.trackResize !== false) fillBox(map)

  // MapLibre GL JS writes with the letters of the device from version 5.20 on
  const canUseDeviceFonts = major > 5 || (major === 5 && minor >= 20)
  const settings = { ...DEFAULTS, ...own, library, fonts: canUseDeviceFonts ? 'device' : 'noto' }
  settingsOf.set(map, settings)
  partsOf.set(map, new Map())
  apply(map, settings)

  const device = globalThis.matchMedia?.('(prefers-color-scheme: dark)')
  const follow = () => settings.theme === 'auto' && apply(map, settings)
  device?.addEventListener('change', follow)
  map.on('remove', () => {
    device?.removeEventListener('change', follow)
    settingsOf.delete(map)
  })
  return map
}

/**
 * A box that changes its size right after the start, or starts hidden, is overlooked by older map libraries: a part of
 * it would stay empty.
 */
function fillBox(map) {
  const box = map.getContainer()
  const first = new ResizeObserver(() => {
    if (!box.clientWidth || !box.clientHeight) return
    first.disconnect()
    const canvas = map.getCanvas()
    if (canvas.clientWidth !== box.clientWidth || canvas.clientHeight !== box.clientHeight) map.resize()
  })
  first.observe(box)
  map.on('remove', () => first.disconnect())
}

/** Changes the look of a map made with `createMap`, for example `setLook(map, { theme: 'dark' })`. */
export function setLook(map, options) {
  const settings = settingsOf.get(map)
  if (!settings) throw new Error('setLook needs a map made with createMap')
  apply(map, Object.assign(settings, split(options)[0]))
}

async function apply(map, settings) {
  const { look, lang, places, landmarks, buildings, tiles, fonts } = settings
  const theme = settings.theme === 'auto' ? deviceTheme() : settings.theme
  const next = style(look, { theme, lang, places, tiles, fonts, sprite: false })
  // The libraries put the shortest credit first and leave out one that another contains. This way it is one line, and
  // begins with our name.
  const { osm, hills } = next.sources
  if (hills) hills.attribution = `${osm.attribution} ${hills.attribution}`

  const colors = typeof look === 'string' ? looks[look][theme] : look
  const letters = lettersOfPage(colors)
  if (letters) {
    const turn = (settings.turn = (settings.turn ?? 0) + 1)
    await letters
    if (turn !== settings.turn || !settingsOf.has(map)) return
  }
  // landmarks and buildings take their colours and names from the style, and follow it by themselves
  toggle(map, addLandmarks, landmarks ?? look !== 'minimal')
  toggle(map, addBuildings, buildings && { library: settings.library, ...buildings })
  toggle(map, addPlaces, (places === 'signs' || places.as === 'signs') && !colors.pins?.drop && places)
  keepBuildings(map, next)
  keepPlaces(map, next)
  map.setStyle(next, {
    diff: fonts === 'device' && styleReady(map), // newer versions change only what differs, without a flash
    validate: typeof look !== 'string', // our own looks are known to be right, and the check takes time at every start
  })
}

/** Letters the page brings itself, such as Roboto, have to be there before the map writes its first name. */
function lettersOfPage({ font = [] }) {
  const fonts = globalThis.document?.fonts
  const wanted = font.flatMap((family) => [400, 500, 600, 700].map((weight) => `${weight} 16px "${family}"`))
  const missing = wanted.filter((each) => fonts && !fonts.check(each))
  if (!missing.length) return null
  const patience = new Promise((done) => setTimeout(done, 3000))
  return Promise.race([Promise.allSettled(missing.map((each) => fonts.load(each))), patience])
}

/** Adds a part of the map, with options or without, or takes it away. */
function toggle(map, add, wanted) {
  const parts = partsOf.get(map)
  if (wanted) parts.set(add, add(map, typeof wanted === 'object' ? wanted : {}))
  else parts.get(add)?.remove()
  if (!wanted) parts.delete(add)
}

const deviceTheme = () => (globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')

/** Options of this package, and those for the map itself. */
function split(options) {
  const own = {}
  const rest = {}
  for (const [key, value] of Object.entries(options)) (key in DEFAULTS ? own : rest)[key] = value
  return [own, rest]
}

const versionOf = (MapClass) =>
  String(MapClass.prototype.version ?? '0.0')
    .split('.')
    .map(Number)
