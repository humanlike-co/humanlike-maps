// Both built sites in Firefox and in Safari's engine, with a mouse and a keyboard: what Chrome cannot speak for. The free services are asked nothing.
//   cd tests && npm install --no-save playwright && npx playwright install firefox webkit && cd .. && node tests/engines.mjs
// ONLY='webkit google wide' runs one of them. On a computer without a screen: xvfb-run -a node tests/engines.mjs. Pictures land in tests/out/
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { firefox, webkit } from 'playwright'
import { recorded } from './answers.mjs'
import { serve } from './serve.mjs'

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out'), headless = !process.env.DISPLAY, only = new RegExp(process.env.ONLY ?? '', 'i')
fs.mkdirSync(out, { recursive: true })
const wait = (ms) => new Promise((go) => setTimeout(go, ms)), { home, close } = await serve(); let wrong = 0
const START = { firefox: () => firefox.launch({ headless, firefoxUserPrefs: { 'gfx.webrender.software': true, 'webgl.force-enabled': true } }), webkit: () => webkit.launch({ headless }) }
const FROM = "{name:'Syntagma Square',kind:'place',at:[23.7348,37.9755],area:'Athens, Greece'}", TO = "{name:'Acropolis Museum',kind:'museum',at:[23.7285,37.9685],address:'Dionysiou Areopagitou 15, 117 42 Athens'}"
const seen = (what) => `[...document.querySelectorAll(${JSON.stringify(what)})].some((e) => e.getClientRects().length > 0)`, ways = `(${seen('.way')} && ${seen('.under')})`, list = seen('.trip-hits > *'), first = "document.activeElement?.dataset.i === '0'"

async function visit(browser, name, site, size) {
  const context = await browser.newContext({ viewport: size === 'wide' ? { width: 1280, height: 800 } : { width: 390, height: 844 }, locale: 'en-US' }), page = await context.newPage(), said = [], url = `${home}/${site}-style/`
  page.setDefaultTimeout(12000); page.on('pageerror', (e) => said.push(e.message.slice(0, 160))); page.on('console', (m) => { if (/TypeError|is not a function|Content.Security.Policy/i.test(m.text())) said.push(m.text().slice(0, 160)) })
  await page.route(/^https:/, (route) => {
    const ask = route.request(), a = recorded(ask.url(), ask.postData())
    return a === undefined ? route.continue() : a ? route.fulfill({ status: a.status, contentType: a.type, headers: { 'access-control-allow-origin': '*' }, body: a.body }) : route.abort()
  })
  const js = (code) => page.evaluate(`(async () => { ${code} })()`), ok = (yes, what) => { if (!yes) wrong++; console.log(`${yes ? '✓' : '✗'} ${name} ${site} ${size}: ${what}`) }
  const until = async (code, what, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(120)) if (await js(`return ${code}`).catch(() => false)) { if (what) ok(true, what); return true } if (what) ok(false, what); return false }
  const ready = "app.trip.state === 'ready'", picture = (of) => page.screenshot({ path: path.join(out, `${name}-${site}-${size}-${of}.png`) }).catch(() => {})
  try {
    await page.goto(url); await until("globalThis.app?.map.isStyleLoaded() && app.map.areTilesLoaded() && ['landmark-names', 'landmark-drawings'].some((l) => app.map.getLayer(l) && app.map.queryRenderedFeatures({ layers: [l] }).length > 2)", 'the map and its landmarks are drawn', 40000)
    if (site === 'apple') await page.click(size === 'wide' ? '.nav [data-page=search]' : '.field input'); await page.click(site === 'apple' ? '.field input' : '.search input'); await page.keyboard.type('acropolis mus', { delay: 40 }); await until(seen('.hit'), 'suggestions come'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await until("app.place?.name === 'Acropolis Museum'", 'the museum opens')
    await until(`${seen('.panel')} && /Acropolis Museum/.test(document.querySelector('.panel').innerText)`, 'its card stands in the panel'); await wait(700); await picture('place')
    await js(`app.directions({from:${FROM},to:${TO},mode:'car'})`); await until(`${ready} && ${ways} && !${list}`, 'a way: the list of ways'); await wait(600); await picture('way'); const link = await js('return location.hash')
    await page.goto('about:blank'); await page.goto(url + link); await until(`globalThis.app && ${ready} && ${ways} && !${list}`, 'the same from a link', 40000)
    if (size === 'wide') {
      await page.click(".stop input[data-i='1']"); await until(`${list} && !${ways}`, 'a click on a stop: places instead of ways'); await page.keyboard.type('zap', { delay: 40 }); ok(await js("return document.activeElement.value === 'zap'"), 'what one types replaces the old name')
      await js(`app.trip.setMode('car'); for (let i = 0; i < 100 && !(${ready}); i++) await new Promise((go) => setTimeout(go, 100))`); await wait(300); ok(await js("return document.activeElement.dataset.i === '1' && document.activeElement.value === 'zap'"), 'the ways are made anew: one types on'); await page.keyboard.press('Escape'); await until(`${ways} && !${list}`, 'Escape brings the ways back')
      await page.click(site === 'google' ? '.way [data-do=steps]' : '.way [data-do=details]'); await until(`${seen('.steps')} && document.querySelectorAll('.steps li, .steps button').length > 3`, 'every step of the way')
      await js(`app.home(); app.open(${TO}, { fly: false })`); await wait(500); await page.click('.panel [data-do=ways]'); await until(`${list} && ${first}`, 'Directions: the first field waits'); await picture('from')
    }
    await js('app.home()'); await wait(500); ok(await js("return !app.map.getSource('mu-routes') && !/sift/.test(JSON.stringify(app.map.getStyle().layers.map((l) => l.filter ?? 0))) && document.documentElement.scrollWidth <= innerWidth"), 'closed: nothing is left over, nothing sticks out')
  } catch (e) { ok(false, `stopped: ${e.message.slice(0, 200)}`); await picture('stopped') }
  ok(!said.length, `no complaints${said.length ? `: ${[...new Set(said)].join(' | ').slice(0, 300)}` : ''}`); await context.close()
}
for (const name of Object.keys(START)) {
  const all = ['google', 'apple'].flatMap((site) => ['wide', 'phone'].map((size) => [site, size])).filter((x) => only.test([name, ...x].join(' '))); if (!all.length) continue
  const browser = await START[name](); console.log(name, browser.version()); for (const [site, size] of all) await visit(browser, name, site, size); await browser.close()
}
close(); console.log(wrong ? `${wrong} wrong` : 'all right'); process.exit(wrong ? 1 : 0)
