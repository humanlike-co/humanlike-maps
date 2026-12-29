import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { solid, STRIDE } from '../src/landmarks/solid.js'
import { collection } from '../src/landmarks/symbols.js'

const folder = new URL('../landmarks/', import.meta.url)
const list = JSON.parse(fs.readFileSync(new URL('index.json', folder), 'utf8'))
const files = (kind) => fs.readdirSync(new URL(`${kind}/`, folder)).sort()
/** Width and height out of the head of a picture file. */
const sizeOf = (bytes) => {
  if (bytes.toString('latin1', 1, 4) === 'PNG') return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
  const kind = bytes.toString('latin1', 12, 16)
  if (kind === 'VP8X') return [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)]
  if (kind === 'VP8 ') return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff]
  const bits = bytes.readUInt32LE(21)
  return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]
}

test('every landmark is complete', () => {
  assert.ok(list.length > 180)
  assert.equal(new Set(list.map(({ id }) => id)).size, list.length)
  for (const { id, name, area, at, rank, size, height, view, names = {}, local, over, line } of list) {
    assert.match(id, /^[a-z0-9]+$/)
    assert.ok(name && area, id)
    assert.ok(Math.abs(at[0]) <= 180 && Math.abs(at[1]) < 85, id)
    assert.ok(Number.isInteger(rank) && rank >= 1 && size > 0 && height >= 0, id)
    assert.ok(view[0] >= 0 && view[0] < 360 && view[1] >= 30 && view[1] <= 72, `${id} ${view}`)
    if (local) assert.ok(names[local], `${id} ${local}`)
    if (over) assert.ok(over.length > 3 && line.length === 4 && over[0].join() === over.at(-1).join(), id)
  }
  assert.ok(list.find(({ id }) => id === 'goldengate').over)
})

test('every badge stands on its own building, from above and on a tilted map', () => {
  const { features } = collection(list, () => ({})).data
  for (const [i, { id, at }] of list.entries()) {
    const { box, top } = JSON.parse(fs.readFileSync(new URL(`models/${id}.json`, folder), 'utf8'))
    const [lon, lat] = features[i].geometry.coordinates
    const east = (lon - at[0]) * 111319.49 * Math.cos((at[1] * Math.PI) / 180)
    const north = (lat - at[1]) * 111319.49
    for (const [x, y] of [[east, north], top]) {
      assert.ok(x > box[0] && x < box[2] && y > box[1] && y < box[3], `${id} ${x} ${y} ${box}`)
    }
  }
  assert.ok(list.filter(({ middle }) => middle).length > 60)
})

test('the houses that a landmark stands in for are where it stands', () => {
  const houses = JSON.parse(fs.readFileSync(new URL('houses.json', folder), 'utf8'))
  const known = new Set(list.map(({ id }) => id))
  assert.ok(Object.keys(houses).length > 170)
  for (const [id, { points, ids = [] }] of Object.entries(houses)) {
    assert.ok(known.has(id) && points.length && ids.every(Number.isSafeInteger), id)
    const { box } = JSON.parse(fs.readFileSync(new URL(`models/${id}.json`, folder), 'utf8'))
    for (const [x, y] of points) {
      assert.ok(x > box[0] - 60 && x < box[2] + 60 && y > box[1] - 60 && y < box[3] + 60, `${id} ${x} ${y} ${box}`)
    }
  }
})

test('there is one model, two badges and two drawings for each, and nothing else', () => {
  const pair = (id, end) => [`${id}-dark.${end}`, `${id}.${end}`]
  assert.deepEqual(files('models'), list.map(({ id }) => `${id}.json`).sort())
  assert.deepEqual(files('badges'), list.filter(({ badge }) => badge !== false).flatMap(({ id }) => pair(id, 'webp')).sort()) // prettier-ignore
  assert.deepEqual(files('drawings'), list.filter(({ drawing }) => drawing).flatMap(({ id }) => pair(id, 'png')).sort()) // prettier-ignore
})

test('badges and drawings have the size the list says', () => {
  for (const name of files('badges')) {
    assert.deepEqual(sizeOf(fs.readFileSync(new URL(`badges/${name}`, folder))), [128, 128], name)
  }
  for (const { id, drawing } of list) {
    if (!drawing) continue
    for (const end of ['', '-dark']) {
      assert.deepEqual(sizeOf(fs.readFileSync(new URL(`drawings/${id}${end}.png`, folder))), drawing, id)
    }
  }
})

// The models have millions of corners, so they are looked at in four groups, and each group only complains once per model
for (const group of [0, 1, 2, 3]) {
  test(`every model turns into sound triangles, group ${group + 1} of 4`, () => {
    for (const { id, height, stone } of list.filter((_, index) => index % 4 === group)) {
      const model = JSON.parse(fs.readFileSync(new URL(`models/${id}.json`, folder), 'utf8'))
      const { data, count, foot } = solid(model, stone)
      assert.ok(count > 0 && count % 3 === 0 && data.byteLength === count * STRIDE && foot > 0, id)

      const floats = new Float32Array(data.buffer, 0, (count * STRIDE) / 4)
      const least = [0, 0, 0, 0, 0, 0].fill(Infinity)
      const most = [0, 0, 0, 0, 0, 0].fill(-Infinity)
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < 6; k++) {
          const value = floats[i * 7 + k]
          if (!(value >= least[k])) least[k] = value
          if (!(value <= most[k])) most[k] = value
        }
      }
      const [x0, y0, x1, y1] = model.box
      assert.ok(
        least[0] >= x0 - 1 && most[0] <= x1 + 1 && least[1] >= y0 - 1 && most[1] <= y1 + 1,
        `${id} leaves its box`,
      )
      assert.ok(least[3] >= 0 && most[3] <= 1 && least[4] >= 0 && most[4] <= 1, `${id} leaves its picture`)
      assert.ok(least[5] >= -1 && most[5] < 3.2, `${id} has light ${least[5]} to ${most[5]}`)
      assert.equal(Math.round(most[2]), height, `${id} is as high as the list says`)
      assert.match(model.roof, /^data:image\/webp;base64,/)
    }
  })
}
