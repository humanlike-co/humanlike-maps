// The page of the kit: one live map that shows every part at work, then each part in both looks. What it uses is all in map-ui.js.
const D = window.DEMO, $ = (id) => document.getElementById(id), asked = new URLSearchParams(location.hash.slice(1)), still = matchMedia('(prefers-reduced-motion: reduce)').matches
const S = { look: asked.get('look') ?? 'apple', theme: asked.get('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'), size: asked.get('size') ?? 'wide', scene: asked.get('scene') ?? 'places', base: 'own' }
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
const choice = (box, list, now, pick) => { const all = list.map(([id, name]) => { const b = h('button', { type: 'button', className: 'b', textContent: name, onclick: () => { set(id); pick(id) } }); box.append(b); return [id, b] }), set = (id) => all.forEach(([k, b]) => b.setAttribute('aria-pressed', k === id)); set(now); return set }
const byId = (id) => D.places.find((p) => p.id === id), kindOf = { c: 'cafe', r: 'restaurant', b: 'bar' }
const copyText = async (b, text) => { try { await navigator.clipboard.writeText(text) } catch { const t = h('textarea', { value: text }); t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select(); document.execCommand('copy'); t.remove() } b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy' }, 1300) }
const snippet = (box, text) => { const copy = h('button', { type: 'button', className: 'b', textContent: 'Copy', onclick: () => copyText(copy, text) }); box.replaceChildren(h('pre', {}, text), copy) }
// every button of a part calls a function of yours; on this page it only writes its name
const OWN = new Set(['close', 'photo', 'more', 'hours', 'tab', 'copy', 'save', 'share']), heard = (say, own = {}) => new Proxy(own, { get: (t, a) => t[a] ?? (OWN.has(a) || typeof a === 'symbol' ? undefined : (x, p) => say(`${a}(${[x, p === x ? undefined : p].map((v) => v?.name ?? v?.via ?? v).filter((v) => typeof v === 'string' || typeof v === 'number').map((v) => `“${v}”`).join(', ')})`)) })
document.addEventListener('click', (e) => { const a = e.target.closest('a'); if (a && /\.example|tel:\+302100000000/.test(a.href)) e.preventDefault() }, true)                 // made up shops have no page and no phone

// ───────────── the live map ─────────────
const box = $('map'), told = (t) => { $('said').textContent = t }
let map, ui, turn = 0, trip = {}, weather
const { createMap, setLook } = HumanlikeMaps, NAME = { apple: 'cupertino', google: 'material' }, english = {} // the English name of each landmark
// `localLandmarks` is only there before anything is online
const marks = { ...window.localLandmarks, filter: (mark) => { english[mark.id] = mark.name; return true }, onClick: (mark) => { if (S.scene === 'places') scenes.places.open?.(mark.names.el ?? mark.name, mark.name, mark.at, 'sight', { also: mark.id }) } }
const lookNow = () => (S.base === 'own' ? { look: NAME[S.look], theme: S.theme, landmarks: marks } : { look: 'minimal', theme: S.theme, landmarks: false })
const extra = (...buttons) => $('extra').replaceChildren(...buttons), button = (text, onclick) => h('button', { type: 'button', className: 'b', textContent: text, onclick })
const go = (scene, more = {}) => { S.scene = scene; trip = more; setScene(scene); play() }
const SIGHTS = ['landmark-pins', 'landmark-names', 'landmark-names-far', 'landmark-drawings'], NAMES = ['place-pins', ...SIGHTS]
// the room the monuments take right now, badge and name, in pixels: names of pins keep out of it
const badges = () => { const layers = ['landmark-names', 'landmark-names-far', 'landmark-drawings'].filter((id) => map.getLayer(id)), wrap = (text, most) => text.split(' ').reduce((l, w) => { const last = l.at(-1); if (last != null && (last + w).length < most) l[l.length - 1] = `${last} ${w}`; else l.push(w); return l }, []), long = (l) => Math.max(0, ...l.map((x) => x.length))
  return layers.length ? map.queryRenderedFeatures({ layers }).map((f) => { const p = map.project(f.geometry.coordinates), flat = f.layer.id === 'landmark-drawings', en = wrap(english[f.properties.id] ?? '', flat ? 17 : 12), el = flat ? wrap((f.properties.below ?? '').trim(), 21) : [], wide = Math.max(flat ? 24 : 20, long(en) * (flat ? 3.7 : 4), long(el) * 3.1); return [p.x - wide, p.y - (flat ? 36 : 22), p.x + wide, p.y + (flat ? 4 + en.length * 16 + el.length * 13 : 20 + en.length * 12)] }) : [] }
// a click on something of the map itself: works until the scene ends
const tap = (layer, f) => { const click = (e) => f(e.features[0], e), hand = () => { map.getCanvas().style.cursor = 'pointer' }, plain = () => { map.getCanvas().style.cursor = '' }; map.on('click', layer, click); map.on('mouseenter', layer, hand); map.on('mouseleave', layer, plain); ui.onclear(() => { map.off('click', layer, click); map.off('mouseenter', layer, hand); map.off('mouseleave', layer, plain); plain() }) }
const look = (opt) => map.jumpTo({ pitch: 0, bearing: 0, ...opt, zoom: opt.zoom - (ui.size === 'phone' ? .5 : 0) })
// play and pause, for what moves by itself; it rests while nobody sees it
const mover = (start, stop) => { let on = false, wanted = !still; const set = (v) => { if (v === on) return; on = v; v ? start() : stop() }, b = button('', () => { wanted = !on; set(wanted); name() }), name = () => { b.textContent = on ? 'Pause' : 'Play' }, eye = new IntersectionObserver(([e]) => { set(wanted && e.isIntersecting && !document.hidden); name() }), hide = () => { set(wanted && !document.hidden); name() }; eye.observe(box); document.addEventListener('visibilitychange', hide); ui.onclear(() => { eye.disconnect(); document.removeEventListener('visibilitychange', hide); set(false) }); name(); return { button: b, end() { wanted = on = false; name() } } }

const scenes = {
  places: { name: 'Places', code: `const pins = ui.pins(places, {
  selected: 'museum',
  instead: 'place-pins',                 // the map's own pins of the same places step back
  onpick: (place) => ui.panel(ui.card(place, {
    directions: (place) => showWay(place),
    tickets: (place) => sell(place),
  })),
})

// any other shop of the map, live from OpenStreetMap
map.on('click', 'place-pins', async (e) => {
  const { id, properties: { name }, geometry } = e.features[0], at = geometry.coordinates
  ui.panel(ui.loading(name))
  ui.panel(ui.card(await MapUI.ask.place({ id, name, at }) ?? { name, at }))
})`,
    run(on) {
      let spot; const acts = heard(told, { directions: (p) => go('directions', { to: p }), near: (p) => go('search', { near: p }) }), show = (p) => { spot?.remove(); spot = null; ui.panel(ui.card(p, acts)) }, first = byId(asked.get('place') ?? 'museum')
      show(first); const pins = ui.pins(D.places, { selected: first.id, instead: NAMES, avoid: badges, onpick: show }); pins.fit({ duration: 0, padding: { top: 70, bottom: ui.size === 'phone' && S.look === 'apple' ? 92 : 40, left: 40, right: 64 } })
      this.open = async (name, say, at, kind, { also, id } = {}) => {
        pins.select(null); spot?.remove(); const mine = spot = ui.pins([{ name: say, kind, at, also: [name, also] }], { instead: SIGHTS, avoid: badges }); ui.panel(ui.loading(say)); mine.select(0); let p; try { p = await MapUI.ask.place({ id, name, at }) ?? (name === say ? null : await MapUI.ask.place({ name: say, at })) } catch {}
        if (!on() || spot !== mine) return; const seen = { name: say, local: name === say ? undefined : name, kind, at }; ui.panel(ui.card(p ? { ...p, name: say, local: seen.local, at } : seen, acts)); mine.reveal(); told(p ? 'live from OpenStreetMap' : 'no answer from the free service')
      }
      tap('place-pins', (f) => { const { name, class: c, subclass: s } = f.properties; this.open(name, f.properties['name:en'] || MapUI.latin(name), f.geometry.coordinates.slice(), MapUI.kindOf[s] ?? MapUI.kindOf[c] ?? 'place', { id: f.id }) })
    } },
  directions: { name: 'Directions', code: `const routes = await MapUI.ask.route({ from: from.at, to: to.at, mode: 'car' })

const lines = ui.routes(routes, { from, to, onpick: (route) => panel(route) })
function panel(route) {
  ui.panel(ui.directions({ from, to, mode: 'car', modes: [{ id: 'car', min: routes[0].min }, { id: 'walk' }], routes, selected: route.id }, {
    route: (route) => { lines.select(route.id); panel(route) },
    steps: (route) => ui.panel(ui.stepsCard(route, { onback: () => panel(route) })),
    go: (route) => ui.guide(route).play(),
  }))
}
panel(routes[0])`,
    run(on) {
      let from = trip.from ?? D.from, to = trip.to ?? D.to, routes = to === D.to && from === D.from ? { ...D.routes } : {}, mode = trip.mode ?? asked.get('mode') ?? 'car', now = trip.selected ?? '0', lines, note = ''
      const all = () => (to === D.to && from === D.from ? ['car', 'walk', 'transit', 'bike'] : ['car', 'walk', 'bike']), list = () => routes[mode] ?? []
      const panel = () => ui.panel(ui.directions({ from, to, mode, modes: all().map((id) => ({ id, min: routes[id]?.[0]?.min })), routes: list(), selected: now, note }, heard(told, {
        mode: (m) => { mode = m; now = '0'; load() }, route: (r) => { now = r.id; lines.select(now); panel() }, go: (r) => r.legs ? steps(r) : go('drive', { route: r, back: { from, to, mode, selected: r.id } }), steps: (r) => steps(r),
        stops: ([a, b]) => { from = a; to = b; routes = {}; now = '0'; load() }, close: () => ui.closePanel(),
      })))
      const steps = (r) => ui.panel(ui.stepsCard(r, { title: r.via ? `via ${r.via}` : r.tag, onback: () => { panel(); lines.fit() }, ongo: r.legs ? undefined : () => go('drive', { route: r, back: { from, to, mode, selected: r.id } }), onpick: (s) => map.easeTo({ center: s.at, zoom: 17.2, duration: still ? 0 : 700 }) }))
      const draw = () => { lines?.remove(); lines = list().length ? ui.routes(list(), { selected: now, from: from === D.from ? { ...from, dot: true, heading: 170 } : from, to, avoid: badges, onpick: (r) => { now = r.id; panel() } }) : null }
      const load = async () => {
        if (routes[mode]) { note = to === D.to ? 'Tap the map to go somewhere else.' : 'Live from OpenStreetMap.'; panel(); draw(); return }
        const my = `${mode}${from.at}${to.at}`; load.now = my; note = 'Looking for the way'; lines?.remove(); lines = null; panel()
        try { const got = await MapUI.ask.route({ from: from.at, to: to.at, mode }); if (!on() || load.now !== my) return; got.forEach((r) => { r.to = to }); routes[mode] = got; load() } catch { if (on() && load.now === my) { note = 'The free service does not answer. Try again in a moment.'; panel() } }
      }
      load(); if (asked.get('steps')) steps(list()[0])
      // a tap anywhere is a new place to go to
      const click = (e) => { if (e.defaultPrevented || lines && map.getLayer('mu-routes-hit') && map.queryRenderedFeatures(e.point, { layers: ['mu-routes-hit'] }).length) return; to = { name: 'Dropped pin', kind: 'pin', at: [e.lngLat.lng, e.lngLat.lat] }; if (mode === 'transit') mode = 'walk'; routes = {}; now = '0'; load() }; map.on('click', click); ui.onclear(() => map.off('click', click))
    } },
  drive: { name: 'Drive', code: `const guide = ui.guide(route, {
  onoff: (metres) => findNewWay(),       // more than 45 m from the road
  onend: () => ui.panel(ui.card(place)),
})

// on the way: every position of the phone
navigator.geolocation.watchPosition((p) => guide.update({ at: [p.coords.longitude, p.coords.latitude] }))

// or let it drive by itself, to try it out
guide.play({ speed: 3 })`,
    run() {
      const route = trip.route ?? D.routes.car[0], back = trip.back; 
      const g = ui.guide(route, { onend: (user) => { move.end(); if (user) go('directions', back ?? {}) } }); if (!trip.route) g.jump(+(asked.get('metres') ?? 960))
      const move = mover(() => { if (g.metres > route.km * 1000 - 3) g.jump(0); g.play({ speed: 2 }) }, () => g.pause())
      extra(move.button, button('Next turn', () => { const s = route.steps.find((x) => x.from - 170 > g.metres + 60) ?? route.steps.at(-1); g.jump(s.from - 170) }))
    } },
  search: { name: 'Search', code: `const search = () => ui.panel(ui.search({
  // your own places, or MapUI.ask.search(text, { at, server }) with a Photon of your own
  find: (text) => places.filter((place) => place.name.toLowerCase().includes(text.toLowerCase())),
  onpick: (place) => place && ui.panel(ui.card(place)),
  onchip: async (kind, name) => {
    ui.panel(ui.loading(name))
    list(name, await MapUI.ask.near({ at: map.getCenter().toArray(), kind }))
  },
}))

function list(title, places) {
  const pins = ui.pins(places, { type: 'number' })
  ui.panel(ui.results(places, { title, onclose: search, onpick: (place) => pins.select(place.id) }))
}
search()`,
    run(on) {
      const at = trip.near?.at ?? D.centre, acts = heard(told, { directions: (p) => go('directions', { to: p }), near: () => start() }); let pins, spot, my = 0
      const clean = () => { pins?.remove(); spot?.remove(); pins = spot = null }, own = D.places.concat(D.coffee.slice(1)), away = (p) => ({ ...p, metres: MapUI.metres(at, p.at) })
      const all = [...own, ...D.stations.map((p) => ({ ...p, kind: 'station' })), ...D.eat.map(([x, y, k, name]) => ({ name: MapUI.latin(name), kind: kindOf[k], at: [x, y] }))]
      const alone = (p) => { spot?.remove(); spot = ui.pins([p], { instead: SIGHTS, avoid: badges, selected: p.id ?? 0 }) }, card = (p) => { spot?.remove(); spot = null; if (pins && pins.places.some((x) => x.id === p.id)) pins.select(p.id); else { alone(p); map.easeTo({ center: p.at, zoom: Math.max(15.5, map.getZoom()), duration: still ? 0 : 600 }) } ui.panel(ui.card(p, new Proxy(acts, { get: (t, a) => a === 'close' ? start : t[a] }))) }
      const list = (places, title) => { clean(); const draw = (l) => { pins?.remove(); pins = l.length ? ui.pins(l, { type: 'number', instead: NAMES, onpick: card }) : null }; ui.panel(ui.results(places, { title, onpick: card, onlist: draw, onclose: start })); pins?.fit() }
      const start = () => { my++; clean(); ui.panel(ui.search({
        find: (q) => all.filter((p) => [q, MapUI.latin(q)].some((w) => `${p.name} ${p.local ?? ''} ${p.label ?? ''}`.toLowerCase().includes(w.toLowerCase()))).slice(0, 7).map(away),
        recents: [byId('station'), byId('museum')].map(away), onpick: (p) => p && card(p),
        onchip: async (kind, title) => { if (kind === 'cafe') return list(D.coffee.map(away), title); const mine = ++my; clean(); ui.panel(ui.loading(title)); told(''); let found = []; try { found = await MapUI.ask.near({ at, kind }) } catch {} if (!on() || mine !== my) return; told(found.length ? 'live from OpenStreetMap' : 'no answer from the free service'); list(found.length ? found : own.filter((p) => p.kind === kind).map(away), title) },
      })) }
      start(); look({ center: at, zoom: 15 }); if (trip.near) alone(trip.near); if (asked.get('chip')) list(D.coffee.map(away), 'Cafés')
    } },
  delivery: { name: 'Delivery', code: `const steps = ['Order taken', 'Being prepared', 'On its way', 'Delivered']
const card = (min, at) => ui.panel(ui.trackCard({ title: \`\${min} min\`, note: 'Arrives at 19:40', steps, at, courier: { name: 'Stelios', note: 'Red scooter' } }, {
  chat: () => write(), call: () => ring(),
}))
const rider = ui.track(route, { kind: 'moped' })

rider.set(840)                           // metres along the way, each time the rider tells where they are
card(6, 2)
rider.play({ speed: 4 })                 // or let it move by itself, to try it out`,
    run() {
      const r = D.courier, steps = ['Order taken', 'Being prepared', 'On its way', 'Delivered'], bag = { name: 'Village salad, chicken and rice', price: '€23.50' }, acts = heard(told); let shown
      const tell = (m = 0, total = 1) => { const left = Math.ceil(r.min * (1 - m / total)), done = m >= total, key = done ? 'done' : left; if (key === shown) return; shown = key; ui.panel(ui.trackCard({ title: done ? 'Enjoy your meal' : ui.time(left), note: done ? 'Left at your door' : `Arrives at ${ui.clock(new Date(Date.now() + left * 6e4))}`, steps, at: done ? 3 : 2, courier: { name: 'Stelios', note: 'Red scooter, 4.9' }, items: bag }, acts), { quiet: true }) }
      tell(); const t = ui.track(r, { kind: 'moped' }); ui.pins([{ name: 'The Fig Table', kind: 'restaurant', at: r.line[0] }, { name: 'Home', kind: 'home', at: r.line.at(-1) }], { avoid: badges }); t.fit({ duration: 0, padding: { top: 70, bottom: S.look === 'google' ? 130 : 60, left: 60, right: ui.size === 'phone' ? 124 : 90 } }); t.set(180); tell(180, t.total)
      const move = mover(() => { if (t.metres >= t.total - 1) t.set(0); t.play({ speed: 5, onmove: tell, onend: () => move.end() }) }, () => t.pause()); extra(move.button)
    } },
  reach: { name: 'Reach', code: `const areas = await MapUI.ask.reach({ at, mode: 'walk', minutes: [5, 10, 15] })
const reach = ui.reach(areas)
ui.panel(ui.reachCard({ mode: 'walk', rows: [{ min: 5 }, { min: 10 }, { min: 15 }] }, {
  show: (min) => reach.show(min),
  mode: async (mode) => reach.set(await MapUI.ask.reach({ at, mode })),
}))`,
    run(on) {
      let at = D.centre, mode = asked.get('mode') ?? 'walk', upTo = Infinity, mine = { ...D.reach }, note = 'Drag the pin, or tap the map.', my = 0, area; const line = (f) => f.geometry.type === 'LineString' ? f.geometry.coordinates : f.geometry.coordinates[0]
      const rows = () => mine[mode] ? [...mine[mode].features].sort((a, b) => a.properties.contour - b.properties.contour).map((f) => ({ min: f.properties.contour, text: ui.area(Math.max(1e5, MapUI.areaOf(line(f))), 1) })) : []
      const panel = () => ui.panel(ui.reachCard({ title: 'How far you get', mode, rows: rows(), upTo, note }, { mode: (m) => { mode = m; load() }, show: (m) => { upTo = m; area?.show(m); area?.fit() } }))
      const load = async () => {
        if (!mine[mode]) { const n = ++my; note = 'Asking the free service'; panel(); try { const got = await MapUI.ask.reach({ at, mode, minutes: [5, 10, 15] }); if (!on() || n !== my) return; mine[mode] = got; note = 'Live from OpenStreetMap.' } catch { if (on() && n === my) { note = 'The free service does not answer. Try again in a moment.'; panel() } return } }
        panel(); if (area) area.set(mine[mode]); else area = ui.reach(mine[mode]); area.show(upTo); area.fit()
      }
      const m = ui.put(ui.pin({ name: 'Start', kind: 'pin', icon: 'person' }, { selected: true, label: false }), at, { draggable: true }), move = (p) => { at = p; mine = {}; m.setLngLat(p); load() }; m.on('dragend', () => { const q = m.getLngLat(); move([q.lng, q.lat]) }); const click = (e) => move([e.lngLat.lng, e.lngLat.lat]); map.on('click', click); ui.onclear(() => map.off('click', click)); load()
    } },
  measure: { name: 'Measure', code: `const tool = ui.measure({ kind: 'area', onchange: (now) => ui.panel(ui.measureCard(now, {
  line: () => tool.kind('line'),
  area: () => tool.kind('area'),
  undo: () => tool.undo(),
  clear: () => tool.clear(),
})) })`,
    run() {
      const rock = [[23.72465, 37.97205], [23.72545, 37.97232], [23.7272, 37.97228], [23.72835, 37.97178], [23.72828, 37.97125], [23.72655, 37.97088], [23.72515, 37.97118]]; let tool; const show = (now) => ui.panel(ui.measureCard(now, { line: () => tool.kind('line'), area: () => tool.kind('area'), undo: () => tool.undo(), clear: () => tool.clear() }), { quiet: true })
      tool = ui.measure({ kind: asked.get('mode') ?? 'area', points: rock, onchange: show }); map.fitBounds(MapUI.box(rock), { padding: { top: ui.size === 'phone' ? 60 : 90, bottom: 70, left: 30, right: 80 }, duration: 0 }); ui.slot('corner').append(ui.scale())
    } },
  stays: { name: 'Prices', code: `const pins = ui.pins(stays, { type: 'price', onpick: (stay) => {
  card?.remove()
  card = ui.put(ui.mini(stay, { onpick: open, onclose: () => card.remove() }), stay.at, { anchor: 'bottom', offset: [0, -44] })
} })
let card
pins.fit()`,
    run() {
      let card; const shut = () => { card?.remove(); card = null }, open = (p) => { shut(); if (!p) return; const m = ui.mini(p, { onpick: (x) => told(`open(“${x.name}”)`), onclose: () => { shut(); pins.select(null) } }); if (ui.size === 'phone') { ui.slot('foot').replaceChildren(m); card = { remove: () => m.remove() } } else card = ui.put(m, p.at, { anchor: 'bottom', offset: [0, -42] }) }
      const pins = ui.pins(D.stays, { type: 'price', selected: 's7', onpick: open }); pins.fit({ duration: 0, padding: ui.size === 'phone' ? { top: 70, bottom: 260, left: 50, right: 60 } : { top: 230, bottom: 60, left: 90, right: 90 } }); open(D.stays[6])
    } },
  clusters: { name: 'Clusters', code: `ui.clusters(places, {
  groups: { restaurant: '#f47230', cafe: '#00a888', bar: '#338ced' },
  onpick: (place) => ui.panel(ui.card(place)),
})`,
    run() {
      const groups = { restaurant: '#f47230', cafe: '#00a888', bar: '#338ced' }; look({ center: D.centre, zoom: 13.6 }); ui.hide(['place-pins']); ui.clusters(D.eat.map(([x, y, k, name]) => ({ at: [x, y], kind: kindOf[k], name: MapUI.latin(name) })), { groups, onpick: (p) => ui.panel(ui.card(p, heard(told, { directions: (x) => go('directions', { to: x }) }))) })
      ui.slot('corner').append(ui.legend([{ name: 'Restaurants', colour: groups.restaurant }, { name: 'Cafés', colour: groups.cafe }, { name: 'Bars', colour: groups.bar }]))
    } },
  metro: { name: 'Metro', code: `ui.metro(
  [{ ref: 'M2', colour: '#da291c', line: [[23.721, 37.992], …] }],
  [{ name: 'Syntagma', at: [23.7357, 37.9755] }],
)
ui.panel(ui.card({ name: 'Syntagma', kind: 'station', lines: [{ ref: 'M2', colour: '#da291c' }], departures: [{ line: 'M2', colour: '#da291c', to: 'Elliniko', min: 3 }] }))`,
    run() {
      const acts = heard(told, { directions: (p) => go('directions', { to: p }) }), known = { Syntagma: byId('station'), Monastiraki: byId('monastiraki') }, at = (s) => D.metro.filter((l) => MapUI.nearest(l.line, MapUI.lengths(l.line), s.at).off < 130).map(({ ref, colour }) => ({ ref, colour }))
      const show = (s) => ui.panel(ui.card(known[s.name] ?? { name: s.name, kind: 'station', label: 'Metro station', at: s.at, lines: at(s), actions: ['save', 'near'] }, acts)); show({ name: 'Syntagma' }); ui.metro(D.metro, D.stations, { instead: ['place-pins'] }); look({ center: ui.size === 'phone' ? [23.7342, 37.9768] : [23.7305, 37.9765], zoom: 14 })
      const stop = (f) => show(D.stations.find((s) => s.name === f.properties.name)); tap('mu-metro-stop', stop); tap('mu-metro-name', stop)
    } },
  heights: { name: 'Heights', code: `const heights = await MapUI.ask.heights({ line: route.line })   // [[metres along, height], …]
const dot = ui.put(ui.dot(), route.line[0])
ui.routes([route])
ui.panel(ui.profile(heights, {
  title: 'Up to Lycabettus',
  onmove: (metres) => metres != null && dot.setLngLat(MapUI.along(route.line, MapUI.lengths(route.line), metres).at),
}))`,
    run() {
      const r = D.hike, cum = MapUI.lengths(r.line), chart = ui.profile(D.heights, { title: 'Up to Lycabettus', onmove: (m) => { const p = m == null ? null : MapUI.along(r.line, cum, m * cum.at(-1) / D.heights.at(-1)[0]).at; dot.getElement().style.visibility = p ? '' : 'hidden'; if (p) dot.setLngLat(p) } }), pane = h('div', { className: 'mu-dir' }, chart)
      const dot = ui.put(ui.dot(), r.line[0]); dot.getElement().style.visibility = 'hidden'; ui.panel(pane); ui.routes([r], { from: byId('museum'), to: { name: 'Lycabettus', kind: 'hill', at: r.line.at(-1) }, fit: false }).fit({ duration: 0, padding: { top: 60, bottom: 60, left: 50, right: ui.size === 'phone' ? 112 : 80 } })
    } },
}

// the buttons in the corners, as each look has them
function corners() {
  const phone = ui.size === 'phone', ctrl = ui.slot('ctrl'), push = h('span', { className: 'mu-push' }), layers = ui.layersButton(kinds), tilt = ui.tiltButton()
  const me = ui.locateButton({ onlocate: () => { me.mark?.remove(); me.mark = ui.put(ui.dot({ heading: 205 }), D.centre); map.easeTo({ center: D.centre, zoom: 16, duration: still ? 0 : 700 }) } })
  if (S.look === 'apple') ctrl.replaceChildren(layers, me, tilt, push, ...(phone ? [] : [ui.zoomButtons()]), ui.compass())
  else ctrl.replaceChildren(...(phone ? [layers] : []), push, ui.compass(), tilt, me, ...(phone ? [] : [ui.zoomButtons()]))
  weather = S.look === 'apple' ? ui.badge.weather({ temp: 14, sky: 'sun', air: 42 }) : phone ? null : layers
}
function kinds() {
  const old = S.scene, base = { apple: { light: ['#f6f4eb', '#8ddbf6', '#ffd97a', '#bfe5a0'], dark: ['#35455b', '#1c347a', '#8b99ad', '#316756'] }, google: { light: ['#f5f4f2', '#90d9ed', '#b8c4d1', '#c3ecc9'], dark: ['#1e2a3e', '#02122a', '#51647f', '#1f3a45'] } }[S.look][S.theme]
  ui.clear(); ui.panel(ui.layersCard({ style: S.base, styles: [{ id: 'own', name: 'Standard', colours: base }, { id: 'minimal', name: 'Quiet', colours: S.theme === 'dark' ? ['#1d1f24', '#14171c', '#3a3e46', '#23282a'] : ['#f4f4f2', '#dfe5ea', '#ffffff', '#e8ece4'] }],
    extras: [{ id: 'metro', name: 'Metro lines', icon: 'transit' }, { id: 'eat', name: 'Places to eat', icon: 'food' }, ...(S.look === 'apple' ? [{ id: 'tilt', name: '3D houses', icon: 'home' }] : [])],
    onstyle: async (id) => { S.base = id; restyle() }, onclose: () => go(old), onextra: (id, on) => { if (id === 'metro') on ? extras.metro = ui.metro(D.metro, D.stations) : extras.metro?.remove(); if (id === 'eat') { if (on) { extras.hide = ui.hide(['place-pins']); extras.eat = ui.clusters(D.eat.map(([x, y, k, name]) => ({ at: [x, y], kind: kindOf[k], name })), { groups: { restaurant: '#f47230', cafe: '#00a888', bar: '#338ced' } }) } else { extras.eat?.remove(); extras.hide?.() } } if (id === 'tilt') { map.easeTo({ pitch: on ? 60 : 0, bearing: on ? -24 : 0, duration: still ? 0 : 800 }) } } }))
}
const extras = {}
function play() {
  const my = ++turn, scene = scenes[S.scene]; ui.clear(); extra(); told(''); map.stop(); if (map.getPitch() || map.getBearing()) map.jumpTo({ pitch: 0, bearing: 0 })
  corners(); if (weather && (S.look === 'google' ? S.scene !== 'drive' : ['places', 'directions', 'search', 'metro'].includes(S.scene))) ui.slot('corner').append(weather)
  scene.run(() => my === turn); snippet($('code'), scene.code)
}
function kit() {
  ui?.destroy(); ui = null; ui = MapUI({ map, look: S.look, theme: S.theme, zone: 'Europe/Athens', onpanel: (need) => { const low = S.size === 'phone' && innerWidth > 640 ? 720 : 690; box.style.height = Math.max(low, need) + 'px' }, onsize: () => { if (ui) { corners(); play() } } }); window.ui = ui
  ui.credit([['© OpenStreetMap', 'https://www.openstreetmap.org/copyright'], ['OpenFreeMap', 'https://openfreemap.org'], ['Fix the map', 'https://www.openstreetmap.org/fixthemap']]); play()
}
// the look of the map changes; what the kit has drawn comes back by itself
const restyle = () => setLook(map, lookNow())
const setScene = choice($('scenes'), Object.entries(scenes).map(([id, s]) => [id, s.name]), S.scene, (id) => go(id))
choice($('look'), [['apple', 'Apple'], ['google', 'Google']], S.look, (id) => { S.look = id; restyle(); kit(); parts() })
choice($('theme'), [['light', 'Light'], ['dark', 'Dark']], S.theme, (id) => { S.theme = id; ui.setTheme(id); restyle(); play(); parts() })
choice($('size'), [['wide', 'Wide'], ['phone', 'Phone']], S.size, (id) => { S.size = id; frame() })
const frame = () => { const narrow = innerWidth < 640; $('size').hidden = narrow; box.classList.toggle('phone', S.size === 'phone' && !narrow); box.style.height = '' }
$('code-b').onclick = () => { const c = $('code'); c.hidden = !c.hidden; $('code-b').setAttribute('aria-expanded', !c.hidden) }

async function start() {
  frame(); addEventListener('resize', frame); await Promise.all([400, 500, 700].map((w) => document.fonts.load(`${w} 16px Roboto`, 'aΩ')))
  map = window.map = createMap(maplibregl, { container: box, ...lookNow(), center: D.centre, zoom: 14.6, attributionControl: false, maxPitch: 72 }); kit()
  // plain scrolling moves the page; pinching, or Command with scrolling, zooms the map
  box.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) e.stopPropagation() }, { capture: true, passive: true })
  let z0, at; box.addEventListener('gesturestart', (e) => { e.preventDefault(); const r = box.getBoundingClientRect(); z0 = map.getZoom(); at = map.unproject([e.clientX - r.left, e.clientY - r.top]) }); box.addEventListener('gesturechange', (e) => { e.preventDefault(); map.easeTo({ zoom: z0 + Math.log2(e.scale), around: at, duration: 0 }) })
}

