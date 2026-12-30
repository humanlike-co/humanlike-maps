// ───────────────────────────── answers of open routers, read into one shape ─────────────────────────────
// route = { id, mode, km, min, line: [[lng, lat]], via, steps: [{ turn, road, text, m, s, from, at, lanes, exit }], traffic: [[from m, to m, 'slow' | 'jam']], limits: [[from m, km/h]], events: [{ m, kind }], legs (public transport) }
const MODES = { car: ['car', 'Drive', 'Driving'], walk: ['walk', 'Walk', 'Walking'], transit: ['transit', 'Transit', 'Transit'], bike: ['bike', 'Cycle', 'Cycling'] }
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
const English = (s) => {                                       // the sentence of one step; give your own `say` for another language
  const onto = s.road ? ` onto ${s.road}` : '', side = /left/.test(s.turn) ? 'left' : /right/.test(s.turn) ? 'right' : ''
  if (s.type === 'depart') return `Head ${COMPASS[Math.round((s.bearing ?? 0) / 45) % 8]}${s.road ? ` on ${s.road}` : ''}`
  if (s.type === 'arrive') return `Arrive at your destination${s.side ? `, on the ${s.side}` : ''}`
  if (s.type === 'roundabout') return `At the roundabout, take ${s.exit ? `exit ${s.exit}` : 'the exit'}${onto}`
  if (s.turn === 'uturn') return `Make a U-turn${onto}`
  if (s.type === 'merge') return `Merge${onto}`
  if (s.type === 'fork') return `Keep ${side || 'straight'}${onto}`
  if (s.type === 'ramp') return `Take the ramp${side ? ` on the ${side}` : ''}${onto}`
  if (s.turn === 'straight') return `Continue${onto}`
  return `${s.type === 'end' ? 'At the end of the road, turn' : /slight/.test(s.turn) ? 'Bear' : /sharp/.test(s.turn) ? 'Turn sharp' : 'Turn'} ${side}${onto}`
}
const finish = (route, say) => { const names = {}; for (const s of route.steps) { s.text ??= say(s); if (s.road) names[s.road] = (names[s.road] ?? 0) + s.m } route.via ??= Object.entries(names).sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]).join(', '); return route }
// OSRM: ask with steps=true&geometries=geojson&overview=full (geometry as polyline6 is fine too)
function fromOsrm(json, { mode = 'car', name = latin, say = English } = {}) {
  // a route is called by the long streets the others don't use
  const streets = (json.routes ?? []).map((r) => r.legs.flatMap((l) => l.steps).reduce((all, s) => { const n = name(s.name ?? ''); if (n) all[n] = (all[n] ?? 0) + s.distance; return all }, {})), via = (i) => { const all = Object.entries(streets[i]).sort((a, b) => b[1] - a[1]), own = all.filter(([n]) => streets.every((s, k) => k === i || !s[n])); return (own.length ? own : all).slice(0, 2).map((x) => x[0]).join(', ') }
  return (json.routes ?? []).map((r, id) => {
    const line = typeof r.geometry === 'string' ? unfold(r.geometry, r.geometry_precision ?? 5) : r.geometry.coordinates, cum = lengths(line), steps = []; let at = 0
    r.legs.forEach((leg, n) => leg.steps.forEach((s) => {
      const { type, modifier = 'straight', location, exit, bearing_after } = s.maneuver, last = steps.at(-1), road = name(s.name || s.ref || '')
      if (type === 'depart' && n || type === 'arrive' && n < r.legs.length - 1) return                                                   // the points on the way make no step of their own
      let best = Infinity; for (let i = at; i < line.length; i++) { const d = metres(line[i], location); if (d < best - .01) { best = d; at = i } else if (best < .5) break }
      if (last && (/^exit /.test(type) || (/^(new name|continue|notification)$/.test(type) && modifier === 'straight'))) { last.m += s.distance; last.s += s.duration; if (/^exit /.test(type) || !last.road) last.road = road; return }
      const kind = { depart: 'depart', arrive: 'arrive', roundabout: 'roundabout', rotary: 'roundabout', merge: 'merge', fork: 'fork', 'on ramp': 'ramp', 'off ramp': 'ramp', 'end of road': 'end' }[type] ?? 'turn'
      steps.push({ type: kind, turn: kind === 'depart' || kind === 'arrive' || kind === 'roundabout' ? kind : kind === 'fork' ? (/left/.test(modifier) ? 'fork left' : /right/.test(modifier) ? 'fork right' : 'straight') : modifier, side: type === 'arrive' && modifier !== 'straight' ? modifier : undefined, bearing: bearing_after, road, exit, m: s.distance, s: s.duration, from: cum[at], at: location })
    }))
    // the lanes of a turn stand at the last crossing before it that has any
    const crossings = r.legs.flatMap((l) => l.steps).flatMap((x) => x.intersections ?? []).filter((x) => x.lanes).map((x) => ({ x, m: nearest(line, cum, x.location).m })), said = (l) => l.map((i) => ({ ok: i.valid, dirs: i.indications.map((d) => d === 'none' ? 'straight' : d) }))
    for (const s of steps) { const c = crossings.filter(({ m }) => m <= s.from + 15 && s.from - m < 350).at(-1); if (c && s.type !== 'arrive' && s.type !== 'depart') s.lanes = said(c.x.lanes) }
    return finish({ id: String(id), mode, km: r.distance / 1000, min: r.duration / 60, via: via(id), line, steps }, say)
  })
}
// Valhalla: POST /route; alternates are read too
function fromValhalla(json, { mode = 'car', name = latin } = {}) {
  const T = { 1: 'depart', 2: 'depart', 3: 'depart', 4: 'arrive', 5: 'arrive', 6: 'arrive', 9: 'slight right', 10: 'right', 11: 'sharp right', 12: 'uturn', 13: 'uturn', 14: 'sharp left', 15: 'left', 16: 'slight left', 18: 'slight right', 19: 'slight left', 20: 'slight right', 21: 'slight left', 23: 'fork right', 24: 'fork left', 25: 'merge', 26: 'roundabout', 37: 'merge', 38: 'merge' }
  return [json.trip, ...(json.alternates ?? []).map((a) => a.trip)].filter(Boolean).map((t, id) => {
    const line = [], steps = []; for (const leg of t.legs) { const part = unfold(leg.shape), base = line.length ? line.length - 1 : 0; line.push(...(line.length ? part.slice(1) : part)); for (const m of leg.maneuvers) steps.push({ type: T[m.type] === 'depart' || T[m.type] === 'arrive' || T[m.type] === 'roundabout' ? T[m.type] : 'turn', turn: T[m.type] ?? 'straight', road: name((m.street_names ?? [])[0] ?? ''), text: name(m.instruction), m: m.length * 1000, s: m.time, i: base + m.begin_shape_index, exit: m.roundabout_exit_count }) }
    const cum = lengths(line); for (const s of steps) { s.at = line[s.i]; s.from = cum[s.i]; delete s.i }
    return finish({ id: String(id), mode, km: t.summary.length, min: t.summary.time / 60, line, steps }, English)
  })
}

