// A map asks for the pictures its style does not hold.
// Up to MapLibre GL JS 5 it sends the event `styleimagemissing`, from version 6 on it calls one function.
const listeners = new WeakMap()

/** Calls `listener(name)` for every picture the map misses. Several listeners can share one map. */
export function onMissingImage(map, listener) {
  if (!map.setMissingStyleImageResolver) {
    map.on('styleimagemissing', ({ id }) => listener(id))
    return
  }
  let all = listeners.get(map)
  if (!all) {
    all = []
    listeners.set(map, all)
    map.setMissingStyleImageResolver((id) => {
      for (const each of all) each(id)
    })
  }
  all.push(listener)
}

/** Whether layers can be added now. */
export function styleReady(map) {
  try {
    return Boolean(map.getStyle()?.layers)
  } catch {
    return false
  }
}

/** What a style of this package says about itself: its look, theme and language. */
export function about(map) {
  return map.getStyle()?.metadata?.['humanlike-maps'] ?? {}
}