// ───────────── every part in both looks ─────────────
const kits = {}, sections = []
// a place as it stands in the code: only what a reader needs
const js = (v, pad = '') => Array.isArray(v) ? (v.length && typeof v[0] === 'object' ? `[\n${v.map((x) => `${pad}  ${js(x, pad + '  ')}`).join(',\n')},\n${pad}]` : `[${v.map((x) => js(x)).join(', ')}]`) : v && typeof v === 'object' ? `{ ${Object.entries(v).map(([k, x]) => `${/^\w+$/.test(k) ? k : `'${k}'`}: ${js(x, pad)}`).join(', ')} }` : typeof v === 'string' ? `'${v.replace(/'/g, "\\'")}'` : String(v)
const placeCode = (p) => { const { id, example, rank, also, ...rest } = p, photos = rest.photos?.map(({ src, by, licence }) => ({ src, by, licence })); if (photos) rest.photos = photos; if (rest.about) rest.about = rest.about.slice(0, 48) + ' …'; for (const k of ['products', 'dishes']) if (rest[k]) rest[k] = rest[k].map(({ name, price, photo }) => ({ name, price, photo })); return `{\n${Object.entries(rest).map(([k, v]) => `  ${k}: ${js(v, '  ')},`).join('\n')}\n}` }
const section = (title, code, fill, kinds) => {
  const two = h('div', { className: 'two' }), snip = h('div', { className: 'snip', hidden: true }), say = h('output', { className: 'told' }), b = h('button', { type: 'button', className: 'b code', textContent: 'Code', onclick: () => { snip.hidden = !snip.hidden; b.setAttribute('aria-expanded', !snip.hidden) } }), row = h('div', { className: 'row' }, h('h2', {}, title)); b.setAttribute('aria-expanded', false)
  let now = kinds?.[0][0]; const draw = () => { say.textContent = ''; two.replaceChildren(...['apple', 'google'].map((look) => { const p = kits[look].scope(h('div', { className: `patch${look === S.look ? ' on' : ''}` })); const tell = (t) => { say.textContent = t }; fill(kits[look], p, now, heard(tell), tell); return p })); snippet(snip, typeof code === 'function' ? code(now) : code) }
  const more = h('div', { className: 'row kinds' }); if (kinds) choice(more, kinds, now, (id) => { now = id; draw() }); row.append(b); $('parts').append(h('section', {}, row, ...(kinds ? [more] : []), snip, two, say)); sections.push(draw)
}
const pane = (...kids) => h('div', { className: 'pane' }, ...kids), cell = (name, cls, ...kids) => h('figure', { className: cls }, h('div', {}, ...kids), h('figcaption', {}, name)), cells = (list) => h('div', { className: 'cells' }, ...list.map(([name, kids, cls = '']) => cell(name, cls, ...[kids].flat())))

