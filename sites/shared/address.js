// The address of the page says what it shows, so that a link, a bookmark and the back button work:
//   #@37.97150,23.72670,15.2z            the map (also ,30h for the heading and ,55t for the tilt)
//   #@…/place/Parthenon/37.97155,23.72669/L-parthenon
//   #@…/search/coffee
//   #@…/guide/athens
//   #@…/dir/walk/Syntagma@37.97556,23.73484/Acropolis+Museum@37.96853,23.72847
const round = (n, digits) => Number(n.toFixed(digits))
const pack = (text) => encodeURIComponent(text).replace(/%20/g, '+').replace(/%2C/g, ',')
const unpack = (text) => decodeURIComponent(text.replace(/\+/g, ' '))
const spot = ([lng, lat]) => `${round(lat, 5)},${round(lng, 5)}`
const point = (text) => {
  const [lat, lng] = text.split(',').map(Number)
  return Number.isFinite(lat) && Number.isFinite(lng) ? [lng, lat] : null
}

export function write({ view, place, search, guide, trip }) {
  const parts = [`@${spot(view.center)},${round(view.zoom, 2)}z${view.bearing ? `,${round(view.bearing, 1)}h` : ''}${view.pitch ? `,${round(view.pitch, 1)}t` : ''}`]
  if (place) parts.push('place', pack(place.name), spot(place.at), ...(place.id ? [pack(place.id)] : []))
  else if (guide) parts.push('guide', pack(guide))
  else if (search) parts.push('search', pack(search))
  else if (trip) parts.push('dir', trip.mode, ...trip.stops.map((p) => (p ? `${pack(p.name)}@${spot(p.at)}` : '')))
  return `#${parts.join('/')}`
}

export function read(hash = location.hash) {
  const [first = '', kind, ...rest] = hash.replace(/^#/, '').split('/')
  const out = {}
  try {
    if (first[0] === '@') {
      const [lat, lng, ...more] = first.slice(1).split(',')
      const number = (end) => Number(more.find((m) => m.endsWith(end))?.slice(0, -1)) || 0
      if (Number.isFinite(+lat) && Number.isFinite(+lng) && lng) out.view = { center: [+lng, +lat], zoom: number('z') || 14, bearing: number('h'), pitch: number('t') }
    }
    if (kind === 'place' && rest[1]) out.place = { name: unpack(rest[0]), at: point(rest[1]), id: rest[2] && unpack(rest[2]) }
    if (kind === 'search' && rest[0]) out.search = unpack(rest[0])
    if (kind === 'guide' && rest[0]) out.guide = unpack(rest[0])
    if (kind === 'dir') {
      const [mode, ...stops] = rest
      out.trip = { mode, stops: stops.map((s) => { const i = s.lastIndexOf('@'), at = i > 0 && point(s.slice(i + 1)); return at ? { name: unpack(s.slice(0, i)), at } : null }) }
      while (out.trip.stops.length < 2) out.trip.stops.push(null)
    }
    if (out.place && !out.place.at) delete out.place
  } catch {} // an address someone typed wrongly just shows the map
  return out
}

/** Writes the address; with `step` the back button comes back to the one before. Says whether it changed. */
export function show(state, { step = false } = {}) {
  const next = write(state)
  if (next === location.hash) return false
  try {
    history[step ? 'pushState' : 'replaceState']({}, '', next)
  } catch {} // a page inside another page may not change its address
  return true
}