// ───────────────────────────── routes on the map, directions and guidance ─────────────────────────────
// a line colour that stays visible on a dark map
const brighter = (hex) => { const n = parseInt(hex.slice(1), 16); return '#' + [n >> 16, n >> 8 & 255, n & 255].map((v) => Math.round(v + (255 - v) * .38).toString(16).padStart(2, '0')).join('') }
const ROUTE = {
  apple: { light: { on: '#0a84ff', edge: '#0a4fd0', off: '#a3cdff', offEdge: '#6ba6ef', walk: '#0a84ff', slow: '#ff9500', jam: '#e8352b' }, dark: { on: '#3b9cff', edge: '#0b3f9e', off: '#4a7fb8', offEdge: '#2a5484', walk: '#5aabff', slow: '#ffa62b', jam: '#ff5147' } },
  google: { light: { on: '#0f53ff', edge: '#0a34b8', off: '#b9ccff', offEdge: '#5e7cf2', walk: '#3f63f5', slow: '#f29900', jam: '#d93025' }, dark: { on: '#6c93ff', edge: '#2442a8', off: '#46588f', offEdge: '#7f97e0', walk: '#8fabff', slow: '#fbbc04', jam: '#f28b82' } },
}
function addRoutes(ui, o) {
  const apple = o.look === 'apple', { icon, turn } = ui.raw, map = o.map
  const arrival = (min) => ui.clock(new Date((o.now?.() ?? new Date()).getTime() + min * 6e4))
  const tagOf = (r, all) => r.tag ?? (all.length < 2 ? '' : r === all.reduce((a, b) => b.min < a.min ? b : a) ? 'Fastest' : r === all.reduce((a, b) => b.km < a.km ? b : a) ? 'Shortest' : '')
  const chain = (r) => html`<span class="mu-chain">${r.legs.map((l, i) => html`${i ? html`<i>${icon('next', 10)}</i>` : ''}${l.ref ? ui.raw.line(l.ref, l.colour) : html`<span>${icon('walk', 16)}<small>${Math.max(1, Math.round(l.min))}</small></span>`}`)}</span>`

  // the ways to go: car, on foot, public transport, bicycle
  ui.modes = (modes, now, onpick) => { const el = dom(html`<div class="mu-modes" role="group" aria-label="How to go">${modes.map((m) => html`<button type="button" data-id="${m.id}" aria-pressed="${String(m.id === now)}" aria-label="${MODES[m.id][1]}${m.min ? `, ${ui.time(m.min)}` : ''}"><span>${icon(MODES[m.id][0], 24)}</span>${!apple ? html`<small>${m.min ? ui.time(m.min) : m.min === undefined ? MODES[m.id][1] : 'n/a'}</small>` : ''}</button>`)}</div>`); el.onclick = (e) => { const b = e.target.closest('button'); if (b) onpick?.(b.dataset.id) }; return el }
  // from, to and the stops between; rows can be dragged, or turned round
  ui.stops = (stops, { onchange, onadd } = {}) => {
    const el = dom(html`<div class="mu-stops">${stops.map((p, i) => { const last = i === stops.length - 1, [name, group] = KINDS[p.kind] ?? KINDS.place; return html`<div class="mu-c-${group}" data-i="${i}"><span class="mu-stop-i" data-role="${i ? last ? 'end' : 'stop' : 'start'}">${apple ? (i ? icon(name, 12) : '') : last ? icon('pin', 22) : ''}</span><button type="button" class="mu-field" data-act="edit">${p.name}</button>${apple ? html`<button type="button" class="mu-drag" aria-label="Move ${p.name}">${icon('drag', 20)}</button>` : ''}</div>` })}${apple && onadd ? html`<div><span class="mu-stop-i" data-role="add">${icon('plus', 12)}</span><button type="button" class="mu-field" data-act="add">Add stop</button></div>` : ''}${apple ? '' : html`<button type="button" class="mu-swap" data-act="swap" aria-label="Turn round">${icon('swap', 24)}</button>`}</div>`)
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-act]')?.dataset.act; if (b === 'swap') onchange?.([...stops].reverse()); if (b === 'add') onadd?.() })
    el.querySelectorAll('.mu-drag').forEach((b) => { const row = b.parentNode, i = +row.dataset.i; b.onkeydown = (e) => { if (e.key === 'ArrowUp' && i || e.key === 'ArrowDown' && i < stops.length - 1) { e.preventDefault(); const s = [...stops]; s.splice(i + (e.key === 'ArrowUp' ? -1 : 1), 0, ...s.splice(i, 1)); onchange?.(s) } }
      b.onpointerdown = (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); const y0 = e.clientY, h = row.offsetHeight, others = [...el.children].filter((r) => r.dataset.i && r !== row); row.classList.add('lift'); let to = i
        b.onpointermove = (m) => { const dy = Math.max(-i * h, Math.min((stops.length - 1 - i) * h, m.clientY - y0)); row.style.transform = `translateY(${dy}px)`; to = Math.round(i + dy / h); others.forEach((r) => { const k = +r.dataset.i; r.style.transform = k > i && k <= to ? `translateY(${-h}px)` : k < i && k >= to ? `translateY(${h}px)` : '' }) }
        b.onpointerup = b.onpointercancel = () => { b.onpointermove = b.onpointerup = b.onpointercancel = null; row.classList.remove('lift'); row.style.transform = ''; others.forEach((r) => { r.style.transform = '' }); if (to !== i) { const s = [...stops]; s.splice(to, 0, ...s.splice(i, 1)); onchange?.(s) } } } })
    return el
  }
  // one route in a list; the chosen one has the button to start
  ui.routeRow = (r, all = [r], { selected } = {}) => {
    const tag = tagOf(r, all), state = r.traffic?.length ? (r.traffic.some((t) => t[2] === 'jam') ? 'jam' : 'slow') : 'clear', notes = html`${r.toll ? html`<small class="mu-note">${icon('toll', 14)}Tolls</small>` : ''}${r.eco ? html`<small class="mu-note">${icon('eco', 14)}${r.eco === true ? 'Saves fuel' : r.eco}</small>` : ''}${r.climb != null ? html`<small class="mu-note">${icon('mountain', 14)}${Math.round(r.climb)} m up</small>` : ''}`
    return dom(html`<div class="mu-route" data-id="${r.id}" aria-current="${String(!!selected)}"><button type="button" class="mu-route-b" data-act="route">${apple
      ? html`<b>${ui.time(r.min)}</b><span>${arrival(r.min)} arrival · ${ui.dist(r.km * 1000)}</span>${r.legs ? chain(r) : html`<small>${[tag, r.via].filter(Boolean).join(' · ')}</small>`}${notes}`
      : html`${icon(MODES[r.mode][0], 24)}<span><b>${r.legs ? `${arrival(0)} to ${arrival(r.min)}` : `via ${r.via}`}</b>${r.legs ? chain(r) : html`<small>${state === 'jam' ? 'Heavy traffic' : state === 'slow' ? 'Some traffic, as usual' : tag === 'Fastest' ? 'Fastest route, the usual traffic' : tag || 'The usual traffic'}</small>`}${notes}</span><span class="mu-end">${ui.raw.time(r.min, r.mode === 'car' ? state : 'none')}<small>${ui.dist(r.km * 1000)}</small></span>`}</button>
      ${selected ? html`<div class="mu-route-a"><button type="button" class="mu-go" data-act="go">${apple ? '' : icon('navigate', 18)}${apple ? 'Go' : 'Start'}</button><button type="button" class="mu-steps-b" data-act="steps">${apple ? 'Steps' : 'Details'}</button></div>` : ''}</div>`)
  }
  // the whole panel: ui.directions({ from, to, modes, mode, routes, selected }, { mode, route, go, steps, stops, close })
  ui.directions = ({ from, to, stops = [from, to], modes = [], mode = 'car', routes = [], selected, leave = 'Leave now', note }, on = {}) => {
    const pick = routes.find((r) => r.id === selected) ?? routes[0]
    const el = dom(html`<section class="mu-dir" aria-label="Directions">${apple ? html`<header class="mu-head"><div><h3>Directions</h3></div><button type="button" class="mu-round" data-act="close" aria-label="Close">${icon('close', 14)}</button></header>` : html`<button type="button" class="mu-round mu-dir-x" data-act="close" aria-label="Close">${icon('close', 22)}</button>`}</section>`)
    el.append(modes.length > 1 ? ui.modes(modes, mode, (m) => on.mode?.(m)) : '', ui.stops(stops, { onchange: (s) => on.stops?.(s), onadd: on.add }))
    el.append(dom(apple ? html`<div class="mu-pills"><button type="button" data-act="leave">${leave === 'Leave now' ? 'Now' : leave}${icon('down', 11)}</button><button type="button" data-act="options">${mode === 'car' ? 'Avoid' : mode === 'transit' ? 'Prefer' : 'Options'}${icon('down', 11)}</button></div>` : html`<div class="mu-pills"><button type="button" data-act="leave">${icon('clock', 20)}${leave}${icon('down', 20)}</button><button type="button" class="plain" data-act="options">Options</button></div>`))
    const list = dom(html`<div class="mu-routes"></div>`); routes.forEach((r) => list.append(ui.routeRow(r, routes, { selected: r === pick }))); if (note) list.append(dom(html`<p class="mu-hint">${note}</p>`)); el.append(list)
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act, r = routes.find((x) => x.id === b.closest('.mu-route')?.dataset.id); if (a === 'route') { if (r !== pick) on.route?.(r) } else if (a === 'go' || a === 'steps') on[a]?.(r); else if (a === 'close') on.close ? on.close() : ui.closePanel?.(); else if (a === 'leave' || a === 'options') on[a]?.(b) })
    return el
  }
  // every turn of a route; for public transport the line with its stops
  ui.steps = (r, { onpick } = {}) => {
    if (r.legs) { let t = 0; const when = (l) => { const w = arrival(t + (l.wait ?? 0)); t += (l.wait ?? 0) + l.min; return w }, el = dom(html`<ol class="mu-trip">${r.legs.map((l) => l.ref ? html`<li style="--c:${l.colour}"><b class="mu-trip-t">${when(l)}</b><i></i><div><b>${l.from}</b><p>${ui.raw.line(l.ref, l.colour)} towards ${l.towards}</p><button type="button" aria-expanded="false" data-act="fold">${l.stops.length + 1} ${l.stops.length ? 'stops' : 'stop'}, ${ui.time(l.min)}${icon('down', 12)}</button><ul hidden>${l.stops.map((s) => html`<li>${s}</li>`)}</ul><b>${l.to}</b></div></li>` : html`<li class="walk"><b class="mu-trip-t">${when(l)}</b><i></i><div><p>${icon('walk', 18)}Walk ${ui.dist(l.m)}, ${ui.time(l.min)}${l.to ? html`<small>${l.to}</small>` : ''}</p></div></li>`)}</ol>`); el.onclick = (e) => { const b = e.target.closest('[data-act=fold]'); if (b) { const u = b.nextElementSibling; u.hidden = !u.hidden; b.setAttribute('aria-expanded', !u.hidden) } }; return el }
    const el = dom(html`<ol class="mu-steps">${r.steps.map((s, i) => html`<li><button type="button" data-i="${i}">${turn(s.turn, 26)}<span>${apple && s.type !== 'arrive' ? html`<b>${i ? ui.dist(r.steps[i - 1].m) : 'Start'}</b>` : ''}<span>${s.text}</span>${!apple && s.type !== 'arrive' ? html`<small>${ui.dist(s.m)}</small>` : ''}</span></button></li>`)}</ol>`)
    el.onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) onpick?.(r.steps[+b.dataset.i]) }; return el
  }
  ui.stepsCard = (r, { title, onback, onpick, ongo } = {}) => { const el = dom(html`<section class="mu-dir" aria-label="Steps"><header class="mu-head"><button type="button" class="mu-round" data-act="back" aria-label="Back">${icon('back', apple ? 16 : 24)}</button><div><h3>${ui.time(r.min)}</h3><p>${arrival(r.min)} arrival · ${ui.dist(r.km * 1000)}${title ? ` · ${title.replace(/ /g, '\u00a0')}` : ''}</p></div>${ongo ? html`<button type="button" class="mu-go" data-act="go">${apple ? 'Go' : html`${icon('navigate', 18)}Start`}</button>` : ''}</header></section>`); el.append(ui.steps(r, { onpick })); el.addEventListener('click', (e) => { const a = e.target.closest('[data-act]')?.dataset.act; if (a === 'back') onback?.(); if (a === 'go') ongo?.(r) }); return el }

  // ── the banner of the next turn; also useful on its own ──
  ui.nextTurn = ({ turn: t, metres: m, road, then, lanes }) => dom(html`<div class="mu-guide"><div class="mu-guide-main">${turn(t, apple ? 52 : 48)}<div><b class="mu-guide-m">${m == null ? '' : ui.dist(m)}</b><span class="mu-guide-r">${road}</span></div></div>${lanes ? html`<div class="mu-guide-l">${ui.raw.lanes(lanes)}</div>` : ''}${then ? html`<div class="mu-guide-then">Then ${turn(then, 20)}</div>` : ''}</div>`)
  ui.arrivalBar = ({ min, metres: m }) => dom(apple ? html`<div class="mu-arrive"><div><b>${arrival(min)}</b><small>arrival</small></div><div><b>${min > 0 ? Math.max(1, Math.round(min)) : 0}</b><small>min</small></div><div><b>${ui.dist(m).split(' ')[0]}</b><small>${ui.dist(m).split(' ')[1]}</small></div><button type="button" class="mu-stopit" data-act="end">End</button></div>` : html`<div class="mu-arrive"><button type="button" class="mu-round" data-act="end" aria-label="End">${icon('close', 22)}</button><div><b>${min > 0 ? ui.time(min) : 'Arrived'}</b><small>${ui.dist(m)} · ${arrival(min)}</small></div><button type="button" class="mu-round" data-act="all" aria-label="See the whole route">${icon('fork-right', 22)}</button></div>`)
  if (!map) return

  // ── lines on the map ──
  const paint = () => ROUTE[o.look][o.theme === 'dark' ? 'dark' : 'light']
  const under = () => map.getStyle().layers.find((l) => l.type === 'symbol')?.id
  const W = (a, b, c) => ['interpolate', ['exponential', 1.4], ['zoom'], 11, a, 15, b, 18, c]
  // const lines = ui.routes(routes, { selected: '0', onpick }); lines.select('1'). `fit` can hold more for the flight, as { pitch: 0 }; `names` writes the names of both ends
  ui.routes = (routes, { selected = routes[0]?.id, onpick, fit = true, callouts = true, ends = true, names = false, from, to, avoid, id = 'mu-routes' } = {}) => {
    const room = ui.room(); let now = selected, tips = [], marks = []
    const data = () => ({ type: 'FeatureCollection', features: routes.flatMap((r) => { const sel = r.id === now, cum = r.traffic && lengths(r.line), part = (line, more) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: line }, properties: { id: r.id, sel, ...more } })
      if (r.legs) return r.legs.map((l) => part(l.line, l.ref ? { colour: l.colour, kind: 'ride' } : { kind: 'walk' }))
      if (r.mode === 'walk') return [part(r.line, { kind: 'walk' })]
      return [part(r.line, { kind: 'road' }), ...(r.traffic ?? []).map(([a, b, level]) => { const p = along(r.line, cum, a), q = along(r.line, cum, b); return part([p.at, ...r.line.slice(p.index + 1, q.index + 1), q.at], { kind: level }) })] }) })
    const feet = routes.flatMap((r) => (r.legs ?? (r.mode === 'walk' ? [r] : [])).filter((l) => !l.ref).map((l) => ({ id: r.id, line: l.line, cum: lengths(l.line) }))); let near = 0
    // the last steps from the road to the door, only for the chosen route
    for (const r of routes) if (!r.legs) for (const [a, b] of [[from?.at, r.line[0]], [r.line.at(-1), to?.at]]) if (a && b && metres(a, b) > 14) feet.push({ id: r.id, line: [a, b], cum: lengths([a, b]), only: true })
    const beads = () => { near = Math.round(map.getZoom() * 4) / 4; const gap = 13 * 40075016.686 * Math.cos(map.getCenter().lat * RAD) / (512 * 2 ** near); return { type: 'FeatureCollection', features: feet.filter((f) => !f.only || f.id === now).flatMap((f) => { const all = f.cum.at(-1), n = Math.max(1, Math.round(all / gap)); return Array.from({ length: n + 1 }, (_, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: along(f.line, f.cum, all * i / n).at }, properties: { id: f.id, sel: f.id === now } })) }) } }
    const closer = () => { if (feet.length && Math.round(map.getZoom() * 4) / 4 !== near) map.getSource(id + '-dots')?.setData(beads()) }; map.on('zoom', closer)
    const is = (...k) => ['match', ['get', 'kind'], k, true, false], on = (v) => ['==', ['get', 'sel'], v]
    const drop = ui.keep(() => {
      const c = paint(), before = under(), round = { 'line-cap': 'round', 'line-join': 'round' }, add = (n, filter, p, layout = round) => map.addLayer({ id: `${id}-${n}`, type: 'line', source: id, filter, layout, paint: p }, before)
      map.addSource(id, { type: 'geojson', data: data() })
      add('off-edge', ['all', on(false), is('road', 'ride')], { 'line-color': c.offEdge, 'line-width': W(5, 8, 13) }); add('off', ['all', on(false), is('road', 'ride')], { 'line-color': c.off, 'line-width': W(3, 5.5, 10) })
      add('edge', ['all', on(true), is('road', 'ride')], { 'line-color': ['match', ['get', 'kind'], 'ride', apple ? '#ffffff' : ['get', 'colour'], c.edge], 'line-width': W(6.5, 10.5, 17) }); add('on', ['all', on(true), is('road', 'ride')], { 'line-color': ['match', ['get', 'kind'], 'ride', ['get', 'colour'], c.on], 'line-width': W(4, 7, 13) })
      add('traffic', ['all', on(true), is('slow', 'jam')], { 'line-color': ['match', ['get', 'kind'], 'jam', c.jam, c.slow], 'line-width': W(4, 7, 13) })
      // on foot: round dots, as far from each other at every zoom
      map.addSource(id + '-dots', { type: 'geojson', data: beads() }); for (const [n, sel, fill, ring] of [['off-walk', false, c.off, c.offEdge], ['walk', true, c.walk, o.theme === 'dark' ? '#0d1624' : '#ffffff']]) map.addLayer({ id: `${id}-${n}`, type: 'circle', source: id + '-dots', filter: on(sel), paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2.6, 15, 4, 18, 6], 'circle-color': fill, 'circle-stroke-color': ring, 'circle-stroke-width': 1.3, 'circle-pitch-alignment': 'map' } }, before)
      add('hit', is('road', 'ride', 'walk'), { 'line-color': '#000', 'line-opacity': 0, 'line-width': 24 })
      return () => { for (const n of ['off-edge', 'off', 'off-walk', 'edge', 'on', 'traffic', 'walk', 'hit']) if (map.getLayer(`${id}-${n}`)) map.removeLayer(`${id}-${n}`); for (const x of [id, id + '-dots']) if (map.getSource(x)) map.removeSource(x) }
    })
    const pickLine = (e) => { const ids = e.features.map((f) => f.properties.id); if (!ids.includes(now)) choose(ids[0]) }, hand = () => { map.getCanvas().style.cursor = 'pointer' }, plain = () => { map.getCanvas().style.cursor = '' }
    map.on('click', `${id}-hit`, pickLine); map.on('mouseenter', `${id}-hit`, hand); map.on('mouseleave', `${id}-hit`, plain)
    // each bubble stands where its route goes alone, on the side with the most room, and off the chosen route
    const place = () => {
      tips.forEach((m) => m.remove()); tips = []; if (!map.style) return
      const w = map.getCanvas().clientWidth, h = map.getCanvas().clientHeight, pad = map.getPadding(), cell = (p) => `${Math.round(p[0] / 14)},${Math.round(p[1] / 14)}`
      const drawn = routes.map((r) => { const cum = lengths(r.line), total = cum.at(-1), n = Math.min(260, Math.ceil(total / 25)); return Array.from({ length: n + 1 }, (_, i) => { const q = map.project(along(r.line, cum, total * i / n).at); return [q.x, q.y] }) }), cells = drawn.map((d) => new Set(d.flatMap(([x, y]) => [-14, 0, 14].flatMap((dx) => [-14, 0, 14].map((dy) => cell([x + dx, y + dy]))))))
      const own = map.getContainer().getBoundingClientRect(), held = [], keep = (at, b) => { const q = map.project(at); held.push([at, ...b.map((v, i) => Math.round(v - (i % 2 ? q.y : q.x)))]) }, soft = avoid?.() ?? [], boxes = [...ui.taken(), ...marks.flatMap((m) => [...m.getElement().querySelectorAll('.mu-pin-head, .mu-pin-name, .mu-drop, .mu-stop-name')].map((e) => { const r = e.getBoundingClientRect(), b = [r.left - own.left, r.top - own.top, r.right - own.left, r.bottom - own.top]; if (r.width) keep(m.getLngLat().toArray(), b); return b }))]
      if (!callouts || routes.length < (callouts === 'always' ? 1 : 2)) { room.hold(held); return }
      const order = routes.map((_, i) => i).sort((a, b) => (routes[b].id === now) - (routes[a].id === now))
      for (const i of order) { const r = routes[i], sel = r.id === now, alone = drawn[i].filter((p) => routes.every((_, k) => k === i || !cells[k].has(cell(p)))), points = alone.length > 6 ? alone : drawn[i], fast = tagOf(r, routes)
        const el = ui.callout({ title: ui.time(r.min), text: apple ? fast || (r.eco ? 'Saves fuel' : '') : ui.dist(r.km * 1000), icon: apple ? '' : MODES[r.mode][0], selected: sel, traffic: !apple && r.mode === 'car' && sel ? r.traffic?.some((t) => t[2] === 'jam') ? 'jam' : '' : '' }); el.style.visibility = 'hidden'; map.getContainer().append(el); const cw = el.offsetWidth, ch = el.offsetHeight; el.remove(); el.style.visibility = ''
        let best = null; for (let f = .1; f < .91; f += .025) { const [x, y] = points[Math.floor((points.length - 1) * f)]; for (const t of ['bl', 'br', 'tl', 'tr']) { const x0 = t[1] === 'l' ? x + 3 : x - 3 - cw, y0 = t[0] === 'b' ? y - ch - 7 : y + 7, b = [x0, y0, x0 + cw, y0 + ch], on = (q) => b[0] < q[2] + 6 && b[2] > q[0] - 6 && b[1] < q[3] + 6 && b[3] > q[1] - 6
          const out = b[0] < pad.left + 6 || b[1] < pad.top + 6 || b[2] > w - pad.right - 8 || b[3] > h - pad.bottom - 26 ? 200 : 0, hit = boxes.some(on) ? 150 : soft.some(on) ? 24 : 0, over = drawn.reduce((s, d, k) => s + (k !== i && routes[k].id === now ? 5 : 1) * d.filter(([px, py]) => px > b[0] - 5 && px < b[2] + 5 && py > b[1] - 5 && py < b[3] + 5).length, 0), cost = out + hit + over + Math.abs(f - .5) * 4; if (!best || cost < best.cost) best = { cost, b, t, x, y } } }
        boxes.push(best.b); keep(map.unproject([best.x, best.y]).toArray(), best.b); el.dataset.tail = best.t; el.onclick = (e) => { e.stopPropagation(); choose(r.id) }
        tips.push(new (o.maplibre ?? maplibregl).Marker({ element: el, anchor: { bl: 'bottom-left', br: 'bottom-right', tl: 'top-left', tr: 'top-right' }[best.t], offset: [best.t[1] === 'l' ? 0 : 0, best.t[0] === 'b' ? -5 : 5] }).setLngLat(map.unproject([best.x, best.y])).addTo(map)); el.style.zIndex = sel ? 4 : 3 }
      room.hold(held)
    }
    const refresh = () => { map.getSource(id)?.setData(data()); map.getSource(id + '-dots')?.setData(beads()) }
    const choose = (next) => { if (next === now) return; api.select(next); onpick?.(routes.find((r) => r.id === next)) }
    const api = { get selected() { return routes.find((r) => r.id === now) }, select(next) { now = next; refresh(); place() }, place, refresh, fit(opt) { ui.fit(box([...routes.flatMap((r) => r.line), from?.at, to?.at].filter(Boolean)), { padding: o.margins?.(ui.size) ?? { top: 56, bottom: 60, left: 56, right: 72 }, duration: calm() ? 0 : 700, maxZoom: 17, ...opt }) }, remove() { tips.concat(marks).forEach((m) => m.remove()); tips = []; marks = []; map.off('zoom', closer); map.off('moveend', place); map.off('idle', place); map.off('click', `${id}-hit`, pickLine); map.off('mouseenter', `${id}-hit`, hand); map.off('mouseleave', `${id}-hit`, plain); plain(); room.remove(); drop() } }
    if (ends && routes[0]) { const l = routes[0].line, M = (o.maplibre ?? maplibregl).Marker; marks = [new M({ element: from?.dot ? ui.dot({ heading: from.heading }) : ui.stop('start', '', names && from?.name) }).setLngLat(from?.at ?? l[0]).addTo(map)]; if (to?.name && apple) { const pin = ui.pin(to, { side: 'bottom' }); pin.dataset.end = ''; marks.push(new M({ element: pin }).setLngLat(to.at ?? l.at(-1)).addTo(map)) } else marks.push(new M({ element: ui.stop('end', '', names && to?.name) }).setLngLat(to?.at ?? l.at(-1)).addTo(map)) }
    for (const m of marks) m.getElement().addEventListener('click', (e) => e.stopPropagation()); map.on('moveend', place); if (fit) api.fit(fit === true ? undefined : fit); else place(); if (avoid) map.once('idle', place); ui.onclear(() => api.remove()); return api
  }

  // the lines of a metro with their stations: ui.metro([{ ref, colour, line }], [{ name, at }])
  ui.metro = (lines, stations = [], { id = 'mu-metro', instead } = {}) => {
    const back = instead && ui.instead(stations.flatMap((s) => [s.name, s.local, ...(s.also ?? [])]), instead)
    const drop = ui.keep(() => {
      const before = under(), dark = o.theme === 'dark', point = (s) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: s.at }, properties: { name: s.name } })
      map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: lines.map((l) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: l.line }, properties: { colour: l.colour, ref: l.ref } })) } }); map.addSource(id + '-stops', { type: 'geojson', data: { type: 'FeatureCollection', features: stations.map(point) } })
      const round = { 'line-cap': 'round', 'line-join': 'round' }; map.addLayer({ id: id + '-edge', type: 'line', source: id, layout: round, paint: { 'line-color': dark ? '#0d1624' : '#fff', 'line-width': W(5, 8, 13), 'line-opacity': .9 } }, before); map.addLayer({ id: id + '-line', type: 'line', source: id, layout: round, paint: { 'line-color': dark ? ['match', ['get', 'ref'], ...lines.flatMap((l) => [l.ref, brighter(l.colour)]), '#8ab4f8'] : ['get', 'colour'], 'line-width': W(3, 5, 9) } }, before)
      map.addLayer({ id: id + '-stop', type: 'circle', source: id + '-stops', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 3, 16, 6.5], 'circle-color': '#fff', 'circle-stroke-color': '#1f2430', 'circle-stroke-width': 2 } }); map.addLayer({ id: id + '-name', type: 'symbol', source: id + '-stops', minzoom: 12.6, layout: ui.names(12.5), paint: ui.ink() })
      return () => { for (const n of ['-edge', '-line', '-stop', '-name']) if (map.getLayer(id + n)) map.removeLayer(id + n); for (const n of ['', '-stops']) if (map.getSource(id + n)) map.removeSource(id + n) }
    }); ui.onclear(drop); return { remove() { back?.(); drop() } }
  }
  // ── guidance: feed it positions, or let it drive by itself ──
  // const g = ui.guide(route, { onend, onoff }); navigator.geolocation.watchPosition((p) => g.update({ at: [p.coords.longitude, p.coords.latitude] })); or g.play({ speed: 4 })
  ui.guide = (route, { onend, onoff, report = true, zoom = 17.2, pitch = 58, id = 'mu-guide' } = {}) => {
    const line = route.line, cum = lengths(line), total = cum.at(-1), steps = route.steps, scale = steps.at(-1).from ? total / Math.max(total, steps.at(-1).from) : 1, turnAt = steps.map((s) => s.from * scale); turnAt[steps.length - 1] = total
    let m = 0, k = 0, run = 0, follow = true, bearing = heading(line[0], along(line, cum, 25).at), last = 0, shown = '', sound = true
    const drop = ui.keep(() => { const c = paint(), before = under(); map.addSource(id, { type: 'geojson', lineMetrics: true, data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } } }); for (const [n, color, w] of [['edge', c.edge, W(7, 13, 22)], ['on', c.on, W(4.5, 9, 17)]]) map.addLayer({ id: `${id}-${n}`, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-width': w, 'line-gradient': ['step', ['line-progress'], color, 1, color] } }, before); return () => { for (const n of ['edge', 'on']) if (map.getLayer(`${id}-${n}`)) map.removeLayer(`${id}-${n}`); if (map.getSource(id)) map.removeSource(id) } })
    const M = (o.maplibre ?? maplibregl).Marker, puck = new M({ element: ui.puck(), rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(line[0]).addTo(map), signs = (route.events ?? []).map((e) => new M({ element: ui.badge.incident(e.kind, 30) }).setLngLat(along(line, cum, e.m).at).addTo(map)), flag = new M({ element: ui.stop('end') }).setLngLat(line.at(-1)).addTo(map)
    const top = ui.slot('top'), foot = ui.slot('foot'), side = ui.slot('side'); let bar, limitNow
    const buttons = dom(html`<div class="mu-stack"><button type="button" data-act="sound" aria-label="Sound" aria-pressed="true">${icon('sound', 22)}</button><button type="button" data-act="all" aria-label="See the whole route" aria-pressed="false">${icon('route', 22)}</button>${report ? html`<button type="button" data-act="report" aria-label="Report something">${icon('flag', 20)}</button>` : ''}</div>`); side.append(buttons)
    buttons.onclick = (e) => { const b = e.target.closest('[data-act]'); if (!b) return; if (b.dataset.act === 'sound') { sound = !sound; b.replaceChildren(ui.icon(sound ? 'sound' : 'mute', 22)); b.setAttribute('aria-pressed', sound) } else if (b.dataset.act === 'all') view(!follow); else { const open = top.querySelector('.mu-report'); if (open) { open.remove(); return } const card = ui.report((kind) => { new M({ element: ui.badge.incident(kind, 30) }).setLngLat(along(line, cum, m).at).addTo(map); card.replaceChildren(dom(html`<p>Thanks, it is on the map</p>`)); setTimeout(() => card.remove(), 1400) }); top.append(card) } }
    const view = (on) => { follow = on; const b = buttons.querySelector('[data-act=all]'); b.setAttribute('aria-pressed', !on); b.replaceChildren(ui.icon(on ? 'route' : 'navigate', 22)); if (!on) { const was = map.getPadding(), c = cover(), small = ui.size === 'phone'; map.fitBounds(box(line), { pitch: 0, bearing: 0, padding: { top: (small ? 170 : 60) - was.top, bottom: (small ? 130 : 60) + c.bottom - was.bottom, left: (c.left ? c.left + 390 : small ? 40 : 400) - was.left, right: 70 - was.right }, duration: calm() ? 0 : 700 }) } else frame(true) }
    // how much of the map your own panels cover (option covered: () => ({ left, bottom })) stays free of the road
    const cover = () => ({ top: 0, bottom: 0, left: 0, right: 0, ...o.covered?.() }), size = () => { const c = cover(); return { ...c, top: c.top + (map.getCanvas().clientHeight - c.top - c.bottom) * .42 } }
    const frame = (soft) => { const p = along(line, cum, m).at, opt = { center: p, bearing, zoom, pitch, padding: size() }; soft && !calm() ? map.easeTo({ ...opt, duration: 700 }) : map.jumpTo(opt) }
    const secondsLeft = () => steps.reduce((s, x, i) => { const a = turnAt[i], b = turnAt[i + 1] ?? total; return m >= b || b <= a ? s : s + x.s * (b - Math.max(a, m)) / (b - a) }, 0)
    // the bar stays the same element and only its words change: a new one between press and release would swallow the click on End, and take the place of someone on the keyboard
    const tell = (min, metres) => {
      const fresh = ui.arrivalBar({ min, metres }), now = bar?.querySelectorAll('b, small')
      if (now) { fresh.querySelectorAll('b, small').forEach((e, i) => { if (now[i].textContent !== e.textContent) now[i].textContent = e.textContent }); return }
      bar = fresh; foot.append(bar); bar.onclick = (e) => { const a = e.target.closest('[data-act]')?.dataset.act; if (a === 'end') api.stop(true); if (a === 'all') view(!follow) }
    }
    const words = () => {
      while (k < steps.length - 1 && m >= turnAt[k] - 1) k++
      const s = steps[k], left = Math.max(0, turnAt[k] - m), next = steps[k + 1], lanes = left < 420 && s.lanes?.some((l) => !l.ok) ? s.lanes : null, then = next && next.type !== 'arrive' && turnAt[k + 1] - turnAt[k] < 130 ? next.turn : null, key = [k, !!lanes, then].join()
      const road = s.type === 'arrive' ? route.to?.name ?? 'Your destination' : s.road || s.text
      if (key !== shown) { shown = key; const g = ui.nextTurn({ turn: s.turn, metres: left, road, then, lanes }); top.querySelector('.mu-guide')?.remove(); top.prepend(g) } else { const t = top.querySelector('.mu-guide-m'), w = ui.dist(left); if (t.textContent !== w) t.textContent = w }
      const min = secondsLeft() / 60, key2 = `${Math.round(min)} ${ui.dist(total - m)}`; if (bar?.key !== key2) { tell(min, total - m); bar.key = key2 }
      const lim = route.limits?.filter(([from]) => from <= m).at(-1)?.[1]; if (lim !== limitNow) { limitNow = lim; foot.querySelector('.mu-limit')?.remove(); if (lim) foot.prepend(ui.badge.limit(lim)) }
      const e = route.events?.find((x) => x.m > m && x.m - m < 350), warn = top.querySelector('.mu-ahead'); if (!e) warn?.remove(); else { const text = `${{ camera: 'Speed camera', roadwork: 'Roadworks', crash: 'Crash', closed: 'Road closed', jam: 'Slow traffic', hazard: 'Hazard', police: 'Police' }[e.kind]} in ${ui.dist(e.m - m)}`; if (!warn) top.append(dom(html`<div class="mu-ahead">${ui.raw.incident(e.kind, 26)}<span>${text}</span></div>`)); else warn.lastElementChild.textContent = text }
    }
    const show = (dt = 1) => {
      const c = paint(), p = along(line, cum, m), ahead = along(line, cum, m + 22).at, want = m > total - 4 ? bearing : heading(p.at, ahead), turnBy = ((want - bearing + 540) % 360) - 180; bearing = (bearing + turnBy * Math.min(1, dt * 2.6) + 360) % 360
      puck.setLngLat(p.at).setRotation(want); const t = Math.max(1e-6, Math.min(1 - 1e-6, m / total)); if (map.getLayer(`${id}-on`)) for (const [n, color] of [['edge', c.edge], ['on', c.on]]) map.setPaintProperty(`${id}-${n}`, 'line-gradient', ['step', ['line-progress'], 'rgba(120,130,150,.35)', t, color])
      if (follow) frame(); words(); if (m >= total - 1) { api.pause(); const e = ui.nextTurn({ turn: 'arrive', road: route.to?.name ?? 'You have arrived' }); e.querySelector('.mu-guide-m').textContent = 'You have arrived'; top.replaceChildren(e); tell(0, 0); onend?.() }
    }
    const api = {
      // one position from the phone; it is moved onto the road. onoff(metres) is called when it is too far away: ask for a new route then
      update({ at }) { const hit = nearest(line, cum, at); if (hit.off > 45) { onoff?.(hit.off); return } const now = performance.now(), dt = last ? (now - last) / 1000 : 1; last = now; m = Math.max(m - 15, hit.m); show(dt) },
      play({ speed = 1 } = {}) { cancelAnimationFrame(run); let before = performance.now(); const tick = (now) => { const dt = Math.min(.1, (now - before) / 1000); before = now; const i = turnAt.findIndex((x, n) => x <= m && (turnAt[n + 1] ?? Infinity) > m), s = steps[Math.max(0, i)], v = Math.max(1.2, Math.min(18, s.s ? s.m / s.s : 8)); m = Math.min(total, m + v * speed * dt); run = requestAnimationFrame(tick); show(dt) }; run = requestAnimationFrame(tick) },
      pause() { cancelAnimationFrame(run); run = 0 }, get playing() { return !!run }, get metres() { return m }, jump(to) { m = Math.max(0, Math.min(total, to)); k = 0; shown = ''; bearing = heading(along(line, cum, m).at, along(line, cum, m + 22).at); show(1) }, view,
      stop(user) { this.pause(); for (const x of [puck, flag, ...signs]) x.remove(); drop(); for (const s of [top, foot, side]) s.replaceChildren(); map.setPadding(cover()); if (user) onend?.(true) },
    }
    ui.onclear(() => api.stop()); show(); frame(true); return api
  }
}