section('Cards', (id) => `const place = ${placeCode(byId(id))}

ui.panel(ui.card(place, {
  directions: (place) => showWay(place),
  close: () => ui.closePanel(),
  // every other button of the card has a name you can listen to in the same way
}))`, (kit, p, id, on) => p.append(pane(kit.card(byId(id), on))), [['museum', 'Museum'], ['cafe', 'Café'], ['restaurant', 'Restaurant'], ['shop', 'Shop'], ['hotel', 'Hotel'], ['station', 'Station'], ['charger', 'Charging'], ['parking', 'Parking'], ['pharmacy', 'Pharmacy'], ['park', 'Park']])

section('Pins', `ui.put(ui.pin(place), place.at)                        // type: 'icon', 'number', 'price', 'photo', 'person', 'vehicle' or 'dot'
ui.put(ui.pin(place, { selected: true }), place.at)
ui.put(ui.pin({ ...place, price: '€96' }, { type: 'price' }), place.at)
ui.put(ui.clusterPin(128, [{ n: 80, colour: '#f47230' }, { n: 48, colour: '#00a888' }]), at)
ui.put(ui.callout({ title: '13 min', text: 'Fastest', selected: true }), at)
ui.put(ui.dot({ heading: 40 }), at)                      // where the person is`,
  (kit, p) => { const at = (...els) => h('span', { style: 'position:relative;width:0;height:0' }, ...els), pin = (id, opt, more) => at(kit.pin({ ...byId(id), ...more }, opt)); p.append(cells([
    ['icon', pin('cafe', { side: 'bottom' })], ['selected', h('span', { style: 'padding-top:44px' }, pin('museum', { selected: true, label: false }))], ['number', pin('restaurant', { type: 'number', number: 3, label: false })], ['price', h('span', { style: 'padding-top:34px' }, pin('hotel', { type: 'price' }, { price: '€118' }))], ['photo', h('span', { style: 'padding-top:46px' }, pin('shop', { type: 'photo', label: false }))], ['person', h('span', { style: 'padding-top:46px' }, at(kit.pin({ name: 'Eleni Vasiliou', kind: 'person' }, { type: 'person', label: false })))],
    ['vehicle', at(kit.pin({ name: 'Scooter', kind: 'person', icon: 'moped', heading: 45 }, { type: 'vehicle', label: false }))], ['dot', pin('pharmacy', { type: 'dot', label: false })], ['clusterPin', kit.clusterPin(128, [{ n: 70, colour: '#f47230' }, { n: 38, colour: '#00a888' }, { n: 20, colour: '#338ced' }])], ['stop', [kit.stop('start'), kit.stop('stop', '2'), h('span', { style: S.look && kit.options.look === 'google' ? 'padding:40px 0 0 14px' : '' }, kit.stop('end'))]], ['dot({ heading })', kit.dot({ heading: 40 })], ['puck', kit.puck()],
    ['callout', [kit.callout({ title: '7 min', text: 'Fastest', selected: true, tail: 'br', icon: kit.options.look === 'google' ? 'car' : '' }), kit.callout({ title: '9 min', text: 'Shortest', tail: 'bl', icon: kit.options.look === 'google' ? 'car' : '' })], 'half'],
  ])) })

