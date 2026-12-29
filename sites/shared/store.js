// Remembers things in this browser: settings, recents, saved places. Works without storage too, then only until the page closes.
const memory = {}

export function store(name, fallback) {
  const key = `map-sites:${name}`
  const read = () => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? memory[key] ?? fallback
    } catch {
      return memory[key] ?? fallback
    }
  }
  let value = read()
  const listeners = new Set()
  return {
    get: () => value,
    set(next) {
      value = memory[key] = next
      try {
        localStorage.setItem(key, JSON.stringify(next))
      } catch {} // private windows and files may not store
      for (const listener of listeners) listener(value)
    },
    on(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

const same = (a, b) => (a.id && a.id === b.id) || (a.name === b.name && Math.abs(a.at[0] - b.at[0]) < 0.0008 && Math.abs(a.at[1] - b.at[1]) < 0.0008)
export { same }

/** Only what a list needs to show a place again. */
export const brief = ({ id, name, local, kind, label, area, address, at, landmark, photo, photos, extent, zoom, city, wikidata, lists }) =>
  JSON.parse(JSON.stringify({ id, name, local, kind, label, area, address, at, landmark, extent, zoom, city, wikidata, lists, photo: photo ?? photos?.[0]?.src }))

/** A list of places, the newest first, each one once. */
export function placeList(name, most = 200) {
  const list = store(name, [])
  return {
    all: list.get,
    on: list.on,
    has: (place) => list.get().some((p) => same(p, place)),
    get: (place) => list.get().find((p) => same(p, place)),
    // `lists`: the names of the lists it is in, for sites that have more than one
    add: (place, lists = list.get().find((p) => same(p, place))?.lists) => list.set([{ ...brief(place), lists, when: Date.now() }, ...list.get().filter((p) => !same(p, place))].slice(0, most)),
    remove: (place) => list.set(list.get().filter((p) => !same(p, place))),
    clear: () => list.set([]),
  }
}
