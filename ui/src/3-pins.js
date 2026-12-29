// ───────────────────────────── pins, callouts and dots ─────────────────────────────
// A pin has no size of its own: it stands on its point, and its head and name hang around it. So it can grow without moving.
const DROP = 'M15 1.200C7.400 1.200 1.300 7.300 1.300 14.800c0 6.300 4.200 9.400 7.600 13.200 2.300 2.600 3.900 5.200 4.900 7.900.4 1.100 2 1.100 2.400 0 1-2.700 2.600-5.300 4.900-7.900 3.400-3.800 7.600-6.900 7.600-13.200C28.700 7.300 22.600 1.200 15 1.200z'

// Older styles write their filters in old words, as ['==', 'class', 'cafe']. One filter may not mix both kinds, so such a one is put into new words, with the same meaning, before the kit adds its own
const oldWords = (f) => Array.isArray(f) && (/^(!in|!has|none)$/.test(f[0]) || (/^(all|any)$/.test(f[0]) ? f.slice(1).some(oldWords) : f[0] === 'in' ? typeof f[1] === 'string' && !Array.isArray(f[2]) : f[0] === 'has' ? /^\$(id|type)$/.test(f[1]) : /^([=!]=|[<>]=?)$/.test(f[0]) && f.length === 3 && !f.some(Array.isArray)))
const newWords = (f) => {
  if (!oldWords(f)) return f
  const [op, k, ...v] = f, own = k === '$id' ? ['id'] : k === '$type' ? ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], 'Polygon', ['LineString', 'MultiLineString'], 'LineString', 'Point'] : ['get', k]
  if (op === 'all' || op === 'any') return [op, ...f.slice(1).map(newWords)]
  if (op === 'none') return ['!', ['any', ...f.slice(1).map(newWords)]]
  if (op === '!in' || op === '!has') return ['!', newWords([op.slice(1), k, ...v])]
  if (op === 'has') return k === '$id' ? ['!=', own, null] : true
  return op === 'in' ? ['in', own, ['literal', v]] : /[<>]/.test(op) ? ['case', ['==', ['typeof', own], typeof v[0]], [op, own, v[0]], false] : [op, own, v[0]]
}
let sifts = 0

