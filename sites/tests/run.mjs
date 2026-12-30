// Presses every button of both built sites in every state, wide and on a phone, and walks through the main flows.
//   npm run build && npm test            with several machines: SHARD=1 SHARDS=5 node tests/run.mjs
// The answers of the free services are replayed from answers.json.gz. What is not recorded is refused; LIVE=1 asks them for real.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { replay } from './answers.mjs'
import { launch } from './chrome.mjs'
import { serve } from './serve.mjs'

const here = path.dirname(fileURLToPath(import.meta.url)), dist = path.join(here, '../dist'), out = path.join(here, 'out')
const { SHARD = 1, SHARDS = 1, PAGES = 4, ONLY = '', LIVE } = process.env
fs.mkdirSync(out, { recursive: true })
const wait = (ms) => new Promise((go) => setTimeout(go, ms))
const { home, close } = await serve()
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==', 'base64')
const SIZES = { wide: { width: 1300, height: 820 }, narrow: { width: 824, height: 760 }, phone: { width: 390, height: 844, isMobile: true, hasTouch: true } }

// ── what a state is, and how one gets there ──
const FROM = "{name:'Syntagma Square',kind:'place',at:[23.7348,37.9755],area:'Athens, Greece'}", TO = "{name:'Acropolis Museum',kind:'museum',at:[23.7285,37.9685],address:'Dionysiou Areopagitou 15, 117 42 Athens'}"
const TRIP = `app.directions({from:${FROM},to:${TO},mode:'car'}); await until(() => app.trip.state === 'ready')`
const START = "app.home(); app.map.jumpTo({center:[23.7278,37.9728],zoom:14.3,pitch:0,bearing:0})"
const STATES = {
  home: 'app.home()',
  results: "app.search('', {group:'cafe'}); await until(() => app.results?.state === 'ready' && !app.results.knowing)",
  guide: "app.emit('guide','athens'); await until(() => app.results?.guide)",
  place: "app.search('acropolis museum'); await until(() => app.place?.photos?.length > 1 && app.place.hours)",
  cafe: "app.search('', {group:'cafe'}); await until(() => app.results?.state === 'ready' && !app.results.knowing); app.open(app.results.shown[1], {fly:false}); await wait(700)",
  pin: "app.open({name:'Dropped pin',kind:'pin',at:[23.7300,37.9760]},{fly:false}); await until(() => app.place?.address || app.place?.label)",
  trip: TRIP,
  steps: `${TRIP}; await wait(250); (document.querySelector('[data-do=steps]') ?? document.querySelector('.way [data-do=details]')).click()`,
  empty: "app.directions({mode:'car'})",
}
// what phones add: the sheet pulled up over the map
const UP = { 'home, sheet half up': "app.home(); await wait(400); document.querySelector('.grip').click()", 'home, sheet up': "app.home(); await wait(400); document.querySelector('.grip').click(); await wait(400); document.querySelector('.grip').click()" }
const MORE = {
  google: { saved: "app.home(); app.keep(app.live.fromLandmark(marks.find((l) => l.id === 'parthenon')), ['want']); document.querySelector('[data-do=saved]')?.click() ?? 0; document.body.dataset.page === 'saved' || openMenu('saved')", recents: "app.home(); app.recents.add(app.live.fromLandmark(marks.find((l) => l.id === 'parthenon'))); document.querySelector('.rail [data-do=recents]:not(:disabled)')?.click() ?? 0; document.body.dataset.page === 'recents' || openMenu('recents')", details: "app.home(); document.querySelector('.thumb').click(); document.querySelector('.details:not([hidden])') || document.querySelector('.more-layers [data-do=details]').click()", reach: "app.home(); app.tools.reach([23.7278,37.9728],'walk'); await until(() => document.querySelector('.reaches'))", measure: 'app.home(); app.tools.measure()' },
  apple: { guides: "app.home(); document.querySelector('[data-page=guides], [data-do=guides]')?.click()" },
}
/** Runs in the page: small helpers for the states above, and a print and a clipboard that only take notes */
const helpers = () => {
  // only Chrome tells a field that is taken off the page that it lost the focus. Here it says nothing, as in Firefox and Safari
  let taking = false
  for (const how of ['replaceChildren', 'replaceWith', 'remove']) { const real = Element.prototype[how]; Element.prototype[how] = function (...what) { const was = taking; taking = true; try { return real.apply(this, what) } finally { taking = was } } }
  for (const kind of ['blur', 'focusout']) addEventListener(kind, (e) => { if (taking) e.stopImmediatePropagation() }, true)
  // what the map itself does not show now: every condition of these layers once, however often and in whatever order they stand there
  window.hidden = () => JSON.stringify(['place-pins', 'landmark-pins', 'landmark-names', 'landmark-names-far', 'landmark-drawings'].filter((id) => app.map.getLayer(id)).map((id) => { const flat = (f) => (Array.isArray(f) && f[0] === 'all' ? f.slice(1).flatMap(flat) : [JSON.stringify(f ?? true)]); return [id, ...[...new Set(flat(app.map.getFilter(id)))].sort()] }))
  window.wait = (ms) => new Promise((go) => setTimeout(go, ms))
  window.until = async (test, ms = 25000) => { const end = performance.now() + ms; while (performance.now() < end) { if (test()) return true; await wait(60) } throw new Error(`never: ${test}`) }
  window.glided = () => Promise.race([wait(1500), Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => {})))])
  window.notes = { printed: 0, copied: [], asked: 0 }
  window.print = () => { notes.printed++; dispatchEvent(new Event('beforeprint')); dispatchEvent(new Event('afterprint')) }
  window.openMenu = (act) => { document.querySelector('.search [data-do=menu], .rail [data-do=menu]').click(); document.querySelector(`[data-act=${act}]`).click() }
  try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { notes.copied.push(t) } } }) } catch {}
  try { Object.defineProperty(navigator, 'share', { value: async (d) => { notes.copied.push(d.url) } }) } catch {}
}
/** Runs in the page: everything that can change when a button is pressed, as one text */
const signature = () => {
  const c = app.map.getCenter(), s = []
  for (const el of document.querySelectorAll('body *')) if (el.checkVisibility?.() && !el.closest('.maplibregl-map')) s.push(`${el.tagName}.${el.className?.baseVal ?? el.className} ${el.childElementCount ? '' : el.textContent}${el.getAttribute('aria-pressed') ?? ''}${el.getAttribute('aria-selected') ?? ''}${el.getAttribute('aria-expanded') ?? ''}${el.checked ?? ''}${el.value ?? ''} ${el.scrollLeft}`)
  return s.join('|') + [c.lng.toFixed(5), c.lat.toFixed(5), app.map.getZoom().toFixed(2), app.map.getBearing().toFixed(1), app.map.getPitch().toFixed(1), document.activeElement?.tagName, JSON.stringify(notes), JSON.stringify(app.layers.now)].join()
}
/** Runs in the page: the buttons one can see now. Of many alike (rows of a list) the first one stands for all. */
const seen = () => {
  const all = [], had = new Set()
  for (const b of document.querySelectorAll('[data-test]')) delete b.dataset.test // a button that is hidden by now would keep the number of an earlier look, which another one has today
  for (const b of document.querySelectorAll('[data-do], .menu [data-n], dialog button')) {
    if (b.disabled || !b.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
    const { do: d, i, id, ...rest } = b.dataset, key = JSON.stringify([d, rest.mode, rest.group && !b.closest('.chips-top, .kinds-grid, .near') ? rest.group : '', rest.name, rest.kind, rest.k, rest.turn, b.closest('.rail, .side, .panel, .beside, .layers, .chips-top, .tool-card, .trip-top, .search')?.className.split(' ')[0]])
    if (had.has(key)) continue
    had.add(key)
    b.dataset.test = String(all.length)
    const on = b.getAttribute('aria-selected') === 'true' || b.hasAttribute('aria-current') || (b.getAttribute('aria-pressed') === 'true' && /^(mode|kind-of-map|reach-by|route)$/.test(d)) || d === 'home' || (d === 'north' && !app.map.getBearing() && !app.map.getPitch())
    all.push({ n: String(all.length), do: d, key, on, name: (b.getAttribute('aria-label') || b.textContent).trim().replace(/\s+/g, ' ').slice(0, 40) })
  }
  return all
}
/** Runs in the page: faults one can measure without pressing anything */
const faults = () => {
  const bad = [], W = innerWidth
  for (const b of document.querySelectorAll('button, a, input')) {
    if (!b.checkVisibility({ visibilityProperty: true }) || b.closest('.maplibregl-map')) continue
    const r = b.getBoundingClientRect(), name = (b.getAttribute('aria-label') || b.textContent || b.placeholder || b.closest('label')?.textContent || b.getAttribute('aria-labelledby') || '').trim()
    if (!name && b.tabIndex >= 0 && !b.querySelector('img[alt]:not([alt=""])')) bad.push(`no name: ${b.outerHTML.slice(0, 90)}`)
    if (r.width > 1 && !b.closest('.strip, .chips-top, .rounds, .hits, .pictures') && (r.left < -1 || r.right > W + 1) && r.bottom > 0) bad.push(`over the edge: ${name.slice(0, 30)} ${Math.round(r.left)}..${Math.round(r.right)} of ${W}`)
    if (b.tagName === 'A' && b.target && !/^(https:\/\/|tel:)|\/about\.html$/.test(b.href)) bad.push(`bad link: ${b.href}`)
  }
  for (const img of document.images) if (img.checkVisibility() && img.complete && !img.naturalWidth && img.src) bad.push(`broken picture ${img.src.slice(0, 80)}`)
  if (document.documentElement.scrollWidth > W + 1) bad.push(`the page is ${document.documentElement.scrollWidth} wide`)
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id), twice = ids.filter((x, i) => ids.indexOf(x) !== i && !/^mu-|^list/.test(x)); if (twice.length) bad.push(`ids twice: ${twice.slice(0, 3)}`)
  const odd = document.body.innerText.match(/.{0,30}(undefined|\[object|NaN|\(\s*[;,)]).{0,20}/); if (odd) bad.push(`odd word: ${odd[0]}`)
  return bad
}

// ── the tests ──
const tests = []
const add = (name, site, size, run, more = {}) => tests.push({ name: `${site} ${size} ${name}`, site, size, run, ...more })
for (const site of ['google', 'apple']) for (const size of ['wide', 'phone']) for (const [state, code] of Object.entries({ ...STATES, ...MORE[site], ...(size === 'phone' && UP) })) add(`buttons: ${state}`, site, size, async (t) => {
  await t.js(`${START}; ${code}`); await wait(600)
  await t.js('for (let i = 0; i < 40 && app.map.isMoving(); i++) await wait(100)') // some buttons only stay from near: while the map still flies, it is not decided
  for (const f of await t.page.evaluate(faults)) t.fail(f)
  const buttons = await t.page.evaluate(seen)
  t.ok(buttons.length > 0, 'there are buttons')
  for (let b of buttons) {
    // every button from the same start
    if (t.dirty) { await t.js("document.querySelectorAll('dialog').forEach((d) => d.close()); document.body.classList.contains('folded') && document.querySelector('[data-do=fold]').click(); document.body.classList.contains('looking') && document.querySelector('[data-do=unlook]').click(); app.tools.stop(); app.layers.set({kind:'standard',terrain:false,transit:false,bike:false,street:false,globe:false}); document.activeElement?.blur(); document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))"); await wait(t.touch ? 380 : 150); await t.js(`${START}; ${code}`); await wait(t.touch ? 520 : 350)
      // a slow machine still draws the page: a button is only gone when it does not come for three seconds
      let again; for (let i = 0; i < 20 && !again; i++) { if (i) await wait(150); again = (await t.page.evaluate(seen)).find((x) => x.key === b.key); if (/^(again|north|shut|back)$/.test(b.do)) break }
      b = again ?? { ...b, gone: true } }
    if (b.gone) { if (!/^(again|north|shut|back)$/.test(b.do)) t.fail(`${b.do ?? 'button'} "${b.name}" is gone`); continue }
    const spot = await t.page.evaluate(async ({ n }) => {
      const b = document.querySelector(`[data-test="${n}"]`)
      if (!b) return null
      if (b.hidden) return { hid: true }
      b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
      await glided() // a button that still glides to its place is pressed when it is there
      if (b.hidden) return { hid: true } // the site takes it away itself, once the map has come to rest
      const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y)
      return { x, y, below: !!b.closest('.panel') && document.querySelector('.panel').dataset.level === 'peek' && (y > innerHeight - 4 || !b.contains(top)), free: b.contains(top), under: !b.closest('.panel') && !!top?.closest('.panel') && document.querySelector('.panel').dataset.level === 'full', over: top && `${top.tagName}.${top.className?.baseVal ?? top.className}`.slice(0, 60) }
    }, b)
    if (!spot) { t.fail(`${b.do ?? 'button'} "${b.name}" is gone`); t.dirty = true; continue }
    if (spot.hid || spot.under || spot.below) continue // the sheet lies over the whole map, or is pulled down so that its content is below the window
    if (!spot.free) { t.fail(`${b.do} "${b.name}" lies under ${spot.over}`); continue }
    const before = await t.page.evaluate(signature)
    await (t.touch ? t.page.touchscreen.tap(spot.x, spot.y) : t.page.mouse.click(spot.x, spot.y))
    let changed = false
    for (let i = 0; i < 12 && !changed; i++) { await wait(80); changed = (await t.page.evaluate(signature)) !== before }
    t.ok(changed || b.on, `${b.do ?? 'button'} "${b.name}" does something`)
    t.dirty = true
  }
})
const FIELD = { google: '.search input', apple: '.field input' }, SEARCH = { google: '', apple: "document.querySelector('.nav [data-page=search]').click()" } // Apple's field stands on a page of its own
for (const site of ['google', 'apple']) {
  add('typing, arrows, Escape', site, 'wide', async (t) => {
    await t.js(SEARCH[site]); await t.type(FIELD[site], 'acrop'); await t.until("document.querySelectorAll('.hit').length > 4 && document.querySelector('.hit').textContent.includes('Acropolis of Athens')", 'suggestions come, the Acropolis first')
    if (site === 'google') t.ok(await t.js("const rows = document.querySelectorAll('.hit'), shown = (q) => document.querySelector(q).checkVisibility(); return rows.length === 5 && rows[0].offsetHeight === 46 && shown('.search .to') && !shown('.search .clear')"), 'five rows as on the real page, the arrow for directions stays')
    await t.key('ArrowDown'); await t.key('ArrowDown'); t.ok(await t.js("return document.querySelector('.hit[aria-selected=true]')?.textContent.includes('Acropolis Museum')"), 'the museum comes second')
    await t.key('Enter'); await t.until("app.place?.name === 'Acropolis Museum'", 'Enter opens it')
    await t.js(`app.home(); ${SEARCH[site]}`); await t.type(FIELD[site], 'cof'); await t.key('Escape'); t.ok(await t.js("return !document.querySelector('.hit')?.checkVisibility()"), 'Escape closes the list')
  })
  add('free text, a kind in words', site, 'wide', async (t) => {
    await t.js(SEARCH[site]); await t.type(FIELD[site], 'museums'); await t.key('Enter'); await t.until("app.results?.group === 'museum' && app.results.places.length > 3", 'museums are found')
    await t.js(`app.home(); ${SEARCH[site]}`); await t.type(FIELD[site], 'White Tower'); await t.key('Enter'); await t.until("app.place?.name === 'White Tower'", 'a landmark far away opens')
    await t.js(`app.home(); ${SEARCH[site]}`); await t.until('!app.map.isMoving()', 'the map stands still'); await t.type(FIELD[site], 'zzqqxx'); await t.key('Enter'); await t.until("app.results?.state === 'none' && /Nothing|No Results|not found/i.test(document.querySelector('.panel').innerText)", 'nothing found is said')
  })
  add('cities, countries, streets, addresses', site, 'wide', async (t) => {
    const first = (what) => `document.querySelector('.hit')?.textContent.includes(${JSON.stringify(what)})`, type = async (text) => { await t.js(`app.home(); ${SEARCH[site]}`); await t.type(FIELD[site], text) }
    await type('new yo'); await t.until(first('New York City'), 'a city comes while one types'); t.ok(await t.js("return !performance.getEntriesByType('resource').some((e) => /new.{0,3}yo/i.test(decodeURIComponent(e.name)))"), 'nothing that is typed leaves the browser')
    await t.key('ArrowDown'); await t.key('Enter'); await t.until("app.place?.name === 'New York City' && app.place.about && !app.map.isMoving() && app.sees(app.place.at) && app.map.getZoom() > 8 && app.map.getZoom() < 13", 'it opens with a text, and all of it is seen')
    await type('japan'); await t.key('Enter'); await t.until("app.place?.name === 'Japan' && !app.map.isMoving() && app.map.getZoom() > 3 && app.map.getZoom() < 7", 'a whole country is seen')
    await type('Ermou 40, Athens'); await t.key('Enter'); await t.until("app.place?.name === 'Ermou 40' && app.place.label === 'Address' && !app.map.isMoving() && app.sees(app.place.at)", 'an address is found')
    // streets come out of the map itself: also of a part of the town that it is only just loading, and written as it writes them, whatever the letters on the spot
    // Karneadou lies past the edge, a word may be shortened, and a board in the Rue Saint-Antoine is called like the street and must not take its place
    for (const [at, typed, street] of [[[23.73, 37.9765], 'ermou', 'Ermou'], [[23.73, 37.9765], 'karneadou', 'Karneadou'], [[2.3525, 48.8566], 'rue de riv', 'Rue de Rivoli'], [[2.3525, 48.8566], 'rue saint-ant', 'Rue Saint-Antoine'], [[23.73, 37.9765], 'vas. sof', 'Vasilissis Sofias']]) {
      await t.js(`app.home(); app.map.jumpTo({ center: ${JSON.stringify(at)}, zoom: 16 })`); await type(typed)
      await t.until(`[...document.querySelectorAll('.hit small')].some((s) => !/board|stop|station/i.test(s.textContent) && s.previousElementSibling.textContent.trim().toLowerCase() === ${JSON.stringify(street.toLowerCase())})`, `${street}, a street of this part of the town`)
    }
    for (const [typed, name] of [['sacre coeur', 'Sacré-Cœur'], ['st pauls', "St Paul's Cathedral"]]) { await type(typed); await t.until(first(name), `${typed} is ${name}`) }
    // Oxford Street joins the list late, as from a map that is still loading: the row somebody has chosen by then stays chosen
    const chosen = "document.querySelector('.hit[aria-selected=true] small')?.previousElementSibling.textContent.trim()"
    await t.js("app.home(); app.map.jumpTo({ center: [-0.1419, 51.5152], zoom: 16 }); await app.settled(9000); app.map.loaded = () => false; app.map.querySourceFeatures = () => []"); await type('oxford'); await t.until(first('Oxford'), 'the town comes at once'); await t.key('ArrowDown')
    const name = await t.js(`return ${chosen}`)
    await t.js("delete app.map.loaded; delete app.map.querySourceFeatures; await wait(700)"); t.ok(name && (await t.js(`return ${chosen}`)) === name, 'a chosen row stays chosen when a street joins late')
    await t.key('Enter'); await t.until(`app.place?.name === ${JSON.stringify(name)}`, 'and Enter opens it')
    // a street that nothing else is called like: while the map loads, the list says that it is looking, not that there is nothing
    await t.js("app.home(); app.map.jumpTo({ center: [23.73, 37.9765], zoom: 16 }); await app.settled(9000); app.map.loaded = () => false; app.map.querySourceFeatures = () => []"); await type('karneadou'); await wait(900)
    const says = "document.querySelector('[role=listbox]:not([hidden])')?.innerText"; t.ok(await t.js(`return /Searching/.test(${says})`), 'the list is still looking while the streets load')
    await t.js('delete app.map.querySourceFeatures; app.map.fire("sourcedata", { sourceId: "osm", tile: {} })'); await t.until(first('Karneadou'), 'the street comes with its part of the town, before the whole map is there')
    await t.js("app.map.querySourceFeatures = () => []"); await type('karneadouz'); await wait(900); t.ok(await t.js(`return /Searching/.test(${says})`), 'a name nobody has: still looking'); await t.js('delete app.map.loaded; delete app.map.querySourceFeatures'); await t.until(`/Nothing|No Results/.test(${says})`, 'and at the end the list says that there is nothing')
    await t.js(`app.setLang('el'); ${SEARCH[site]}`); await type('λονδ'); await t.until(first('Λονδίνο'), 'the same in Greek')
  })
  add('a kind of place from far away', site, 'wide', async (t) => {
    await t.js("app.map.jumpTo({ center: [23.73, 37.98], zoom: 11 }); await app.settled(9000); app.search('', { group: 'museum' })"); await t.until("app.results?.state === 'ready' && app.results.shown.length > 5 && app.results.shown.every((p) => p.name && p.metres < 45000)", 'museums of the whole town')
  })
  add('links and the back button', site, 'wide', async (t) => {
    await t.js(STATES.place); const link = await t.js('return app.link()')
    await t.js(STATES.trip); const way = await t.js('return location.href')
    await t.js('history.back()'); await t.until("app.place?.name === 'Acropolis Museum'", 'back opens the place again')
    await t.open(link); await t.until("app.place?.name === 'Acropolis Museum'", 'the link opens the place')
    await t.open(way); await t.until("app.tripOn && app.trip.routes.length", 'the link opens the way')
    t.ok(await t.js("return document.title.includes('Syntagma Square to Acropolis Museum')"), 'the title says where to')
  })
  add('saved places stay', site, 'wide', async (t) => {
    await t.js(STATES.place); await t.click('[data-do=save]'); if (site === 'google') { await wait(200); await t.click('[data-l=want]') }
    await t.until('app.saved.all().length === 1', 'it is saved'); await t.open(t.url); t.ok(await t.js("return app.saved.all()[0]?.name === 'Acropolis Museum'"), 'also after loading again')
    t.ok(await t.js("return app.recents.all()[0]?.name === 'Acropolis Museum'"), 'and it is in the recents')
  })
  add('a button that is made anew while someone presses it', site, 'wide', async (t) => {
    await t.js(STATES.place); await t.js("window.opened = 0; app.on('trip', (_, what) => { if (what === 'open') opened++ })"); await t.page.mouse.move(...(await t.js("const r = document.querySelector('.panel [data-do=ways]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]")))
    await t.page.mouse.down(); t.ok(await t.js("const b = document.querySelector('.panel [data-do=ways]'); app.emit('place', app.place, {}); return !b.isConnected"), 'the card is made anew meanwhile'); await t.page.mouse.up(); await wait(300); t.ok((await t.js('return opened')) === 1, 'the click counts, and once')
  })
  add('typing a stop while the ways arrive', site, 'wide', async (t) => {
    const ways = "document.querySelector('.under')?.checkVisibility()", list = "[...document.querySelectorAll('.trip-hits > *')].some((e) => e.checkVisibility())"
    await t.js(`app.directions({from:${FROM},to:${TO},mode:'car'})`); await t.until("app.trip.state === 'ready' && document.querySelector('.way')?.checkVisibility()", 'the ways stand in the panel'); t.ok(await t.js(`return ${ways} && !${list}`), 'and no list of places')
    await t.type(".stop input[data-i='1']", 'zap'); await t.until(list, 'the list of places'); t.ok(!(await t.js(`return ${ways}`)), 'it takes the place of the ways'); await t.js("app.trip.setMode('car'); await until(() => app.trip.state === 'ready')"); await wait(400)
    t.ok(await t.js("const f = document.activeElement; return f.dataset.i === '1' && f.value === 'zap' && f.selectionStart === 3"), 'the ways are made anew: one types on'); await t.page.keyboard.type('peion', { delay: 25 }); await t.until("document.activeElement.value === 'zappeion' && " + list, 'and finds'); t.ok(!(await t.js(`return ${ways}`)), 'still no ways under the list')
    await t.key('Escape'); await t.until(`${ways} && !${list}`, 'Escape brings the ways back'); await t.js('app.home()'); await wait(300); await t.js("app.directions({mode:'car'})"); await wait(300)
    t.ok(await t.js(`return ${site === 'google' ? `${list} && document.activeElement.dataset.i === '0'` : `!${list}`}`), site === 'google' ? 'without places the first field waits for one' : 'without places nothing covers the page')
  })
  add('directions: swap, stops, avoid', site, 'wide', async (t) => {
    await t.js(STATES.trip); const first = await t.js('return app.trip.route.min')
    t.ok(first > 1 && first < 15, `the drive takes ${first} min`)
    await t.until("app.map.getPitch() === 0 && !!document.querySelector('.mu-call')", 'the map is flat and has the time on it')
    if (site === 'google') await t.click('[data-do=swap]'); else await t.js('app.trip.turnRound()')
    await t.until("app.trip.stops[0].name === 'Acropolis Museum' && app.trip.state === 'ready'", 'the way back is found')
    await t.js("app.trip.add()"); await wait(300); t.ok(await t.js("return document.querySelectorAll('.stop input').length === 3"), 'there is room for a third place')
    await t.type(".stop input[data-i='2']", 'zappeion'); await t.until("document.querySelectorAll('.stop-hits .hit, .trip-hits .hit').length > 0", 'suggestions for the stop'); await t.key('ArrowDown'); await t.key('Enter')
    await t.until("app.trip.complete && app.trip.state === 'ready'", 'a way over three places')
    await t.js("document.querySelectorAll('.stop [data-drag]')[2].focus()"); await t.key('ArrowUp'); await t.until("/zappeion/i.test(app.trip.stops[1].name)", 'the arrow keys move a stop')
    await t.until("app.trip.state === 'ready'", 'the new order is found'); await t.js("app.trip.drop(1)"); await t.until("app.trip.stops.length === 2 && app.trip.state === 'ready'", 'a stop can go')
    await t.js("app.trip.setAvoid(['tolls'])"); await t.until("app.trip.avoid.has('tolls') && app.trip.state === 'ready'", 'a way without tolls')
    await t.js("app.trip.setMode('walk')"); await t.until("app.trip.mode === 'walk' && app.trip.state === 'ready' && app.trip.route.min > 10", 'on foot it takes longer')
    await t.js('app.home()'); t.ok(await t.js("return !document.querySelector('.mu-call, .mu-stop') && !app.map.getSource('mu-routes')"), 'nothing of it stays on the map')
  })
  add('dark, Greek, miles', site, 'wide', async (t) => {
    await t.js("app.setTheme('dark')"); await t.until("document.documentElement.dataset.theme === 'dark'", 'the page is dark'); await wait(700)
    t.ok(await t.js("const [r,g,b] = getComputedStyle(document.querySelector('.rail, .side')).backgroundColor.match(/\\d+/g); return +r + +g + +b < 200"), 'the bar at the left too')
    await t.js(STATES.trip); await t.js("app.setUnits('miles')"); await wait(300); t.ok(await t.js("return /\\d mi\\b/.test(document.querySelector('.panel').innerText)"), 'distances in miles')
    await t.js("app.setLang('el')"); await wait(600); await t.js("app.search('parthenon')"); await t.until("/Παρθενών/.test(app.place?.name ?? '')", 'Greek names'); await t.js("app.setTheme('light')"); await t.until("document.documentElement.dataset.theme === 'light'", 'and light again')
  })
  add('kinds of map and layers', site, 'wide', async (t) => {
    await t.js("app.layers.set({kind:'hybrid'})"); await wait(500); t.ok(await t.js("return !!app.map.getLayer('site-photo-0')"), 'pictures from above')
    await t.js("app.layers.set({kind:'standard',transit:true,bike:true,street:true})"); await wait(700); t.ok(await t.js("return !app.map.getLayer('site-photo-0') && !!app.map.getLayer('site-rail') && !!app.map.getLayer('site-bike') && !!app.map.getLayer('site-street-line')"), 'trains, cycle ways and street photos')
    await t.js("app.setTheme('dark')"); await wait(1500); t.ok(await t.js("return !!app.map.getLayer('site-rail') && !!app.map.getLayer('site-street-line')"), 'they stay when it gets dark')
    await t.js("app.layers.set({globe:true})"); await wait(300); t.ok(await t.js("return app.map.getProjection()?.type === 'globe'"), 'the globe')
  })
  add('street photos', site, 'wide', async (t) => {
    const was = await t.js('return app.map.getContainer().clientWidth')
    await t.js("document.querySelector('.look, .bottom-right [data-do=look]').click()"); await t.until("!document.querySelector('.street').hidden && document.querySelector('.street-by')", 'a photo opens', 25000)
    t.ok(await t.js("return document.body.dataset.size === 'wide'"), 'the page keeps its size')
    // the photos of one drive have the same maker and day: another photo is another picture or another place
    const shown = () => t.js("return [document.querySelector('.street-by').textContent, document.querySelector('.street-photo')?.src, document.querySelector('.street-dot').closest('.maplibregl-marker').style.transform].join()")
    if (await t.js("return !!document.querySelector('.round.next')")) { const a = await shown(); await t.js("document.querySelector('.round.next').click()"); let other = false; for (let i = 0; i < 250 && !other; i++) { await wait(100); other = (await shown().catch(() => a)) !== a } t.ok(other, 'the next photo comes') }
    await t.js("document.querySelector('[data-do=unlook]').click()"); await wait(400); t.ok(await t.js("return document.querySelector('.street').hidden"), 'it closes'); t.ok(await t.js('return app.map.getContainer().clientWidth') === was, 'and the map has its size again')
  })
  add('from a file, wide to phone and back', site, 'wide', async (t) => {
    await t.open(pathToFileURL(path.join(dist, `${site}-style/index.html`)).href)
    await t.js(STATES.place); await t.page.setViewport(SIZES.phone); await wait(900); t.ok(await t.js("return document.body.dataset.size === 'phone' && /Acropolis Museum/.test(document.querySelector('.panel').innerText)"), 'the place moves into the sheet')
    for (const f of await t.page.evaluate(faults)) t.fail(f)
    await t.page.setViewport(SIZES.wide); await wait(900); t.ok(await t.js("return document.body.dataset.size === 'wide' && /Acropolis Museum/.test(document.querySelector('.panel').innerText)"), 'and back'); for (const f of await t.page.evaluate(faults)) t.fail(f)
  })
  add('sheet pulled with the finger', site, 'phone', async (t) => {
    await t.js(STATES.results); await wait(500); const h = () => t.js("return document.querySelector('.panel').offsetHeight"), a = await h(), y = 844 - a + 8
    await t.page.touchscreen.touchStart(195, y); for (let i = 1; i <= 8; i++) { await t.page.touchscreen.touchMove(195, y - i * 40); await wait(16) } await t.page.touchscreen.touchEnd(); await wait(600); const b = await h(); t.ok(b > a + 100, `it goes up (${a} to ${b})`)
    for (const f of await t.page.evaluate(faults)) t.fail(f)
  })
  add('inside another page', site, 'wide', async (t) => {
    await t.page.goto(`${home}/outside?${encodeURIComponent(`/${site}-style/#@37.96890,23.72850,16z/place/Acropolis+Museum/37.96844,23.72852/L-acropolismuseum`)}`)
    let f; for (let i = 0; i < 250 && !f; i++) { await wait(100); f = t.page.frames().find((x) => x.url().includes(`${site}-style/#`)); if (f && !(await f.evaluate("globalThis.app?.place?.name === 'Acropolis Museum' && app.map.isStyleLoaded() && !app.map.isMoving()").catch(() => false))) f = null }
    t.ok(!!f, 'the map comes with its place'); if (!f) return
    await wait(600); const zoom = () => f.evaluate('app.map.getZoom()'), before = await zoom(); await t.page.mouse.move(300, 200); await t.page.mouse.wheel({ deltaY: 300 }); await wait(900)
    t.ok(await zoom() === before && await t.page.evaluate('scrollY') > 100, `the wheel moves the page around it, not the map (${await t.page.evaluate('scrollY')})`)
    t.ok(await f.evaluate("innerHeight - document.querySelector('.panel').offsetHeight > 230 && [...document.querySelectorAll('.panel h1')].some((e) => e.checkVisibility())"), 'most of it is map, with the name below')
  })
  add('panels folded and back', site, 'wide', async (t) => {
    const free = () => t.js("await glided(); const b = document.querySelector('.look, .thumb'), r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))")
    await t.js(STATES.results); await wait(500); t.ok(await free(), 'the button at the corner of the map is free')
    for (const when of ['folded', 'unfolded']) { await t.js("document.querySelector('.fold').click()"); await wait(500); t.ok(await free(), `also ${when}`) }
    if (site === 'google') t.ok(await t.js("const i = getComputedStyle(document.querySelector('.credits .mu-scale i')); return i.borderBottomStyle === 'solid' && parseFloat(i.width) > 20"), 'the scale has its line')
  })
  for (const size of ['wide', 'phone']) add('both ends of a way can be seen', site, size, async (t) => {
    await t.js(`${TRIP}; await wait(300); await app.settled(9000)`); await wait(300)
    const ends = await t.js("return [...document.querySelectorAll('.mu-stop, .mu-pin[data-end]')].map((e) => { const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, over = document.elementsFromPoint(x, y).find((o) => !o.closest('.maplibregl-map')); return { x: Math.round(x), y: Math.round(y), over: over && over !== document.body && over !== document.documentElement ? `${over.tagName}.${over.className}` : '', cut: [...e.querySelectorAll('.mu-stop-name')].filter((n) => { const b = n.getBoundingClientRect(); return b.left < 0 || b.right > innerWidth }).map((n) => n.textContent)[0] } })")
    t.ok(ends.length === 2, `both ends are there (${ends.length})`); for (const e of ends) { t.ok(!e.over && e.x > 0 && e.x < SIZES[size].width && e.y > 0, `an end at ${e.x},${e.y} lies under ${e.over}`); t.ok(!e.cut, `the name ${e.cut} is cut at the edge`) }
  })
  for (const size of ['wide', 'phone']) add('a landmark in 3D', site, size, async (t) => {
    await t.js("app.home(); app.search('parthenon'); await until(() => app.place?.landmark === 'parthenon'); await app.settled(9000)")
    if (site === 'google') {
      t.ok(await t.js("return app.map.getPitch() === 0 && !!app.map.getLayer('landmark-drawings') && !app.map.getLayer('landmarks')"), 'the map is flat and has drawings')
      t.ok(await t.js("return document.querySelector('.mu-pin')?.textContent.includes('Parthenon')"), 'a pin with the name marks it'); await t.js("document.querySelector('[data-do=stand]').click()")
    }
    await t.until("app.map.getPitch() > 40 && !app.map.isMoving() && !!app.map.getLayer('landmarks') && !!document.querySelector('script[src*=\"parthenon.model\"]')", 'the map is tilted and the model is there')
    await t.until(`[...document.querySelectorAll('.landmark-sign.on')].some((e) => e.innerText.trim() === '${site === 'google' ? 'Parthenon' : 'PARTHENON'}')`, 'its name stands over it'); t.ok(await t.js("return !document.querySelector('.mu-pin')"), 'no pin stands in the model')
    if (site === 'google') { await t.js("document.querySelector('[data-do=north]').click()"); await t.until("app.map.getPitch() === 0 && !!app.map.getLayer('landmark-drawings') && !!document.querySelector('.mu-pin')", 'the compass leads back to the flat map') }
  })
  add('a place opened while the list still loads', site, 'wide', async (t) => {
    await t.js("app.search('', {group:'cafe'}); app.open(app.live.fromLandmark(marks.find((l) => l.id === 'parthenon')), {fly:false}); await wait(300); app.close()")
    await t.until("app.results?.state === 'ready' && app.results.shown.length > 3", 'the list comes after all'); await wait(300); t.ok(await t.js("return document.querySelectorAll('[data-do=result]').length > 3"), 'and is shown')
  })
  add('the pins stay while the list is made anew', site, 'wide', async (t) => {
    await t.js(STATES.results); const least = await t.js("let least = 1e9; const count = () => { least = Math.min(least, document.querySelectorAll('.mu-pin').length) }, watch = setInterval(count, 4); app.search('', {group:'cafe', stay:true}); count(); await until(() => app.results.state === 'ready' && !app.results.knowing); clearInterval(watch); return least")
    t.ok(least > 3, `at least ${least} pins all the time`)
  })
  for (const state of ['home', 'results', 'place', 'trip', 'steps']) add(`824 wide: ${state}`, site, 'narrow', async (t) => { await t.js(STATES[state]); await wait(500); for (const f of await t.page.evaluate(faults)) t.fail(f); t.ok(true, 'fits') })
}
for (const site of ['google', 'apple']) add('few places in sight: also those around', site, 'wide', async (t) => {
  await t.js("app.map.jumpTo({ center: [23.7285, 37.9685], zoom: 19, pitch: 50, bearing: 20 }); await app.settled(9000); app.search('', { group: 'cafe' })")
  await t.until("app.results?.state === 'ready' && !app.map.isMoving() && app.map.getPitch() === 0", 'the map goes further away and flat')
  await t.js('await app.settled(9000)'); t.ok(await t.js("const order = app.map.getLayersOrder(), rooms = order.findLastIndex((id) => id.startsWith('mu-room-')); return rooms > Math.max(order.indexOf('landmark-drawings'), order.indexOf('landmark-names'))"), 'names of landmarks keep away from the pins')
  t.ok(await t.js("return app.results.shown.filter((p) => app.sees(p.at)).length >= 5"), 'at least five are in sight'); t.ok(await t.js("return document.querySelectorAll('.mu-pin, .mu-pin-dot').length >= 5"), 'and have pins')
})
for (const site of ['google', 'apple']) add('printing, also where a window cannot', site, 'wide', async (t) => {
  await t.js(STATES.steps); await t.js("document.querySelector('[data-do=print]').click()"); await t.until('notes.printed === 1', 'it prints'); await wait(1000)
  t.ok(await t.js("return !document.querySelector('.on-paper') && !/cannot print/.test(document.body.innerText)"), 'and leaves nothing behind')
  await t.js("window.print = () => {}; document.querySelector('[data-do=print]').click()"); await t.until("/cannot print/.test(document.body.innerText) && !document.querySelector('.on-paper')", 'a window without printing says so')
})
// Anyone can write into the open data. Here every word of every answer tries to become a part of the page.
const EVIL = '"><img src=x onerror=hacked=1><script>hacked=1</script>\'', evil = JSON.stringify(EVIL)
for (const site of ['google', 'apple']) for (const size of ['wide', 'phone']) add('words that want to be a script', site, size, async (t) => {
  const clean = async (where) => { await wait(700); t.ok(await t.js("return !window.hacked && !document.querySelector('img[src=x], [onerror], body script') && ![...document.links].some((a) => /^javascript/i.test(a.href))"), `${where} stays clean`) }
  for (const state of ['results', 'place', 'cafe', 'pin', 'trip', 'steps', 'guide']) { await t.js(`${START}; ${STATES[state]}`).catch(() => {}); await clean(state) }
  await t.js(`app.home(); app.open({ name: ${evil}, local: ${evil}, kind: 'cafe', label: ${evil}, address: ${evil}, area: ${evil}, website: 'javascript:hacked=1', phone: ${evil}, hours: ${evil}, about: ${evil}, at: [23.73, 37.973], photos: [{ src: ${evil}, title: ${evil}, by: ${evil}, licence: ${evil}, page: 'https://x.org' }] }, { fly: false })`); await clean('a place')
  await t.js(`document.querySelector('[data-do=save]')?.click(); await wait(200); document.querySelector('[data-l=want]')?.click(); app.home(); app.search(${evil})`); await clean('recents and search')
  await t.open(`${t.url}#@37.9728,23.7278,14z/place/${encodeURIComponent(EVIL)}/37.97300,23.73000`); await clean('a link')
  t.ok(await t.js(`return document.body.innerText.includes('onerror=hacked')`), 'the words are shown as words')
}, { spoil: true })
// A phone in a lift: what the map is made of (where the tiles are, each tile, each landmark, each list of names) gets lost
const TILES = /^https:\/\/tiles\.openfreemap\.org\/planet/, OURS = /\/(landmarks|places)\/[^/]+\.js$/
const drawn = "app.map.getSource('osm').tiles && app.map.areTilesLoaded() && app.map.queryRenderedFeatures().filter((f) => f.source === 'osm').length > 200"
const whole = 'app.map.style.tileManagers.osm._inViewTiles.getAllTiles().every((tile) => tile.state === "loaded")'
const firstOnly = () => { const had = new Set(); return (url) => { if (!(TILES.test(url) || OURS.test(url)) || had.has(url)) return false; had.add(url); return true } }
const nTimes = (n) => () => { let left = n; return (url) => /planet$/.test(url) && left-- > 0 }
for (const site of ['google', 'apple']) {
  add('every first answer gets lost', site, 'wide', async (t) => {
    await t.until(drawn, 'the map comes all the same', 12000); await t.until(whole, 'with every tile', 12000)
    await t.js(SEARCH[site]); await t.type(FIELD[site], 'acrop'); await t.until("document.querySelector('.hit')?.textContent.includes('Acropolis of Athens')", 'suggestions come too')
    const said = []; t.page.on('console', (m) => said.push(m.text()))
    await t.js("app.home(); await app.see3d('parthenon')"); await t.until("app.map.getPitch() > 40 && !app.map.isMoving() && document.querySelectorAll('script[src*=\"parthenon.model\"]').length === 2", 'and the landmark in 3D'); await wait(1500)
    t.ok(!said.some((s) => /no \.\/landmarks/.test(s)), `no landmark is given up: ${said.filter((s) => /no \./.test(s))[0]}`); t.ok(await t.js("return !document.querySelector('.say')"), 'nobody is told about it')
  }, { lose: firstOnly })
  add('the map server is away for a while', site, 'phone', async (t) => {
    await t.until("/not loading. Trying again/.test(document.querySelector('.say')?.textContent)", 'the page says so', 12000); await t.until(drawn, 'the map comes when the server is back', 20000)
  }, { lose: nTimes(3) })
  add('the network is gone and comes back', site, 'phone', async (t) => {
    const go = (center) => t.js(`app.map.jumpTo({ center: [${center}], zoom: 14 })`)
    await t.js('await app.settled(9000)'); t.state.gone = true; await go('22.9486, 40.6264'); await wait(5000); t.ok(!(await t.js(`return ${whole}`)), 'the map is not complete there')
    await go('-74.0060, 40.7128'); await wait(9000); t.state.gone = false; t.state.asked = 0; await t.js("dispatchEvent(new Event('online'))"); await wait(700)
    t.ok(t.state.asked > 0, 'it is asked for at once when the network is back'); await t.until(whole, 'and comes', 20000)
    await go('22.9486, 40.6264'); await wait(300); await t.until(whole, 'also where one was before', 20000); t.ok(await t.js(`return ${drawn}`), 'with streets')
  }, { lose: (state) => (url) => { if (!TILES.test(url)) return false; state.asked++; return state.gone } })
}
for (const site of ['google', 'apple']) add('a phone takes the graphics memory away', site, 'phone', async (t) => {
  const said = [], hidden = () => t.js('return hidden()'); t.page.on('console', (m) => said.push(m.text()))
  await t.until("!!(app.map.getLayer('landmark-drawings') ?? app.map.getLayer('landmark-names'))", 'the landmarks are there'); const before = await hidden()
  await t.js(`app.layers.set({ transit: true }); ${STATES.trip}; await app.settled(9000)`); t.ok(await hidden() !== before, 'the names of both ends step back')
  await t.js("const c = app.map.getCanvas(), gl = c.getContext('webgl2') ?? c.getContext('webgl'); window.memory = gl.getExtension('WEBGL_lose_context'); memory.loseContext()"); await t.until('!app.map.style', 'the map is gone')
  await t.js('memory.restoreContext()'); await t.until("app.map.isStyleLoaded() && app.map.areTilesLoaded() && app.map.getLayer('site-rail') && app.map.queryRenderedFeatures({ layers: ['mu-routes-on'] }).length", 'it comes back with the way and the trains', 20000)
  t.ok(!said.some((s) => /already exists/.test(s)), 'nothing is put there twice'); await t.js("app.home(); app.layers.set({ transit: false }); await app.settled(9000)")
  t.ok(await t.js("return !app.map.getSource('mu-routes') && !app.map.getLayer('site-rail')"), 'both can be closed'); t.ok(await hidden() === before, 'and every name of the map is there again')
})
// What steps back while a place or a way is open comes back when it is closed, whatever the landmarks did to the same layers meanwhile
for (const site of ['google', 'apple']) add('names and signs step back and return', site, 'wide', async (t) => {
  await t.until("!!(app.map.getLayer('landmark-drawings') ?? app.map.getLayer('landmark-names'))", 'the landmarks are there'); await t.js(`${START}; await app.settled(9000)`); const same = `hidden() === ${JSON.stringify(await t.js('return hidden()'))}`
  await t.js(`app.directions({ from: ${FROM}, to: { ...${TO}, landmark: 'acropolismuseum' }, mode: 'car' }); await until(() => app.trip.state === 'ready')`); t.ok(await t.js("return JSON.stringify(app.map.getFilter('landmark-pins')).includes('landmark|acropolismuseum|light')"), 'the sign at the end of a way steps back')
  await t.js(`${START}; await app.settled(9000)`); await t.until(same, 'a way to a landmark, closed: its sign is back')
  await t.js(STATES.cafe); const own = `JSON.stringify(app.map.getFilter('place-pins')).includes(JSON.stringify(app.place.name))`; t.ok(await t.js(`return ${own}`), 'the name of an open place steps back')
  for (const at of ['22.95, 40.63', '-0.12, 51.5', '23.72, 37.98', '2.2945, 48.8584']) { await t.js(`app.map.jumpTo({ center: [${at}], zoom: 12.5 })`); await wait(250); t.ok(await t.js(`return ${own}`), `it stays back at ${at}`) }
  await t.js('app.home()'); await wait(400); t.ok(await t.js("return JSON.stringify(app.map.getFilter('place-pins')).includes('Eiffel Tower')"), 'closed in Paris: no landmark has a twin there'); await t.js(`${START}; await app.settled(9000)`); await t.until(same, 'back in Athens all is as before')
})
// The smallest chance a browser has: no graphics, no scripts
for (const site of ['google', 'apple']) for (const size of ['wide', 'phone']) add('a browser that cannot draw', site, size, async (t) => {
  await t.page.evaluateOnNewDocument(() => { const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...more) { return /webgl/.test(kind) ? null : real.call(this, kind, ...more) } })
  await t.page.goto('about:blank'); await t.page.goto(`${t.url}#@40.62640,22.94860,14z`); const text = await t.js("return document.body.innerText")
  t.ok(/can’t draw the map/.test(text) && /WebGL/.test(text), 'without graphics the page says why it is empty'); t.ok(await t.js("return document.links.length === 1 && document.links[0].href === 'https://www.openstreetmap.org/#map=15/40.62640/22.94860'"), 'and leads to the same place on another map')
  t.ok(await t.js("const p = document.querySelector('main'), r = p.lastElementChild.getBoundingClientRect(); return document.documentElement.scrollWidth <= innerWidth && r.bottom < innerHeight && p.firstElementChild.getBoundingClientRect().top > 0"), 'it fits')
  await t.page.setJavaScriptEnabled(false); await t.page.goto('about:blank'); await t.page.goto(t.url); t.ok(await t.page.$eval('noscript', (e) => e.checkVisibility() && /needs JavaScript/.test(e.innerText)), 'without scripts too')
}, { expected: /webgl/i }) // MapLibre's own complaint
for (const site of ['google', 'apple']) add('sources and privacy', site, 'wide', async (t) => {
  const there = await t.js("const a = [...document.querySelectorAll('.credits a')].find((a) => a.textContent === 'Privacy'); return a?.checkVisibility() && a.href"); t.ok(there, 'the link stands on the map')
  await t.page.goto(there); const links = await t.js("return [...document.links].filter((a) => a.origin === location.origin).map((a) => a.href)")
  for (const link of links) t.ok(await t.js(`return (await fetch('${link}')).ok`), `${link} is there`)
  const own = site === 'google' ? 'Google' : 'Apple', other = site === 'google' ? 'Apple' : 'Google', text = await t.js('return document.body.innerText')
  t.ok(text.includes(`${own} did not make it`) && !text.includes(other) && !/[{}\u2013\u2014]|undefined/.test(text) && links.length === (site === 'google' ? 9 : 7), 'the words are right')
  for (const width of [370, 1300]) { await t.page.setViewport({ width, height: 800 }); t.ok(await t.js('return document.documentElement.scrollWidth <= innerWidth'), `it fits ${width}`) }
})
add('filters, results that follow', 'google', 'wide', async (t) => {
  await t.js(STATES.results); const all = await t.js('return app.results.shown.length'); await t.click('[data-do=hours-filter]'); await wait(200); await t.click('[data-v=now]'); await wait(300)
  const open = await t.js('return app.results.shown.length'); t.ok(open < all, `open now: ${open} of ${all}`); t.ok(await t.js("return document.querySelectorAll('.item').length === app.results.shown.length"), 'the list shows only those')
  await t.click('.foot input'); await t.js("app.map.jumpTo({center:[23.7400,37.9680]})"); await t.until("app.results?.state === 'ready' && Math.abs(app.results.from.center[0] - 23.74) < .004", 'the results follow the map')
})
add('measuring', 'google', 'wide', async (t) => {
  await t.js('app.home(); app.tools.measure()'); await wait(300); await t.page.mouse.click(700, 300); await wait(400); await t.page.mouse.click(900, 420); await wait(500)
  t.ok(await t.js("return /Total distance: \\d/.test(document.querySelector('.tool-card').innerText)"), 'two points give a distance'); t.ok(await t.js('return !app.place'), 'a landmark under the mouse does not open meanwhile'); await t.click('[data-do=end-tool]'); await wait(200); t.ok(await t.js("return document.querySelector('.tool-card').hidden"), 'it closes')
})
add('own lists', 'google', 'wide', async (t) => {
  await t.js(STATES.place); await t.click('[data-do=save]'); await wait(200); await t.click('[data-l=new]'); await wait(300); await t.type('.ask input', 'Summer'); await t.key('Enter'); await t.until("app.saved.all()[0]?.lists?.[0]?.startsWith('own-')", 'a new list with the place in it')
  await t.js("document.querySelector('.rail [data-do=saved]').click()"); await wait(300); t.ok(await t.js("return /Summer\\s*1 place/.test(document.querySelector('.panel').innerText)"), 'it stands under Saved'); await t.js("[...document.querySelectorAll('[data-do=list]')].at(-1).click()"); await wait(300); await t.click('[data-do=drop-list]'); await wait(300); t.ok(await t.js("return !/Summer/.test(document.querySelector('.panel').innerText) && app.saved.all().length === 0"), 'and can go again')
})
add('right click', 'google', 'wide', async (t) => {
  await t.page.mouse.click(800, 420, { button: 'right' }); await wait(300); t.ok(await t.js("return document.querySelectorAll('.menu li').length === 9"), 'nine things to do'); await t.js("[...document.querySelectorAll('.menu button')].find((b) => b.textContent === 'What’s here?').click()"); await t.until("app.place && app.place.name !== 'Dropped pin'", 'the address of the spot')
})

