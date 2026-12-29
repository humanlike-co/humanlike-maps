// The maps in a real Chrome. Each test opens its own, as hidden tabs of one browser do not draw.
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { launch, serve } from './chrome.mjs'

const ACROPOLIS = { center: [23.7262, 37.9716], zoom: 16.1 }
const TILTED = { ...ACROPOLIS, pitch: 60, bearing: -28 }
const LOCAL = { url: '/landmarks/', animate: false }

let server
before(async () => (server = await serve()))
after(() => server.close())

/** Opens the test page with a map library, runs `check(page)` and fails when the page complains about anything. */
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
    await tab.setViewport({ width: 900, height: 600 })
    await tab.goto(`${server.address}/test/page.html?library=${library}`)
    await tab.waitForFunction('window.ready')
    await check(tab)
    assert.deepEqual([...new Set(said)], [])
  } finally {
    await browser.close()
  }
}
const start = (tab, options) => tab.evaluate((all) => window.start(all), { landmarks: LOCAL, ...options })
const layers = (tab) => tab.evaluate(() => map.getStyle().layers.map(({ id }) => id))
/** Names of a layer that are on the screen. */
const shown = (tab, layer, field = 'name') =>
  tab.evaluate(
    (id, key) => map.queryRenderedFeatures({ layers: [id] }).map((each) => each.properties[key]),
    layer,
    field,
  )