section('Badges', `ui.badge.line('M2', '#da291c')                 // 'square', 'circle', 'pill' or 'diamond'
ui.badge.road('A1', 'motorway')                // 'europe', 'motorway', 'national', 'uk', 'interstate' or 'us'
ui.badge.limit(50)                             // ui.badge.limit(35, 'us')
ui.badge.status('open')                        // 'soon', 'closed', 'busy', 'quiet', 'new', 'top' or 'off'
ui.badge.rating(4.7, 1204)
ui.badge.price(2)
ui.badge.free(4, 6, 'charger')
ui.badge.weather({ temp: 14, sky: 'sun', air: 42 })
ui.badge.incident('roadwork')                  // 'crash', 'closed', 'camera', 'jam', 'hazard' or 'police'
ui.badge.time(13, 'slow')
ui.badge.tag('Step-free', 'wheelchair')
ui.badge.exit('12B')
ui.badge.lanes([{ dirs: ['left'] }, { dirs: ['straight'], ok: true }, { dirs: ['straight', 'right'], ok: true }])
ui.turn('sharp left')                          // every arrow of a turn`,
  (kit, p) => { const b = kit.badge, rows = [
    ['line', b.line('M2', '#da291c'), b.line('6', '#00933c', 'circle'), b.line('S3', '#fdc300', 'pill'), b.line('Q', '#fccc0a', 'diamond')], ['road', b.road('E75', 'europe'), b.road('A1', 'motorway'), b.road('91'), b.road('A40', 'uk'), b.road('95', 'interstate'), b.road('101', 'us')], ['limit', b.limit(50), b.limit(35, 'us')], ['lanes', b.lanes([{ dirs: ['left'] }, { dirs: ['straight', 'left'], ok: true }, { dirs: ['straight'], ok: true }, { dirs: ['straight', 'right'], ok: true }])],
    ['status', ...['open', 'soon', 'closed', 'quiet', 'busy', 'new', 'top'].map((s) => b.status(s))], ['rating', b.rating(4.7, 1204)], ['price', b.price(2)], ['free', b.free(4, 6, 'charger'), b.free(12, 310, 'parking'), b.free(0, 8, 'bike')], ['tag', b.tag('Step-free', 'wheelchair'), b.tag('Dogs', 'pets')], ['time', b.time(7), b.time(13, 'slow'), b.time(26, 'jam')], ['exit', b.exit('12B')], ['weather', b.weather({ temp: 14, sky: 'sun', air: 42 })],
    ['incident', ...['roadwork', 'crash', 'closed', 'camera', 'jam', 'hazard', 'police'].map((k) => b.incident(k, 28))], ['turn', ...['straight', 'left', 'slight right', 'sharp left', 'uturn', 'fork right', 'roundabout', 'merge', 'arrive'].map((k) => kit.turn(k, 28))],
  ]; p.append(pane(h('dl', { className: 'list' }, ...rows.flatMap(([name, ...kids]) => [h('dt', {}, name), h('dd', {}, ...kids)])))) })

