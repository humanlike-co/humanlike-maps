// Takes the pictures of the guide with the maps themselves: docs/pictures/
// usage: node scripts/pictures.mjs [name …]     Best on a Mac, whose letters the looks are made for.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { launch, serve } from '../test/chrome.mjs'

const out = fileURLToPath(new URL('../docs/pictures/', import.meta.url))
fs.mkdirSync(out, { recursive: true })

const PARIS = { center: [2.344, 48.8561], zoom: 14.15 }
const LONDON = { center: [-0.077, 51.5062], zoom: 15.3, pitch: 58, bearing: -30 }
const LANDMARKS = ['parthenon', 'eiffel', 'liberty', 'colosseum', 'bigben', 'goldengate', 'tajmahal', 'sydneyopera']
const shots = [
  // the same view in both looks, side by side: the first picture of the guide
  ...['cupertino', 'material'].map((look) => ({
    name: `both-${look}`,
    size: [640, 600],
    options: { look, theme: 'light', ...LONDON, landmarks: { url: '/landmarks/', animate: false, as: 'models' } },
  })),
  // the kit of docs/ui, as on a phone
  ...[
    ['apple', 'light', 'places'],
    ['google', 'light', 'directions'],
    ['apple', 'dark', 'drive'],
    ['google', 'dark', 'search'],
  ].map(([look, theme, scene]) => ({ name: `kit-${look}-${scene}`, size: [900, 860], kit: { look, theme, scene } })),
  {
    name: 'athens',
    size: [1280, 640],
    options: { look: 'cupertino', theme: 'light', center: [23.7272, 37.9706], zoom: 16, pitch: 60, bearing: -28 },
  },
  {
    name: 'places',
    size: [1280, 640],
    options: { theme: 'light', places: 'signs', center: [22.9472, 40.6327], zoom: 16.8, pitch: 60, bearing: 0 },
  },
  ...['cupertino', 'material', 'minimal'].flatMap((look) =>
    ['light', 'dark'].map((theme) => ({
      name: `${look}-${theme}`,
      size: [720, 480],
      options: { look, theme, ...PARIS },
    })),
  ),
  ...LANDMARKS.map((id) => ({ name: `landmark-${id}`, size: [400, 400], fly: id, options: { theme: 'light' } })),
]

const wanted = process.argv.slice(2)
const list = shots.filter(({ name }) => !wanted.length || wanted.some((each) => name.startsWith(each)))
const pictures = {}
const { address, close } = await serve()

async function lane() {
  const browser = await launch()
  const [page] = await browser.pages()
  page.on('pageerror', (error) => console.error(error.message))
  for (let shot; (shot = list.shift());) {
    const [width, height] = shot.size
    await page.setViewport({ width, height, deviceScaleFactor: 1.5 })
    if (shot.kit) {
      await page.goto('about:blank')
      await page.evaluateOnNewDocument((url) => (window.localLandmarks = { url }), `${address}/landmarks/`)
      await page.goto(`${address}/docs/ui/index.html#size=phone&${new URLSearchParams(shot.kit)}`)
      await page.waitForFunction('window.ui && map.isStyleLoaded() && map.areTilesLoaded()')
      await new Promise((done) => setTimeout(done, 3000)) // the panel has moved the map, badges have come
      const phone = await page.$('#map')
      pictures[shot.name] = await loadImage(await phone.screenshot({ type: 'png' }))
      console.log(shot.name)
      continue
    }
    await page.goto(`${address}/test/page.html`)
    await page.waitForFunction('window.ready')
    await page.evaluate(
      async ({ options, fly }) => {
        window.landmarks = options.look !== 'minimal'
        const landmarks = window.landmarks && { url: '/landmarks/', animate: false }
        await start({ landmarks, attributionControl: false, ...options })
        if (options.places) await maps.addPlaces(map).settled()
        if (!fly) return
        await maps.addLandmarks(map).flyTo(fly, { duration: 0 })
        await settled()
      },
      { options: shot.options, fly: shot.fly },
    )
    pictures[shot.name] = await loadImage(await page.screenshot({ type: 'png' }))
    console.log(shot.name)
  }
  await browser.close()
}
await Promise.all(Array.from({ length: Math.min(Number(process.env.LANES ?? 5), list.length) }, lane))
close()

