// Types of the map UI kit. The parts take and give plain objects and elements; README.md in this folder describes them.

/** What you hand to a part: plain values, lists, objects, and functions that it calls. */
export type Value = ((...given: any[]) => any) | Options | object | string | number | boolean | null | undefined
export interface Options {
  [name: string]: Value
}
/** A part gives a plain element, or an object that can `remove()` again what it has put on the map. */
export type Part = (...given: Value[]) => any

export interface KitOptions {
  /** A map of MapLibre GL JS. Without one, the kit still makes cards and badges. */
  map?: any
  /** MapLibre GL JS itself, if it is not the global `maplibregl`. */
  maplibre?: any
  /** 'apple' is also called 'cupertino', 'google' is also called 'material'. Default: 'apple'. */
  look?: 'apple' | 'google' | 'cupertino' | 'material'
  /** Default: 'light'. `kit.setTheme('dark')` changes it later. */
  theme?: 'light' | 'dark'
  /** Default: 'km'. */
  units?: 'km' | 'miles'
  [option: string]: Value
}

export interface Kit {
  /* Cards of places */
  card: Part
  mini: Part
  row: Part
  loading: Part
  week: Part
  openNow: Part
  /* Pins and what else lies on the map: `ui.pins(places, { onpick: (place) => … })` */
  pins: Part
  pin: Part
  clusters: Part
  clusterPin: Part
  dot: Part
  puck: Part
  callout: Part
  stop: Part
  put: Part
  reveal: Part
  room: Part
  names: Part
  /* Ways: `ui.routes(routes, { onpick })`, `ui.directions(what, actions)` */
  routes: Part
  directions: Part
  modes: Part
  stops: Part
  routeRow: Part
  steps: Part
  stepsCard: Part
  metro: Part
  /* On the way */
  guide: Part
  nextTurn: Part
  arrivalBar: Part
  report: Part
  track: Part
  trackCard: Part
  /* Search and lists */
  search: Part
  results: Part
  /* Tools */
  reach: Part
  reachCard: Part
  measure: Part
  measureCard: Part
  profile: Part
  layersCard: Part
  /* Buttons */
  zoomButtons: Part
  compass: Part
  tiltButton: Part
  locateButton: Part
  layersButton: Part
  floors: Part
  pills: Part
  scale: Part
  legend: Part
  lookTile: Part
  /* Where things go: `ui.slot('ctrl').append(…)`, `ui.panel(ui.card(place))` */
  slot: Part
  panel: Part
  raise: Part
  closePanel: Part
  credit: Part
  scope: Part
  /* Signs and words */
  icon: Part
  turn: Part
  dist: Part
  area: Part
  time: Part
  count: Part
  clock: Part
  /* The kit itself: `ui.setTheme('dark')`, `ui.clear()` empties the map, `ui.destroy()` takes the kit away */
  setTheme: Part
  clear: Part
  destroy: Part
  again: Part
  onclear: Part
  hide: Part
  instead: Part
  sift: Part
  fit: Part
  /* Small signs: `ui.badge.line('M2')`, `ui.badge.stars(4.5)` */
  badge: Record<
    | 'line'
    | 'road'
    | 'limit'
    | 'status'
    | 'stars'
    | 'rating'
    | 'price'
    | 'free'
    | 'weather'
    | 'incident'
    | 'time'
    | 'tag'
    | 'exit'
    | 'lanes',
    Part
  >
  /** 'wide' or 'phone' */
  readonly size: string
  [part: string]: any
}

export interface MakeKit {
  (options?: KitOptions): Kit
  /**
   * Questions to free services: `route`, `reach`, `heights`, `search`, `near`, `place`. `search` needs `server`, the
   * address of your own Photon. The others go to public servers, which are only for trying out and small sites.
   */
  ask: Record<'route' | 'reach' | 'heights' | 'search' | 'near' | 'place', (...given: Value[]) => Promise<any>>
  [helper: string]: any
}

export const MapUI: MakeKit
export default MapUI
