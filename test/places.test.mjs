// The places as signs and dots, and the hand that moves the map: what can be tried without a map.
import assert from 'node:assert/strict'
import test from 'node:test'
import { PbfWriter } from 'pbf'
import { glideOf, movedCenter, speedOf } from '../src/drag.js'
import { Crowd, Net, touches } from '../src/places/boxes.js'
import { makeReader } from '../src/places/reader.js'
import { Sight } from '../src/places/sight.js'
import { style } from '../src/style.js'

const METRES = 2000 // side of the tile
const box = (x, y, size) => [[x, y], [x + size, y], [x + size, y + size], [x, y + size]] // prettier-ignore

/** A tile with layers of objects: { tags, point } or { tags, rings }. */
function tileOf(layers) {
  const zigzag = (value) => (value << 1) ^ (value >> 31)
  const geometry = (rings) => {
    const numbers = []
    let [x, y] = [0, 0]
    for (const ring of rings) {
      ring.forEach(([toX, toY], i) => {
        if (i === 0) numbers.push(9)
        if (i === 1) numbers.push(2 + 8 * (ring.length - 1))
        numbers.push(zigzag(toX - x), zigzag(toY - y))
        ;[x, y] = [toX, toY]
      })
      if (ring.length > 1) numbers.push(15)
    }
    return numbers
  }
  const writer = new PbfWriter()
  for (const [name, objects] of Object.entries(layers)) {
    const keys = [...new Set(objects.flatMap(({ tags }) => Object.keys(tags)))]
    const values = [...new Set(objects.flatMap(({ tags }) => Object.values(tags)))]
    writer.writeMessage(3, (_, pbf) => {
      pbf.writeStringField(1, name)
      for (const { id, tags, point, rings } of objects) {
        pbf.writeMessage(2, (_, each) => {
          each.writeVarintField(1, id ?? 7)
          each.writePackedVarint(2, Object.entries(tags).flatMap(([key, value]) => [keys.indexOf(key), values.indexOf(value)])) // prettier-ignore
          each.writeVarintField(3, point ? 1 : 3)
          each.writePackedVarint(4, geometry(point ? [[point]] : rings))
        })
      }
      for (const key of keys) pbf.writeStringField(3, key)
      for (const value of values) {
        pbf.writeMessage(4, (_, each) => {
          if (typeof value === 'string') each.writeStringField(1, value)
          else if (typeof value === 'boolean') each.writeBooleanField(7, value)
          else if (Number.isInteger(value)) each.writeVarintField(5, value)
          else each.writeDoubleField(3, value)
        })
      }
      pbf.writeVarintField(5, 4096)
      pbf.writeVarintField(15, 2)
    })
  }
  return new Uint8Array(writer.finish())
}
const house = (rings, height, more) => ({ tags: { render_height: height, ...more }, rings })
const shop = (name, point, tags) => ({ tags: { class: 'shop', rank: 1, name, 'name:latin': name, ...tags }, point })

/** What the reader needs to know of a look, as src/places/index.js asks for it. */
function lookOf(name, options) {
  const { filter, layout, paint } = style(name, options).layers.find(({ id }) => id === 'place-pins')
  return {
    filter,
    name: layout['text-field'],
    icon: layout['icon-image'],
    order: layout['symbol-sort-key'],
    color: paint['text-color'],
  }
}
const WORDS = ['class', 'subclass', 'rank', 'name', 'name:en', 'name:latin']
const reader = makeReader()
const read = (tile, more) =>
  reader.square(tile, { layer: 'poi', words: WORDS, look: lookOf('cupertino'), metres: METRES, gone: [], ...more })
const near = (value, wanted, most, what) =>
  assert.ok(Math.abs(value - wanted) <= most, `${what ?? ''} ${value}, not ${wanted}`)

