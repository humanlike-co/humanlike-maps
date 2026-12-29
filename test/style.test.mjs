import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { createExpression, validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import latest from '@maplibre/maplibre-gl-style-spec/dist/latest.json' with { type: 'json' }
import { looks, style } from '../src/index.js'
import { drawIcon } from '../src/icons.js'
import { PLACES } from '../src/style.js'
import { SHAPES } from '../src/shapes.js'

const all = Object.entries(looks).flatMap(([look, themes]) => Object.keys(themes).map((theme) => [look, theme]))
const read = (path) => JSON.parse(fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'))

/** The names of all functions of the map language in a value of a style. */
function functionsOf(value, found = new Set()) {
  if (!Array.isArray(value)) return found
  const [name, ...rest] = value
  if (name === 'literal') return found
  const known = typeof name === 'string' && name in latest.expression_name.values
  if (known) found.add(name)
  // the labels of `match` are plain values: input, labels, output, labels, output, …, otherwise
  const parts = name === 'match' ? rest.filter((_, index) => index % 2 === 0 || index === rest.length - 1) : rest
  if (known) parts.forEach((each) => functionsOf(each, found))
  return found
}
const valuesOf = ({ filter, layout = {}, paint = {} }) => [filter, ...Object.values(layout), ...Object.values(paint)]

test('every look is a valid style, in both kinds of letters and in several languages', () => {
  for (const [look, theme] of all) {
    for (const fonts of ['device', 'noto']) {
      for (const lang of ['en', 'local', 'el', 'de']) {
        const errors = validateStyleMin(style(look, { theme, fonts, lang }))
        assert.deepEqual(errors.map(({ message }) => message), [], `${look} ${theme} ${fonts} ${lang}`) // prettier-ignore
      }
    }
  }
})

test('the portable styles use nothing that older libraries do not know', () => {
  for (const [look, theme] of all) {
    const file = read(`styles/${look}-${theme}.json`)
    assert.deepEqual(validateStyleMin(file), [])
    const found = new Set()
    for (const value of file.layers.flatMap(valuesOf)) functionsOf(value, found)
    assert.ok(found.size > 5)
    for (const name of found) {
      const since = latest.expression_name.values[name]['sdk-support']['basic functionality'].js
      const [major, minor] = since.split('.').map(Number)
      assert.ok(major === 0 || (major === 1 && minor <= 13), `${look} ${theme}: ${name} came with ${since}`)
    }
  }
})

test('a portable style also says where a name goes in libraries that know only one side', () => {
  for (const [look, theme] of all) {
    for (const { id, layout = {} } of read(`styles/${look}-${theme}.json`).layers) {
      if (!layout['text-variable-anchor']) continue
      assert.equal(layout['text-anchor'], layout['text-variable-anchor'][0], id)
      assert.ok(layout['text-offset'][0] > 0, id)
    }
  }
})

test('every pin, sign, dot and arrow a portable style asks for is on its sheet', () => {
  for (const [look, theme] of all) {
    const file = read(`styles/${look}-${theme}.json`)
    if (!file.sprite) continue
    const text = JSON.stringify(file.layers)
    for (const suffix of ['', '@2x']) {
      const sheet = read(`styles/sprites/${look}-${theme}${suffix}.json`)
      for (const [name] of text.matchAll(/(sign|dot|arrow)\|#[0-9a-f]{6}(\|[#\w]+)?/g)) assert.ok(sheet[name], name)
      const { pins } = looks[look][theme]
      for (const { icon, group } of PLACES) {
        const name = `${pins.drop ? 'drop' : 'pin'}|${icon}|${pins.icon[group]}`
        assert.ok(sheet[name], `${look} ${theme}: ${name}`)
      }
    }
  }
})

/** What a layer of a style writes for a place with these names, each line of its own. */
function written(made, layer, properties) {
  const field = made.layers.find(({ id }) => id === layer).layout['text-field']
  const { result, value } = createExpression(field, layer)
  assert.equal(result, 'success')
  const text = value.evaluate({ zoom: 16 }, { type: 1, properties })
  return (text.sections ?? [{ text }]).map((each) => String(each.text)).join('')
}
/** The fields of a tile for a name that is not in Latin letters. */
const there = (name, others) => ({ name, 'name:nonlatin': name, ...others })

test('Greek names without Latin letters get them, on pins as on streets', () => {
  const [caps, small, greek, portable] = [
    style('cupertino'),
    style('material'),
    style('cupertino', { lang: 'el' }),
    style('cupertino', { fonts: 'noto' }),
  ]
  for (const [name, latin] of Object.entries({
    'Ελευθερίου Βενιζέλου': 'Eleftheriou Venizelou',
    'Μάρκου Μπότσαρη': 'Markou Botsari',
    'Ναύαρχος Μπουμπουλίνα': 'Navarchos Boumpoulina',
    'ΠΛΑΤΕΙΑ ΑΓΙΑΣ ΣΟΦΙΑΣ': 'PLATEIA AGIAS SOFIAS',
    ΘΕΑΤΡΟ: 'THEATRO',
    '4ος Παιδικός Σταθμός': '4os Paidikos Stathmos',
    Αΐντα: 'Ainta',
  })) {
    assert.equal(written(caps, 'place-pins', there(name)), latin)
    assert.equal(written(small, 'place-pins', there(name)), `${latin}\n${name}`)
    assert.equal(written(small, 'street-small', there(name)), latin)
    assert.equal(written(caps, 'street-small', there(name)), latin.toUpperCase())
    assert.equal(written(greek, 'place-pins', there(name)), name)
    assert.equal(written(portable, 'place-pins', there(name)), name)
  }
  // what is there in Latin letters stays as it is, and so do the letters of others
  assert.equal(written(caps, 'place-pins', there('Μουσείο', { 'name:en': 'Museum' })), 'Museum')
  assert.equal(written(caps, 'place-pins', there('Ερμού', { 'name:latin': 'Hermou' })), 'Hermou')
  assert.equal(written(caps, 'place-pins', there('Южен парк')), 'Южен парк')
  assert.equal(written(small, 'place-pins', { name: 'Café', 'name:latin': 'Café' }), 'Café')
  assert.equal(written(caps, 'street-small', { ref: '8' }), '')
})

test('a map in Greek, Japanese or Russian writes the names there as people do', () => {
  for (const [lang, name, latin] of [
    ['el', 'Ερμού', 'Ermou'],
    ['ja', '内藤町', 'Naitocho'],
    ['zh', '源深路', 'Yuanshen Road'],
    ['ru', 'Мельницкий переулок', 'Melnitskiy Lane'],
    ['ar', 'مصاطب', 'Mastabas'],
  ]) {
    for (const fonts of ['device', 'noto']) {
      const made = style('material', { lang, fonts })
      assert.equal(written(made, 'street-small', there(name, { 'name:latin': latin })), name)
      assert.equal(written(made, 'street-small', { name: 'Straße', 'name:latin': 'Straße' }), 'Straße')
      assert.equal(written(made, 'street-small', { ref: '8' }), '')
    }
    // abroad the letters are foreign as well, and Latin ones help more
    const abroad = lang === 'el' ? 'Москва' : 'Ερμού'
    assert.equal(written(style('minimal', { lang }), 'city', there(abroad, { 'name:latin': 'Latin' })), 'Latin')
  }
  assert.equal(written(style('minimal', { lang: 'local' }), 'city', there('Ερμού', { 'name:en': 'Ermou' })), 'Ερμού')
})

test('the ready files are as new as the code', () => {
  for (const [look, theme] of all) {
    const sprite = looks[look][theme].pins ? undefined : false
    const now = JSON.parse(JSON.stringify(style(look, { theme, fonts: 'noto', sprite })))
    assert.deepEqual(read(`styles/${look}-${theme}.json`), now, `${look}-${theme}: run "npm run build"`)
  }
})

test('your own colours make a style', () => {
  const mine = style({ ...looks.minimal.light, water: '#123456' })
  assert.equal(mine.layers.find(({ id }) => id === 'water').paint['fill-color'], '#123456')
  assert.deepEqual(validateStyleMin(mine), [])
  const least = style({
    land: '#fff',
    water: '#00f',
    roads: { primary: { fill: '#ccc' } },
    text: { halo: '#fff', city: '#000', town: '#000' },
  })
  assert.deepEqual(validateStyleMin(least), [])
})

test('your own tiles, by their TileJSON or by their address', () => {
  const [free, described, plain] = [
    undefined,
    'https://maps.example/planet.json',
    'https://maps.example/{z}/{x}/{y}.pbf',
  ].map((tiles) => {
    const made = style('cupertino', { tiles })
    assert.deepEqual(validateStyleMin(made), [])
    return made.sources.osm
  })
  assert.ok(free.url.includes('openfreemap.org'))
  assert.equal(described.url, 'https://maps.example/planet.json')
  assert.deepEqual(plain.tiles, ['https://maps.example/{z}/{x}/{y}.pbf'])
  assert.deepEqual([described.attribution, plain.attribution], [free.attribution, free.attribution])
})

test('a style names itself first, then everyone whose data it shows', () => {
  const words = (credit) => credit?.replace(/<[^>]+>/g, '')
  for (const [look, theme] of all) {
    const { osm, hills } = read(`styles/${look}-${theme}.json`).sources
    assert.equal(words(osm.attribution), 'Humanlike Maps © OpenMapTiles © OpenStreetMap')
    assert.equal(words(hills?.attribution), look === 'cupertino' ? '© Mapterhorn' : undefined)
  }
})

test('an unknown look says which ones there are', () => {
  assert.throws(() => style('google'), /cupertino, material, minimal/)
  assert.throws(() => style('minimal', { theme: 'blue' }), /blue/)
})

test('every place has a shape, and unknown pictures are left to others', () => {
  for (const { icon } of PLACES) assert.ok(SHAPES[icon], icon)
  assert.equal(drawIcon('somebody-elses-picture'), null)
  assert.equal(drawIcon('constructor|a|b'), null)
})

test('no style names a person, a key or a private address', () => {
  for (const [look, theme] of all) {
    const addresses = [
      ...fs
        .readFileSync(new URL(`../styles/${look}-${theme}.json`, import.meta.url), 'utf8')
        .matchAll(/https?:\/\/([^/"\\]+)/g),
    ]
    const hosts = [...new Set(addresses.map(([, host]) => host))].sort()
    const known = [
      'cdn.jsdelivr.net',
      'humanlike-co.github.io',
      'mapterhorn.com',
      'tiles.mapterhorn.com',
      'tiles.openfreemap.org',
      'www.openmaptiles.org',
      'www.openstreetmap.org',
    ]
    assert.deepEqual(hosts.filter((host) => !known.includes(host)), []) // prettier-ignore
  }
})
