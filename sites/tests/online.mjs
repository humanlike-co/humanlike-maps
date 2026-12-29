// A visit to the public sites as a person makes it, wide and on a phone, with the live services. Each question is asked once.
//   node tests/online.mjs https://one.example https://two.example        pictures land in tests/out
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './chrome.mjs'

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out'), wait = (ms) => new Promise((go) => setTimeout(go, ms))
fs.mkdirSync(out, { recursive: true })
const { SHARD = 1, SHARDS = 1 } = process.env
const SIZES = { wide: { width: 1280, height: 720 }, phone: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } }
const visits = process.argv.slice(2).flatMap((address) => Object.keys(SIZES).map((size) => ({ address: new URL(address), size }))).filter((_, i) => i % +SHARDS === +SHARD - 1)
const browser = await launch(['--lang=en-US'])
let faults = 0

for (const { address, size } of visits) {
  const context = await browser.createBrowserContext(), page = await context.newPage(), wrong = new Set(), hosts = {}, name = `${address.host.split('.')[0]}-${size}`, notes = []
  await context.overridePermissions(address.origin, ['geolocation'])
  await page.setGeolocation({ latitude: 37.9755, longitude: 23.7348 })
  await page.setViewport({ deviceScaleFactor: 1, ...SIZES[size] })
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: size === 'phone' ? 'dark' : 'light' }])
  page.on('pageerror', (e) => wrong.add(`script error: ${e.message.slice(0, 200)}`))
  page.on('console', (m) => { if (m.type() === 'error' && !/WebGL|swiftshader|Failed to load resource/i.test(m.text())) wrong.add(`console: ${m.text().slice(0, 260)}`) })
  page.on('response', (r) => { const { host } = new URL(r.url()); if (!host) return; hosts[host] = (hosts[host] ?? 0) + 1; if (r.status() >= 400) wrong.add(`${r.status()} ${r.url().slice(0, 170)}`) })
  page.on('requestfailed', (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText)) wrong.add(`${r.failure()?.errorText} ${r.url().slice(0, 170)}`) })
  const js = (code) => page.evaluate(`(async () => { ${code} })()`)
  const come = async (what, code, ms = 30000) => {
    const began = Date.now()
    for (;;) { if (await js(`return !!(${code})`).catch(() => false)) { notes.push(`${what} ${((Date.now() - began) / 1000).toFixed(1)} s`); return true } if (Date.now() - began > ms) { wrong.add(`${what}: did not come`); return false } await wait(100) }
  }
  const shot = async (what) => { await js('await app.settled(9000)').catch(() => {}); await wait(700); await page.screenshot({ path: path.join(out, `${name}-${what}.jpg`), type: 'jpeg', quality: 82 }) }
  const FIELD = '.search input, .field input', google = async () => js("return app.ui.options.look === 'google'")
  try {
    await page.goto(address.href, { waitUntil: 'load' })
    await come('map', 'globalThis.app?.map.isStyleLoaded() && app.map.areTilesLoaded()'); await shot('home')
    // look for a place by typing
    if (!(await google()) && size === 'wide') await page.click('.nav [data-page=search]')
    await wait(300); await page.click(await js(`return [...document.querySelectorAll('${FIELD}')].some((e) => e.checkVisibility()) ? 0 : 1`) ? 'body' : (await google()) ? '.search input' : '.field input')
    await page.keyboard.type('acropolis museum', { delay: 60 }); await come('suggestions', "document.querySelectorAll('.hit').length > 1"); await page.keyboard.press('Enter')
    await come('place with hours, text, photos', "app.place?.name === 'Acropolis Museum' && app.place.hours && app.place.about && app.place.photos?.length > 2"); await shot('place')
    await come('photos drawn', "[...document.images].filter((i) => /wikimedia/.test(i.src) && i.naturalWidth > 100).length > 0")
    // the link of this view, as another person opens it
    const link = await js('return app.link()'), other = await context.newPage()
    if (!link.startsWith(address.origin)) wrong.add(`the link is ${link.slice(0, 80)}`)
    await other.goto(link); let same = false; for (let i = 0; i < 200 && !same; i++) { await wait(100); same = await other.evaluate("globalThis.app?.place?.name === 'Acropolis Museum'") } if (!same) wrong.add('the link does not open the place'); await other.close()
    // the way there from where one is
    await js("app.directions({ from: await app.locate(), to: app.place })"); await come('directions', "app.trip.state === 'ready' && app.trip.route?.min > 0"); await come('times of all three', "['car', 'walk', 'bike'].every((m) => app.trip.minutes?.[m] ?? app.trip.route)"); await shot('directions')
    // a kind of place around
    await js("app.home(); app.search('', { group: 'cafe' })"); await come('cafés with hours', "app.results?.state === 'ready' && !app.results.knowing && app.results.shown.length > 5 && app.results.shown.some((p) => p.hours)"); await shot('list')
    // a landmark in 3D
    await js("app.home(); app.search('parthenon')"); await come('landmark', "app.place?.landmark === 'parthenon'"); await js("await app.settled(9000); await app.see3d('parthenon')"); await come('its model', "app.map.getPitch() > 40 && !app.map.isMoving() && document.querySelector('script[src*=\"parthenon.model\"]')"); await shot('3d')
    // from above, and from the street
    await js("app.home(); app.layers.set({ kind: 'hybrid' }); app.map.jumpTo({ center: [2.2945, 48.8584], zoom: 16, pitch: 0, bearing: 0 })"); await come('satellite', "app.map.getLayer('site-photo-0') && app.map.areTilesLoaded()"); await shot('satellite')
    await js("app.layers.set({ kind: 'standard' }); document.querySelector('.look, .bottom-right [data-do=look]').click()"); await come('street photo', "!document.querySelector('.street').hidden && document.querySelector('.street-by')"); await shot('street'); await js("document.querySelector('[data-do=unlook]').click()")
    // another language, miles, the other light
    await js("app.setLang('el'); app.setTheme(app.theme() === 'dark' ? 'light' : 'dark'); app.map.jumpTo({ center: [22.9486, 40.6264], zoom: 14 })"); await come('the other light', "app.map.isStyleLoaded() && app.map.areTilesLoaded()"); await shot('other-light')
    // sources and privacy, and an address where nothing is
    await page.goto(await js("return [...document.querySelectorAll('.credits a')].find((a) => a.textContent === 'Privacy').href")); if (!(await js("return /did not make it/.test(document.body.innerText)"))) wrong.add('no page on sources and privacy')
    for (const url of await js('return [...document.links].filter((a) => a.origin === location.origin).map((a) => a.href)')) if (!(await js(`const a = await fetch(${JSON.stringify(url)}); return a.ok && !(/txt$/.test(a.url) && /html/.test(a.headers.get('content-type')))`))) wrong.add(`missing: ${url}`)
    await page.screenshot({ path: path.join(out, `${name}-about.jpg`), type: 'jpeg', quality: 82, fullPage: true })
    const nothing = await fetch(new URL('/nothing/here', address)); if (nothing.status !== 404) wrong.add(`nothing here answers ${nothing.status}`)
  } catch (e) { wrong.add(`stopped: ${e.message.slice(0, 200)}`); await page.screenshot({ path: path.join(out, `${name}-stopped.jpg`), type: 'jpeg', quality: 70 }).catch(() => {}) }
  await context.close().catch(() => {})
  faults += wrong.size
  console.log(`${wrong.size ? '✗' : '✓'} ${address.host} ${size}\n  ${notes.join(', ')}\n  ${Object.entries(hosts).sort((a, b) => b[1] - a[1]).map(([h, n]) => `${h} ${n}`).join(', ')}${[...wrong].map((w) => `\n  ✗ ${w}`).join('')}`)
}
await browser.close()
process.exit(faults ? 1 : 0)
