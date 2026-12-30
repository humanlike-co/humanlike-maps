// What both sites can do, without how it looks: the map, places, search, results, trips, tools, and the address of the page.
// A site listens with app.on('place results trip …', …) and draws its own panels.
import 'maplibre-gl/dist/maplibre-gl.css'
import './parts/map-ui.css'
import { addLandmarks, addPlaces } from './parts/humanlike-maps.mjs'
import MapUI from './parts/map-ui.mjs'
import * as address from './address.js'
import * as live from './live.js'
import { GROUPS, groupOf, groupsLike, kindOf, plain } from './kinds.js'
import { landmarks } from './landmarks.js'
import { written } from './letters.js'
import { makeMap, mapLayers, maplibregl } from './map.js'
import { placeList, same, store } from './store.js'
import { Trip } from './trip.js'
import { calm } from './view.js'

const ATHENS = { center: [23.7278, 37.9728], zoom: 14.3, bearing: 0, pitch: 0 }
const LOOKS = { apple: 'cupertino', google: 'material' }
const LANDMARK_LAYERS = ['landmark-names', 'landmark-names-far', 'landmark-pins', 'landmark-drawings']
const NAMES = ['place-pins', 'city', 'town', 'village', 'island', 'district', 'city-dot', 'town-dot']
const { metres, kinds } = MapUI
// miles where people think in miles, by the clock of the device: its language says too little
const MILES = /^(America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Detroit|Boise|Anchorage|Indiana|Kentucky|North_Dakota|Menominee|Juneau|Sitka|Nome)|Pacific\/Honolulu|Europe\/London)/
const HOME = { units: MILES.test(Intl.DateTimeFormat().resolvedOptions().timeZone) ? 'miles' : 'km', lang: /^el\b/.test(navigator.language) ? 'el' : 'en' }
const wait = (ms) => new Promise((go) => setTimeout(go, ms))

export { GROUPS, MapUI, groupOf, kinds, landmarks, live, metres, same }

