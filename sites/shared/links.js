// Links out of the page: to share a view, to open the spot elsewhere, to mend the map, and the square code for a phone.
import { renderSVG } from 'uqr'

const n = (v) => v.toFixed(5)
const OSM = 'https://www.openstreetmap.org'
const online = () => /^https?:$/.test(location.protocol) && !/^(localhost|127\.|\[::1\])/.test(location.hostname)
const ENGINES = { car: 'fossgis_osrm_car', walk: 'fossgis_osrm_foot', bike: 'fossgis_osrm_bike' }
const KINDS = { N: 'node', W: 'way', R: 'relation' }

export const spot = ([lng, lat]) => `${n(lat)}, ${n(lng)}`
export const osmView = (at, zoom = 17, pin = true) => `${OSM}/${pin ? `?mlat=${n(at[1])}&mlon=${n(at[0])}` : ''}#map=${Math.round(zoom)}/${n(at[1])}/${n(at[0])}`
export const osmThing = (code) => code && `${OSM}/${KINDS[code[0]]}/${code.slice(1)}`
export const osmEdit = (at, zoom = 18, code) => `${OSM}/edit${code ? `?${KINDS[code[0]]}=${code.slice(1)}` : ''}#map=${Math.max(16, Math.round(zoom))}/${n(at[1])}/${n(at[0])}`
export const osmNote = (at, zoom = 18) => `${OSM}/note/new#map=${Math.max(16, Math.round(zoom))}/${n(at[1])}/${n(at[0])}`

/** A link that also works for others: this page when it is online, else the same spot or way on openstreetmap.org */
export function shareLink(app) {
  const own = app.link()
  if (online()) return own
  if (app.tripOn && app.trip.complete) return `${OSM}/directions?engine=${ENGINES[app.trip.mode]}&route=${app.trip.stops.map((p) => `${n(p.at[1])},${n(p.at[0])}`).join(';')}`
  return app.place ? osmView(app.place.at, Math.max(16, app.map.getZoom())) : osmView(app.middle(), app.map.getZoom(), false)
}
/** A piece of html that shows this map in another page */
export function embedCode(app) {
  if (online()) return `<iframe src="${app.link()}" width="600" height="450" frameBorder="0" loading="lazy" title="Map"></iframe>`
  const [[w, s], [e, north]] = app.inSight(), at = app.place?.at
  return `<iframe src="${OSM}/export/embed.html?bbox=${[w, s, e, north].map(n).join('%2C')}&layer=mapnik${at ? `&marker=${n(at[1])}%2C${n(at[0])}` : ''}" width="600" height="450" frameBorder="0" loading="lazy" title="Map"></iframe>`
}
export const square = (text) => renderSVG(text, { border: 1, ecc: 'L' })
