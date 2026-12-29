// Places as signs and dots, and the hand that moves the map, in a real Chrome.
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { launch, serve } from './chrome.mjs'

const STREETS = { center: [22.94755, 40.62935], zoom: 17, pitch: 60, bearing: 44 }
const SIZE = { width: 824, height: 568 }

let server
before(async () => (server = await serve()))
after(() => server.close())

/** Opens the test page, runs `check(page)` and fails when the page complains about anything. */
const open = (library, check, notOurs) => async () => {
  const browser = await launch()
  try {
    const [tab] = await browser.pages()
    const said = []
    tab.on('console', (message) => {
      const missingIcon = message.location()?.url?.endsWith('/favicon.ico')
      if (['error', 'warn'].includes(message.type()) && !missingIcon && !notOurs?.test(message.text()))
        said.push(message.text())
    })
    tab.on('pageerror', (error) => said.push(error.message))
    await tab.setViewport(SIZE)
    await tab.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
    await tab.goto(`${server.address}/test/page.html?library=${library}`)
    await tab.waitForFunction('window.ready')
    await tab.evaluate(() => {
      window.clicked = []
      window.places = { as: 'signs', onClick: ({ name }) => clicked.push(name) }
      const signs = () => document.querySelector('.place-signs') && maps.addPlaces(map)
      window.still = async () => (await settled(), await signs()?.settled())
      /** The names on signs, how many dots, and how many pins of the style. */
      window.seen = () => {
        const all = signs()?.visible() ?? []
        const names = all.filter(({ sign }) => sign).map(({ name }) => name)
        const pins = map.queryRenderedFeatures({ layers: ['place-pins'].filter((id) => map.getLayer(id)) }).length
        return { signs: names.sort(), dots: all.length - names.length, pins }
      }
    })
    await check(tab)
    assert.deepEqual([...new Set(said)], [])
  } finally {
    await browser.close()
  }
}
const start = (tab, options) =>
  tab.evaluate(async (all) => (await start({ look: 'cupertino', theme: 'light', places, ...all }), still()), {
    landmarks: { url: '/landmarks/', animate: false },
    ...options,
  })
/** Does something on the page, and says what one sees once all is still. */
const then = (tab, change) => tab.evaluate(`(async () => { ${change}; await still(); return seen() })()`)

/** Pulls the map with the mouse, as quick as an even hand. Each event says its own time. */
async function pull(tab, [x, y], [byX, byY], { milliseconds = 400, rest = 200 } = {}) {
  const client = await tab.createCDPSession()
  const begin = Date.now() / 1000
  const steps = Math.round(milliseconds / 8)
  const send = (type, step, more) =>
    client.send('Input.dispatchMouseEvent', {
      ...{ type, x: x + (byX * step) / steps, y: y + (byY * step) / steps },
      ...{ timestamp: begin + (step * 8) / 1000, button: 'left', buttons: 1, pointerType: 'mouse', ...more },
    })
  await send('mousePressed', 0, { clickCount: 1 })
  for (let step = 1; step <= steps; step++) await send('mouseMoved', step)
  await send('mouseReleased', steps, { timestamp: begin + (steps * 8 + rest) / 1000, clickCount: 1, buttons: 0 })
}

