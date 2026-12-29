// Single houses taken out of a tile of the map.
import assert from 'node:assert/strict'
import test from 'node:test'
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader, PbfWriter } from 'pbf'
import { cutHouses } from '../src/houses.js'

const box = (x, y, size) => [[x, y], [x + size, y], [x + size, y + size], [x, y + size]] // prettier-ignore
const courtyard = (x, y, size) => box(x, y, size).reverse()
const COTTAGE = box(100, 100, 50)
const PALACE = [box(1000, 1000, 400), courtyard(1100, 1100, 200)]
const FARM = box(3000, 200, 80)
const TOWER = box(2000, 2000, 30)

/** A tile as the map gets it: water, and houses that share an object when they are of one height. */
function tileOf(objects) {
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
      numbers.push(15)
    }
    return numbers
  }
  const layer = (name, all) => (_, pbf) => {
    pbf.writeStringField(1, name)
    all.forEach(({ id, rings, hidden }, i) => {
      pbf.writeMessage(2, (_, feature) => {
        feature.writeVarintField(1, id)
        feature.writePackedVarint(2, hidden ? [1, all.length, 0, i] : [0, i])
        feature.writeVarintField(3, 3)
        feature.writePackedVarint(4, geometry(rings))
      })
    })
    pbf.writeStringField(3, 'render_height')
    if (all.some(({ hidden }) => hidden)) pbf.writeStringField(3, 'hide_3d')
    for (const { height } of all) pbf.writeMessage(4, (_, value) => value.writeVarintField(5, height))
    pbf.writeMessage(4, (_, value) => value.writeBooleanField(7, true))
    pbf.writeVarintField(5, 4096)
    pbf.writeVarintField(15, 2)
  }
  const pbf = new PbfWriter()
  pbf.writeMessage(3, layer('water', [{ id: 1, height: 0, rings: [box(0, 3000, 900)] }]))
  if (objects) pbf.writeMessage(3, layer('building', objects))
  return pbf.finish()
}
const LOW = { id: 3864285321, height: 5, rings: [COTTAGE, ...PALACE, FARM] }
const HIGH = { id: 7, height: 30, rings: [TOWER] }

/** Each object as its id, its height and the first corner and the number of corners of its rings. */
function read(data) {
  const { layers } = new VectorTile(new PbfReader(new Uint8Array(data)))
  assert.deepEqual(Object.keys(layers), data.byteLength ? ['building'] : [])
  return Array.from({ length: layers.building?.length ?? 0 }, (_, i) => {
    const feature = layers.building.feature(i)
    assert.ok(!('hide_3d' in feature.properties), 'nothing hides any more')
    const rings = feature.loadGeometry().map((ring) => `${ring[0].x} ${ring[0].y} ${ring.length}`)
    return [feature.id, feature.properties.render_height, rings]
  })
}
const at = (x, y) => [x / 4096, y / 4096]
const [cottage, palace, yard, farm] = ['100 100 5', '1000 1000 5', '1100 1300 5', '3000 200 5']

test('without a landmark all houses stay, and nothing else comes along', () => {
  assert.deepEqual(read(cutHouses(tileOf([LOW, HIGH]), [])), [
    [LOW.id, 5, [cottage, palace, yard, farm]],
    [7, 30, ['2000 2000 5']],
  ])
})

test('one house goes, the others of its height stay where they are', () => {
  const [low, high] = read(cutHouses(tileOf([LOW, HIGH]), [at(120, 120)]))
  assert.deepEqual(low, [LOW.id, 5, [palace, yard, farm]])
  assert.deepEqual(high, [7, 30, ['2000 2000 5']])
})

test('a house goes with its courtyard, also when the point lies in there', () => {
  for (const point of [at(1050, 1050), at(1200, 1200)]) {
    assert.deepEqual(read(cutHouses(tileOf([LOW]), [point])), [[LOW.id, 5, [cottage, farm]]])
  }
})

test('the outline of a house hides while its parts are drawn, and stands for them where they are missing', () => {
  const outlines = { id: 1, height: 20, hidden: true, rings: [...PALACE, FARM, TOWER] }
  const wings = { id: 2, height: 12, rings: [box(1000, 1000, 100), box(1100, 1000, 300), box(1000, 1100, 300)] }
  const annex = { id: 3, height: 4, rings: [box(3010, 210, 20)] } // a small part of the farm
  const [first, ...rest] = read(cutHouses(tileOf([outlines, wings, annex]), []))
  assert.deepEqual(first, [1, 20, [farm, '2000 2000 5']])
  assert.deepEqual(
    rest.map(([id, height, rings]) => [id, height, rings.length]),
    [
      [2, 12, 3],
      [3, 4, 1],
    ],
  )
  // a landmark takes the place of both, the outline and the parts
  assert.deepEqual(read(cutHouses(tileOf([outlines, annex]), [at(1010, 1010), at(3020, 220)])), [
    [1, 20, ['2000 2000 5']],
  ])
})

test('an object without houses goes as a whole, and points beside a house do nothing', () => {
  const [only, ...rest] = read(cutHouses(tileOf([LOW, HIGH]), [at(2010, 2010), at(500, 500), at(90, 120)]))
  assert.deepEqual([only[2].length, rest], [4, []])
})

test('a tile without houses is an empty one', () => {
  assert.equal(cutHouses(tileOf(null), [at(1, 1)]).byteLength, 0)
  assert.equal(cutHouses(new Uint8Array(0), []).byteLength, 0)
})
