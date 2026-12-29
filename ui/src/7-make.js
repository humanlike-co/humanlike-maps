// ───────────────────────────── the panel, the corners of the map, and the kit itself ─────────────────────────────
// MapLibre 4 and 5 forget the data behind a tile when its layers change twice while it is still being made. From then on a
// click there finds nothing and throws an error. So the next change waits until the tile is done. MapLibre 6 needs none of this.
const steady = (lib) => {
  const own = lib?.GeoJSONSource?.prototype, { loadTile, abortTile } = own ?? {}, making = new WeakMap()
  if (loadTile?.length !== 1 || !abortTile || own.steady || parseInt(lib.getVersion?.()) > 5) return
  own.steady = true
  own.loadTile = function (tile) {
    const now = making.get(tile); if (now) return now.next ??= now.done.then(() => { tile.state = 'reloading'; return this.loadTile(tile) })
    const made = loadTile.call(this, tile), job = {}, free = () => { if (making.get(tile) === job) making.delete(tile) }
    job.done = made.then(free, free); making.set(tile, job); return made
  }
  own.abortTile = function (tile) { making.delete(tile); return abortTile.call(this, tile) }
}
function addFrame(ui, o) {
  const map = o.map, bin = [], kept = new Set(); ui.onclear = (f) => bin.push(f)
  if (!map) return
  steady(o.maplibre ?? globalThis.maplibregl)
  const root = map.getContainer(), { icon } = ui.raw, frame = dom(html`<div class="mu-ui"><div class="mu-ctrl"></div><div class="mu-corner"></div><div class="mu-top"></div><div class="mu-side"></div><div class="mu-foot"></div><div class="mu-credit"></div><div class="mu-panel" hidden><button type="button" class="mu-grip" aria-label="Make the panel larger or smaller"></button><div class="mu-in"></div><button type="button" class="mu-more" hidden>Show all</button></div></div>`)
  root.append(frame); const panel = frame.querySelector('.mu-panel'), inside = frame.querySelector('.mu-in'), grip = frame.querySelector('.mu-grip'), more = frame.querySelector('.mu-more'); more.onclick = () => { settle('full'); pad() }
  ui.frame = frame; ui.slot = (name) => frame.querySelector('.mu-' + name)
  // the room that buttons and chips take on the map, the kit's, MapLibre's and yours (option rooms: () => elements), in pixels: [[left, top, right, bottom]]; names and bubbles keep out of it
  let boxes = [], seen = 0; ui.taken = () => { const now = performance.now(); if (now - seen > 200) { seen = now; const own = root.getBoundingClientRect(); boxes = [...frame.querySelectorAll('.mu-ctrl > :not(.mu-push), .mu-corner > *, .mu-foot > *'), ...(map?.getContainer().querySelectorAll('.maplibregl-ctrl') ?? []), ...(o.rooms?.() ?? [])].filter((e) => e.offsetWidth).map((e) => { const r = e.getBoundingClientRect(); return [r.left - own.left - 3, r.top - own.top - 3, r.right - own.left + 3, r.bottom - own.top + 3] }) } return boxes }
  // who made the map: ui.credit([['© OpenStreetMap', 'https://www.openstreetmap.org/copyright']])
  ui.credit = (list) => frame.querySelector('.mu-credit').replaceChildren(dom(html`<span>${list.map(([name, url]) => html`<a href="${web(url)}" target="_blank" rel="noopener">${name}</a>`)}</span>`))
  // layers come back by themselves after every setStyle
  const ready = () => map.style?._loaded; ui.keep = (add) => { const k = { add, off: null }; kept.add(k); if (ready()) k.off = add(); return () => { kept.delete(k); try { k.off?.() } catch {} } }
  // a phone may take the graphics memory away. MapLibre then brings the old style back with our layers in it: these go off before they come again
  let robbed = false; const rob = ({ type }) => { robbed = type === 'webglcontextlost' || !ready() }; map.on('webglcontextlost', rob); map.on('webglcontextrestored', rob)
  const again = () => { const first = robbed; robbed = false; kept.forEach((k) => { if (first) try { k.off?.() } catch {} k.off = k.add() }) }; map.on('style.load', again)
  // after a change of look without a new style (setLook of humanlike-maps, setStyle with diff): ui.again() puts everything back
  ui.again = () => { if (ready()) kept.forEach((k) => { try { k.off?.() } catch {} k.off = k.add() }) }
  // a style that loads while the map moves can give the map its old size back, and it is drawn squeezed: put that right when the move ends
  let mending = false; const odd = () => root.clientWidth && map.transform && (Math.abs(map.transform.width - root.clientWidth) > 1 || Math.abs(map.transform.height - root.clientHeight) > 1), mend = () => { if (mending || !odd()) return; mending = true; map.resize(); mending = odd() }; map.on('moveend', mend)
  const sides = () => ui.sides(); map.on('moveend', sides); map.on('idle', sides)
  // wide maps keep the panel at the left; narrow ones make it a sheet that is pulled up
  let size = '', height = 0, level = 'half'
  const tall = () => root.clientHeight, whole = () => inside.scrollHeight + 22
  const grows = root.hasAttribute('data-grow'), heights = () => { const all = whole(), H = tall(), full = grows ? all : Math.min(all, H - 54), half = Math.min(all, Math.round(Math.min(H, 700) * .5)); return { peek: Math.min(half, 128), half, full } }
  // the map moves until all of it can be seen: ui.fit([[west, south], [east, north]]). When the panel opens on the way there, only the rest of the map counts
  // around it stays the room of the option margins: (size) => ({ top, right, bottom, left }), less of it on a very small map
  const room = (m = 56) => { const all = typeof m === 'number' ? { top: m, right: m, bottom: m, left: m } : { top: 0, right: 0, bottom: 0, left: 0, ...m }, was = map.getPadding(), kx = Math.min(1, Math.max(0, root.clientWidth - (was.left ?? 0) - (was.right ?? 0) - 90) / (all.left + all.right || 1)), ky = Math.min(1, Math.max(0, root.clientHeight - (was.top ?? 0) - (was.bottom ?? 0) - 90) / (all.top + all.bottom || 1)); return { top: all.top * ky, bottom: all.bottom * ky, left: all.left * kx, right: all.right * kx } }
  let going = null; ui.fit = (bounds, opt) => { const g = going = { bounds, opt }; let left = 2; const done = () => { if (!--left && going === g) going = null }; map.once('moveend', done); requestAnimationFrame(done); map.fitBounds(bounds, { maxZoom: 16.5, duration: calm() ? 0 : 700, ...opt, padding: room(opt?.padding ?? o.margins?.(size)) }) }
  const pad = () => { if (o.pad === false || frame.dataset.quiet) return; const p = panel.hidden ? { left: 0, bottom: 0 } : size === 'phone' ? { left: 0, bottom: Math.min(height, tall() * .55) } : { left: panel.offsetWidth + 12, bottom: 0 }; const next = { top: 0, right: 0, ...p }, was = map.getPadding(), g = going; if (Object.keys(next).every((k) => Math.abs(next[k] - (was[k] ?? 0)) < 1)) return; map.setPadding(next); if (g) ui.fit(g.bounds, g.opt) }
  // on a page that grows (data-grow) nothing scrolls inside: what does not fit waits behind "Show all", and the page makes room for it
  const settle = (to = level, soft = true) => {
    level = to; seen = -1e9; const phone = size === 'phone'; if (grows) o.onpanel?.(panel.hidden || to !== 'full' ? 0 : phone ? whole() + 54 : inside.scrollHeight + 24, size)
    if (phone) { height = heights()[to]; panel.style.transition = soft && !calm() ? '' : 'none'; panel.style.height = height + 'px' } else { panel.style.height = ''; height = 0 }
    panel.dataset.level = to; more.hidden = !grows || phone || to === 'full' || inside.scrollHeight <= tall() - 22
    frame.style.setProperty('--sheet', phone && !panel.hidden ? height + 'px' : '0px'); frame.style.setProperty('--pane', !phone && !panel.hidden ? panel.offsetWidth + 12 + 'px' : '0px')
  }
  const measure = () => { const next = (o.width?.() ?? root.clientWidth) < (o.phone ?? 600) ? 'phone' : 'wide'; if (next !== size) { size = root.dataset.size = next; settle(level, false); pad(); o.onsize?.(size) } }
  const watch = new ResizeObserver(measure); watch.observe(root); const grow = new ResizeObserver(() => { if (!panel.hidden) settle(level) }); measure()
  grip.onpointerdown = (e) => { e.preventDefault(); grip.setPointerCapture(e.pointerId); const y0 = e.clientY, h0 = height; let moved = 0; panel.style.transition = 'none'; grip.onpointermove = (m) => { moved = m.clientY - y0; const { full } = heights(); height = Math.max(90, Math.min(full, h0 - moved)); panel.style.height = height + 'px' }
    grip.onpointerup = grip.onpointercancel = () => { grip.onpointermove = grip.onpointerup = grip.onpointercancel = null; const h = heights(); if (Math.abs(moved) < 4) settle(level === 'full' ? 'half' : 'full'); else { const aim = height - Math.sign(moved) * 40; settle(Object.keys(h).reduce((a, b) => Math.abs(h[b] - aim) < Math.abs(h[a] - aim) ? b : a)) } pad() } }
  grip.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); settle(level === 'full' ? 'half' : 'full'); pad() } }
  // show anything in the panel: ui.panel(ui.card(place))
  ui.panel = (el, { level: to = 'half', quiet } = {}) => { panel.querySelector('.mu-viewer')?.remove(); inside.replaceChildren(...[el].flat()); grow.disconnect(); for (const c of inside.children) grow.observe(c); panel.hidden = false; inside.scrollTop = 0; panel.dataset.quiet = quiet ? '' : undefined; settle(to, false); pad(); if (!calm()) inside.animate([{ opacity: .2, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' }); return el }
  // on a phone the sheet comes up when something in it opens that would lie below the edge
  ui.raise = () => { if (size === 'phone' && !panel.hidden && level !== 'full') { settle('full'); pad() } }
  ui.closePanel = () => { panel.hidden = true; inside.replaceChildren(); settle('half', false); pad(); o.onclose?.() }
  Object.defineProperty(ui, 'size', { get: () => size }); ui.clear = () => { bin.splice(0).reverse().forEach((f) => f()); panel.hidden = true; inside.replaceChildren(); for (const s of ['top', 'side', 'foot', 'corner']) ui.slot(s).replaceChildren(); settle('half', false); pad() }
  ui.destroy = () => { ui.clear(); watch.disconnect(); grow.disconnect(); map.off('style.load', again); map.off('webglcontextlost', rob); map.off('webglcontextrestored', rob); map.off('moveend', mend); map.off('moveend', sides); map.off('idle', sides); frame.remove() }
}

function MapUI(options = {}) {
  const o = { map: null, look: 'apple', theme: 'light', units: 'km', locale: 'en-GB', ...options }, ui = { options: o, raw: {}, dom, html }, root = o.root ?? o.map?.getContainer(); o.look = { cupertino: 'apple', material: 'google' }[o.look] ?? o.look
  ui.scope = (el, theme = o.theme) => { el.classList.add('mu'); el.dataset.look = o.look; el.dataset.theme = theme; return el }; if (root) ui.scope(root)
  ui.setTheme = (theme) => { o.theme = theme; if (root) root.dataset.theme = theme; ui.reachColours = REACH[o.look][theme === 'dark' ? 'dark' : 'light'] }
  const n = (v, d) => v.toLocaleString(o.locale, { maximumFractionDigits: d })
  ui.dist = (m) => o.units === 'miles' ? (m < 160 ? `${Math.max(10, Math.round(m * 3.28084 / 10) * 10)} ft` : `${n(m / 1609.344, m < 16093 ? 1 : 0)} mi`) : m < 995 ? `${m < 30 ? (m > 0 ? Math.max(1, Math.round(m)) : 0) : m < 200 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50} m` : `${n(m / 1000, m < 99500 ? 1 : 0)} km`
  ui.area = (m, digits = 2) => m < 1e5 ? `${n(m, 0)} m²` : `${n(m / 1e6, digits)} km²`
  ui.time = (min) => min < 1 ? '1 min' : min < 60 ? `${Math.round(min)} min` : `${Math.floor(Math.round(min) / 60)} h${Math.round(min) % 60 ? ` ${Math.round(min) % 60} min` : ''}`
  ui.count = (v) => v < 1e4 ? n(v, 0) : v.toLocaleString(o.locale, { notation: 'compact', maximumFractionDigits: 1 })
  const hm = { hour: /US/.test(o.locale ?? '') ? 'numeric' : '2-digit', minute: '2-digit' }; ui.clock = (t) => typeof t === 'number' ? new Date(Date.UTC(2026, 0, 1, 0, Math.round(t) % 1440)).toLocaleTimeString(o.locale, { ...hm, timeZone: 'UTC' }) : t.toLocaleTimeString(o.locale, { ...hm, timeZone: o.zone })
  for (const add of [addBadges, addFrame, addPins, addCards, addRoutes, addTools]) add(ui, o)
  return ui
}

// ───────────────────────────── live answers from free services ─────────────────────────────
// Meant for trying out and small sites: one question a second for each server, and name OpenStreetMap. For more, run your own and give its address as `server`.
// What each server allows is in README.md: read it before you put a page online.
const turnOf = {}, missed = {}, pause = (ms) => new Promise((r) => setTimeout(r, ms)), polite = async (url, init, last) => {
  const host = new URL(url).host, miss = missed[host] ??= { times: 0, until: 0 }, rest = () => { if (Date.now() < miss.until) throw new Error(`${host} did not answer and is left alone for a moment`) }
  rest(); const free = Math.max(Date.now(), turnOf[host] ?? 0); turnOf[host] = free + 1100; await pause(free - Date.now()); rest()
  try { const r = await fetch(url, { signal: AbortSignal.timeout(last ? 9000 : 6000), ...init }); if (!r.ok) throw Object.assign(new Error(`${host} answered ${r.status}`), { status: r.status }); const answer = await r.json(); miss.times = 0; return answer }
  catch (e) {
    // nobody wants the answer any more, or the server is there and only has nothing for this question
    if (init?.signal?.aborted || (e.status && e.status < 500 && e.status !== 429 && e.status !== 403)) throw e
    // no answer: ask once more, a moment later. But a server that is silent again or has had enough of us is left alone, for 20 seconds first, then longer each time, up to 5 minutes
    if (!last && !miss.times && e.status !== 429 && e.status !== 403) { await pause(600); return polite(url, init, true) }
    if (++miss.times > 1) miss.until = Date.now() + Math.min(300, 20 * 2 ** (miss.times - 2)) * 1000
    throw e
  }
}
globalThis.addEventListener?.('online', () => { for (const host in missed) delete missed[host] })
const post = (url, body) => polite(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body) })
// what kind of place it is, in one or two words: 'Greek restaurant', 'Coffee shop', 'Bakery', 'Book shop'
const PLAIN = { cafe: 'café', fast_food: 'fast food', supermarket: 'supermarket', bakery: 'bakery', mall: 'shopping centre', convenience: 'convenience store', kiosk: 'kiosk', department_store: 'department store', hairdresser: 'hairdresser', travel_agency: 'travel agency', art: 'art gallery', chemist: 'chemist', laundry: 'laundry', butcher: 'butcher', florist: 'florist', optician: 'optician', guest_house: 'guest house', bus_station: 'bus station', place_of_worship: 'place of worship', archaeological_site: 'archaeological site', artwork: 'work of art', apartment: 'apartments' }
const wordOf = (t, kind) => {
  const say = (v) => PLAIN[v] ?? v.replace(/_/g, ' '), dish = t.cuisine?.split(';')[0].trim()
  if (dish && /restaurant|cafe|fast_food/.test(t.amenity ?? '')) { if (dish === 'coffee_shop' || dish === 'coffee') return 'Coffee shop'; const food = dish.replace(/_/g, ' '); return `${food} ${t.amenity === 'cafe' ? 'café' : /shop|bar|house|grill$/.test(food) ? '' : t.amenity === 'fast_food' ? 'fast food' : 'restaurant'}`.trim() }
  if (t.shop && t.shop !== 'yes') return PLAIN[t.shop] ?? `${say(t.shop)} shop`
  return say([t.tourism, t.amenity, t.leisure, t.historic].find((v) => v && v !== 'yes') ?? KINDS[kind][2])
}
// what OpenStreetMap knows of a place → the place object of the cards
function fromTags(t, at, spell = latin) {
  const kind = ['tourism', 'amenity', 'shop', 'leisure', 'historic', 'railway', 'public_transport', 'office', 'craft', 'natural'].map((k) => KIND_OF[t[k]] ?? (k === 'shop' && t.shop ? 'shop' : null)).find(Boolean) ?? 'place', word = wordOf(t, kind)
  const first = (v) => v?.split(';')[0].trim(), name = t['name:en'] ?? t.int_name ?? latin(t.name ?? ''), street = [spell(t['addr:street'] ?? ''), t['addr:housenumber']].filter(Boolean).join(' '), yes = (k) => /^(yes|wlan|customers|only)$/.test(t[k] ?? ''), good = [yes('wheelchair') && 'wheelchair', yes('internet_access') && 'wifi', yes('outdoor_seating') && 'outside', yes('toilets') && 'toilet', yes('dog') && 'pets', yes('air_conditioning') && 'air'].filter(Boolean), pays = [yes('payment:cards') || yes('payment:credit_cards') || yes('payment:visa') ? 'card' : '', yes('payment:contactless') || yes('payment:apple_pay') || yes('payment:google_pay') ? 'phone' : '', yes('payment:cash') ? 'cash' : ''].filter(Boolean)
  return { name, local: t.name !== name ? t.name : undefined, kind, label: word[0].toUpperCase() + word.slice(1), at, address: [street, [t['addr:postcode'], spell(t['addr:city'] ?? '')].filter(Boolean).join(' ')].filter(Boolean).join(', ') || undefined, phone: first(t.phone ?? t['contact:phone']), website: first(t.website ?? t['contact:website']), hours: t.opening_hours, entry: t.charge ?? (t.fee === 'no' ? 'Free' : undefined), good: good.length ? good : undefined, pays: pays.length ? pays : undefined }
}
const NOMINATIM = 'https://nominatim.openstreetmap.org'
// Nominatim's words for a kind of place, where they are not the ones we say
const WORD = { cafe: 'cafe', shop: 'clothes shop', grocery: 'supermarket', sight: 'attraction', hill: 'peak', fuel: 'fuel', ferry: 'ferry terminal' }
// one answer of Nominatim → the plain words of OpenStreetMap
const tagsOf = ({ category, type, name, address: a, extratags, namedetails }) => ({ name, ...extratags, ...namedetails, [category]: type, 'addr:street': a?.road, 'addr:housenumber': a?.house_number, 'addr:postcode': a?.postcode, 'addr:city': a?.city ?? a?.town ?? a?.village })
const FULL = { format: 'jsonv2', extratags: 1, namedetails: 1, addressdetails: 1, 'accept-language': 'en' }
// everything about some things by their numbers, all in one question: ['N4261861841', 'W175877498']
const numbers = async (ids, server) => Object.fromEntries((await polite(`${server}/lookup?${new URLSearchParams({ osm_ids: ids.join(','), ...FULL })}`)).map((x) => [x.osm_type[0].toUpperCase() + x.osm_id, tagsOf(x)]))
const ask = {
  // ways from here to there: ask.route({ from: [lng, lat], to: [lng, lat], mode: 'car' | 'walk' | 'bike' })
  route: async ({ from, to, via = [], mode = 'car', server = 'https://routing.openstreetmap.de' }) => fromOsrm(await polite(`${server}/routed-${{ car: 'car', walk: 'foot', bike: 'bike' }[mode]}/route/v1/driving/${[from, ...via, to].map((p) => p.map((x) => x.toFixed(6)).join(',')).join(';')}?alternatives=${via.length ? 'false' : 3}&steps=true&geometries=geojson&overview=full`), { mode }),
  // how far one gets: ask.reach({ at, mode, minutes: [5, 10, 15] })
  reach: ({ at, mode = 'walk', minutes = [5, 10, 15], server = 'https://valhalla1.openstreetmap.de' }) => post(`${server}/isochrone`, { locations: [{ lon: at[0], lat: at[1] }], costing: { car: 'auto', walk: 'pedestrian', bike: 'bicycle' }[mode], contours: minutes.map((time) => ({ time })), polygons: true, denoise: .5, generalize: 15 }),
  // [[metres along, height]]
  heights: async ({ line, step = 30, server = 'https://valhalla1.openstreetmap.de' }) => (await post(`${server}/height`, { shape: line.map(([lon, lat]) => ({ lon, lat })), range: true, resample_distance: step })).range_height,
  // search as you type, from a Photon of your own: ask.search('acrop', { at, server: 'https://photon.example.org' }). No free server lets many people do this
  search: async (text, { at, limit = 6, server } = {}) => {
    if (!server) throw new Error('ask.search needs `server`, the address of your own Photon: https://github.com/komoot/photon')
    return (await polite(`${server}/api/?${new URLSearchParams({ q: text, limit, lang: 'en', ...(at && { lon: at[0], lat: at[1] }) })}`)).features.map(({ geometry: g, properties: p }) => ({ name: latin(p.name ?? [p.street, p.housenumber].filter(Boolean).join(' ')), local: /[Ͱ-Ͽ]/.test(p.name ?? '') ? p.name : undefined, kind: KIND_OF[p.osm_value] ?? (p.osm_key === 'shop' ? 'shop' : 'place'), label: p.osm_value?.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), at: g.coordinates, area: latin([p.street && [p.street, p.housenumber].filter(Boolean).join(' '), p.city].filter(Boolean).join(', ')), metres: at && metres(at, g.coordinates) }))
  },
  // what is around, the nearest first: ask.near({ at, kind: 'pharmacy', far: 700 })
  near: async ({ at, kind, far = 700, limit = 10, server = NOMINATIM }) => {
    const dy = far / 111320, dx = dy / Math.cos(at[1] * Math.PI / 180), plain = /parking|charger|fuel/.test(kind) ? KINDS[kind][2] : ''
    const found = await polite(`${server}/search?${new URLSearchParams({ q: `[${WORD[kind] ?? KINDS[kind][2].toLowerCase()}]`, viewbox: [at[0] - dx, at[1] + dy, at[0] + dx, at[1] - dy].map((v) => v.toFixed(5)).join(','), bounded: 1, limit: 40, ...FULL })}`)
    // it also gives what only has the word in its name, a clothes shop called Fuel: those go
    const other = (p) => p.kind !== kind && p.kind !== 'place' && Object.values(KIND_OF).includes(kind)
    return found.map((f) => { const here = [+f.lon, +f.lat], t = tagsOf(f); return { ...fromTags(t, here), id: f.osm_type[0].toUpperCase() + f.osm_id, area: latin([t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' ')) || undefined, metres: metres(at, here) } }).filter((p) => p.metres <= far && !other(p))
      .map((p) => ({ ...p, kind, name: p.name || plain, label: p.label === 'Place' ? KINDS[kind][2] : p.label })).filter((p) => p.name).sort((a, b) => a.metres - b.metres).slice(0, limit)
  },
  // hours, phone and more of one place: by the number the map gives it (`id` of the feature that was tapped), or by its name near a point
  place: async ({ id, name, at, server = NOMINATIM }) => {
    const code = { 1: 'N', 2: 'W', 3: 'R' }[id % 10], fits = (t) => !name || Object.keys(t).some((k) => /name/.test(k) && t[k] === name); let t = code && Object.values(await numbers([code + Math.floor(id / 10)], server))[0]
    if ((!t || !fits(t)) && name) { const [x, y] = at, d = .0016, a = (await polite(`${server}/search?${new URLSearchParams({ q: name, viewbox: [x - d, y + d, x + d, y - d].map((v) => v.toFixed(5)).join(','), bounded: 1, limit: 1, ...FULL })}`))[0]; t = a && tagsOf(a) }
    return t ? fromTags(t, at) : null
  },
}
Object.assign(MapUI, { version: '1.0', latin, weekOf, hoursText, kinds: KINDS, kindOf: KIND_OF, fromOsrm, fromValhalla, fromTags, tagsOf, polite, ask, metres, lengths, along, nearest, box, areaOf, icons: ICONS, routeColours: ROUTE, reachColours: REACH })