section('Directions', (id) => ({ car: `ui.panel(ui.directions({
  from, to,
  mode: 'car',
  modes: [{ id: 'car', min: 7 }, { id: 'walk', min: 43 }, { id: 'transit', min: 13 }, { id: 'bike', min: 23 }],
  routes,                                      // [{ id, mode, km, min, via, line, steps, traffic }]
  selected: '0',
}, { route: (route) => select(route), go: (route) => start(route), steps: (route) => list(route), mode: (mode) => load(mode), stops: (stops) => load(stops) }))`, transit: `const route = { id: '0', mode: 'transit', min: 13, km: 3.9, legs: [
  { min: 2, m: 160, line: [[lng, lat], …] },                                      // on foot
  { ref: 'M2', colour: '#da291c', from: 'Larissa Station', to: 'Akropoli', towards: 'Elliniko', stops: ['Metaxourgeio', …], min: 9, line: [[lng, lat], …] },
  { min: 2, m: 105, line: [[lng, lat], …] },
] }
ui.panel(ui.directions({ from, to, mode: 'transit', modes, routes: [route] }))`, steps: `ui.panel(ui.stepsCard(route, { title: 'via Stadiou', onback: () => back(), onpick: (step) => map.easeTo({ center: step.at }), ongo: (route) => start(route) }))

// the sentences come from the router's answer; give your own for another language
MapUI.fromOsrm(answer, { say: (step) => greek(step) })`, trip: `ui.panel(ui.steps(route))                      // a trip with its lines, stops and times` })[id],
  (kit, p, id, on, tell) => { const holder = pane(), modes = ['car', 'walk', 'transit', 'bike'].map((m) => ({ id: m, min: D.routes[m][0].min })); let mode = id === 'transit' ? 'transit' : 'car', now = '0'
    const list = () => holder.replaceChildren(kit.directions({ from: D.from, to: D.to, mode, modes, routes: D.routes[mode], selected: now }, heard(tell, { mode: (m) => { mode = m; now = '0'; list() }, route: (r) => { now = r.id; list() }, steps: (r) => holder.replaceChildren(kit.stepsCard(r, { title: r.via ? `via ${r.via}` : r.tag, onback: list })), close: () => tell('close()'), go: (r) => tell(`go(“${r.id}”)`), stops: ([a, b]) => tell(`stops(“${a.name}”, “${b.name}”)`) })))
    if (id === 'steps') holder.replaceChildren(kit.stepsCard(D.routes.car[0], { title: 'via Stadiou', onback: list, onpick: (s) => tell(`onpick(“${s.text}”)`), ongo: () => tell('ongo()') })); else if (id === 'trip') holder.replaceChildren(kit.stepsCard(D.routes.transit[1], { title: D.routes.transit[1].tag, onback: () => { mode = 'transit'; list() } })); else list(); p.append(holder) }, [['car', 'By car'], ['transit', 'Metro'], ['steps', 'Turns'], ['trip', 'Trip']])

