// The examples and the demo page, opened as they are online: what they ask of this package comes from this folder, the
// map libraries come from the internet.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { describe, it } from 'node:test'
import { gzipSync } from 'node:zlib'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { launch } from './chrome.mjs'

const root = new URL('..', import.meta.url)
const { name, version, homepage } = JSON.parse(fs.readFileSync(new URL('package.json', root), 'utf8'))
const TYPES = {
  html: 'text/html',
  js: 'text/javascript',
  json: 'application/json',
  webp: 'image/webp',
  png: 'image/png',
}
const HERE = 'https://example.test/'
const ONLINE = `https://cdn.jsdelivr.net/gh/humanlike-co/${name}`
/** Which file of this folder an address will show once this version is published. */
const fileOf = (address) =>
  [HERE, `${ONLINE}@v${version}/`, `${ONLINE}@${version.split('.')[0]}/`]
    .filter((start) => address.startsWith(start))
    .map((start) => address.slice(start.length).split(/[?#]/)[0])[0]

/** Asks until it is so. A small computer without a graphics card needs a while for its first map. */
async function until(so, what) {
  for (const end = Date.now() + 60000; Date.now() < end;) {
    if (await so()) return
    await new Promise((done) => setTimeout(done, 200))
  }
  assert.fail(`never: ${what}`)
}

async function colorsOf(page) {
  const picture = await loadImage(await page.screenshot({ type: 'png' }))
  const paint = createCanvas(900, 640).getContext('2d')
  paint.drawImage(picture, 0, 0)
  return new Set(new Uint32Array(paint.getImageData(0, 0, 900, 640).data.buffer)).size
}

async function open(file, check) {
  const browser = await launch()
  try {
    const [page] = await browser.pages()
    const missing = []
    const errors = []
    const asked = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.setRequestInterception(true)
    page.on('request', (request) => {
      asked.push(request.url())
      const path = fileOf(request.url())
      if (path === undefined) return request.continue()
      const there = fs.existsSync(new URL(path, root))
      if (!there && path !== 'favicon.ico') missing.push(path)
      const headers = { 'access-control-allow-origin': '*' }
      if (!there) return request.respond({ status: 404, headers, body: '' })
      const contentType = TYPES[path.split('.').pop()]
      return request.respond({ status: 200, headers, contentType, body: fs.readFileSync(new URL(path, root)) })
    })
    await page.setViewport({ width: 900, height: 640 })
    await page.goto(HERE + file)
    await page.waitForNetworkIdle({ idleTime: 1200, timeout: 60000 })
    await until(async () => (await colorsOf(page)) > 400, 'a map with its many colours')
    await until(async () => CREDITS.test(await credits(page)), 'the credits of the map')
    await check?.(page, asked)
    assert.deepEqual([missing, errors], [[], []])
  } finally {
    await browser.close()
  }
}
/** What the corner of the map says, folded or not. */
const credits = (page) =>
  page.$$eval(
    '.maplibregl-ctrl-attrib, .mapboxgl-ctrl-attrib, .leaflet-control-attribution, .ol-attribution ul',
    (all) => all.map((each) => each.textContent.trim()).join(),
  )
/** Our name first, then everyone whose data is in sight, each once. */
const CREDITS = /^Humanlike Maps © OpenMapTiles © OpenStreetMap(,? ?© Mapterhorn)?$/
const signs = (page) => page.$$eval('.landmark-sign.on', (all) => all.map((each) => each.textContent))

describe('examples', { concurrency: Number(process.env.LANES ?? 4), timeout: 900000 }, () => {
  it('plain.html', () =>
    open('examples/plain.html', (page) =>
      until(async () => (await signs(page)).includes('PARTHENON'), 'the name of the Parthenon'),
    ))
  it('leaflet.html', () => open('examples/leaflet.html'))
  it('mapbox.html', () => open('examples/mapbox.html'))
  it('openlayers.html', () => open('examples/openlayers.html'))
  it('ui.html', () =>
    open('examples/ui.html', (page) =>
      until(() => page.evaluate(() => /Paper Boat/.test(document.querySelector('.mu-panel')?.textContent)), 'the card'),
    ))
  it('the demo page, in every look', () =>
    open('docs/index.html', async (page, asked) => {
      const named = () => until(async () => (await signs(page)).length > 3, 'names of landmarks')
      await named()
      for (const label of ['Material', 'Dark', 'Flat', 'Paris', 'Minimal', 'Light', 'Cupertino', 'New York', '3D']) {
        await page.evaluate((text) => {
          const button = [...document.querySelectorAll('button')].find((each) => each.textContent === text)
          button.click()
        }, label)
        await page.waitForNetworkIdle({ idleTime: 500, timeout: 30000 })
      }
      assert.match(await page.$eval('#address', (each) => each.textContent), /cupertino-light\.json$/)
      await named()
      assert.ok(!asked.some((address) => address.includes(`/npm/${name}@`)), 'it needs nothing from npm')

      // the code it offers for copying, in an empty page: nothing of the first map may still be on its way
      const code = await page.$eval('#code', (each) => each.textContent)
      await page.evaluate(() => map.remove())
      await page.setContent(code)
      await named()
      assert.match(await credits(page), CREDITS)
    }))
})

describe('the parts fit together', () => {
  const read = (path) => fs.readFileSync(new URL(path, root), 'utf8')

  it('one version and one address everywhere', () => {
    assert.ok(read('src/addresses.js').includes(`const VERSION = '${version}'`))
    assert.ok(read('styles/cupertino-light.json').includes(`${ONLINE}@v${version}/styles/sprites/`))
    for (const file of ['README.md', 'docs/index.html']) assert.ok(read(file).includes(homepage), file)
    for (const [, tag, file] of read('README.md').matchAll(/releases\/download\/([^/]+)\/(\S+\.tgz)/g))
      assert.deepEqual([tag, file], [`v${version}`, `${name}-${version}.tgz`])
  })

  it('the guide counts right', () => {
    const list = JSON.parse(read('landmarks/index.json'))
    const places = new Set(list.map(({ area }) => area)).size
    const size = Math.round(gzipSync(read(`dist/${name}.min.js`)).length / 1024)
    assert.ok(read('README.md').includes(`${list.length} landmarks in ${places} cities and regions`))
    // gzip gives a few hundred bytes more or less on another computer
    const said = Number(read('README.md').match(/\*\*Small\.\*\* (\d+) KB over the network/)[1])
    assert.ok(Math.abs(size - said) <= 1, `it is ${size} KB`)
  })
})