test('places stand on the roof of their house, and one at the door goes in', () => {
  const tile = tileOf({
    building: [house([box(1000, 1000, 100)], 20), house([box(1000, 1000, 20)], 32.5), house([box(2000, 1000, 100)], 9)],
    poi: [
      shop('Inside', [1060, 1060]),
      { ...shop('Highest part', [1010, 1010]), id: 120_000_000_001 },
      shop('At the door', [1996, 1050]), // 2 metres before the wall
      shop('Across the street', [1960, 1050]), // 20 metres
      shop('In the park', [2050, 1050], { class: 'park' }),
      shop('Beside the park', [1996, 1060], { class: 'park' }),
    ],
  })
  const { list, heights, places, field, tallest } = read(tile)
  assert.deepEqual(list.map(({ tags }) => tags.name), ['Inside', 'Highest part', 'At the door', 'Across the street', 'In the park', 'Beside the park']) // prettier-ignore
  assert.deepEqual([...heights], [20, 32.5, 9, 0, 9, 0])
  assert.deepEqual([list[0].id, list[1].id], [7, 120_000_000_001], 'its number, a long one too')
  near(places[4] * 4096, 2002, 0.1, 'one metre in')
  near(places[10] * 4096, 1996, 0.01, 'who stands in the open stays')
  assert.equal(tallest, 32.5)
  assert.equal(field[Math.floor((1050 / 4096) * 512) * 512 + Math.floor((1050 / 4096) * 512)], 200)
  assert.equal(field[0], 0)
})

test('a house that a landmark stands in for is not there', () => {
  const tile = tileOf({ building: [house([box(1000, 1000, 100)], 20)], poi: [shop('Museum shop', [1050, 1050])] })
  const { heights, tallest } = read(tile, { gone: [[1020 / 4096, 1020 / 4096]] })
  assert.deepEqual([heights[0], tallest], [0, 0])
})

test('an outline counts only where its parts are missing', () => {
  const hidden = { hide_3d: true }
  const parts = [house([box(1000, 1000, 100)], 40, hidden), house([box(1000, 1000, 98)], 12)]
  const alone = [house([box(2000, 1000, 100)], 25, hidden)]
  const tile = tileOf({ building: [...parts, ...alone], poi: [shop('A', [1050, 1050]), shop('B', [2050, 1050])] })
  assert.deepEqual([...read(tile).heights], [12, 25])
})

test('a shop in the low part of a skyscraper goes on top of its tower', () => {
  const tile = tileOf({
    building: [house([box(1000, 1000, 300)], 200, { hide_3d: true }), house([box(1000, 1000, 300)], 15), house([box(1000, 1000, 120)], 200)], // prettier-ignore
    poi: [shop('Lobby', [1250, 1060])],
  })
  const { heights, places } = read(tile)
  assert.equal(heights[0], 200)
  assert.ok(places[0] * 4096 < 1120)
})

test('the same shop twice is one', () => {
  const twice = [shop('Bakery', [1000, 1000]), shop('Bakery', [1050, 1000]), shop('Bakery', [3000, 1000])]
  assert.deepEqual(read(tileOf({ poi: twice })).list.map(({ twin }) => twin), [false, true, false]) // prettier-ignore
})

