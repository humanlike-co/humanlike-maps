// ───────────────────────────── signs of a turn, drawn here (24 × 24) ─────────────────────────────
// each is a line and the tip of its arrow; the same drawings serve the steps, the banner and the lanes
const TURNS = {
  straight: ['M12 21.5V8', 'M12 2.6 16.6 9H7.4z'], left: ['M16 21.5V13a4 4 0 0 0-4-4H8.5', 'M2.4 9 8.8 4.4v9.2z'], 'slight left': ['M14.5 21.5v-6.4a4 4 0 0 0-1.2-2.8L8.7 7.7', 'M4.6 3.6l7 1.3-5.7 5.7z'], 'sharp left': ['M16.5 21.5V7.6a2.4 2.4 0 0 0-4.1-1.7L7.8 13', 'M5.6 18.6 4.7 10.9l7.4 4.2z'],
  uturn: ['M17.2 21.5V9.6a4.7 4.7 0 0 0-9.4 0V14', 'M7.8 20 3.2 13.6h9.2z'], merge: ['M12 21.5V8M6.4 20.4c.3-3.2 5.6-3.6 5.6-7.6', 'M12 2.6 16.6 9H7.4z'], 'fork left': ['M12 21.5v-5.7c0-3.6-4.4-3.7-4.9-7.8M12 15.8c0-2.9 2.9-3.4 3.9-5.8', 'M6.6 2.6 11.6 8.6 2.6 9.2z'],
  roundabout: ['M12 21.5v-4.2M12 17.3a4.6 4.6 0 1 0-4.5-5.6', 'M3 8.8l8.6.6-5.4 6z'], arrive: ['M7 21.5v-18', 'M7 3.6h11.4l-2.8 4.1 2.8 4.1H7z'], depart: ['M12 21.5V8', 'M12 2.6 16.6 9H7.4z'],
}
const MIRROR = { right: 'left', 'slight right': 'slight left', 'sharp right': 'sharp left', 'fork right': 'fork left' }
const turnParts = (turn) => { const own = MIRROR[turn] ?? turn, [line, tip] = TURNS[own] ?? TURNS.straight; return html`<g${MIRROR[turn] ? new Raw(' transform="matrix(-1 0 0 1 24 0)"') : ''}><path d="${line}" fill="none" stroke="currentColor" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"/><path d="${tip}" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></g>` }

const ink = (hex) => { const n = parseInt(hex.slice(1), 16), [r, g, b] = [n >> 16, n >> 8 & 255, n & 255].map((v) => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }); return .2126 * r + .7152 * g + .0722 * b > .36 ? '#1b1b1f' : '#fff' }
const wrap = (table) => Object.fromEntries(Object.entries(table).map(([k, f]) => [k, (...a) => dom(f(...a))]))