describe('places as signs and dots', { concurrency: Number(process.env.LANES ?? 4), timeout: 600000 }, () => {
  for (const library of ['6', '5']) {
    const name = `MapLibre ${library}`

    it(
      `${name}: a tilted map has signs and dots, and ends the same whichever way one came`,
      open(library, async (tab) => {
        await start(tab, STREETS)
        const first = await tab.evaluate(() => seen())
        assert.ok(first.signs.length > 35 && first.signs.length < 70, `${first.signs.length} signs`)
        assert.ok(first.dots > 100, `${first.dots} dots`)
        assert.equal(first.pins, 0)
        for (const way of [
          'map.jumpTo({ pitch: 0, bearing: 0 })',
          'map.jumpTo({ zoom: 18.2 })',
          'map.panBy([300, 80], { duration: 200 })',
        ]) {
          await then(tab, way)
          const again = await then(tab, `map.jumpTo(${JSON.stringify(STREETS)})`)
          assert.deepEqual(again.signs, first.signs, way)
        }
        const away = await then(tab, 'map.jumpTo({ zoom: 13 })')
        assert.deepEqual(away, { signs: [], dots: 0, pins: 0 })
      }),
    )

    it(
      `${name}: signs keep off each other and off the landmarks, and stand on the roofs`,
      open(library, async (tab) => {
        await start(tab, { center: [22.9472, 40.6327], zoom: 16.8, pitch: 60, bearing: 0 })
        const [signs, badges] = await tab.evaluate(() => {
          const badgeOf = (node) => {
            const { left, top, bottom, width } = node.getBoundingClientRect()
            return [left + 0.14 * width, top, left + 0.86 * width, bottom] // its name is no wider than this
          }
          const signs = maps.addPlaces(map).visible().filter(({ sign }) => sign) // prettier-ignore
          return [
            signs.map(({ name, point: [x, y] }) => ({ name, box: [x - 9, y - 9, x + 9, y + 9] })),
            [...document.querySelectorAll('.landmark-sign.on')].map(badgeOf),
          ]
        })
        const touch = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
        assert.ok(signs.length > 20 && badges.length > 1, `${signs.length} signs, ${badges.length} badges`)
        signs.forEach(({ name, box }, i) => {
          assert.ok(!badges.some((badge) => touch(box, badge)), `${name} covers a landmark`)
          assert.ok(!signs.slice(i + 1).some((other) => touch(box, other.box)), `${name} covers another`)
        })
        const order = await tab.evaluate(() => map.getStyle().layers.map(({ id }) => id))
        assert.ok(order.indexOf('street-big') < order.indexOf('buildings-3d'), 'houses stand before the street names')
        await then(tab, 'map.jumpTo({ pitch: 0 })')
        const flat = await tab.evaluate(() => map.getStyle().layers.map(({ id }) => id))
        assert.ok(flat.indexOf('street-big') > flat.indexOf('landmarks'), 'and from above the names lie on top')
      }),
    )

    it(
      `${name}: signs and dots make room for the page's own markers`,
      open(library, async (tab) => {
        await start(tab, STREETS)
        const { before, during, inside, after } = await tab.evaluate(async () => {
          const signs = () => maps.addPlaces(map).visible().filter(({ sign }) => sign).map(({ name }) => name).sort() // prettier-ignore
          const before = signs()
          const at = map.unproject([412, 284])
          const element = document.createElement('div')
          element.innerHTML = '<b style="position: absolute; left: 20px; width: 120px; height: 40px">My shop</b>'
          Object.assign(element.style, { width: '40px', height: '40px', background: 'red' })
          const marker = new gl.Marker({ element }).setLngLat(at).addTo(map) // the map stands still, and hears of it
          await still()
          const during = signs()
          const room = [element, element.firstChild].map((each) => each.getBoundingClientRect())
          const covers = ({ point: [x, y] }) => room.some((r) => x > r.left && x < r.right && y > r.top && y < r.bottom)
          const inside = maps.addPlaces(map).visible().filter(covers).length // prettier-ignore
          marker.remove()
          await still()
          return { before, during, inside, after: signs() }
        })
        assert.equal(inside, 0)
        assert.notDeepEqual(during, before)
        assert.deepEqual(after, before)
      }),
    )

    it(
      `${name}: a click tells the place, and a finger on the ground nothing`,
      open(library, async (tab) => {
        await start(tab, STREETS)
        const { places, bare } = await tab.evaluate(() => {
          const view = maps.addPlaces(map)
          const inside = ({ point: [x, y] }) => x > 60 && y > 40 && x < 760 && y < 500
          const all = view.visible().filter(inside)
          let bare
          for (let x = 100; x < 700 && !bare; x += 7) if (!view.at([x, 300], 12)) bare = [x, 300]
          return { bare, places: [all.find(({ sign }) => sign), all.find(({ sign }) => !sign)] }
        })
        for (const { point, name, at, class: kind } of places) {
          await tab.mouse.click(...point)
          assert.equal(await tab.evaluate(() => clicked.at(-1)), name)
          assert.ok(kind && Math.abs(at[0] - 22.9475) < 0.02 && Math.abs(at[1] - 40.6294) < 0.02, `${kind} ${at}`)
          await tab.mouse.move(point[0] + 1, point[1])
          assert.equal(await tab.evaluate(() => map.getCanvas().style.cursor), 'pointer')
        }
        await tab.mouse.click(...bare)
        assert.equal(await tab.evaluate(() => (clicked.length, map.getCanvas().style.cursor)), '')
        assert.equal(await tab.evaluate(() => clicked.length), 2)
      }),
    )

    it(
      `${name}: other looks, colours and languages, and what the page hides`,
      open(library, async (tab) => {
        await start(tab, STREETS)
        const first = await tab.evaluate(() => seen())
        const look = (options) => then(tab, `maps.setLook(map, ${options})`)
        assert.deepEqual((await look('{ theme: "dark" }')).signs, first.signs)
        const greek = await look('{ lang: "local" }')
        assert.ok(greek.signs.some((name) => /[α-ω]/.test(name)) && greek.signs.length > 30, `${greek.signs}`)
        const drops = await look('{ look: "material", lang: "en" }')
        assert.deepEqual([drops.signs.length, drops.dots, drops.pins > 20], [0, 0, true])
        assert.deepEqual((await look('{ look: "cupertino", theme: "light" }')).signs, first.signs)
        const pins = await look('{ places: true }')
        assert.deepEqual([pins.signs.length, pins.pins > 20], [0, true])
        const order = await tab.evaluate(() => map.getStyle().layers.map(({ id }) => id))
        assert.deepEqual(order.filter((id) => ['place-room', 'place-signs'].includes(id)), []) // prettier-ignore
        assert.deepEqual((await look('{ places }')).signs, first.signs)

        const [one] = first.signs
        const without = await then(
          tab,
          `window.own = map.getFilter('place-pins'); map.setFilter('place-pins', ['all', own, ['!=', ['get', 'name:latin'], ${JSON.stringify(one)}], ['!=', ['get', 'name'], ${JSON.stringify(one)}]])`,
        )
        assert.ok(!without.signs.includes(one) && without.signs.length > 30, one)
        assert.deepEqual((await then(tab, "map.setFilter('place-pins', own)")).signs, first.signs)
        const hidden = await then(tab, "map.setLayoutProperty('place-pins', 'visibility', 'none')")
        assert.deepEqual([hidden.signs.length, hidden.dots], [0, 0])
        const back = await then(tab, "map.setLayoutProperty('place-pins', 'visibility', 'visible')")
        assert.deepEqual(back.signs, first.signs)
      }),
    )

    it(
      `${name}: without a worker, and after the graphics card began anew`,
      open(
        library,
        async (tab) => {
          await start(tab, { ...STREETS, places: true })
          await tab.evaluate(() => (URL.createObjectURL = () => 'blob:nothing'))
          const first = await then(tab, 'maps.setLook(map, { places })')
          assert.ok(first.signs.length > 35, `${first.signs.length} signs`)
          const again = await tab.evaluate(async () => {
            const lose = (map.getCanvas().getContext('webgl2') ?? map.getCanvas().getContext('webgl')).getExtension(
              'WEBGL_lose_context',
            )
            lose.loseContext()
            await new Promise((go) => setTimeout(go, 300))
            const back = new Promise((go) => map.once('webglcontextrestored', go))
            lose.restoreContext()
            await back
            await new Promise((go) => setTimeout(go, 500))
            await still()
            return seen()
          })
          assert.deepEqual(again.signs, first.signs)
        },
        /Custom layer with id|blob:nothing|image cannot be decoded/,
      ),
    )

    it(
      `${name}: the ground follows the hand evenly, and glides on`,
      open(library, async (tab) => {
        await start(tab, { center: [22.9475, 40.6294], zoom: 16, pitch: 60, places: false, landmarks: false })
        const middle = () => tab.evaluate(() => map.getCenter().toArray())
        const metres = ([a, b], [c, d]) => Math.hypot((c - a) * Math.cos((b * Math.PI) / 180), d - b) * 111319.49
        const pixel = (40075016.686 * Math.cos((40.6294 * Math.PI) / 180)) / (512 * 2 ** 16)
        for (const y of [60, 284, 500]) {
          const from = await middle()
          await pull(tab, [300, y], [100, 0])
          await tab.waitForFunction(() => !map.isMoving())
          const pixels = metres(from, await middle()) / pixel
          assert.ok(Math.abs(pixels - 100) < 1.5, `at ${y} the ground went ${pixels.toFixed(1)} of 100 pixels`)
        }
        // 1000 pixels a second, and let go at once
        for (const [pitch, wanted] of [
          [0, 198],
          [60, 396],
        ]) {
          // prettier-ignore
          await tab.evaluate((to) => map.jumpTo({ pitch: to }), pitch)
          const from = await middle()
          await pull(tab, [200, 284], [320, 0], { milliseconds: 320, rest: 0 })
          await new Promise((go) => setTimeout(go, 100))
          await tab.waitForFunction(() => !map.isMoving())
          const pixels = metres(from, await middle()) / pixel - 320
          assert.ok(Math.abs(pixels - wanted) < 0.06 * wanted, `at ${pitch} degrees it went on ${pixels.toFixed(0)}`)
        }
      }),
    )
  }

  it(
    'Mapbox GL 1.13 keeps its pins',
    open(
      'mapbox',
      async (tab) => {
        await tab.evaluate(async (view) => {
          await start({ look: 'cupertino', theme: 'light', places, landmarks: false, ...view })
        }, STREETS)
        const { signs, pins } = await tab.evaluate(() => seen())
        assert.ok(!signs.length && pins > 20, `${pins} pins`)
      },
      /willReadFrequently/,
    ),
  )
})