test('the reader understands every word of the looks', () => {
  for (const lang of ['en', 'local', 'de', 'el', 'ja']) {
    for (const theme of ['light', 'dark']) {
      const look = lookOf('cupertino', { lang, theme })
      const cafe = { class: 'cafe', rank: 30, name: 'ΚΑΦΕ Θεός' }
      const { from, name, ink, shape, paint } = reader.clothe(look, cafe)
      assert.equal(name, ['local', 'el'].includes(lang) ? 'ΚΑΦΕ Θεός' : 'KAFE Theos')
      assert.deepEqual([shape, /^#/.test(ink), /^#/.test(paint), from >= 15], ['cafe', true, true, true])
    }
  }
  const look = lookOf('cupertino')
  assert.equal(reader.clothe(look, { class: 'cafe', rank: 30 }), null, 'without a name')
  assert.equal(reader.clothe(look, { class: 'bollard', rank: 30, name: 'Bollard' }), null, 'nothing the look shows')
  assert.throws(() => reader.clothe({ ...look, name: ['sing', 'x'] }, { class: 'cafe', rank: 1, name: 'x' }), /"sing"/)
})

test('from a place to the screen, and back', () => {
  // a camera that looks at the middle of the world, a little from the south
  const matrix = [2, 0, 0, 0, 0, -1.6, 0, 0.6, 0, 1.2, 0, 0.8, -1, 0.8, 0, 0.7].map(Number)
  const sight = new Sight(matrix, 800, 600)
  for (const [x, y] of [
    [0.5, 0.5],
    [0.3, 0.9],
    [0.7, 0.2],
  ]) {
    // prettier-ignore
    const [left, top] = sight.spot(x, y)
    const [backX, backY, depth] = sight.ground(left, top)
    near(backX, x, 1e-9)
    near(backY, y, 1e-9)
    near(depth, sight.depth(x, y), 1e-9)
  }
  const [x, y, z] = sight.eye()
  near(sight.depth(x, y, z), 0, 1e-9, 'the eye is no distance away')
  assert.ok(sight.isLike([...matrix]) && !sight.isLike(matrix.map((value) => value + 1e-6)) && !sight.isLike(undefined))
})

test('boxes find what they touch', () => {
  const net = new Net()
  net.add([90, 90, 130, 110])
  assert.ok(net.touches([129, 100, 140, 105], 0, 0))
  assert.ok(!net.touches([135, 100, 140, 105], 0, 0) && net.touches([135, 100, 140, 105], 6, 0))
  assert.ok(touches([0, 0, 1, 1], [[1, 0, 2, 1]], 1) && !touches([0, 0, 1, 1], [[1, 0, 2, 1]]))
})

test('a sign says how much nearer one has to come until it finds room', () => {
  const crowd = new Crowd()
  const at = (x, y) => [x - 10, y - 10, x + 90, y + 10]
  crowd.add([200, 200], at(200, 200), 1)
  assert.equal(crowd.room([500, 200], at(500, 200), 0, 0), 0, 'there is room already')
  assert.equal(crowd.room([250, 200], at(250, 200), 0, 0), 2, 'half as far away as it would need')
  near(crowd.room([200, 215], at(200, 215), 0, 0), 20 / 15, 1e-9)
})

test('the map follows the hand and glides on as on Apple Maps', () => {
  const steady = (speed, times = 12, every = 8) => Array.from({ length: times }, (_, i) => [i * every, (i * every * speed) / 1000, 0]) // prettier-ignore
  near(speedOf(steady(1000))[0], 1000, 1e-6)
  assert.deepEqual(speedOf([]), [0, 0])
  near(speedOf(steady(1000), [89, 88, 0])[0], 1000, 1e-6, 'let go at once')
  near(speedOf(steady(1000), [108, 88, 0])[0], 200, 1e-6, 'a mouse that stood still')
  near(speedOf(steady(1000), [108, 88, 0], true)[0], 1000, 1e-6, 'a finger says nothing while it stands still')
  assert.deepEqual(speedOf(steady(1000), [160, 88, 0], true), [0, 0], 'a finger that rested')

  assert.equal(glideOf(200, false), null)
  near(glideOf(1000, false).pixels, 198, 1e-6)
  near(glideOf(1000, true).pixels, 396, 1e-6)
  const { easing } = glideOf(1000, true)
  near(easing(0), 0, 1e-9)
  near(easing(1), 1, 1e-9)

  const camera = { zoom: 16, bearing: 0, center: [23.7262, 37.9716] }
  const [lng, lat] = movedCenter(camera, 100, 0)
  near(lng, 23.7262 - (100 * 360) / (512 * 2 ** 16), 1e-9)
  near(lat, 37.9716, 1e-9)
  const turned = movedCenter({ ...camera, bearing: 90 }, 100, 0) // to the right is to the north now
  near(turned[0], 23.7262, 1e-9)
  assert.ok(turned[1] > 37.9716)
})