/** The colour of the middle of the map, or of another spot. */
const colorAt = (tab, x, y) =>
  tab.evaluate(
    (x, y) =>
      new Promise((done) => {
        map.once('render', () => {
          const gl = map.getCanvas().getContext('webgl2') ?? map.getCanvas().getContext('webgl')
          const ratio = devicePixelRatio
          const pixel = new Uint8Array(4)
          gl.readPixels(x * ratio, gl.drawingBufferHeight - y * ratio, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
          done([...pixel.slice(0, 3)])
        })
        map.triggerRepaint()
      }),
    x,
    y,
  )
const brightness = ([red, green, blue]) => (red + green + blue) / 3

// the limit is for all of them together, on a small computer without a graphics card
describe('humanlike-maps', { concurrency: Number(process.env.LANES ?? 4), timeout: 900000 }, () => {
  for (const library of ['6', '5', 'mapbox']) {
    const name = { 6: 'MapLibre 6', 5: 'MapLibre 5', mapbox: 'Mapbox GL 1.13' }[library]

    it(
      `${name}: cupertino has names, pins, badges and models`,
      open(library, async (tab) => {
        await start(tab, { look: 'cupertino', theme: 'light', ...ACROPOLIS })
        assert.ok((await shown(tab, 'place-pins')).length > 5)
        assert.ok((await shown(tab, 'landmark-names', 'id')).includes('parthenon'))
        const visible = await tab.evaluate(() => maps.addLandmarks(map).visible())
        for (const id of ['parthenon', 'erechtheion', 'herodes', 'dionysus']) assert.ok(visible.includes(id), id)
        const fonts = await tab.evaluate(() => map.getStyle().glyphs ?? 'device')
        assert.equal(fonts.startsWith('http'), library === 'mapbox')
      }),
    )

    it(
      `${name}: the corner is one line, with our name first and the hills only where they are`,
      open(library, async (tab) => {
        const corner = () =>
          tab.$eval('.maplibregl-ctrl-attrib, .mapboxgl-ctrl-attrib', (each) => each.textContent.trim())
        const always = 'Humanlike Maps © OpenMapTiles © OpenStreetMap'
        await start(tab, { look: 'cupertino', theme: 'light', ...ACROPOLIS })
        assert.equal(await corner(), always)
        await tab.evaluate(() => (map.jumpTo({ zoom: 12 }), settled()))
        assert.equal(await corner(), `${always} © Mapterhorn`)
        await tab.evaluate(() => (maps.setLook(map, { look: 'minimal' }), settled()))
        assert.equal(await corner(), always)
      }),
    )

    it(
      `${name}: a landmark takes the place of its own house, not of the quarter around it`,
      open(library, async (tab) => {
        await start(tab, { look: 'cupertino', theme: 'light', ...TILTED })
        const [quarter, inside] = await tab.evaluate(async () => {
          const { herodes } = await (await fetch('/landmarks/houses.json')).json()
          const { at } = maps.addLandmarks(map).landmarks.find(({ id }) => id === 'herodes')
          const metres = 111319.49
          const spots = herodes.points.map(([east, north]) => [
            at[0] + east / (metres * Math.cos((at[1] * Math.PI) / 180)),
            at[1] + north / metres,
          ])
          const near = ([lon, lat]) =>
            Math.hypot((lon - at[0]) * Math.cos((at[1] * Math.PI) / 180), lat - at[1]) * metres < 500
          const holds = (ring, [x, y]) =>
            ring.reduce((on, [ax, ay], i) => {
              const [bx, by] = ring.at(i - 1)
              return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !on : on
            }, false)
          const houses = map
            .queryRenderedFeatures({ layers: ['buildings-3d'] })
            .flatMap(({ geometry: { type, coordinates } }) => (type === 'Polygon' ? [coordinates] : coordinates))
          return [
            new Set(houses.filter(([outline]) => near(outline[0])).map(([outline]) => outline[0].join())).size,
            houses.filter(([outline]) => spots.some((spot) => holds(outline, spot))).length,
          ]
        })
        // the tiles join its house with some 7400 others, which Mapbox can only leave out or keep together
        assert.ok(quarter > 800, `${quarter} houses within 500 metres`)
        assert.equal(inside > 0, library === 'mapbox', `${inside} houses stand in the Odeon of Herodes`)
      }),
    )

    it(
      `${name}: a round picture that comes late shows without a touch`,
      open(library, async (tab) => {
        const late = []
        await tab.setRequestInterception(true)
        tab.on('request', (request) => (request.url().includes('/badges/') ? late.push(request) : request.continue()))
        await start(tab, { look: 'cupertino', theme: 'light', ...ACROPOLIS })
        const empty = await tab.evaluate(
          () =>
            new Promise((done) => {
              const [badge] = map.queryRenderedFeatures({ layers: ['landmark-names'] })
              const { x, y } = map.project(badge.geometry.coordinates)
              map.on('render', () => {
                const gl = map.getCanvas().getContext('webgl2') ?? map.getCanvas().getContext('webgl')
                const pixel = new Uint8Array(4)
                const ratio = devicePixelRatio
                gl.readPixels(x * ratio, gl.drawingBufferHeight - y * ratio, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
                done((window.color = pixel.join()))
              })
              map.triggerRepaint()
            }),
        )
        assert.ok(late.length > 3, `${late.length}`)
        for (const request of late) request.continue()
        await tab.waitForFunction((empty) => window.color !== empty, { timeout: 20000 }, empty)
      }),
    )

    it(
      `${name}: material has drawings`,
      open(library, async (tab) => {
        await start(tab, { look: 'material', theme: 'dark', ...ACROPOLIS })
        assert.ok((await shown(tab, 'landmark-drawings', 'id')).includes('parthenon'))
        assert.ok(!(await layers(tab)).includes('landmark-names'))
        assert.ok(brightness(await colorAt(tab, 450, 300)) < 110)
      }),
    )

    it(
      `${name}: the map fills a box that changes right after the start, or starts hidden`,
      open(library, async (tab) => {
        const sizes = await tab.evaluate(async () => {
          window.landmarks = false
          const box = document.getElementById('map')
          const found = []
          for (const [property, before, after] of [
            ['width', '500px', '700px'],
            ['display', 'none', 'block'],
          ]) {
            box.style[property] = before
            const started = start({ look: 'minimal', theme: 'light', landmarks: false })
            if (property === 'display') await new Promise((done) => setTimeout(done, 400))
            box.style[property] = after
            await started
            await settled()
            const canvas = map.getCanvas()
            found.push([canvas.clientWidth, canvas.clientHeight], [box.clientWidth, box.clientHeight])
            map.remove()
          }
          return found
        })
        assert.deepEqual(sizes, Array(4).fill([700, 600]))
      }),
    )

    it(
      `${name}: the looks change without a new map`,
      open(library, async (tab) => {
        await start(tab, { look: 'cupertino', theme: 'light', ...ACROPOLIS })
        const day = brightness(await colorAt(tab, 60, 560))
        await tab.evaluate(async () => (maps.setLook(map, { theme: 'dark' }), settled()))
        const night = brightness(await colorAt(tab, 60, 560))
        assert.ok(day > 150 && night < 110, `${day} ${night}`)
        assert.ok((await shown(tab, 'landmark-names', 'icon')).includes('landmark|parthenon|dark'))

        await tab.evaluate(async () => (maps.setLook(map, { look: 'material', theme: 'light' }), settled()))
        assert.ok((await shown(tab, 'landmark-drawings', 'icon')).includes('drawing|parthenon|light'))
        assert.ok(!(await layers(tab)).some((id) => id.startsWith('landmark-names')))

        await tab.evaluate(async () => {
          window.landmarks = false
          maps.setLook(map, { look: 'minimal', landmarks: false })
          await settled()
        })
        assert.ok(!(await layers(tab)).some((id) => id.startsWith('landmark')))

        await tab.evaluate(async (landmarks) => {
          window.landmarks = true
          maps.setLook(map, { look: 'cupertino', landmarks })
          await settled()
        }, LOCAL)
        assert.ok((await shown(tab, 'landmark-names', 'id')).includes('parthenon'))
      }),
    )
  }

  it(
    'tilted: badges stand above the models as buttons, houses rise, and all lies down again',
    open('6', async (tab) => {
      await start(tab, { look: 'cupertino', theme: 'light', ...TILTED })
      const signs = () =>
        tab.$$eval('.landmark-signs.on button.landmark-sign.on', (all) => all.map((each) => each.textContent))
      assert.ok((await signs()).includes('PARTHENON'))
      assert.ok((await layers(tab)).includes('buildings-3d'))
      assert.ok((await tab.evaluate(() => map.queryRenderedFeatures({ layers: ['buildings-3d'] }).length)) > 20)
      assert.equal((await shown(tab, 'landmark-names')).length, 0)

      await tab.evaluate(async () => (map.jumpTo({ pitch: 0, bearing: 0 }), settled()))
      assert.deepEqual(await signs(), [])
      assert.ok((await shown(tab, 'landmark-names', 'id')).includes('parthenon'))
      assert.equal(await tab.evaluate(() => map.getPaintProperty('buildings-3d', 'fill-extrusion-opacity')), 0)
    }),
  )

  it(
    'names of streets lie on the models from above, and behind them on a tilted map',
    open('6', async (tab) => {
      await start(tab, { look: 'cupertino', theme: 'light', ...ACROPOLIS })
      const isUnderNames = () =>
        tab.evaluate(() => {
          const order = map.getLayersOrder()
          return order.indexOf('landmarks') < order.indexOf('street-small')
        })
      assert.equal(await isUnderNames(), true)
      for (const [pitch, under] of [
        [50, false],
        [0, true],
      ]) {
        // prettier-ignore
        await tab.evaluate(async (pitch) => (map.jumpTo({ pitch }), settled()), pitch)
        assert.equal(await isUnderNames(), under, `pitch ${pitch}`)
      }
    }),
  )

  for (const [library, name] of [
    ['6', 'MapLibre 6'],
    ['mapbox', 'Mapbox GL 1.13'],
  ]) {
    // prettier-ignore
    it(
      `${name}: the landmark one flies to keeps its name beside a more famous one`,
      open(library, async (tab) => {
        const camera = { center: [-73.9766, 40.7536], zoom: 14.9 } // the MetLife Building, behind Grand Central
        const flyTo = (id, pitch) =>
          tab.evaluate(
            async (id, options) => (await maps.addLandmarks(map).flyTo(id, options), settled()),
            id,
            { ...camera, pitch, bearing: 0, offset: [0, 0], duration: 0 },
          )
        const signs = () => tab.$$eval('.landmark-sign.on', (all) => all.map((each) => each.textContent))
        await start(tab, { look: 'cupertino', theme: 'light', ...camera })
        const before = await shown(tab, 'landmark-names', 'id')
        assert.ok(before.includes('grandcentral') && !before.includes('metlife'), before.join())
        await flyTo('metlife', 0)
        assert.ok((await shown(tab, 'landmark-names', 'id')).includes('metlife'), 'from above')
        await flyTo('metlife', 55)
        assert.ok((await signs()).includes('METLIFE BUILDING'), 'tilted')
        await tab.evaluate(async () => (maps.setLook(map, { look: 'material' }), settled()))
        await flyTo('metlife', 0)
        assert.ok((await shown(tab, 'landmark-drawings', 'id')).includes('metlife'), 'drawn')
        await flyTo('chrysler', 0)
        const after = await shown(tab, 'landmark-drawings', 'id')
        assert.ok(after.includes('grandcentral') && !after.includes('metlife'), after.join())
      }),
    )

    it(
      `${name}: a bridge takes the place of its own road, and gives it back`,
      open(library, async (tab) => {
        const middle = [-122.4783, 37.8199] // of the Golden Gate Bridge
        await start(tab, { look: 'cupertino', theme: 'light', center: middle, zoom: 14.2, pitch: 50 })
        const roads = () =>
          tab.evaluate((middle) => {
            const roads = map.getStyle().layers.filter((each) => each['source-layer'] === 'transportation')
            const { x, y } = map.project(middle)
            const box = [[x - 60, y - 60], [x + 60, y + 60]] // prettier-ignore
            const found = map.queryRenderedFeatures(box, { layers: roads.map(({ id }) => id) })
            return found.filter(({ properties }) => properties.brunnel === 'bridge').length
          }, middle)
        const then = (change) => tab.evaluate(`(async () => { ${change}; await settled() })()`)
        assert.equal(await roads(), 0, 'the model is there')
        await then("maps.addLandmarks(map, { as: 'drawings' })")
        assert.ok((await roads()) > 0, 'only a drawing is there')
        await then("maps.addLandmarks(map, { as: 'models' })")
        assert.equal(await roads(), 0, 'the model is back')
        await then("maps.setLook(map, { theme: 'dark' })")
        assert.equal(await roads(), 0, 'in the dark')
        await then("maps.addLandmarks(map, { filter: ({ id }) => id !== 'goldengate' })")
        assert.ok((await roads()) > 0, 'the bridge is filtered out')
        await then('maps.addLandmarks(map, { filter: undefined })')
        assert.equal(await roads(), 0, 'the filter is gone')
        await then('maps.addLandmarks(map).remove(); window.landmarks = false')
        assert.ok((await roads()) > 0, 'all landmarks are gone')
      }),
    )
  }

  it(
    'raised houses stay while the theme changes',
    open('6', async (tab) => {
      await start(tab, { look: 'cupertino', theme: 'light', ...TILTED })
      const [drawn, without, color] = await tab.evaluate(async () => {
        let [drawn, without] = [0, 0]
        const watch = () => {
          drawn++
          if (!map.getLayer('buildings-3d') || !map.isSourceLoaded('buildings-3d')) without++
        }
        map.on('render', watch)
        maps.setLook(map, { theme: 'dark' })
        await settled()
        map.off('render', watch)
        return [drawn, without, map.getPaintProperty('buildings-3d', 'fill-extrusion-color')]
      })
      assert.ok(drawn > 0)
      assert.equal(without, 0, `${without} of ${drawn} pictures without houses`)
      assert.equal(color, '#5b7593')
    }),
  )

  it(
    'a click on a badge flies there, and a click on a raised badge too',
    open('6', async (tab) => {
      await start(tab, { look: 'cupertino', theme: 'light', center: [23.7262, 37.9716], zoom: 15.4 })
      const press = async (id) => {
        const [x, y] = await tab.evaluate((id) => {
          const { at } = maps
            .addLandmarks(map)
            .list()
            .find((each) => each.id === id)
          const { x, y } = map.project(at)
          return [x, y]
        }, id)
        await tab.mouse.click(x, y)
        await tab.evaluate(async () => {
          await new Promise((done) => setTimeout(done, 300))
          await settled()
        })
      }
      const arrived = async (id) => {
        const [far, pitch] = await tab.evaluate((id) => {
          const { at, view } = maps
            .addLandmarks(map)
            .list()
            .find((each) => each.id === id)
          const { x, y } = map.project(at)
          const canvas = map.getCanvas()
          return [Math.hypot(x - canvas.clientWidth / 2, y - canvas.clientHeight * 0.64), map.getPitch() - view.pitch]
        }, id)
        assert.ok(far < 12 && Math.abs(pitch) < 0.5, `${id}: ${far} px away, ${pitch} degrees`)
      }
      await press('parthenon')
      await arrived('parthenon')
      await tab.evaluate(async () => (map.jumpTo({ center: [23.7262, 37.9716], zoom: 16, pitch: 55 }), settled()))
      await tab.evaluate(() =>
        [...document.querySelectorAll('.landmark-sign.on')].find((each) => /HERODES/.test(each.textContent)).click(),
      )
      await tab.evaluate(async () => (await new Promise((done) => setTimeout(done, 300)), settled()))
      await arrived('herodes')
    }),
  )

  it(
    'your own click, filter and language',
    open('6', async (tab) => {
      await start(tab, { look: 'cupertino', lang: 'local', ...ACROPOLIS, zoom: 15 })
      assert.ok((await shown(tab, 'landmark-names', 'label')).includes('ΠΑΡΘΕΝΩΝΑΣ'))
      const said = await tab.evaluate(async () => {
        const names = []
        const landmarks = maps.addLandmarks(map, {
          filter: ({ id }) => id === 'parthenon',
          onClick: ({ name }) => names.push(name),
          lang: 'en',
        })
        await settled()
        const { x, y } = map.project([23.72669, 37.97155])
        const target = map.getCanvas()
        for (const type of ['mousedown', 'mouseup', 'click']) {
          target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }))
        }
        return [
          names,
          landmarks.visible(),
          map.queryRenderedFeatures({ layers: ['landmark-names'] }).map((each) => each.properties.label),
        ]
      })
      assert.deepEqual(said, [['Parthenon'], ['parthenon'], ['PARTHENON']])
    }),
  )

  it(
    'your own tiles, houses and way to fetch, and no pins',
    open('6', async (tab) => {
      const fetched = await tab.evaluate(async (camera) => {
        const [address] = (await (await fetch('https://tiles.openfreemap.org/planet')).json()).tiles
        const fetched = []
        const landmarks = {
          ...{ url: 'https://maps.example/marks', animate: false },
          fetch: (address) => (
            fetched.push(address),
            fetch(address.replace('https://maps.example/marks', '/landmarks'))
          ),
        }
        const buildings = { color: '#aa3322' }
        await start({
          look: 'cupertino',
          theme: 'light',
          ...camera,
          tiles: 'https://maps.example/{z}/{x}/{y}.pbf',
          // tiles that ask for a key get it here, also for the raised houses
          transformRequest(url) {
            const [z, x, y] = url.match(/^https:\/\/maps\.example\/(\d+)\/(\d+)\/(\d+)/)?.slice(1) ?? []
            return { url: z ? address.replace('{z}', z).replace('{x}', x).replace('{y}', y) : url }
          },
          landmarks,
          buildings,
          places: false,
        })
        return fetched.map((address) => address.replace(/^.*marks\/(\w+).*$/, '$1'))
      }, TILTED)
      assert.deepEqual([...new Set(fetched)].sort(), ['badges', 'houses', 'index', 'models'])
      assert.ok((await tab.evaluate(() => map.queryRenderedFeatures({ layers: ['buildings-3d'] }).length)) > 20)
      assert.ok((await tab.evaluate(() => map.queryRenderedFeatures().length)) > 200)
      assert.ok(!(await layers(tab)).includes('place-pins'))
      const color = () =>
        tab.evaluate(() => JSON.stringify(map.getPaintProperty('buildings-3d', 'fill-extrusion-color')))
      assert.match(await color(), /#aa3322/)

      await tab.evaluate(async () => (maps.setLook(map, { buildings: false, places: true }), settled()))
      assert.ok(!(await layers(tab)).includes('buildings-3d'))
      assert.ok((await shown(tab, 'place-pins')).length > 5)
    }),
  )

  it(
    'a look changed right away, before the map is there',
    open('6', async (tab) => {
      const [name, drawings] = await tab.evaluate(async (landmarks) => {
        const ready = start({ look: 'cupertino', theme: 'light', center: [23.7262, 37.9716], zoom: 15, landmarks })
        maps.setLook(map, { look: 'material', theme: 'dark' })
        await ready
        await settled()
        return [map.getStyle().name, Boolean(map.getLayer('landmark-drawings'))]
      }, LOCAL)
      assert.deepEqual([name, drawings], ['Material dark', true])
    }),
  )

  it(
    'theme "auto" follows the device',
    open('6', async (tab) => {
      await tab.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }])
      await start(tab, { look: 'cupertino', ...ACROPOLIS })
      assert.equal(await tab.evaluate(() => map.getStyle().name), 'Cupertino dark')
      await tab.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
      await tab.waitForFunction("map.getStyle()?.name === 'Cupertino light'")
      await tab.evaluate(() => settled())
      assert.ok((await shown(tab, 'landmark-names', 'icon')).includes('landmark|parthenon|light'))
      await tab.evaluate(() => map.remove())
      await tab.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }])
    }),
  )

  it(
    'landmarks go without a trace',
    open('6', async (tab) => {
      await start(tab, { look: 'cupertino', theme: 'light', ...TILTED })
      const left = await tab.evaluate(async () => {
        maps.addLandmarks(map).remove()
        window.landmarks = false
        await settled()
        const { layers, sources } = map.getStyle()
        return [
          layers.filter(({ id }) => /landmark/.test(id)).length,
          Object.keys(sources).filter((id) => /landmark/.test(id)).length,
          document.querySelectorAll('[class^=landmark]').length,
          Boolean(map.getLayer('landmarks')),
        ]
      })
      assert.deepEqual(left, [0, 0, 0, false])
    }),
  )

  for (const [library, name] of [
    ['6', 'MapLibre 6'],
    ['mapbox', 'Mapbox GL 1.13'],
  ]) {
    it(
      `${name}: on a tilted map the landmarks stand as soon as the houses do`,
      open(library, async (tab) => {
        const visible = () => tab.evaluate(() => maps.addLandmarks(map).visible())
        const then = (change) => tab.evaluate(`(async () => { ${change}; await settled() })()`)
        await start(tab, { look: 'cupertino', theme: 'light', ...TILTED, zoom: 14.25 })
        const small = ['erechtheion', 'herodes']
        const standing = await visible()
        assert.ok(small.every((id) => standing.includes(id)), standing.join()) // prettier-ignore
        await then('map.jumpTo({ pitch: 0 })')
        assert.ok(!(await visible()).some((id) => small.includes(id)), 'from above, where the map draws them flat')
        await then('map.jumpTo({ pitch: 60 }); maps.addBuildings(map).remove()')
        assert.ok(!(await visible()).some((id) => small.includes(id)), 'without raised houses')
      }),
    )

    it(
      `${name}: your own markers and popups lie above the signs`,
      open(library, async (tab) => {
        await start(tab, { look: 'cupertino', theme: 'light', ...TILTED })
        const above = await tab.evaluate(() => {
          const signs = [...document.querySelectorAll('.landmark-sign.on')]
          const sign = signs.find(({ textContent }) => /PARTHENON/.test(textContent))
          const { x, y, width, height } = sign.getBoundingClientRect()
          const spot = [x + width / 2, y + height / 3]
          const there = (element) => element.contains(document.elementFromPoint(...spot))
          const alone = there(sign)
          const marker = new gl.Marker().setLngLat(map.unproject([spot[0], spot[1] + 20])).addTo(map)
          const underMarker = there(marker.getElement())
          marker.remove()
          const popup = new gl.Popup({ anchor: 'center' }).setLngLat(map.unproject(spot)).setText('Mine').addTo(map)
          return { alone, underMarker, underPopup: there(popup.getElement()) }
        })
        assert.deepEqual(above, { alone: true, underMarker: true, underPopup: true })
      }),
    )
  }

  for (const library of ['6', '5']) {
    it(
      `MapLibre ${library}: tilted all the way, the map fills its box and no other city stands on the horizon`,
      open(library, async (tab) => {
        await start(tab, { look: 'cupertino', theme: 'light', ...TILTED, zoom: 15 })
        const cities = () =>
          tab.evaluate(() => {
            const city = new Map(maps.addLandmarks(map).landmarks.map(({ label, area }) => [label, area]))
            const signs = [...document.querySelectorAll('.landmark-sign.on span')]
            return [...new Set(signs.map(({ textContent }) => city.get(textContent)))]
          })
        const tilt = (degrees) => tab.evaluate((pitch) => (map.jumpTo({ pitch }), settled()), degrees)
        await tilt(await tab.evaluate(() => map.getMaxPitch()))
        assert.deepEqual(await cities(), ['Athens'])
        for (const x of [4, 450, 896]) assert.ok(brightness(await colorAt(tab, x, 3)) > 150, `nothing drawn at ${x}`)
        await tab.evaluate(() => map.setMaxPitch(85))
        await tilt(84)
        assert.deepEqual(await cities(), ['Athens'])
      }),
    )

    it(
      `MapLibre ${library}: a map that lost its graphics card gets its landmarks back`,
      open(library, async (tab) => {
        await start(tab, { look: 'cupertino', theme: 'light', ...TILTED })
        /** As a phone does it with a page in the background, while the page itself goes on. */
        const loseWhile = (doing) =>
          tab.evaluate(async (doing) => {
            const extension = map.getCanvas().getContext('webgl2').getExtension('WEBGL_lose_context')
            const warn = console.warn
            console.warn = () => {} // MapLibre itself warns that a custom layer cannot come back by itself
            extension.loseContext()
            await new Promise((done) => setTimeout(done, 300))
            await (0, eval)(`(async () => { ${doing} })()`)
            const signs = document.querySelectorAll('.landmark-sign.on').length
            extension.restoreContext()
            await new Promise((done) => map.once('style.load', done))
            await settled()
            console.warn = warn
            return signs
          }, doing)
        const flyTo = "await maps.addLandmarks(map).flyTo('herodes', { duration: 0 })"
        assert.equal(await loseWhile(`map.jumpTo({ pitch: 0 }); map.jumpTo({ pitch: 40 }); ${flyTo}`), 0)
        assert.ok((await tab.evaluate(() => maps.addLandmarks(map).visible())).includes('herodes'))
        const signs = await tab.$$eval('.landmark-sign.on', (all) => all.map((each) => each.textContent))
        assert.ok(signs.includes('ODEON OF HERODES ATTICUS'), signs.join())

        await loseWhile('maps.addLandmarks(map).remove(); window.landmarks = false')
        assert.ok(!(await layers(tab)).some((id) => id.startsWith('landmark')), 'taken off meanwhile, they stay away')
      }),
    )
  }

  for (const library of ['6', 'mapbox']) {
    it(
      `the ready style files work alone (${library})`,
      open(library, async (tab) => {
        for (const file of ['cupertino-light', 'material-dark', 'minimal-light']) {
          const [names, missing] = await tab.evaluate(async (file) => {
            if (window.map instanceof gl.Map) window.map.remove()
            const style = await (await fetch(`/styles/${file}.json`)).json()
            if (style.sprite) style.sprite = `${location.origin}/styles/sprites/${file}`
            const missing = []
            window.map = new gl.Map({ container: 'map', style, center: [23.7262, 37.9716], zoom: 15 })
            map.on('styleimagemissing', ({ id }) => missing.push(id))
            map.on('error', ({ error }) => console.error(error.message))
            await new Promise((done) => map.once('idle', done))
            return [map.queryRenderedFeatures().filter((each) => each.layer.type === 'symbol').length, missing]
          }, file)
          assert.ok(names > (file.startsWith('minimal') ? 3 : 20), `${file}: ${names} names`)
          assert.deepEqual(missing, [])
        }
      }),
    )
  }

  it(
    'landmarks and houses on a style of somebody else',
    open(
      '6',
      async (tab) => {
        const [names, visible, houses] = await tab.evaluate(async (landmarks) => {
          window.map = new gl.Map({
            container: 'map',
            style: 'https://tiles.openfreemap.org/styles/positron',
            center: [2.2945, 48.8584],
            zoom: 15.5,
            pitch: 50,
          })
          maps.addBuildings(map)
          maps.addLandmarks(map, landmarks)
          await new Promise((done) => map.once('load', done))
          await settled()
          const signs = [...document.querySelectorAll('.landmark-sign.on')].map((each) => each.textContent)
          return [
            signs,
            maps.addLandmarks(map).visible(),
            map.queryRenderedFeatures({ layers: ['buildings-3d'] }).length,
          ]
        }, LOCAL)
        assert.ok(
          names.includes('EIFFEL TOWER') && visible.includes('eiffel') && houses > 20,
          `${names} ${visible} ${houses}`,
        )
      },
      /shield/,
    ), // that style warns about its own road signs
  )
})

describe('answers that get lost', { concurrency: true }, () => {
  for (const library of ['6', '5'])
    it(`are asked for again with MapLibre ${library}`, { timeout: 120000 }, async () => {
      const browser = await launch()
      try {
        const [tab] = await browser.pages()
        const lost = new Set()
        await tab.setRequestInterception(true)
        // the first answer about where the tiles are gets lost
        tab.on('request', (request) => {
          const url = request.url()
          if (!url.startsWith('https://tiles.openfreemap.org/') || lost.has(url)) return request.continue()
          lost.add(url)
          request.abort()
        })
        await tab.goto(`${server.address}/test/page.html?library=${library}`)
        await tab.waitForFunction('window.ready')
        await tab.evaluate((view) => {
          window.start({ look: 'cupertino', theme: 'light', landmarks: false, ...view })
        }, ACROPOLIS)
        await tab.waitForFunction(
          () => map.isStyleLoaded() && map.querySourceFeatures('osm', { sourceLayer: 'building' }).length > 100,
          { timeout: 60000 },
        )
        assert.ok(lost.has('https://tiles.openfreemap.org/planet'), 'the first answer was lost')
      } finally {
        await browser.close()
      }
    })
})
