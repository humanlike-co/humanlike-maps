// What comes up while someone types, from our own list of places: `npm run build` first.
//   node tests/places.mjs            the check        node tests/places.mjs "new yo"        what comes up for this
import fs from 'node:fs'
import { registerHooks } from 'node:module'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), loaded = []
// just enough of a page for shared/places.js: a script tag that loads a part of the list
globalThis.document = { createElement: () => ({}), head: { append(tag) { loaded.push(tag.src); fs.existsSync(path.join(root, 'dist/apple-style', tag.src)) ? (vm.runInThisContext(fs.readFileSync(path.join(root, 'dist/apple-style', tag.src), 'utf8')), tag.onload()) : tag.onerror() } } }
// Vite takes a .json as a module, here Node learns it too
registerHooks({ load: (url, context, next) => (url.endsWith('.json') ? { format: 'module', shortCircuit: true, source: `export default ${fs.readFileSync(new URL(url), 'utf8')}` } : next(url, context)) })
const { placesLike } = await import('../shared/places.js')
const ATHENS = { at: [23.7278, 37.9728], zoom: 14 }, PARIS = { at: [2.35, 48.86], zoom: 13 }, WORLD = { at: [0, 20], zoom: 2 }
const say = (p) => `${p.name}${p.local ? ` / ${p.local}` : ''} (${p.label}${p.area ? `, ${p.area}` : ''})`

if (process.argv[2]) {
  for (const [name, where] of Object.entries({ ATHENS, PARIS, WORLD })) console.log(name, (await placesLike(process.argv[2], { ...where, lang: process.argv[3] ?? 'en' })).map(say))
} else {
  const CASES = [ // what is typed, what must stand first, where the map is, the language
    ['par', 'Paris', WORLD], ['lond', 'London', WORLD], ['new yo', 'New York City', WORLD], ['nyc', 'New York City', WORLD], ['tok', 'Tokyo', WORLD], ['berl', 'Berlin', WORLD], ['rom', 'Rome', WORLD], ['roma', 'Rome', WORLD], ['munchen', 'Munich', WORLD], ['München', 'Munich', WORLD],
    ['athe', 'Athens', ATHENS], ['athe', 'Athens', WORLD], ['thess', 'Thessaloniki', ATHENS], ['santor', 'Santorini', ATHENS], ['acropolis m', 'Acropolis Museum', ATHENS], ['kolon', 'Kolonaki', ATHENS], ['exarch', 'Exarcheia', ATHENS], ['piraeus', 'Piraeus', ATHENS], ['hydra', 'Hydra', ATHENS], ['chania', 'Chania', ATHENS],
    ['eiff', 'Eiffel Tower', WORLD], ['tour eiffel', 'Eiffel Tower', PARIS], ['louvre', 'Louvre Museum', PARIS], ['heathrow', 'London Heathrow Airport', WORLD], ['jfk', 'John F. Kennedy International Airport', WORLD], ['central park', 'Central Park', ATHENS], ['mount ev', 'Mount Everest', WORLD], ['gree', 'Greece', ATHENS], ['fran', 'France', PARIS], ['japan', 'Japan', WORLD], ['chin', 'China', WORLD], ['switz', 'Switzerland', WORLD], ['turk', 'Türkiye', ATHENS], ['mad', 'Madrid', WORLD], ['mil', 'Milan', WORLD], ['firenze', 'Florence', WORLD], ['benaki', 'Benaki Museum', ATHENS], ['lycab', 'Mount Lycabettus', ATHENS], ['olymp', 'Olympic Stadium in Athens', ATHENS], ['mount oly', 'Mount Olympus', WORLD], ['san fr', 'San Francisco', WORLD], ['los', 'Los Angeles', WORLD], ['big ben', 'Big Ben', WORLD],
    ['Θεσσ', 'Θεσσαλονίκη', ATHENS, 'el'], ['θεσσ', 'Thessaloniki', ATHENS], ['παρίσι', 'Παρίσι', ATHENS, 'el'], ['λονδινο', 'Λονδίνο', ATHENS, 'el'], ['Αθήνα', 'Αθήνα', ATHENS, 'el'], ['ακρόπολη', 'Ακρόπολη Αθηνών', ATHENS, 'el'], ['ελλαδα', 'Ελλάδα', WORLD, 'el'],
    ['sacre coeur', 'Sacré-Cœur', PARIS], ['sacré-cœur', 'Sacré-Cœur', WORLD], ["musee d'orsay", "Musée d'Orsay", PARIS], ['musee dorsay', "Musée d'Orsay", PARIS], ['st pauls', "St Paul's Cathedral", WORLD], ['castel santangelo', "Castel Sant'Angelo", WORLD], ['lodz', 'Łódź', WORLD], ['tromso', 'Tromsø Municipality', WORLD], ['diyarbakir', 'Diyarbakır', WORLD],
  ]
  const wrong = []
  for (const [text, first, where, lang = 'en'] of CASES) { const found = await placesLike(text, { ...where, lang }); if (found[0]?.name !== first) wrong.push(`${text}: ${found.slice(0, 4).map(say).join(' · ') || 'nothing'}, not ${first}`) }
  for (const text of ['zzzzz', '', '  ', '<b>', '../../', 'a'.repeat(400), '\u0000', '東京', '😀', "'; drop"]) { const found = await placesLike(text, ATHENS); if (!Array.isArray(found) || (text !== "'; drop" && found.length)) wrong.push(`${JSON.stringify(text.slice(0, 20))}: ${found?.length} places`) }
  // places are complete: a name, a point, a word for what it is, and each country has a box to look at
  const all = (await Promise.all('abcdefghijklmnopqrstuvwxyz'.split('').map((c) => placesLike(c, { ...WORLD, limit: 60 })))).flat()
  for (const p of all) if (!p.name || !p.label || p.at.some((v) => !Number.isFinite(v)) || (p.city && !p.zoom && !p.extent)) wrong.push(`incomplete: ${JSON.stringify(p)}`)
  console.log(`${CASES.length + 10} words typed, ${loaded.length} parts of the list loaded, ${wrong.length} wrong${wrong.map((w) => `\n  ✗ ${w}`).join('')}`)
  process.exitCode = wrong.length ? 1 : 0
}
