// The map UI kit: how it reads opening hours, and its page in docs/ui with every scene in both looks.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { after, before, describe, it } from 'node:test'
import { launch, serve } from './chrome.mjs'

const wait = (ms) => new Promise((done) => setTimeout(done, ms))

describe('map UI kit', { concurrency: true }, () => {
  let server
  before(async () => (server = await serve()))
  after(() => server.close())

  it('reads opening hours', () => {
    execFileSync(process.execPath, [fileURLToPath(new URL('../ui/test/hours.mjs', import.meta.url))])
  })

  for (const look of ['apple', 'google'])
    it(`shows every scene in the ${look} style`, { timeout: 170000 }, async () => {
      const browser = await launch()
      try {
        const [page] = await browser.pages()
        const errors = []
        page.on('pageerror', (error) => errors.push(error.message))
        // the search of the page asks OpenStreetMap: a test must not, it runs too often
        await page.setRequestInterception(true)
        page.on('request', (request) => {
          if (!/nominatim|routing\.openstreetmap|overpass|wikipedia|open-meteo/.test(request.url()))
            return request.continue()
          const headers = { 'access-control-allow-origin': '*' }
          request.respond({ status: 200, contentType: 'application/json', headers, body: '[]' })
        })
        await page.setViewport({ width: 1000, height: 900 })
        await page.evaluateOnNewDocument((url) => (window.localLandmarks = { url }), `${server.address}/landmarks/`)
        await page.goto(`${server.address}/docs/ui/index.html#look=${look}&theme=light`)
        await page.waitForFunction('window.ui && map.isStyleLoaded()', { timeout: 60000 })
        const scenes = await page.$$eval('#scenes button', (all) => all.length)
        assert.ok(scenes >= 10, `${scenes} scenes`)
        for (let index = 0; index < scenes; index++) {
          await page.evaluate((at) => document.querySelectorAll('#scenes button')[at].click(), index)
          await wait(600)
          assert.deepEqual(errors, [], `scene ${index + 1}`)
          // cards, bubbles and buttons have words; the credit line alone has fewer
          const words = await page.evaluate('document.querySelector("#map").innerText.trim().length')
          assert.ok(words > 60, `scene ${index + 1} is empty`)
        }
        // a click on a landmark of the map opens its card
        await page.evaluate(() => {
          document.querySelector('#scenes button').click()
          document.querySelector('#map').scrollIntoView()
          map.jumpTo({ center: [23.7275, 37.9725], zoom: 15.6, pitch: 0 })
        })
        const layers = ['landmark-names', 'landmark-names-far', 'landmark-drawings']
        const spot = await page.waitForFunction(
          (wanted) => {
            const there = wanted.filter((id) => map.getLayer(id))
            const found = map
              .queryRenderedFeatures({ layers: there })
              .find(({ properties }) => properties.id === 'parthenon')
            if (!found || map.isMoving()) return
            const { x, y } = map.project(found.geometry.coordinates)
            // right after a jump the names are drawn, but not yet in their new places for a click
            const here = map.queryRenderedFeatures([x, y], { layers: there })
            if (!here.some(({ properties }) => properties.id === 'parthenon')) return
            const box = map.getCanvas().getBoundingClientRect()
            return [x + box.x, y + box.y]
          },
          { timeout: 60000 },
          layers,
        )
        await page.mouse.click(...(await spot.jsonValue()))
        await page.waitForFunction('/Parthenon/.test(document.querySelector("#map .mu-panel")?.textContent)', {
          timeout: 20000,
        })
        assert.deepEqual(errors, [])
      } finally {
        await browser.close()
      }
    })
})