section('Guidance', `ui.nextTurn({ turn: 'left', metres: 240, road: 'Panagi Tsaldari', then: 'right', lanes: [{ dirs: ['left'], ok: true }, { dirs: ['straight'] }] })
ui.arrivalBar({ min: 5, metres: 2900 })
ui.report((kind) => send(kind))
// ui.guide(route) puts all of this together and keeps it up to date`,
  (kit, p, id, on, tell) => p.append(h('div', { className: 'bare', style: 'display:grid;gap:10px' }, kit.nextTurn({ turn: 'left', metres: 240, road: 'Panagi Tsaldari', then: 'right', lanes: [{ dirs: ['left'], ok: true }, { dirs: ['left', 'straight'], ok: true }, { dirs: ['straight'] }] }), kit.arrivalBar({ min: 5, metres: 2900 }), kit.report((kind) => tell(`report(“${kind}”)`)))))

section('Panels', (id) => ({ search: scenes.search.code, results: `ui.panel(ui.results(places, { title: 'Cafés', onpick: (place) => open(place), onlist: (shown) => draw(shown), onclose: () => back() }))`, track: scenes.delivery.code, reach: scenes.reach.code, measure: scenes.measure.code, heights: scenes.heights.code, layers: `ui.panel(ui.layersCard({
  style: 'standard',
  styles: [{ id: 'standard', name: 'Standard', colours: ['#f6f4eb', '#8ddbf6', '#ffd97a', '#bfe5a0'] }],     // land, water, road, green
  extras: [{ id: 'metro', name: 'Metro lines', icon: 'transit', on: true }],
  onstyle: (id) => map.setStyle(styles[id]),            // what the kit has drawn comes back by itself
  onextra: (id, on) => show(id, on),
}))` })[id], (kit, p, id, on, tell) => {
    const own = D.places.concat(D.coffee.slice(1)).map((x) => ({ ...x, metres: MapUI.metres(D.centre, x.at) })); let measured = { kind: 'area', metres: 940, area: 41200, points: 6 }; const holder = pane(), draw = () => holder.replaceChildren(kit.measureCard(measured, { line: () => { measured = { ...measured, kind: 'line' }; draw() }, area: () => { measured = { ...measured, kind: 'area' }; draw() }, undo: () => {}, clear: () => { measured = { ...measured, points: 0 }; draw() } }))
    if (id === 'search') holder.append(kit.search({ find: async (q) => own.filter((x) => x.name.toLowerCase().includes(q.toLowerCase())), recents: [own[5], own[0]], onpick: (x) => x && tell(`onpick(“${x.name}”)`), onchip: (k, name) => tell(`onchip(“${k}”, “${name}”)`) })); if (id === 'results') holder.append(kit.results(D.coffee.map((x) => ({ ...x, metres: MapUI.metres(D.centre, x.at) })), { title: 'Cafés', onpick: (x) => tell(`onpick(“${x.name}”)`), onclose: () => tell('onclose()') })); if (id === 'track') holder.append(kit.trackCard({ title: '6 min', note: 'Arrives at 19:40', steps: ['Order taken', 'Being prepared', 'On its way', 'Delivered'], at: 2, courier: { name: 'Stelios', note: 'Red scooter, 4.9' }, items: { name: 'Village salad, chicken and rice', price: '€23.50' } }, on))
    if (id === 'reach') { let mode = 'walk', upTo = Infinity; const line = (f) => f.geometry.type === 'LineString' ? f.geometry.coordinates : f.geometry.coordinates[0], far = () => holder.replaceChildren(kit.reachCard({ title: 'How far you get', mode, upTo, rows: [...D.reach[mode].features].sort((a, b) => a.properties.contour - b.properties.contour).map((f) => ({ min: f.properties.contour, text: kit.area(MapUI.areaOf(line(f)), 1) })) }, { mode: (m) => { mode = m; far() }, show: (m) => { upTo = m; far() } })); far() } if (id === 'measure') draw(); if (id === 'heights') holder.append(h('div', { className: 'mu-dir' }, kit.profile(D.heights, { title: 'Up to Lycabettus' }))); if (id === 'layers') holder.append(kit.layersCard({ style: 'a', styles: [{ id: 'a', name: 'Standard', colours: ['#f6f4eb', '#8ddbf6', '#ffd97a', '#bfe5a0'] }, { id: 'b', name: 'Night', colours: ['#35455b', '#1c347a', '#8b99ad', '#316756'] }, { id: 'c', name: 'Quiet', colours: ['#f4f4f2', '#dfe5ea', '#ffffff', '#e8ece4'] }], extras: [{ id: 'metro', name: 'Metro lines', icon: 'transit', on: true }, { id: 'eat', name: 'Places to eat', icon: 'food' }], onclose: () => tell('onclose()'), onstyle: (x) => tell(`onstyle(“${x}”)`), onextra: (x, now) => tell(`onextra(“${x}”, ${now})`) }))
    p.append(holder) }, [['search', 'Search'], ['results', 'Results'], ['track', 'Delivery'], ['reach', 'Reach'], ['measure', 'Measure'], ['heights', 'Heights'], ['layers', 'Map kinds']])

