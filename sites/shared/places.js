// The suggestions while someone types: the well-known places of the world, from a list of our own (places.tsv.gz, made by
// tools/places.mjs). The build cuts it into small parts by the first letters of the names, and only the part that is
// needed is loaded. So nothing that is typed leaves the browser, and no free service is asked with every key.
import MapUI from './parts/map-ui.mjs'
import { plain } from './kinds.js'
import { script } from './landmarks.js'

const { metres } = MapUI
// what the list calls a thing → our kind of place and the word for it
const KIND = {
  country: ['place', 'Country'], region: ['place', 'Region'], neighbourhood: ['place', 'Neighbourhood'], island: ['place', 'Island'], islands: ['place', 'Islands'],
  museum: ['museum', 'Museum'], airport: ['airport', 'Airport'], train: ['train', 'Railway station'], metro: ['station', 'Metro station'], port: ['ferry', 'Port'],
  nationalpark: ['park', 'National park'], park: ['park', 'Park'], garden: ['park', 'Garden'], zoo: ['park', 'Zoo'], theme: ['park', 'Theme park'], cemetery: ['park', 'Cemetery'],
  mountain: ['hill', 'Mountain'], mountains: ['hill', 'Mountains'], volcano: ['hill', 'Volcano'], pass: ['hill', 'Mountain pass'], ski: ['hill', 'Ski resort'], glacier: ['hill', 'Glacier'], rock: ['hill', 'Rock formation'],
  waterfall: ['sight', 'Waterfall'], lake: ['place', 'Lake'], river: ['place', 'River'], sea: ['place', 'Sea'], beach: ['sight', 'Beach'], cape: ['place', 'Cape'], valley: ['place', 'Valley'], desert: ['place', 'Desert'], cave: ['sight', 'Cave'],
  stadium: ['gym', 'Stadium'], university: ['school', 'University'], library: ['school', 'Library'], opera: ['theatre', 'Concert hall'], theatre: ['theatre', 'Theatre'], hospital: ['hospital', 'Hospital'], shopping: ['shop', 'Shopping centre'], hotel: ['hotel', 'Hotel'],
  castle: ['sight', 'Castle'], palace: ['sight', 'Palace'], cathedral: ['sight', 'Cathedral'], church: ['sight', 'Church'], mosque: ['sight', 'Mosque'], monastery: ['sight', 'Monastery'], synagogue: ['sight', 'Synagogue'], temple: ['sight', 'Temple'], ruins: ['sight', 'Archaeological site'],
  bridge: ['sight', 'Bridge'], square: ['sight', 'Square'], street: ['place', 'Street'], skyscraper: ['sight', 'Skyscraper'], tower: ['sight', 'Tower'], monument: ['sight', 'Monument'], dam: ['sight', 'Dam'], observatory: ['sight', 'Observatory'], government: ['sight', 'Public building'], spaceport: ['sight', 'Spaceport'], landmark: ['sight', 'Landmark'],
}
const AREAS = ['country', 'region', 'neighbourhood', 'island', 'islands', 'settlement'], WATER = ['lake', 'river', 'sea', 'valley', 'desert']
const country = (land, lang) => { try { return land && new Intl.DisplayNames([lang], { type: 'region' }).of(land) } catch {} }

// ── the parts of the list ──
/** A word of a name → how its part of the list is called: 'pa', or its Greek letters by their numbers */
export const partName = (letters) => letters.replace(/[^a-z\d]/g, (c) => `_${c.codePointAt(0).toString(16)}`)
export const wordsOf = (name = '') => plain(name).split(/[\s\-–(),/.'’´`&:!]+/).filter(Boolean)

const parts = new Map()
globalThis.placeList = (key, rows, deeper) => parts.set(key, { deeper, rows: rows.split('\n').map((line) => line.split('\t')) })
const load = (file) => script(`./places/${file ? partName(file) : 'all'}.js`)
const part = async (key) => {
  if (!parts.has('')) await load('')
  const files = parts.get('').files ??= new Set(parts.get('').rows[0][0].split(' '))
  if (!parts.has(key) && files.has(key)) await load(key)
  else if (!parts.has(key) && files.has(key[0])) await load(key[0]) // short lists stand together in one file
  return parts.get(key) ?? { rows: [] }
}
/** Every place with a word that begins with these letters; for one letter only the best known */
async function beginning(word) {
  const { rows, deeper = '' } = await part(word.slice(0, 2))
  return word.length > 2 && deeper.includes(word[2]) ? (await part(word.slice(0, 3))).rows : rows
}

const fromRow = ([name, greek, native, what, land, lon, lat, weight, osm, q, zoom, town, townGreek], lang) => {
  const shown = (lang === 'el' && greek) || name, own = land === 'GR' || land === 'CY' ? greek : native
  const local = own && own !== shown ? own : lang === 'el' && name !== shown ? name : undefined
  const near = (lang === 'el' && townGreek) || town, size = +weight, area = [near, what === 'country' ? '' : country(land, lang)].filter(Boolean).join(', ')
  const [kind, label] = KIND[what] ?? ['place', size > 45 ? 'City' : size > 24 ? 'Town' : 'Village']
  const [w, s, e, n] = (zoom ?? '').split(',').map(Number), wide = n !== undefined
  return { id: osm || `Q${q}`, name: shown, ...(local && { local }), kind, label, at: [+lon, +lat], ...(area && { area }), wikidata: `Q${q}`, ...(AREAS.includes(what) && { city: what === 'settlement' ? 'city' : what, ...(wide ? { extent: [[w, s], [e, n]] } : { zoom: zoom / 10 }) }), ...(WATER.includes(what) && { zoom: 9 }), weight: size / 99 }
}

/** How much a place gains by being near, for a map that is this near */
export const pullOf = (zoom) => 0.04 + 0.03 * Math.min(12, Math.max(0, zoom - 3))

/** What someone types → well-known places, the best first. `at` and `zoom`: the map one looks at, its surroundings count more. */
export async function placesLike(text, { at, zoom = 13, limit = 7, lang = 'en' } = {}) {
  const typed = wordsOf(text), whole = typed.join(' ')
  if (!whole) return []
  const rows = await beginning(typed[0]), pull = at ? pullOf(zoom) : 0, found = []
  for (const row of rows) {
    let fits = -1 // how well the best of its names fits
    for (const [i, name] of [row[0], row[1], row[2], ...(row[13]?.split('|') ?? [])].entries()) {
      if (!name) continue
      const words = wordsOf(name)
      if (!typed.every((t) => words.some((w) => w.startsWith(t)))) continue
      const line = words.join(' ')
      // another name counts when it is typed in full ('JFK'); half of one is seldom meant ('Olympic City' is Lausanne)
      fits = Math.max(fits, line === whole ? (i > 2 ? 0.25 : 0.3) : i > 2 ? -0.1 : line.startsWith(whole) ? 0.15 : line.includes(` ${whole}`) ? 0.03 : 0)
    }
    if (fits === -1) continue
    const place = fromRow(row, lang), far = at ? metres(at, place.at) : undefined
    found.push({ ...place, metres: far, exact: fits >= 0.25, score: place.weight + fits + (at ? pull * Math.exp(-far / 90000) : 0) })
  }
  return found.sort((a, b) => b.score - a.score).slice(0, limit)
}
