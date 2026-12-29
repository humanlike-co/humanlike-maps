// A bridge takes the place of its own road, which would otherwise lie on the water below the model.

const FROM = 12 // zoom level from which the bridges are fully there

/** Leaves out the map's roads under these bridges. Without any, the style gets all its roads back. */
export function leaveOutRoads(map, bridges) {
  const outlines = { type: 'MultiPolygon', coordinates: bridges.map(({ over }) => [over]) }
  const isUnder = ['all', ['>=', ['zoom'], FROM], ['==', ['get', 'brunnel'], 'bridge'], ['within', outlines]]
  for (const { id, filter, 'source-layer': sourceLayer } of map.getStyle().layers) {
    if (sourceLayer !== 'transportation') continue
    const own = ownFilter(filter)
    const next = bridges.length && isExpression(own) ? ['all', ...(own ? [own] : []), ['!', isUnder]] : own
    if (JSON.stringify(next) !== JSON.stringify(filter)) map.setFilter(id, next)
  }
}

/** What the style itself asks for, without the words from above. */
function ownFilter(filter) {
  const last = Array.isArray(filter) ? filter[filter.length - 1] : undefined
  const isOurs = last?.[0] === '!' && last[1]?.[3]?.[0] === 'within'
  if (!isOurs) return filter
  return filter.length > 2 ? filter[1] : undefined
}

/** Old styles have filters of an older kind, which cannot be mixed with expressions. Their roads stay. */
function isExpression(filter) {
  if (!Array.isArray(filter) || filter[0] === 'has') return true
  const [name, ...rest] = filter
  if (name === 'all' || name === 'any') return rest.every(isExpression)
  return !['none', '!in', '!has'].includes(name) && rest.some(Array.isArray)
}