section('Buttons', `ui.slot('ctrl').append(ui.zoomButtons(), ui.compass(), ui.tiltButton(), ui.locateButton(), ui.layersButton(() => choose()))
ui.slot('corner').append(ui.scale(), ui.legend([{ name: 'Cafés', colour: '#00a888' }]))
ui.floors(['2', '1', '0', '-1'], '0', (floor) => show(floor))
ui.pills([['walk', 'On foot', 'walk'], ['bike', 'Bicycle', 'bike']], 'walk', (id) => set(id))
ui.lookTile({ photo: 'street.jpg', label: 'Look around' })     // opens large with a tap`,
  (kit, p, id, on, tell) => p.append(h('div', { className: 'free' }, ...[['zoomButtons', kit.zoomButtons()], ['floors', kit.floors(['2', '1', '0', '-1'], '0', (x) => tell(`floor(“${x}”)`))], ['compass', kit.compass()], ['tiltButton', kit.tiltButton()], ['locateButton', kit.locateButton({ onlocate() {} })], ['layersButton', kit.layersButton()], ['scale', kit.scale()], ['legend', kit.legend([{ name: 'Restaurants', colour: '#f47230' }, { name: 'Cafés', colour: '#00a888' }, { name: 'Bars', colour: '#338ced' }])], ['pills', kit.pills([['walk', 'On foot', 'walk'], ['bike', 'Bicycle', 'bike'], ['car', 'Car', 'car']], 'walk', (x) => tell(`pick(“${x}”)`))], ['lookTile', kit.lookTile({ photo: D.look.src, label: 'Look around' })]].map(([name, el]) => h('figure', {}, el, h('figcaption', {}, name))))))

