// ───────────────────────────── small helpers ─────────────────────────────
// Every text that comes in from outside is escaped: html`<b>${name}</b>` is safe with any name.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
class Raw { constructor(s) { this.s = s } toString() { return this.s } }
const flat = (v) => v == null || v === true || v === false ? '' : Array.isArray(v) ? v.map(flat).join('') : v instanceof Raw ? v.s : esc(v)
const html = (parts, ...values) => new Raw(parts.reduce((all, t, i) => all + t + (i < values.length ? flat(values[i]) : ''), ''))
const dom = (raw) => { const t = document.createElement('template'); t.innerHTML = String(raw).trim(); return t.content.firstElementChild }
const web = (url) => /^(https?:|tel:|mailto:)/i.test(url ?? '') ? url : undefined
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// ───────────────────────────── ground and distance ─────────────────────────────
const RAD = Math.PI / 180
const metres = ([a, b], [c, d]) => { const x = (c - a) * RAD * Math.cos((b + d) / 2 * RAD), y = (d - b) * RAD; return Math.hypot(x, y) * 6371008.8 }
const heading = ([a, b], [c, d]) => (Math.atan2((c - a) * Math.cos((b + d) / 2 * RAD), d - b) / RAD + 360) % 360
const lengths = (line) => line.reduce((all, p, i) => (all.push(i ? all[i - 1] + metres(line[i - 1], p) : 0), all), [])
// the point `m` metres along a line
const along = (line, cum, m) => {
  m = Math.max(0, Math.min(cum.at(-1), m)); let a = 0, b = cum.length - 1
  while (b - a > 1) { const c = a + b >> 1; cum[c] <= m ? a = c : b = c }
  const t = cum[b] === cum[a] ? 0 : (m - cum[a]) / (cum[b] - cum[a]), p = line[a], q = line[b]
  return { at: [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], index: a }
}
// the place on a line that is nearest to a point: how far along it is, and how far off
const nearest = (line, cum, [x, y]) => {
  const k = Math.cos(y * RAD); let best = { off: Infinity, m: 0 }
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i], ux = (bx - ax) * k, uy = by - ay, d = ux * ux + uy * uy
    const t = d ? Math.max(0, Math.min(1, ((x - ax) * k * ux + (y - ay) * uy) / d)) : 0, p = [ax + (bx - ax) * t, ay + (by - ay) * t], off = metres(p, [x, y])
    if (off < best.off) best = { off, m: cum[i - 1] + (cum[i] - cum[i - 1]) * t, at: p }
  }
  return best
}
const box = (points) => points.reduce((b, [x, y]) => [[Math.min(b[0][0], x), Math.min(b[0][1], y)], [Math.max(b[1][0], x), Math.max(b[1][1], y)]], [[180, 90], [-180, -90]])
const areaOf = (ring) => { const k = 6371008.8 * RAD, c = Math.cos(ring[0][1] * RAD); let s = 0; ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; s += (p[0] - ring[0][0]) * c * k * (q[1] - ring[0][1]) * k - (q[0] - ring[0][0]) * c * k * (p[1] - ring[0][1]) * k }); return Math.abs(s / 2) }
const unfold = (text, digits = 6) => { const f = 10 ** digits, out = []; let i = 0, y = 0, x = 0; const next = () => { let r = 0, s = 0, b; do { b = text.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5 } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1 }; while (i < text.length) { y += next(); x += next(); out.push([x / f, y / f]) } return out }