function addPins(ui, o) {
  const apple = o.look === 'apple', { icon } = ui.raw
  const kindOf = (p) => KINDS[p.kind] ?? KINDS.place
  const drop = (cls) => html`<svg class="${cls}" viewBox="0 0 30 38" aria-hidden="true"><path d="${DROP}"/></svg>`
  // type: 'icon' | 'number' | 'price' | 'photo' | 'person' | 'vehicle' | 'dot'
  ui.pin = (place, { type = 'icon', selected = false, label = true, number, side = 'right' } = {}) => {
    const [name, group, word] = kindOf(place), inside = type === 'number' ? html`<b>${number ?? place.number}</b>` : type === 'photo' ? html`<img src="${place.photos?.[0]?.src ?? place.photo}" alt="">` : type === 'person' ? (place.photo ? html`<img src="${place.photo}" alt="">` : html`<b>${place.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</b>`) : type === 'price' ? html`<b>${place.price}</b>` : icon(place.icon ?? name, 17)
    const el = dom(html`<button type="button" class="mu-pin mu-c-${group}" data-type="${type}" data-side="${side}" aria-pressed="${String(!!selected)}" aria-label="${place.name}, ${type === 'price' ? place.price : place.label ?? word}">
      ${type === 'dot' ? html`<span class="mu-pin-dot"></span>` : html`<span class="mu-pin-head">${!apple && (type === 'icon' || type === 'number') ? drop('mu-drop') : ''}<span class="mu-pin-in">${inside}</span></span><span class="mu-pin-foot"></span>`}
      ${label && type !== 'price' ? html`<span class="mu-pin-name">${place.name}${place.note ? html`<small>${place.note}</small>` : ''}</span>` : ''}</button>`)
    if (place.colour) el.style.setProperty('--c', place.colour)
    if (type === 'vehicle' || place.heading != null) el.style.setProperty('--turn', `${place.heading ?? 0}deg`)
    return el
  }
  // a number of places in one: parts = [{ n: 12, colour: '#f58220' }], drawn as a ring in the Apple look
  ui.clusterPin = (count, parts = []) => {
    const size = count < 10 ? 36 : count < 100 ? 42 : count < 1000 ? 50 : 58, all = parts.reduce((s, p) => s + p.n, 0) || 1, r = size / 2 - 3, C = 2 * Math.PI * r; let from = 0
    return dom(html`<button type="button" class="mu-cluster" style="--s:${size}px" aria-label="${count} places">${apple && parts.length ? html`<svg viewBox="0 0 ${size} ${size}" aria-hidden="true">${parts.filter((p) => p.n).map((p) => { const share = p.n / all * C, gap = parts.length > 1 ? 1.6 : 0, a = from; from += share; return html`<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${p.colour}" stroke-width="4.500" stroke-dasharray="${Math.max(.6, share - gap).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-a).toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>` })}</svg>` : ''}<b>${ui.count(count)}</b></button>`)
  }
  // a small bubble with a tail at a corner: the time of a route, a price, a word. tail: 'bl' | 'br' | 'tl' | 'tr' | 'b'
  ui.callout = ({ title, text, icon: name, selected = false, tail = 'bl', traffic }) => dom(html`<button type="button" class="mu-call" data-tail="${tail}" aria-pressed="${String(!!selected)}" ${traffic ? new Raw(`data-traffic="${esc(traffic)}"`) : ''}><span>${name ? icon(name, 16) : ''}<b>${title}</b></span>${text ? html`<small>${text}</small>` : ''}</button>`)
  // the end of a route: 'start' | 'end' | 'stop' (with a letter or number), and its name beside it if you give one
  ui.stop = (role, text, name) => dom(html`<span class="mu-stop" data-role="${role}">${role === 'end' && !apple ? drop('mu-drop') : ''}<b>${text ?? ''}</b>${name ? html`<em class="mu-stop-name">${name}</em>` : ''}</span>`)
  // a name that would be cut at the right edge of the map stands at the left of its dot
  ui.sides = () => { const names = map?.getContainer().querySelectorAll('.mu-stop-name') ?? []; if (!names.length) return; const own = map.getContainer().getBoundingClientRect(); for (const n of names) { const r = n.parentElement.getBoundingClientRect(), x = r.left + r.width / 2 - own.left, w = n.offsetWidth + 22; n.dataset.side = x + w > own.width - 4 && x - w > 4 ? 'left' : 'right' } }
  // where the person is: ui.dot({ heading: 40 })
  ui.dot = ({ heading } = {}) => { const el = dom(html`<span class="mu-me" role="img" aria-label="You are here"><i class="mu-me-ring"></i>${heading != null ? html`<i class="mu-me-cone"></i>` : ''}<i class="mu-me-dot"></i></span>`); if (heading != null) el.style.setProperty('--turn', `${heading}deg`); return el }
  // the arrow that drives
  ui.puck = () => dom(html`<span class="mu-puck" role="img" aria-label="You are here"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.200 19 19.400c.4 1-.6 1.900-1.500 1.400L12 17.700l-5.500 3.100c-.9.5-1.900-.4-1.500-1.400z"/></svg></span>`)

  if (!o.map) return
  const map = o.map, Marker = () => o.maplibre ?? globalThis.maplibregl; let rooms = 0
  // put any element on the map; it goes away with ui.clear(). A click on it is not a click on the map
  ui.put = (el, at, more = {}) => { el.addEventListener('click', (e) => e.stopPropagation()); const m = new (Marker().Marker)({ element: el, anchor: 'center', ...more }).setLngLat(at).addTo(map); ui.onclear(() => m.remove()); return m }
  // many pins at once: const pins = ui.pins(places, { onpick }); pins.select('museum')
  // what is done to layers of the map holds for those too that come later, as the landmarks of humanlike-maps do, and is done again when someone else undid it. make() gives [do, undo] for one layer
  const watched = new Set(), look = () => watched.forEach((f) => f())
  const onLayers = (layers, make) => {
    let style, put, take; const each = (f) => { if (map.style?._loaded) for (const id of [layers].flat()) if (map.getLayer(id)) f(id) }, see = () => { if (map.style === style) each(put) }
    const drop = ui.keep(() => { style = map.style; [put, take] = make(); each(put); return () => each(take) }); if (!watched.size) map.on('styledata', look); watched.add(see)
    const undo = () => { if (!watched.delete(see)) return; if (!watched.size) map.off('styledata', look); drop(); look() }; ui.onclear(undo); return undo
  }
  // more conditions for what layers show: ui.sift(['place-pins'], [['!=', ['get', 'class'], 'bank']]); it gives a function that takes off these alone, whatever changed beside them. They stand in
  // a group with a name of its own, beside the style's own rules and inside what others put around those. A filter that had to be wrapped for it is kept in there as it was
  const all = (f) => Array.isArray(f) && f[0] === 'all', called = (f, name) => f?.[0] === 'let' && f[1] === name
  ui.sift = (layers, rules) => {
    const name = `sift${++sifts}`, own = ['let', name, 0, ['all', ...rules]], has = (f) => called(f, name) || (all(f) && f.some(has))
    const add = (f) => f == null ? ['all', own] : !all(f) || oldWords(f) ? ['all', ['let', 'was', ['literal', f], true], newWords(f), own] : all(f[1]) ? ['all', add(f[1]), ...f.slice(2)] : [...f, own]
    // what is left without this group: [the filter], or [] for none
    const cut = (f, inside) => {
      if (called(f, name)) return []
      if (!has(f)) return [f]
      const left = f.flatMap((r) => cut(r, true)); if (left.length !== 3 || !called(left[1], 'was')) return left.length > 1 ? [left] : []
      const first = left[1][2][1]; return [inside && oldWords(first) ? left[2] : first]
    }
    return onLayers(layers, () => { const refused = new Set(); return [(id) => { const f = map.getFilter(id); if (has(f) || refused.has(id)) return; map.setFilter(id, add(f)); if (!has(map.getFilter(id))) refused.add(id) }, (id) => { const f = map.getFilter(id); if (has(f)) map.setFilter(id, cut(f)[0] ?? null) }] })
  }
  // the map's own names of places you draw yourself step back: ui.instead(['Syntagma'], ['place-pins']); it gives a function that undoes it
  ui.instead = (names, layers) => { const own = [...new Set([names].flat().filter(Boolean))]; return ui.sift(layers, ['name', 'name:en', 'en', 'id'].map((k) => ['!', ['in', ['coalesce', ['get', k], ''], ['literal', own]]])) }
  // whole layers of the map step back until the scene ends: ui.hide(['place-pins'])
  ui.hide = (layers) => onLayers(layers, () => { const was = new Map(), now = (id) => map.getLayoutProperty(id, 'visibility') ?? 'visible', to = (id, v) => map.setLayoutProperty(id, 'visibility', v); return [(id) => { if (now(id) !== 'none') { was.set(id, now(id)); to(id, 'none') } }, (id) => { if (was.has(id)) to(id, was.get(id)) }] })
  // a place comes out from under the panel and the buttons: ui.reveal(place.at). `wide` is the width of its name in pixels
  ui.reveal = (at, wide = 0) => requestAnimationFrame(() => {
    if (!map.style) return                                   // the map is closed
    if (map.isMoving()) { map.once('moveend', () => ui.reveal(at, wide)); return }
    const { clientWidth: W, clientHeight: H } = map.getCanvas(), pad = map.getPadding(), p = map.project(at), half = Math.max(30, wide / 2 + 4), r = [p.x - half, p.y - 66, p.x + half, p.y + 30]
    let dx = Math.min(0, r[0] - pad.left - 8) || Math.max(0, r[2] - W + pad.right + 58), dy = Math.min(0, r[1] - pad.top - 8) || Math.max(0, r[3] - H + pad.bottom + 28)
    for (const b of ui.taken()) if (r[0] - dx < b[2] && r[2] - dx > b[0] && r[1] - dy < b[3] && r[3] - dy > b[1]) b[1] > (H - pad.bottom) / 2 && b[0] < W / 2 ? dy += r[3] - dy - b[1] + 6 : dx += r[2] - dx - b[0] + 6
    if (dx || dy) map.panBy([dx, dy], { duration: calm() ? 0 : 400 })
  })
  // keeps the map from writing under your own things: const r = ui.room(); r.hold([[[lng, lat], left, top, right, bottom]]), in pixels from that point. A see-through picture of that size lies there
  ui.room = () => {
    const id = `mu-room-${++rooms}`, none = { type: 'FeatureCollection', features: [] }; let held = '', last = []
    const blank = (w, h) => { const W = Math.ceil(w / 12) * 12, H = Math.ceil(h / 6) * 6, k = `mu-blank-${W}x${H}`; if (!map.hasImage(k)) map.addImage(k, { width: W, height: H, data: new Uint8Array(W * H * 4) }); return k }
    const hold = (list) => { last = list; const key = JSON.stringify(list); if (key === held || !map.style || !map.getSource(id)) return; held = key; map.getSource(id).setData({ ...none, features: list.map(([at, l, t, r, b]) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: at }, properties: { image: blank(r - l, b - t), by: [(l + r) / 2, (t + b) / 2] } })) }) }
    const remove = ui.keep(() => { map.addSource(id, { type: 'geojson', data: none }); map.addLayer({ id, type: 'symbol', source: id, layout: { 'icon-image': ['get', 'image'], 'icon-offset': ['array', 'number', 2, ['get', 'by']], 'icon-allow-overlap': true, 'icon-padding': 1 } }); held = ''; hold(last); return () => { if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id) } })
    ui.onclear(remove); return { hold, remove }
  }
  // names step back where they would run into each other, or into avoid() = [[left, top, right, bottom]] in pixels; `instead` names the layers of the map that have the same places; with `crowded` a pin that lies on another one is a small dot until there is room
  ui.pins = (places, { onpick, type, selected, instead, avoid, crowded = false, ...more } = {}) => {
    const room = ui.room(); let now = selected; const all = places.map((place, i) => ({ place, id: place.id ?? i, type: type ?? place.type ?? 'icon', i }))
    const draw = (p) => { const on = p.id === now, el = ui.pin(p.place, { ...more, type: p.type, number: p.i + 1, selected: on }); el.onclick = (e) => { e.stopPropagation(); api.select(p.id); onpick?.(p.place) }; p.marker?.remove(); p.el = el; p.marker = new (Marker().Marker)({ element: el, anchor: 'center' }).setLngLat(p.place.at).addTo(map); el.parentNode && (el.style.zIndex = on ? 5 : ''); }
    // where the name of a pin can stand, the best place first
    const spots = (type, { x, y }, w, h, on, W) => {
      const under = (d) => [[x - w / 2, y + d, x + w / 2, y + d + h], 'bottom'], beside = (d, mid) => [[x + d, y + mid - h / 2, x + d + w, y + mid + h / 2], 'right'], before = (d, mid) => [[x - d - w, y + mid - h / 2, x - d, y + mid + h / 2], 'left']
      if (/photo|person/.test(type)) return [under(3)]; if (on) return apple ? [under(8)] : [beside(21, -27), before(21, -27), under(2)]
      const mid = apple || type === 'dot' ? 0 : -21, d = type === 'dot' ? 11 : 17, low = under(apple ? 14 : 2); return x + w + 24 > W ? [before(d, mid), low] : [beside(d, mid), before(d, mid), low]
    }
    // the room of pins that go stays until the map has drawn what comes next: the names of the map don't flash up in between
    let gone = false; const tidy = () => { if (gone) return; const taken = [...ui.taken(), ...(avoid?.() ?? [])], W = map.getCanvas().clientWidth, rects = all.map((p) => ({ p, at: map.project(p.place.at) })).sort((a, b) => (b.p.id === now) - (a.p.id === now) || (a.p.place.rank ?? 5) - (b.p.place.rank ?? 5) || a.p.i - b.p.i), hits = (r) => taken.some((t) => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1])
      const kept = [], heads = []; for (const { p, at } of rects) {
        const big = p.id === now, s = big ? 28 : 14, tall = !apple || big || /price|photo|person/.test(p.type); let r = [at.x - s, at.y - (big ? 62 : tall ? 34 : 14), at.x + s, at.y + (tall ? 4 : 14)]
        const y = at.y - (tall && !big ? 21 : 0), dot = p.dot = crowded && !big && heads.some(([a, b]) => Math.hypot(a - at.x, b - y) < 21)
        if (dot) r = [at.x - 7, at.y - 7, at.x + 7, at.y + 7]; else if (!big) heads.push([at.x, y])
        if (crowded) { p.el.dataset.small = String(dot); p.el.style.zIndex = big ? 5 : dot ? 0 : 1 } taken.push(r); kept.push([p, at, r]) }
      for (const { p, at } of rects) { const name = p.el.querySelector('.mu-pin-name'); if (!name) continue; if (p.dot) { p.el.dataset.name = 'off'; continue } const w = p.w ??= name.offsetWidth || 80, h = p.h ??= name.offsetHeight || 16, on = p.id === now, list = spots(p.type, at, w, h, on, W), free = list.find(([r]) => !hits(r)); p.el.dataset.name = free || on ? 'on' : 'off'; const [r, where] = free ?? list[0]; if (free || on) { if (!on || !apple) p.el.dataset.side = where; taken.push(r); kept.push([p, at, r]) }
        if (on) for (const [q, , s] of kept) if (q !== p) q.el.dataset.under = String(s[0] + 4 < r[2] && s[2] - 4 > r[0] && s[1] + 4 < r[3] && s[3] - 4 > r[1]) }
      if (now == null) for (const [p] of kept) p.el.dataset.under = 'false'
      room.hold(kept.map(([p, at, r]) => [p.place.at, ...[r[0] - at.x, r[1] - at.y, r[2] - at.x, r[3] - at.y].map(Math.round)])) }
    let wait; const soon = () => { wait ||= requestAnimationFrame(() => { wait = 0; tidy() }) }
    const show = () => { const p = now != null && all.find((x) => x.id === now); if (p) ui.reveal(p.place.at, p.el.querySelector('.mu-pin-name')?.offsetWidth) }
    const api = { select(id) { if (id === now) return; const old = now; now = id; for (const p of all) if (p.id === old || p.id === id) { p.w = p.h = undefined; draw(p) } tidy(); show() }, reveal: () => show(), get selected() { return now }, places, remove() { gone = true; all.forEach((p) => p.marker.remove()); map.off('move', soon); map.off('idle', soon); map.once('idle', room.remove); map.triggerRepaint(); back?.() }, fit: (opt) => ui.fit(box(places.map((p) => p.at)), opt) }
    all.forEach(draw); map.on('move', soon); if (avoid) map.on('idle', soon); tidy(); document.fonts?.ready.then(() => { all.forEach((p) => { p.w = p.h = undefined }); tidy() })
    // the map's own names of the same places step back
    const back = instead && ui.instead(places.flatMap((p) => [p.name, p.local, ...(p.also ?? [])]), instead)
    ui.onclear(() => api.remove()); return api
  }
  // how the kit writes names on the map
  ui.names = (size) => ({ 'text-field': ['get', 'name'], 'text-font': apple ? ['bold', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'] : ['medium', 'Roboto', 'sans-serif'], 'text-size': size, 'text-anchor': 'left', 'text-justify': 'left', 'text-offset': [.8, 0], 'text-max-width': 9 })
  ui.ink = () => { const dark = o.theme === 'dark'; return { 'text-color': dark ? '#fff' : '#1f2430', 'text-halo-color': dark ? '#142033' : '#fff', 'text-halo-width': 1.6 } }
  // points that join into numbers when the map is far: groups = { cafe: '#c26a1b', bar: '#8a5bd6' }
  ui.clusters = (points, { groups, onpick, radius = 64, id = 'mu-clusters' } = {}) => {
    const keys = Object.keys(groups), shown = new Map()
    const drop = ui.keep(() => {
      map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: points.map((p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: p.at }, properties: { kind: p.kind, name: p.name ?? '' } })) }, cluster: true, clusterRadius: radius, clusterMaxZoom: 16, clusterProperties: Object.fromEntries(keys.map((k) => [k, ['+', ['case', ['==', ['get', 'kind'], k], 1, 0]]])) })
      map.addLayer({ id, type: 'circle', source: id, filter: ['!', ['has', 'point_count']], paint: { 'circle-radius': 6, 'circle-color': ['match', ['get', 'kind'], ...keys.flatMap((k) => [k, groups[k]]), '#888'], 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' } })
      map.addLayer({ id: id + '-name', type: 'symbol', source: id, minzoom: 15.4, filter: ['!', ['has', 'point_count']], layout: ui.names(12), paint: ui.ink() })
      return () => { for (const l of [id + '-name', id]) if (map.getLayer(l)) map.removeLayer(l); if (map.getSource(id)) map.removeSource(id) }
    })
    const update = () => { if (!map.getSource(id) || !map.isSourceLoaded(id)) return; const now = new Map()
      for (const f of map.querySourceFeatures(id)) { const p = f.properties; if (!p.cluster || now.has(p.cluster_id)) continue; let m = shown.get(p.cluster_id); if (!m) { const el = ui.clusterPin(p.point_count, keys.map((k) => ({ n: p[k], colour: groups[k] }))); el.onclick = async (e) => { e.stopPropagation(); map.easeTo({ center: f.geometry.coordinates, zoom: Math.min(18, await map.getSource(id).getClusterExpansionZoom(p.cluster_id) + .2), duration: calm() ? 0 : 600 }) }; m = new (Marker().Marker)({ element: el }).setLngLat(f.geometry.coordinates).addTo(map) } now.set(p.cluster_id, m) }
      for (const [k, m] of shown) if (!now.has(k)) m.remove(); shown.clear(); for (const [k, m] of now) shown.set(k, m) }
    const tap = (e) => { const f = e.features[0]; onpick?.({ at: f.geometry.coordinates.slice(), ...f.properties }) }
    const hand = () => { map.getCanvas().style.cursor = 'pointer' }, plain = () => { map.getCanvas().style.cursor = '' }, both = (how) => { for (const l of [id, id + '-name']) { map[how]('click', l, tap); map[how]('mouseenter', l, hand); map[how]('mouseleave', l, plain) } }
    map.on('render', update); both('on')
    const api = { remove() { map.off('render', update); both('off'); plain(); for (const m of shown.values()) m.remove(); shown.clear(); drop() } }; ui.onclear(() => api.remove()); return api
  }
}