function parts() { for (const look of ['apple', 'google']) kits[look] = MapUI({ look, theme: S.theme, zone: 'Europe/Athens' }); for (const draw of sections) draw() }

// what is real, and whose work it is
{ const seen = new Map(); for (const p of [...D.places, ...D.coffee, ...D.stays, { photos: [D.look] }]) for (const x of p.photos ?? []) seen.set(x.page, x)
  const link = (text, href) => h('a', { href, target: '_blank', rel: 'noopener', textContent: text }), list = h('ul', { hidden: true }, ...[...seen.values()].map((x) => h('li', {}, link(x.title, x.page), `, ${x.by}, ${x.licence}`))), b = h('button', { type: 'button', className: 'b', textContent: 'Sources', onclick: () => { list.hidden = !list.hidden; more.hidden = list.hidden; b.setAttribute('aria-expanded', !list.hidden) } })
  const more = h('p', { hidden: true }, 'Map: ', link('OpenStreetMap', 'https://www.openstreetmap.org/copyright'), ', ', link('OpenFreeMap', 'https://openfreemap.org'), ', ', link('MapLibre', 'https://maplibre.org'), '. Routes: ', link('FOSSGIS', 'https://routing.openstreetmap.de'), ', ', link('Valhalla', 'https://valhalla.github.io/valhalla/'), '. Shops nearby: ', link('Nominatim', 'https://nominatim.org'), '. Icons: ', link('Phosphor', 'https://phosphoricons.com'), ', ', link('Material Symbols', 'https://fonts.google.com/icons'), '. Not made by Apple or Google.')
  $('foot').append(h('p', {}, `Real: streets, routes, metro lines, monuments, the museum, the garden, the stations and ${D.eat.length.toLocaleString('en-GB')} places to eat. Made up: the other shops with their numbers, the traffic, the lanes, the departures and the weather.`), b, more, list); more.style.marginTop = '10px' }

parts(); start()