// ── running them ──
const mine = tests.filter((t) => new RegExp(ONLY, 'i').test(t.name)).filter((_, i) => i % +SHARDS === +SHARD - 1), missing = new Set()
const browser = await launch(['--lang=en-US', '--allow-file-access-from-files'])
let passed = 0; const failed = []
async function run({ name, site, size, run: body, spoil, lose, expected }) {
  const context = await browser.createBrowserContext(), began = Date.now(), wrong = []
  await context.overridePermissions(home, ['geolocation'])
  const state = {} // what a test changes while it runs
  const page = await context.newPage(), touch = size === 'phone', url = `${home}/${site}-style/index.html`
  page.on('pageerror', (e) => expected?.test(e.message) || wrong.push(`script error: ${e.message.slice(0, 160)}`))
  page.on('console', (m) => { if (/no action|TypeError|is not a function|Content Security Policy/.test(m.text())) wrong.push(m.text().slice(0, 160)) })
  await replay(page, { missing: spoil ? new Set() : missing, strict: !LIVE || !!spoil, picture: jpeg, spoil: spoil && EVIL, lose: lose?.(state) })
  await page.evaluateOnNewDocument(helpers)
  await page.setViewport({ deviceScaleFactor: 1, ...SIZES[size] })
  await page.setGeolocation({ latitude: 37.9755, longitude: 23.7348 })
  let ok = 0
  // puppeteer's own waiting puts code together in the page, which the rules forbid
  const come = async (code, ms) => { for (const end = Date.now() + ms; ; await wait(80)) { if (await page.evaluate(code).catch(() => false)) return; if (Date.now() > end) throw new Error('did not happen') } }
  const t = {
    page, touch, url, state, dirty: false,
    ok: (yes, what) => { if (yes) ok++; else wrong.push(what) }, fail: (what) => wrong.push(what),
    js: (code) => page.evaluate(`(async () => { ${code} })()`), key: (k) => page.keyboard.press(k),
    click: (s) => page.click(s), type: async (s, text) => { await page.click(s); await page.keyboard.type(text, { delay: 25 }) },
    until: async (code, what, ms = 15000) => { try { await come(code, ms); ok++ } catch { wrong.push(`${what}: did not happen`) } },
    open: async (to) => { await page.goto('about:blank'); await page.goto(to, { waitUntil: 'domcontentloaded' }); await come('globalThis.app?.map.isStyleLoaded()', 30000); await page.evaluate(async () => { window.marks = [{ id: 'parthenon', name: 'Parthenon', local: 'Παρθενώνας', area: 'Athens', at: [23.7266, 37.9715] }] }) },
  }
  try { await t.open(url); await body(t) } catch (e) { wrong.push(`stopped: ${e.message.slice(0, 200)}`) }
  if (wrong.length) await page.screenshot({ path: path.join(out, `fail-${name.replace(/[^a-z0-9]+/gi, '-')}.jpg`), type: 'jpeg', quality: 60 }).catch(() => {})
  await context.close().catch(() => {})
  passed += ok; const all = [...new Set(wrong)]; if (all.length) failed.push([name, all])
  console.log(`${all.length ? '✗' : '✓'} ${name}: ${ok} right${all.length ? `, ${all.length} wrong\n    ${all.join('\n    ')}` : ''} (${((Date.now() - began) / 1000).toFixed(0)} s)`)
}
const queue = [...mine]
await Promise.all(Array.from({ length: +PAGES }, async () => { while (queue.length) await run(queue.shift()) }))
await browser.close(); close()
if (missing.size) { fs.writeFileSync(path.join(out, `missing-${SHARD}.json`), JSON.stringify([...missing])); console.log(`${missing.size} answers are not recorded yet`) }
console.log(`${passed} right, ${failed.reduce((n, [, w]) => n + w.length, 0)} wrong in ${mine.length} tests`)
process.exit(failed.length ? 1 : 0)