export function createApp({ look, container, phone = 700, start = ATHENS, resultColour }) {
  // ── small things ──
  const listeners = {}
  const on = (names, listener) => { for (const name of names.split(' ')) (listeners[name] ??= []).push(listener) }
  const emit = (name, ...data) => { for (const listener of listeners[name] ?? []) listener(...data) }

  const settings = store('settings', {})
  const setting = (name) => settings.get()[name] ?? HOME[name]
  const set = (change) => settings.set({ ...settings.get(), ...change })
  const recents = placeList('recents', 40)
  const saved = placeList('saved')
  const deviceDark = matchMedia('(prefers-color-scheme: dark)')
  const theme = () => { const t = setting('theme'); return t === 'light' || t === 'dark' ? t : deviceDark.matches ? 'dark' : 'light' }
  const hours24 = !/h1[12]/.test(new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle)

  // ── the map ──
  live.words.lang = setting('lang')
  const asked = address.read()
  const { map, landmarks: marks } = makeMap({
    container, look: LOOKS[look], theme: theme(), lang: setting('lang'),
    // both sites may stand on one server and share the places one keeps, but each has its own last view
    view: { ...start, ...(setting(`view-${look}`) ?? { ...setting('view'), pitch: 0, bearing: 0 }), ...asked.view, maxPitch: 72 },
    onLandmark: (landmark) => { if (tool?.name !== 'measure') open(live.fromLandmark({ ...landmark, local: landmarks.find((l) => l.id === landmark.id)?.local })) },
  })
  const ui = MapUI({
    map, maplibre: maplibregl, look, theme: theme(), pad: false, phone,
    width: () => innerWidth, units: setting('units'), locale: hours24 ? 'en-GB' : 'en-US',
    rooms: () => document.querySelectorAll('[data-room]'), covered: () => covered,
    // pins and names stay clear of the buttons at the edges
    margins: (size) => (size === 'phone' ? { top: 60, right: 76, bottom: 56, left: 48 } : { top: 72, right: 92, bottom: 92, left: 72 }),
    onsize: (size) => queueMicrotask(() => emit('size', size)),
  })
  const layers = mapLayers(map, ui, {
    look: LOOKS[look], landmarks: marks, start: { theme: theme(), lang: setting('lang') },
    onchange: (now) => { emit('layers', now); if (place) drawPlace(place) },
  })
  const paint = () => {
    document.documentElement.dataset.theme = theme()
    emit('theme', theme())
  }
  const setTheme = (choice) => { set({ theme: choice }); layers.set({ theme: theme() }); paint() }
  deviceDark.addEventListener('change', () => { layers.set({ theme: theme() }); paint() })
  document.documentElement.dataset.theme = theme()

  // The panels lie on the map. `frame` says how much they cover: the picture stays where it is, only its middle moves.
  let covered = { left: 0, top: 0, right: 0, bottom: 0 }
  let waiting = false
  const settle = () => {
    waiting = false
    const was = map.getPadding()
    if (Object.keys(covered).every((k) => Math.abs(covered[k] - was[k]) < 1)) return
    const { clientWidth: w, clientHeight: h } = map.getCanvas()
    const center = map.unproject([(covered.left + w - covered.right) / 2, (covered.top + h - covered.bottom) / 2])
    if (map.getPitch() > 5) map.easeTo({ center, padding: covered, duration: calm() ? 0 : 300 })
    else map.jumpTo({ center, padding: covered })
  }
  const frame = (next) => {
    covered = { ...covered, ...next }
    if (!map.isMoving()) settle()
    else if (!waiting) { waiting = true; map.once('moveend', settle) } // a flight goes to its end first
  }
  /** The same without moving the map, while something else holds it */
  const cover = (next) => { covered = { ...covered, ...next } }
  /** The part of the map one can see: [[west, south], [east, north]] */
  const inSight = () => {
    const { clientWidth: w, clientHeight: h } = map.getCanvas()
    const top = covered.top + (h - covered.top - covered.bottom) * Math.min(0.45, map.getPitch() / 110) // the far part of a tilted map does not count
    const corners = [[covered.left, top], [w - covered.right, top], [w - covered.right, h - covered.bottom], [covered.left, h - covered.bottom]].map((p) => map.unproject(p).toArray())
    return MapUI.box(corners)
  }
  const middle = () => map.getCenter().toArray()
  const sees = ([x, y]) => {
    const [[w, s], [e, n]] = inSight(), { clientWidth, clientHeight } = map.getCanvas(), p = map.project([x, y])
    // the box of a tilted map is wider than what the screen shows of it
    return x > w && x < e && y > s && y < n && p.x > covered.left && p.x < clientWidth - covered.right && p.y > covered.top && p.y < clientHeight - covered.bottom
  }
  const settled = (most = 3500) => Promise.race([new Promise((go) => (map.loaded() && !map.isMoving() ? go() : map.once('idle', go))), wait(most)])

  // ── one place ──
  let place = null
  let turn = 0
  let pin = null // the pin of the chosen place, when it is not one of the results
  const unpin = () => { pin?.remove(); pin = null }
  const drawPlace = (p) => {
    unpin()
    const among = results?.shown.find((r) => same(r, p)), standing = p.landmark && layers.now.kind === 'standard' && marks.as !== 'drawings'
    if (results?.guide) drawResults({ numbers: !standing }) // beside the model of a landmark stand names, not numbers
    results?.pins?.select(among && !standing ? among.id : null)
    // the model of a landmark stands on the map itself, and an area needs no point
    if (among || p.city || standing) return
    pin = ui.pins([{ ...p, id: 'chosen', also: [...(p.also ?? []), p.landmark], ...(resultColour && p.kind !== 'pin' && { colour: resultColour }) }], { selected: 'chosen', instead: ['place-pins', 'landmark-drawings', 'landmark-pins'] })
  }
  const bring = (p, fly) => {
    if (p.landmark && fly !== false && layers.now.kind === 'standard') return goToMark(p.landmark)
    if (p.extent && (p.city || fly === 'fit')) return ui.fit(p.extent, { maxZoom: 16 })
    if (fly === false || (sees(p.at) && map.getZoom() > 13)) return ui.reveal(p.at, 120)
    map.flyTo({ center: p.at, zoom: p.zoom ?? Math.max(map.getZoom(), p.city ? 12 : 16), pitch: 0, duration: calm() ? 0 : 1100 })
  }
  // Landmarks stand on the Apple-style map as models. The Google-style one draws them, and shows the models once it is
  // tilted. They stay until it is flat again or a whole city is in sight.
  const styled = new Promise((go) => map.once('style.load', go))
  let rising = false
  const tilted = () => map.getPitch() > 18 && map.getZoom() > (marks.as === 'models' ? 12 : 14.4)
  const showMarks = (up = tilted()) => {
    const as = up ? 'models' : 'drawings'
    if (look !== 'google' || rising || marks.as === as) return
    marks.as = as
    return styled.then(async () => {
      if (layers.now.kind !== 'standard') return
      const own = addLandmarks(map, marks)
      await own.ready
      for (const l of own.landmarks) Object.defineProperty(l, 'label', { get: () => l.title, set() {}, configurable: true }) // no capitals here
      own.update({ as: marks.as })
      if (place?.landmark) drawPlace(place)
    })
  }
  showMarks()
  for (const change of ['pitch', 'zoom']) map.on(change, () => showMarks())
  // the map gives room from its top layer down: that of the pins comes before the landmarks, also when those are drawn later
  map.on('styledata', () => {
    const order = map.getLayersOrder(), top = Math.max(...LANDMARK_LAYERS.map((id) => order.indexOf(id)))
    order.forEach((id, i) => { if (i < top && id.startsWith('mu-room-')) map.moveLayer(id) })
  })
  /** Flies to a landmark: to the side from which its model looks best, or straight above its drawing */
  const goToMark = async (id) => {
    await styled
    const phoneView = ui.size === 'phone' && { offset: [0, 50] }
    addLandmarks(map).flyTo(id, { duration: calm() ? 0 : 1700, padding: covered, ...phoneView })
  }
  const see3d = async (id) => {
    if (layers.now.kind !== 'standard') layers.set({ kind: 'standard' })
    await showMarks(true)
    rising = true
    map.once('moveend', () => { rising = false; showMarks() })
    goToMark(id)
  }

  /** Shows a place: tells 'place' at once with what is known, and again each time more is known. */
  async function open(next, { fly, step = true, keep = true } = {}) {
    const my = ++turn
    still = !step
    tools.stop()
    place = next
    if (!keep) clearResults()
    clearTrip()
    emit('place', place, { first: true, busy: true })
    drawPlace(place)
    bring(place, fly)
    sync()
    still = false
    if (next.kind === 'pin' && !next.address && !next.label?.startsWith('No')) {
      const found = await live.addressAt(next.at).catch(() => null)
      if (my !== turn) return
      if (found) { place = { ...next, ...found, at: next.at }; emit('place', place, { busy: false }); drawPlace(place) }
      recents.add(place)
      sync()
      return
    }
    recents.add(place)
    const full = await live.fill(next, (more) => { if (my === turn) { place = more; emit('place', more, { busy: true }) } })
    if (my !== turn) return
    place = full
    if (full.kind !== next.kind) drawPlace(full)
    if (full.photos) recents.add(full)
    if (saved.has(full)) saved.add(full)
    emit('place', full, { busy: false })
  }
  const close = () => {
    if (!place) return
    turn++
    place = null
    unpin()
    if (results?.guide && !results.pins) drawResults()
    results?.pins?.select(null)
    emit('close')
    sync()
    // a list that the place cut short is looked for again
    if (results?.state === 'busy') search(results.group ? '' : results.text, { group: results.group, stay: true, step: false })
  }

  // ── looking for places ──
  let results = null
  const clearResults = () => { results?.pins?.remove(); results?.signs?.(); results = null }
  const drawResults = ({ numbers = true } = {}) => {
    results.pins?.remove()
    results.signs?.()
    results.signs = results.pins = null
    if (!numbers) return
    // the numbers of a guide stand in for the round signs of the same landmarks
    if (results.guide) results.signs = ui.hide(LANDMARK_LAYERS.filter((id) => id !== 'landmark-drawings'))
    results.pins = results.shown.length
      ? ui.pins(results.shown.map((p) => ({ ...p, ...(resultColour && !results.guide && { colour: resultColour }) })), { instead: ['place-pins'], crowded: true, type: results.guide ? 'number' : undefined, onpick: (p) => open(results.shown.find((r) => r.id === p.id) ?? p, { fly: false }) })
      : null
  }
  const fromTile = (f) => {
    const p = f.properties, names = live.both(p.name ?? '', p['name:en'] || p.name_en), area = f.sourceLayer === 'place'
    return {
      id: String(f.id ?? names.name), ...names, at: f.geometry.coordinates.slice(0, 2),
      ...(area ? { kind: 'place', city: p.class, label: { city: 'City', town: 'Town', village: 'Village', island: 'Island' }[p.class] ?? 'Neighbourhood' } : { kind: kindOf(p) ?? 'place', label: kinds[kindOf(p)]?.[2] ?? (p.subclass ?? 'Place').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) }),
    }
  }
  // the names the map itself holds: `layer` is 'poi' for shops and sights, 'place' for quarters and villages, 'transportation_name' for streets.
  // Only what one sees, or with `around` everything the map has loaded: also what a panel covers and what lies just past the edge
  const inTiles = (test, layer = 'poi', around = false) => {
    const [[w, s], [e, n]] = inSight(), from = middle(), all = new Map(), sight = ([x, y]) => around || (x > w && x < e && y > s && y < n)
    for (const feature of map.querySourceFeatures('osm', { sourceLayer: layer })) {
      const { id, properties } = feature
      if (!properties.name || !test(properties)) continue
      const { type, coordinates } = feature.geometry
      // of a street the nearest point in sight: a straight one often has no corner there, though it runs right through
      const lines = type === 'LineString' ? [coordinates] : type === 'MultiLineString' ? coordinates : null
      const [at] = (lines ? lines.flatMap((l) => [MapUI.nearest(l, MapUI.lengths(l), from).at ?? l[0], ...l]) : [coordinates]).filter(sight).sort((a, b) => metres(from, a) - metres(from, b))
      if (!at) continue
      const p = fromTile({ id, properties, geometry: { coordinates: at }, sourceLayer: layer }), key = lines ? p.name : `${p.name} ${at[0].toFixed(3)} ${at[1].toFixed(3)}`, far = metres(from, p.at)
      if (!(all.get(key)?.metres <= far)) all.set(key, { ...p, ...(lines && { kind: 'place', label: 'Street' }), metres: far, rank: properties.rank })
    }
    return [...all.values()].sort((a, b) => a.metres - b.metres)
  }
  /** So many of a long list: the nearest ones, and others from all over the part of the map one sees, not only from the busiest street */
  const spread = (list, most = 40, nearest = 8) => {
    const [[w, s], [e, n]] = inSight(), taken = new Set(list.slice(0, nearest))
    for (let gap = metres([w, s], [e, n]) / 14; taken.size < Math.min(most, list.length); gap = gap > 10 ? gap / 1.6 : -1) {
      for (const p of list) if (taken.size < most && !taken.has(p) && ![...taken].some((q) => metres(p.at, q.at) <= gap)) taken.add(p)
    }
    return list.filter((p) => taken.has(p))
  }
  // landmarks in sight belong to the things to see
  const marksInSight = () => { const [[w, s], [e, n]] = inSight(), from = middle(); return landmarks.filter(({ at: [x, y] }) => x > w && x < e && y > s && y < n).map((l) => ({ ...live.fromLandmark(l), metres: metres(from, l.at), rank: l.rank })) }

  const FEW = 5
  /** Looks for a kind of place ('cafe') or for a text ('Benaki') in the part of the map one sees. */
  async function search(text, { group = groupOf(text), step = true, stay = false } = {}) {
    const my = ++turn
    still = !step
    tools.stop()
    clearTrip()
    if (place) { place = null; unpin(); emit('close') }
    // the same question for another part of the map: the pins stay until the new ones are there
    const pins = stay && results && (group ? results.group === group : results.text === text) ? results.pins : null
    if (pins) results.pins = null
    clearResults()
    const title = group && !text ? GROUPS[group].name : text
    results = { text: title, group, places: [], shown: [], state: 'busy', from: { center: middle(), zoom: map.getZoom() }, pins }
    const mine = results
    emit('results', results)
    sync()
    still = false
    let found = []
    try {
      if (group) {
        if (map.getZoom() >= 13.6) { await settled(); if (my !== turn) return; found = inTiles(GROUPS[group].is) }
        // a map that is very near shows only two or three: then also those around the corner
        const seen = found.filter((p) => sees(p.at)).length + (group === 'sight' ? marksInSight().length : 0)
        if (!found.length || (!stay && seen < FEW)) {
          const [[w, s], [e, n]] = inSight(), before = found
          const more = await live.around(group, { at: middle(), km: Math.max(0.6, metres([w, s], [e, n]) / 2000) }).catch((error) => { if (before.length) return []; throw error })
          found = [...before, ...more.filter((p) => !before.some((q) => metres(p.at, q.at) < 150 && [p.name, p.local].some((name) => name && [q.name, q.local].includes(name))))].sort((a, b) => a.metres - b.metres)
        }
        if (group === 'sight') { const known = marksInSight(); found = [...known, ...found.filter((p) => !known.some((k) => metres(k.at, p.at) < 40 || k.name === p.name))] }
        // one place can stand in the map twice, as a point and as a house
        found = spread(found.filter((p, i) => !found.slice(0, i).some((q) => q.name === p.name && metres(q.at, p.at) < 150)))
      } else {
        const typed = written(text).filter(Boolean), names = (l) => [l.name, ...Object.values(l.names ?? {}), ...(l.aliases ?? [])].flatMap((n) => written(n))
        const own = landmarks.filter((l) => names(l).some((n) => typed.some((t) => n.includes(t)))).map((l) => ({ ...live.fromLandmark(l), exact: names(l).some((n) => typed.includes(n)), metres: metres(middle(), l.at) })).sort((a, b) => a.metres - b.metres)
        // the name of a landmark, or of a city, needs no search: it opens, wherever the map is
        const known = own.find((l) => l.exact)
        const famous = known ?? (await live.wellKnown(text, { at: middle(), zoom: map.getZoom() }))
        if (my !== turn) return
        if (famous) { clearResults(); open(famous, { step: false, fly: 'fit' }); return }
        const [[w, s], [e, n]] = inSight(), dx = (e - w) / 3, dy = (n - s) / 3
        const near = await live.named(text, { at: middle(), bounds: [[w - dx, s - dy], [e + dx, n + dy]] }).catch(() => [])
        found = near.length || own.length ? [...own.filter((l) => sees(l.at)), ...near] : []
        if (!found.length) found = [...own, ...((await live.anywhere(text, { at: middle(), zoom: map.getZoom(), limit: 10 })) ?? [])]
        found = found.filter((p, i) => !found.slice(0, i).some((q) => (q.name === p.name && metres(q.at, p.at) < 120) || (q.landmark && metres(q.at, p.at) < 150 && plain(p.name).includes(plain(q.name)))))
      }
    } catch {
      if (my !== turn) return
      mine.pins?.remove()
      Object.assign(mine, { state: 'silent', pins: null })
      emit('results', mine)
      return
    }
    if (my !== turn) return
    // one clear answer needs no list
    const same2 = (name) => plain(name ?? '') === plain(text)
    const clear = !group && (found.length === 1 ? found[0] : found.find((p) => (p.landmark || p.city) && (same2(p.name) || same2(p.local))))
    if (clear) { clearResults(); open(clear, { step: false, fly: sees(clear.at) && !clear.landmark ? undefined : 'fit' }); return }
    Object.assign(mine, { places: found, shown: found, state: found.length ? 'ready' : 'none', knowing: true })
    drawResults()
    emit('results', mine)
    if (found.length && !stay && (group ? found.filter((p) => sees(p.at)).length < Math.min(FEW, found.length) : found.length > 1 || !sees(found[0].at))) {
      mine.from = null // what the map shows after this move is what was looked at
      map.once('moveend', () => { mine.from = { center: middle(), zoom: map.getZoom() } })
      ui.fit(MapUI.box(found.slice(0, 20).map((p) => p.at)), { maxZoom: Math.max(15, map.getZoom()), ...(group && { pitch: 0 }) })
    }
    // hours, phones and photos come a moment later, for all of them in one question
    const more = await live.enrich(found).catch(() => found)
    if (my !== turn && results !== mine) return
    const withPhotos = more.map((p) => { const guide = p.photos ? null : live.guideOf(p); return guide?.photo ? { ...p, photos: [{ ...guide.photo, title: guide.title }] } : p })
    Object.assign(mine, { places: withPhotos, shown: mine.shown.map((p) => withPhotos.find((w) => w.id === p.id) ?? p), knowing: false })
    emit('results', mine)
  }
  /** Shows places of a list, for example a guide, with numbers on the map: { id, title, places } */
  function guide(list, { step = true } = {}) {
    turn++
    still = !step
    tools.stop()
    clearTrip()
    if (place) { place = null; unpin(); emit('close') }
    clearResults()
    const places = list.places.map((p, i) => ({ ...p, number: i + 1 }))
    results = { guide: list.id, text: list.title, places, shown: places, state: 'ready', from: null }
    drawResults()
    emit('results', results)
    ui.fit(MapUI.box(heart(places)), { maxZoom: 16, pitch: 0, bearing: 0 })
    sync()
    still = false
  }
  // the places that stand together: one far away (Sounion among the monuments of Athens) must not make the map small
  const heart = (places) => {
    const mid = (values) => [...values].sort((a, b) => a - b)[values.length >> 1]
    const centre = [mid(places.map((p) => p.at[0])), mid(places.map((p) => p.at[1]))], far = mid(places.map((p) => metres(centre, p.at)))
    return places.map((p) => p.at).filter((at) => metres(centre, at) < Math.max(4000, far * 8))
  }
  /** Shows only the results that fit: app.filter((place) => …) */
  const filter = (test) => {
    if (!results) return
    const shown = results.places.filter(test)
    if (shown.length === results.shown.length && shown.every((p, i) => p.id === results.shown[i].id)) return
    results.shown = shown
    drawResults()
    emit('results', results)
  }
  /** The map has moved away from where the results were looked for */
  const strayed = () => results?.state === 'ready' && results.from && (Math.abs(map.getZoom() - results.from.zoom) > 0.8 || metres(middle(), results.from.center) > metres(...inSight()) / 5)

  /** What could be meant while someone types; own places come at once, the well-known ones of the world with `tell` a moment later */
  let typing = 0
  // with every key all names of the map are looked at, in a town over ten thousand: the ways to write each are worked out once
  const ways = new Map()
  const waysOf = (p) => {
    const key = `${p.name}|${p['name:en']}|${p['name:latin']}`
    if (!ways.has(key)) { if (ways.size > 1e5) ways.clear(); ways.set(key, live.spellings(p).flatMap((name) => written(name))) }
    return ways.get(key)
  }
  async function suggest(text, tell) {
    const my = ++typing, typed = written(text), asked = typed.map((t) => t.split(' '))
    if (!typed[0]) { tell([]); return }
    // the words of a name one after the other, each at least begun: 'vas. sofias' is Vasilissis Sofias, 'st pauls' St Paul's, 'sacre coeur' Sacré-Cœur
    const begins = (name) => asked.some((ask) => ` ${name}`.includes(` ${ask[0]}`) && name.split(' ').some((_, i, words) => ask.every((t, k) => words[i + k]?.startsWith(t))))
    const starts = (name) => written(name ?? '').some(begins)
    const mine = [...recents.all(), ...saved.all()].filter((p) => starts(p.name) || starts(p.local)).slice(0, 3).map((p) => ({ ...p, recent: true }))
    // the best first: a name that is or begins like this counts more than a word inside it, and what is near more than what is far
    const at = middle(), zoom = map.getZoom(), pull = live.pullOf(zoom), fits = (names) => Math.max(...names.filter(Boolean).flatMap((n) => written(n)).map((n) => (typed.includes(n) ? 0.3 : typed.some((t) => n.startsWith(t)) ? 0.15 : 0)))
    const known = landmarks.map((l) => [l, [l.name, ...Object.values(l.names ?? {}), ...(l.aliases ?? [])]]).filter(([, names]) => names.some(starts)).map(([l, names]) => { const far = metres(at, l.at); return { ...live.fromLandmark(l), metres: far, score: 0.3 + fits(names) + pull * Math.exp(-far / 90000) } }).sort((a, b) => b.score - a.score || a.metres - b.metres)
    const like = (p) => waysOf(p).some(begins), here = (layer, most, extra) => inTiles(like, layer, true).map((p) => ({ ...p, score: extra + pull + fits([p.name, p.local]) })).sort((a, b) => b.score - a.score).slice(0, most)
    const onMap = () => (typed[0].length < 2 ? [] : [...here('place', 2, 0.15), ...(zoom > 13.5 ? [...here('poi', 3, 0), ...here('transportation_name', 2, 0.05)] : [])])
    const groups = groupsLike(text).map((group) => ({ group, name: GROUPS[group].name, kind: GROUPS[group].kind }))
    // a street is another place than the stop, the shop or the board that is called like it, but not another than its square, its bridge or its landmark
    const road = (p) => p.label === 'Street', apart = (p, q) => road(p) !== road(q) && ![p, q].some((x) => x.landmark || x.label === 'Square' || x.label === 'Bridge')
    const twice = (p, q) => !apart(p, q) && (same(p, q) || (plain(p.name) === plain(q.name) && metres(p.at, q.at) < (p.city || q.city ? 9000 : 300)))
    // of two that are the same place the landmark stays, for it has a model, with the better of both scores
    const join = (...lists) => {
      const all = []
      for (const p of lists.flat()) { const had = all.find((q) => twice(p, q)); if (had) had.score = Math.max(had.score, p.score); else all.push({ ...p }) }
      return [...groups, ...[...mine, ...all.filter((p) => !mine.some((q) => twice(p, q))).sort((a, b) => b.score - a.score)].slice(0, 8)]
    }
    const ready = map.loaded(), first = onMap()
    tell(join(known, first), true)
    await wait(60)
    if (my !== typing) return
    let more = [], state
    try { more = await live.suggest(text, { at, zoom }) } catch { state = 'silent' }
    if (my !== typing) return
    let told = join(known, more, first)
    tell(told, !ready, state)
    // streets and shops come out of the map itself. While it is loading, the list looks again with every part of the town that arrives, and only at the end does it say that there is nothing
    if (ready) return
    let fresh = false
    const arrived = (e) => { if (e.sourceId === 'osm' && e.tile) fresh = true }, seen = (list) => list.map((p) => `${p.name} ${p.label}`).join('|')
    map.on('sourcedata', arrived)
    for (let end = Date.now() + 9000, done = false; !done && my === typing;) {
      await wait(150)
      done = map.loaded() || Date.now() > end
      if (my !== typing || !(done || fresh)) continue
      fresh = false
      const next = join(known, more, onMap())
      if (done || seen(next) !== seen(told)) tell((told = next), !done, state)
    }
    map.off('sourcedata', arrived)
  }
  const stopTyping = () => { typing++ }

  // ── trips ──
  let lines = null
  let stops = []
  let quiet = [] // the map's own signs of the stops step back
  const undraw = () => { lines?.remove(); lines = null; for (const m of stops) m.remove(); stops = []; for (const undo of quiet) undo(); quiet = [] }
  const named = (p) => (look === 'google' ? p?.name : undefined)
  const hush = (places) => {
    const signs = places.filter((p) => p.landmark).flatMap(({ landmark: id }) => ['landmark', 'drawing'].flatMap((kind) => ['light', 'dark'].map((theme) => `${kind}|${id}|${theme}`)))
    quiet = [ui.instead(places.flatMap((p) => [p.name, p.local]), ['place-pins', 'landmark-pins'])]
    if (signs.length) quiet.push(ui.sift(LANDMARK_LAYERS, [['!', ['in', ['coalesce', ['get', 'icon'], ''], ['literal', signs]]]]))
  }
  const drawTrip = (what) => {
    if (what === 'chosen' && lines) { lines.select(trip.chosen); return }
    if (what !== 'routes') return
    undraw()
    const at = trip.stops.filter(Boolean)
    if (at.length) hush(at)
    if (trip.routes.length) {
      lines = ui.routes(trip.routes, { selected: trip.chosen, callouts: 'always', names: look === 'google', fit: { pitch: 0, bearing: 0 }, from: trip.ends[0], to: trip.ends[1], onpick: (r) => trip.choose(r.id) })
      stops = trip.stops.slice(1, -1).map((p, i) => ui.put(ui.stop('stop', look === 'apple' ? i + 1 : String.fromCharCode(66 + i), named(p)), p.at))
    } else {
      stops = trip.stops.map((p, i) => p && ui.put(ui.stop(i === 0 ? 'start' : i === trip.stops.length - 1 ? 'end' : 'stop', '', named(p)), p.at)).filter(Boolean)
      if (at.length === 1 && trip.state === 'empty' && !sees(at[0].at)) map.flyTo({ center: at[0].at, zoom: Math.max(14, map.getZoom()), duration: calm() ? 0 : 900 })
    }
  }
  const trip = new Trip((what) => {
    if (!tripOn) return
    drawTrip(what)
    emit('trip', trip, what)
    if (what === 'routes' || what === 'chosen') sync()
  })
  let tripOn = false
  const clearTrip = () => { if (!tripOn) return; tripOn = false; undraw(); trip.clear() }
  /** Opens the directions: app.directions({ to: place }) */
  function directions({ from = null, to = null, stops: list, mode, avoid, step = true } = {}) {
    turn++
    still = !step
    tools.stop()
    if (place) { place = null; unpin() }
    clearResults()
    tripOn = true
    emit('trip', trip, 'open')
    trip.start({ stops: list ?? [from, to], mode, avoid })
    sync()
    still = false
  }

  // ── tools: measure, how far one gets, photos from the street ──
  let tool = null
  const tools = {
    get now() { return tool?.name ?? null },
    stop() { if (!tool) return; const was = tool; tool = null; was.end(); emit('tool', null) },
    measure() {
      this.stop()
      if (place) close()
      const tell = (m) => emit('tool', 'measure', { points: 0, metres: 0, ...m })
      const line = ui.measure({ kind: 'line', onchange: tell })
      tool = { name: 'measure', end: () => line.remove() }
      tell()
    },
    async reach(at = place?.at ?? middle(), mode = 'walk', minutes = [5, 10, 15]) {
      this.stop()
      const mine = tool = { name: 'reach', end: () => { mine.area?.remove(); mine.dot?.remove() } }
      const state = { at, mode, minutes, state: 'busy' }
      mine.dot = ui.put(ui.stop('start'), at)
      emit('tool', 'reach', state)
      try {
        const found = await live.reach(at, mode, minutes)
        if (tool !== mine) return
        mine.area = ui.reach(found)
        mine.area.fit({ padding: 40 })
        const rows = minutes.map((min) => { const f = found.features.find((x) => x.properties.contour === min), ring = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.type === 'LineString' ? f.geometry.coordinates : f.geometry.coordinates[0][0]; return { min, text: ui.area(MapUI.areaOf(ring), 1) } })
        emit('tool', 'reach', { ...state, state: 'ready', rows, show: (min) => mine.area.show(min) })
      } catch {
        if (tool === mine) emit('tool', 'reach', { ...state, state: 'silent' })
      }
    },
  }

  // ── where am I ──
  let me = null
  let watch = 0
  /** Finds the person and shows the blue dot; throws with a sentence when that is not possible */
  const locate = () => new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('This browser does not tell where you are')); return }
    const show = ({ coords }) => {
      const at = [coords.longitude, coords.latitude], heading = Number.isFinite(coords.heading) ? coords.heading : undefined
      me?.marker.remove()
      me = { at, marker: new maplibregl.Marker({ element: ui.dot({ heading }) }).setLngLat(at).addTo(map) }
      return { name: 'Your location', kind: 'person', at, dot: true, me: true }
    }
    navigator.geolocation.getCurrentPosition(
      (p) => { resolve(show(p)); navigator.geolocation.clearWatch(watch); watch = navigator.geolocation.watchPosition(show, () => {}) },
      (e) => reject(new Error(e.code === 1 ? 'This page may not see where you are. Allow it in the browser.' : 'Your place could not be found')),
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 },
    )
  })
  const goToMe = async () => { const here = await locate(); map.flyTo({ center: here.at, zoom: Math.max(15.5, map.getZoom()), duration: calm() ? 0 : 1200 }); return here }

  // ── taps on the map ──
  const layersThere = (ids) => ids.filter((id) => map.getLayer(id))
  const hit = (point) => {
    const box = [[point.x - 5, point.y - 5], [point.x + 5, point.y + 5]]
    if (map.queryRenderedFeatures(box, { layers: layersThere(LANDMARK_LAYERS) }).length) return 'landmark'
    const street = layers.now.street && map.queryRenderedFeatures(box, { layers: layersThere(['site-street-dot', 'site-street-line']) })
    if (street?.length) return { street: street.find((f) => f.layer.id === 'site-street-dot') ?? street[0] }
    // shops that stand on their roofs are drawn above the map, so the map itself does not know where they are
    const shop = map.getLayer('place-signs') && addPlaces(map).at(point, 5)
    if (shop) return { ...shop, geometry: { coordinates: shop.at }, sourceLayer: 'poi' }
    return map.queryRenderedFeatures(box, { layers: layersThere(NAMES) }).find((f) => f.properties.name)
  }
  map.on('click', (e) => {
    if (tool?.name === 'measure' || e.originalEvent.target !== map.getCanvas()) return
    if (map.queryRenderedFeatures(e.point, { layers: layersThere(['mu-routes-hit']) }).length) return
    const found = hit(e.point), at = e.lngLat.toArray()
    if (found === 'landmark') return
    if (found?.street) emit('street', { at, id: found.street.layer.id === 'site-street-dot' ? found.street.properties.id : undefined })
    else if (found) emit('tap', fromTile(found))
    else emit('ground', at)
  })
  let looking = 0
  map.on('mousemove', (e) => {
    if (looking || tool?.name === 'measure') return
    looking = requestAnimationFrame(() => { looking = 0; if (!map.isMoving()) map.getCanvas().style.cursor = hit(e.point) ? 'pointer' : '' })
  })
  const menu = (e) => { if (tool?.name !== 'measure') emit('menu', { at: e.lngLat.toArray(), point: e.point }) }
  map.on('contextmenu', menu)
  // a finger that rests on the map asks for the same
  let resting = 0
  map.on('touchstart', (e) => { clearTimeout(resting); if (e.points.length === 1) resting = setTimeout(() => menu(e), 560) })
  for (const name of ['touchmove', 'touchend', 'touchcancel', 'movestart']) map.on(name, () => clearTimeout(resting))

  // ── the address of the page, the last view, the time zone of what one looks at ──
  const view = () => ({ center: middle(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() })
  const state = () => ({ view: view(), place, guide: results?.guide, search: results?.text, trip: tripOn && trip.stops.some(Boolean) ? trip : null })
  // Something else on the page (a place, a list, the directions) is a step the back button undoes; the map moving is not,
  // and neither is what the page does by itself or when one goes back (`still`).
  let shown = ''
  let still = false
  const sync = () => {
    const now = place ? `place ${place.at}` : results ? `list ${results.guide ?? results.text}` : tripOn ? 'trip' : ''
    if (address.show(state(), { step: now !== shown && !still })) shown = now
    const what = place ? place.name : results ? results.text : tripOn ? [trip.stops[0], trip.stops.at(-1)].filter(Boolean).map((p) => p.name).join(' to ') || 'Directions' : ''
    document.title = what ? `${what} - Maps` : 'Maps'
  }
  const link = () => { sync(); return location.href }
  let zoneAt = null
  const zone = async () => {
    const at = middle()
    if (zoneAt && metres(at, zoneAt) < 2e5) return
    zoneAt = at
    const now = await live.weather(at).catch(() => null)
    if (now?.zone) { ui.options.zone = now.zone; if (place) emit('place', place, { busy: false }) }
  }
  map.on('moveend', () => { sync(); set({ [`view-${look}`]: view() }); emit('moved', { strayed: strayed() }); zone() })
  const restore = ({ view: next, place: p, search: text, guide: list, trip: way }, { first } = {}) => {
    still = true
    if (next && !first) map.jumpTo(next)
    if (p) {
      const mark = p.id?.startsWith('L-') && landmarks.find((l) => l.id === p.id.slice(2))
      open(mark ? live.fromLandmark(mark) : { kind: 'place', ...p }, { fly: next ? false : undefined, step: false })
    } else if (list) emit('guide', list)
    else if (way) directions({ stops: way.stops, mode: way.mode, step: false })
    else if (text) search(text, { step: false, stay: true })
    else if (!first) { close(); clearTrip(); clearResults(); emit('home') }
    still = true
    sync()
    still = false
  }
  addEventListener('popstate', () => restore(address.read()))

  const app = {
    map, ui, live, layers, on, emit, trip, tools, recents, saved, theme, setTheme, frame, inSight, middle, settled,
    open, close, search, suggest, stopTyping, filter, guide, directions, see3d, locate, goToMe, link, set, setting, sees, cover,
    get place() { return place },
    get results() { return results },
    get tripOn() { return tripOn },
    get covered() { return covered },
    /** Back to the plain map */
    home() { turn++; tools.stop(); if (place) { place = null; unpin() } clearResults(); clearTrip(); emit('home'); sync() },
    toggleSave(p) { saved.has(p) ? saved.remove(p) : saved.add(p); emit('saved'); return saved.has(p) },
    /** In which lists a place is kept: ['favourites', 'want']; an empty one takes it off */
    keep(p, lists) { lists.length ? saved.add(p, lists) : saved.remove(p); emit('saved') },
    setUnits(units) { ui.options.units = units; set({ units }); if (place) emit('place', place, { busy: false }); else if (results) emit('results', results); else if (tripOn) emit('trip', trip, 'routes') },
    setLang(lang) { live.words.lang = lang; set({ lang }); layers.set({ lang }) },
    /** Called once by the site when its panels are ready */
    begin() {
      emit('size', ui.size)
      emit('theme', theme())
      restore(asked, { first: true })
      zone()
    },
  }
  return app
}