// ───────────────────────────── Greek names in Latin letters ─────────────────────────────
const LATIN = { α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o' }
const latin = (text = '') => /[Ͱ-Ͽἀ-῿]/.test(text) ? text.normalize('NFD').replace(/[̀-ͯ]/g, (m) => m === '̈' ? m : '').replace(/([Ͱ-Ͽ]̈?)+/g, (word) => {
  let out = ''; const w = word.toLowerCase(), voiceless = 'θκξπσςτφχψ'
  for (let i = 0; i < w.length; i++) {
    const two = w.slice(i, i + 2), next = w[i + 2]; let s
    if (w[i] === '̈') continue
    if (two === 'ου') s = 'ou', i++
    else if (two === 'αυ' || two === 'ευ' || two === 'ηυ') s = LATIN[w[i]] + (!next || voiceless.includes(next) ? 'f' : 'v'), i++
    else if (two === 'μπ' && !i) s = 'b', i++
    else if (two === 'γγ') s = 'ng', i++
    else if (two === 'γχ') s = 'nch', i++
    else if (two === 'γξ') s = 'nx', i++
    else s = LATIN[w[i]] ?? w[i]
    out += s
  }
  if (word.length > 1 && word === word.toUpperCase()) return out.toUpperCase()
  return word[0] !== w[0] ? out[0].toUpperCase() + out.slice(1) : out
}).replace(/̈/g, '') : text

// ───────────────────────────── opening hours as OpenStreetMap writes them ─────────────────────────────
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'], DAY = '(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)', TIME = '\\d{1,2}:\\d{2}'
const NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const RULE = new RegExp(`((?:${DAY}(?:\\s*-\\s*${DAY})?\\s*,?\\s*)+)?\\s*((?:${TIME}\\s*-\\s*${TIME}(?:\\s*,\\s*(?=\\d))?)+|off|closed)`, 'g')
const DATE = `(?:(\\d{4})\\s+)?(${MONTHS.join('|')})(?:\\s+(\\d{1,2})(?![\\d:]))?`, SEASON = new RegExp(`^${DATE}(?:\\s*-\\s*(?:${DATE}|(\\d{1,2})(?![\\d:])))?\\s*(?:,\\s*(?=[\\dJFMASOND])|:|(?=\\s|[A-Z]|$))\\s*`)
const mins = (t) => { const [h, m] = t.split(':'); return h * 60 + +m }
// the day and the minute it is somewhere, and the date as year and 1225 for 25 December
const localNow = (zone, date = new Date()) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date).map((x) => [x.type, x.value])); return { day: DAYS.indexOf(p.weekday.slice(0, 2)), min: p.hour * 60 + +p.minute, year: +p.year, date: p.month * 100 + +p.day } }
/** → seven lists of [from, to] in minutes, Monday first, for today and the six days after it; or null when the rule is one we don't read */
function weekOf(text, zone, now = new Date()) {
  if (!text || /\b(SH|week|sunrise|sunset|dawn|dusk)\b|\d\+/.test(text)) return null
  const ahead = DAYS.map((_, k) => localNow(zone, new Date(+now + k * 864e5))), week = DAYS.map(() => []); let any = false
  for (let part of text.replace(/"[^"]*"/g, '').replace(/\b24\/7\b/g, '00:00-24:00').split(';')) {
    const feast = /\beaster(\s+(sunday|monday))?(\s*[+-]\s*\d+\s+days?)?\s*,?/gi, moves = feast.test(part); part = part.replace(feast, '').trim()
    const spans = []; let m // when in the year the rule holds: 'Mar 29-Sep 30', 'Dec 25-26', 'Aug', '2026 May 1'
    while ((m = SEASON.exec(part))) {
      const [all, y1, m1, d1, y2, m2, d2, d3] = m, one = MONTHS.indexOf(m1) + 1, two = m2 ? MONTHS.indexOf(m2) + 1 : one
      spans.push({ from: one * 100 + +(d1 ?? 1), to: two * 100 + +(d3 ?? (m2 ? d2 ?? 31 : d1 && all.includes('-') ? d1 : d1 ?? 31)), y1: +y1 || 0, y2: +(y2 ?? y1) || 0 }); part = part.slice(all.length)
    }
    const holds = ({ year, date }) => !spans.length || spans.some(({ from, to, y1, y2 }) => y1 ? year * 1e4 + date >= y1 * 1e4 + from && year * 1e4 + date <= y2 * 1e4 + to : from <= to ? date >= from && date <= to : date >= from || date <= to)
    const fresh = new Set()
    for (const [, days, times] of part.matchAll(RULE)) {
      if (moves && !spans.length && !days) continue // a feast that falls on another day each year
      const on = new Set(); if (!days) DAYS.forEach((_, i) => on.add(i))
      for (const [, a, b] of (days ?? '').matchAll(/([A-Z][a-zH])(?:\s*-\s*([A-Z][a-z]))?/g)) { const from = DAYS.indexOf(a), to = b ? DAYS.indexOf(b) : from; if (from < 0) continue; for (let i = from; ; i = (i + 1) % 7) { on.add(i); if (i === to) break } }
      const list = /off|closed/.test(times) ? [] : [...times.matchAll(new RegExp(`(${TIME})\\s*-\\s*(${TIME})`, 'g'))].map(([, a, b]) => [mins(a), mins(b) <= mins(a) ? mins(b) + 1440 : mins(b)])
      if (list.length) any = true
      for (const t of ahead) if (on.has(t.day) && holds(t)) { week[t.day] = fresh.has(t.day) ? [...week[t.day], ...list] : list; fresh.add(t.day) }
    }
  }
  return any ? week : null
}
/** The same for reading, where only the text is known: 'Dec 25-26 off' → 'Dec 25-26 closed' */
const hoursText = (text = '') => text.replace(/"/g, '').replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su)\b/g, (d) => NAMES[DAYS.indexOf(d)].slice(0, 3)).replace(/\bPH\b/g, 'public holidays').replace(/\bSH\b/g, 'school holidays').replace(/\boff\b/g, 'closed').replace(/(\d{1,2}:\d{2})\+/g, 'from $1').replace(/\s*(;|\|\|)\s*/g, ', ').replace(/,(?=\S)/g, ', ').replace(/^./, (c) => c.toUpperCase())

// ───────────────────────────── kinds of places: icon, colour group, name ─────────────────────────────
const KINDS = {
  restaurant: ['food', 'food', 'Restaurant'], cafe: ['cafe', 'food', 'Café'], bar: ['bar', 'food', 'Bar'], bakery: ['cafe', 'food', 'Bakery'], shop: ['shop', 'shop', 'Shop'], grocery: ['grocery', 'shop', 'Supermarket'],
  hotel: ['hotel', 'hotel', 'Hotel'], museum: ['museum', 'culture', 'Museum'], theatre: ['theatre', 'culture', 'Theatre'], sight: ['sight', 'sight', 'Sight'], park: ['park', 'green', 'Park'], hill: ['mountain', 'green', 'Hill'],
  station: ['transit', 'transit', 'Station'], bus: ['bus', 'transit', 'Bus stop'], train: ['train', 'transit', 'Railway station'], parking: ['parking', 'transit', 'Parking'], airport: ['plane', 'transit', 'Airport'], ferry: ['ferry', 'transit', 'Ferry port'],
  charger: ['bolt', 'charge', 'Charging station'], fuel: ['fuel', 'transit', 'Fuel station'], pharmacy: ['pharmacy', 'health', 'Pharmacy'], hospital: ['hospital', 'health', 'Hospital'], gym: ['gym', 'transit', 'Gym'],
  school: ['school', 'grey', 'School'], bank: ['bank', 'grey', 'Bank'], home: ['home', 'home', 'Home'], work: ['work', 'work', 'Work'], pin: ['pin', 'pin', 'Dropped pin'], person: ['person', 'home', 'Person'], place: ['pin', 'grey', 'Place'],
}
// what OpenStreetMap calls a thing → our kind
const KIND_OF = { restaurant: 'restaurant', fast_food: 'restaurant', food_court: 'restaurant', cafe: 'cafe', ice_cream: 'cafe', bar: 'bar', pub: 'bar', beer: 'bar', nightclub: 'bar', bakery: 'bakery', pastry: 'bakery', confectionery: 'bakery', supermarket: 'grocery', convenience: 'grocery', grocery: 'grocery', greengrocer: 'grocery', hotel: 'hotel', lodging: 'hotel', hostel: 'hotel', guest_house: 'hotel', apartment: 'hotel', museum: 'museum', gallery: 'museum', art_gallery: 'museum', theatre: 'theatre', cinema: 'theatre', arts_centre: 'theatre', attraction: 'sight', monument: 'sight', castle: 'sight', ruins: 'sight', archaeological_site: 'sight', memorial: 'sight', viewpoint: 'sight', place_of_worship: 'sight', park: 'park', garden: 'park', peak: 'hill', railway: 'station', station: 'station', subway: 'station', subway_entrance: 'station', tram_stop: 'station', bus: 'bus', bus_stop: 'bus', bus_station: 'bus', parking: 'parking', aerodrome: 'airport', ferry_terminal: 'ferry', harbor: 'ferry', charging_station: 'charger', fuel: 'fuel', pharmacy: 'pharmacy', chemist: 'pharmacy', hospital: 'hospital', clinic: 'hospital', doctors: 'hospital', dentist: 'hospital', gym: 'gym', fitness_centre: 'gym', stadium: 'gym', school: 'school', college: 'school', university: 'school', library: 'school', bank: 'bank', atm: 'bank', post: 'bank', shop: 'shop', clothing_store: 'shop', gift: 'shop', jewelry: 'shop', books: 'shop', mall: 'shop' }