function addBadges(ui, o) {
  const apple = o.look === 'apple'
  const icon = ui.raw.icon = (name, size = 20) => {
    if (name === 'parking') return html`<svg class="mu-i" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path fill="currentColor" d="M7 3.5h6.4a5.6 5.6 0 0 1 0 11.2h-3v5.8H7zm3.4 3.1v5h2.7a2.5 2.5 0 0 0 0-5z"/></svg>`
    if (name === 'directions' && apple) return html`<svg class="mu-i" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><circle cx="12" cy="12" r="11.4" fill="currentColor"/><path d="M7.7 16.6v-2.9c0-2 1.1-3.1 3.1-3.1h5.4M13.4 7.4l3.3 3.2-3.3 3.2" fill="none" stroke="var(--mu-hole)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
    const d = ICONS[name]?.[apple ? 0 : 1] ?? ICONS[name]?.[1]; if (!d) return ''
    return html`<svg class="mu-i" viewBox="${apple && ICONS[name][0] ? '0 0 256 256' : '0 -960 960 960'}" width="${size}" height="${size}" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`
  }
  const turn = ui.raw.turn = (kind, size = 28) => html`<svg class="mu-i" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${turnParts(kind)}</svg>`

  // several ways out of one lane share their stem
  const STEM = { left: 16, 'slight left': 14.5, 'sharp left': 16.5, 'fork left': 12, uturn: 17.2, right: 8, 'slight right': 9.5, 'sharp right': 7.5, 'fork right': 12 }
  const lane = (dirs) => { const l = dirs.some((d) => /left|uturn/.test(d)), r = dirs.some((d) => /right/.test(d)), x = dirs.length < 2 ? null : l && r ? 12 : l ? 15.5 : 8.5; return html`<svg class="mu-i" viewBox="0 0 24 24" width="30" height="30" aria-hidden="true">${dirs.map((d) => x == null ? turnParts(d) : html`<g transform="translate(${x - (STEM[d] ?? 12)} 0)">${turnParts(d)}</g>`)}</svg>` }
  const stars = (value) => html`<span class="mu-stars" style="--v:${(value / 5 * 100).toFixed(1)}%" aria-hidden="true"><i></i><i></i></span>`
  const B = {
    // a public transport line: badge.line('M2', '#da291c'), shape 'square' | 'circle' | 'pill' | 'diamond'
    line: (ref, colour = '#5b6470', shape = 'square') => html`<span class="mu-line" data-shape="${shape}" style="--c:${colour};--k:${ink(colour)}"><b>${ref}</b></span>`,
    // a road number: 'europe' | 'motorway' | 'national' | 'uk' | 'interstate' | 'us'
    road: (ref, kind = 'national') => kind === 'interstate' || kind === 'us' ? html`<span class="mu-shield" data-kind="${kind}"><svg viewBox="0 0 26 26" aria-hidden="true">${kind === 'us' ? new Raw('<path d="M5.4 2.2c1.8 1.3 4.6 1.3 7.6-.6 3 1.9 5.8 1.9 7.6.6l3.6 4.1c-1.4 2.6-.7 4.6.3 7.2 1.3 4.7-2.6 8.4-7.3 9.2-1.8.4-3.3 1-4.2 2-.9-1-2.4-1.6-4.2-2-4.7-.8-8.6-4.5-7.3-9.2 1-2.6 1.700-4.600.3-7.200z" fill="#fff" stroke="#1b1b1f" stroke-width="1.500"/>') : new Raw('<path d="M4.700 2.400c2.900 1.500 5.700 1.300 8.300-.4 2.600 1.700 5.400 1.900 8.300.4 5.200 8.200 3.600 17.400-8.300 22.300C1.100 19.800-.5 10.600 4.700 2.400z" fill="#1f55a5" stroke="#fff" stroke-width="1.300"/><path d="M4.300 3.300c2.800 1.300 6 1 8.700-.6 2.700 1.600 5.900 1.900 8.700.6 1 1.500 1.700 3.100 2.100 4.700H2.200c.4-1.600 1.100-3.200 2.100-4.700z" fill="#c8313c"/>')}</svg><b>${ref}</b></span>` : html`<span class="mu-road" data-kind="${kind}">${ref}</span>`,
    // the speed that is allowed: 'eu' round, 'us' square
    limit: (speed, kind = 'eu') => kind === 'us' ? html`<span class="mu-limit" data-kind="us"><small>SPEED LIMIT</small><b>${speed}</b></span>` : html`<span class="mu-limit" data-kind="eu"><b>${speed}</b></span>`,
    // open, soon, closed, busy, quiet, new, saved or any text of yours
    status: (state, text) => html`<span class="mu-status" data-state="${state}">${text ?? { open: 'Open', soon: 'Closes soon', closed: 'Closed', busy: 'Busy now', quiet: 'Not busy', new: 'New', top: 'Top rated', off: 'Out of order' }[state]}</span>`,
    stars,
    rating: (value, count) => html`<span class="mu-rating">${apple ? html`${icon('star', 13)}<b>${value.toFixed(1)}</b>` : html`<b>${value.toFixed(1)}</b>${stars(value)}`}${count ? html`<small>(${ui.count(count)})</small>` : ''}</span>`,
    price: (level) => html`<span class="mu-level" aria-label="Price ${level} of 4">€€€€<i style="--n:${level}">€€€€</i></span>`,
    // how many are free: charging points, parking spaces, bikes, tables
    free: (free, total, name = 'charger') => { const r = free / total; return html`<span class="mu-free" data-state="${free === 0 ? 'none' : r < .25 ? 'few' : 'ok'}">${icon(KINDS[name]?.[0] ?? name, 14)}<b>${free}</b>${total ? html`<span>/${total}</span>` : ''}</span>` },
    weather: ({ temp, sky = 'sun', air }) => html`<span class="mu-weather"><span>${icon(sky, 18)}<b>${temp}°</b></span>${air != null ? html`<span data-air="${air <= 50 ? 'good' : air <= 100 ? 'fair' : 'poor'}">AQI <b>${air}</b><i></i></span>` : ''}</span>`,
    // something on the road: 'roadwork' | 'crash' | 'closed' | 'camera' | 'jam' | 'hazard' | 'police'
    incident: (kind, size = 30) => html`<span class="mu-incident" data-kind="${kind}" style="--s:${size}px" role="img" aria-label="${{ roadwork: 'Roadworks', crash: 'Crash', closed: 'Road closed', camera: 'Speed camera', jam: 'Traffic jam', hazard: 'Hazard', police: 'Police' }[kind]}"><i></i>${icon({ camera: 'speedcam', hazard: 'warning' }[kind] ?? kind, Math.round(size * .58))}</span>`,
    // minutes, coloured by the traffic: 'clear' | 'slow' | 'jam'
    time: (min, traffic = 'clear') => html`<span class="mu-time" data-traffic="${traffic}">${ui.time(min)}</span>`,
    tag: (text, name) => html`<span class="mu-tag">${name ? icon(name, 14) : ''}${text}</span>`,
    exit: (ref) => html`<span class="mu-exit"><small>EXIT</small>${ref}</span>`,
    // which lanes to take: [{ dirs: ['straight', 'right'], ok: true }]
    lanes: (lanes) => html`<span class="mu-lanes" role="img" aria-label="Lanes, take ${lanes.map((l, i) => l.ok ? i + 1 : 0).filter(Boolean).join(' or ')} of ${lanes.length}">${lanes.map((l) => html`<span class="${l.ok ? 'on' : ''}">${lane(l.dirs)}</span>`)}</span>`,
  }
  Object.assign(ui.raw, B); ui.badge = wrap(B); ui.icon = (...a) => dom(icon(...a)); ui.turn = (...a) => dom(turn(...a))
}