async function save(name, width, height, draw) {
  const canvas = createCanvas(width, height)
  draw(canvas.getContext('2d'))
  const file = name.endsWith('.jpg') ? await canvas.encode('jpeg', 88) : await canvas.encode('webp', 84)
  fs.writeFileSync(out + name, file)
  console.log(`docs/pictures/${name}`, Math.round(file.length / 1024), 'KB')
}
for (const [name, picture] of Object.entries(pictures)) {
  if (!/^(landmark|both|kit)-/.test(name))
    await save(`${name}.webp`, picture.width, picture.height, (paint) => paint.drawImage(picture, 0, 0))
}
if (LANDMARKS.every((id) => pictures[`landmark-${id}`])) {
  const [side, gap] = [600, 12]
  await save('landmarks.webp', side * 4 + gap * 3, side * 2 + gap, (paint) =>
    LANDMARKS.forEach((id, index) => {
      const [x, y] = [(index % 4) * (side + gap), Math.floor(index / 4) * (side + gap)]
      paint.drawImage(pictures[`landmark-${id}`], x, y, side, side)
    }),
  )
}
const two = ['both-cupertino', 'both-material'].map((name) => pictures[name])
if (two.every(Boolean))
  await save('both.webp', 1932, 900, (paint) => two.forEach((each, index) => paint.drawImage(each, index * 972, 0)))
const kit = Object.keys(pictures).filter((name) => name.startsWith('kit-'))
if (kit.length === 4) {
  const [wide, tall, gap] = [390 * 1.5, 720 * 1.5, 44]
  const order = ['kit-apple-places', 'kit-google-directions', 'kit-apple-drive', 'kit-google-search']
  await save('ui.webp', wide * 4 + gap * 3, tall, (paint) =>
    order.forEach((name, index) => {
      paint.save()
      paint.beginPath()
      paint.roundRect(index * (wide + gap), 0, wide, tall, 51)
      paint.clip()
      paint.drawImage(pictures[name], index * (wide + gap), 0, wide, tall)
      paint.restore()
    }),
  )
}
// what other pages show for a link to the project. It stands alone there, so it says what this is and names the map data.
if (two.every(Boolean)) {
  const logo = await loadImage(fileURLToPath(new URL('../docs/logo.png', import.meta.url)))
  await save('social.jpg', 1280, 640, (paint) => {
    const font = '"Helvetica Neue", Arial, sans-serif'
    two.forEach((each, index) => paint.drawImage(each, 0, 160, 960, 740, index * 642, 148, 638, 492))
    paint.fillStyle = '#fff'
    paint.fillRect(0, 0, 1280, 148)
    paint.drawImage(logo, 32, 24, 100, 100)
    paint.fillStyle = '#1d1d1f'
    paint.font = `700 46px ${font}`
    paint.fillText('Humanlike Maps', 156, 70)
    paint.fillStyle = '#5c5c63'
    paint.font = `400 29px ${font}`
    paint.fillText('Apple Maps and Google Maps styled tiles and UIs, free, for MapLibre', 156, 113)
    const credit = '© OpenMapTiles © OpenStreetMap'
    paint.font = `500 17px ${font}`
    const wide = paint.measureText(credit).width + 24
    paint.fillStyle = 'rgba(255, 255, 255, .85)'
    paint.beginPath()
    paint.roundRect(1280 - wide - 14, 640 - 44, wide, 30, 15)
    paint.fill()
    paint.fillStyle = '#4b4b50'
    paint.fillText(credit, 1280 - wide - 2, 640 - 23)
  })
}
