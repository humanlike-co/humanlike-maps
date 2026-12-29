// Types of humanlike-maps. They need no map library: the types of yours flow through.

type MapClass = new (options: any) => any
type Library = MapClass | { Map: MapClass }
type ClassOf<L> = L extends { Map: infer C extends MapClass } ? C : L extends MapClass ? L : never

/** Any map of MapLibre GL JS. */
interface AnyMap {
  on(...args: any[]): any
  addLayer(...args: any[]): any
  getStyle(...args: any[]): any
}

export type LookName = 'cupertino' | 'material' | 'minimal'
export type Theme = 'light' | 'dark'

export interface LookOptions {
  /** How the map looks. Default: 'cupertino'. */
  look?: LookName | Colors
  /** 'auto' follows the device, also while the map is open. Default: 'auto'. */
  theme?: Theme | 'auto'
  /** Language of the names: 'en', 'local' for those people use there, or a code such as 'de'. Default: 'en'. */
  lang?: string
  /**
   * Restaurants, museums, stations and so on: as the pins of the look, or as 'signs' and dots that stand on the roofs,
   * for looks with round pins in MapLibre GL JS 5 and newer. Default: true, the pins.
   */
  places?: boolean | 'pins' | 'signs' | ({ as: 'signs' } & Omit<PlaceOptions, 'layer' | 'theme'>)
  /** Badges and 3D models of famous places. Default: true, false for the minimal look. */
  landmarks?: boolean | LandmarkOptions
  /** Houses that rise when the map is tilted. Default: true. */
  buildings?: boolean | BuildingOptions
  /** Other vector tiles in the OpenMapTiles schema: their TileJSON, or an address with `{z}/{x}/{y}`. Default: OpenFreeMap. */
  tiles?: string
  /**
   * The ground follows the hand evenly on a tilted map and glides on, as on Apple Maps. `false` for MapLibre's own way.
   * Only `createMap` reads it. Default: true.
   */
  evenDrag?: boolean
}

/**
 * Makes a map with one of the looks, its pins and its landmarks.
 * `library` is MapLibre GL JS or its `Map` class, `options` also takes everything `new Map()` takes.
 */
export function createMap<L extends Library>(
  library: L,
  options?: LookOptions & Omit<ConstructorParameters<ClassOf<L>>[0], 'style' | keyof LookOptions>,
): InstanceType<ClassOf<L>>

/** Changes the look of a map made with `createMap`, for example `setLook(map, { theme: 'dark' })`. */
export function setLook(map: AnyMap, options: LookOptions): void

export interface StyleOptions {
  /** Default: 'light'. */
  theme?: Theme
  /** 'en', 'local' for the names people use there, or a code such as 'de'. Default: 'en'. */
  lang?: string
  /**
   * 'device' writes with the letters of the device and needs MapLibre GL JS 5.20 or newer.
   * 'noto' works in every library that reads MapLibre styles. Default: 'device'.
   */
  fonts?: 'device' | 'noto'
  /** Pins of restaurants, museums, stations and so on. Default: true. */
  places?: boolean
  /** Address of the pins and road signs. `false` when `addIcons` draws them. */
  sprite?: string | false
  /** Other vector tiles in the OpenMapTiles schema: their TileJSON, or an address with `{z}/{x}/{y}`. Default: OpenFreeMap. */
  tiles?: string
}

/** A complete map style, for `new Map({ style })` or `map.setStyle()`. */
export interface MapStyle {
  version: 8
  name: string
  metadata: Record<string, any>
  glyphs?: string
  sprite?: string
  sources: Record<string, any>
  light: Record<string, any>
  layers: any[]
}

/** Makes the style of a look, or of your own colours. */
export function style(look?: LookName | Colors, options?: StyleOptions): MapStyle

/** Lets a map draw pins and road signs by itself. Only needed with `style(…, { sprite: false })` or an own look. */
export function addIcons(map: AnyMap): void

export interface BuildingOptions {
  /** Default: the colour that goes with the look. */
  color?: string
  /**
   * MapLibre GL JS itself, as `createMap` gets it. Say it when you call `addBuildings` yourself and the library is not
   * the global `maplibregl`: then a landmark takes the place of its own house and of no other.
   */
  library?: unknown
}

export interface Buildings {
  update(options: BuildingOptions): Buildings
  remove(): void
}

/** Raises the houses of a map while it is tilted. */
export function addBuildings(map: AnyMap, options?: BuildingOptions): Buildings

export interface Landmark {
  /** For example 'parthenon'. */
  id: string
  /** The English name. */
  name: string
  /** Names in other languages, by language code. */
  names: Record<string, string>
  /** For example 'Athens'. */
  area: string
  /** Longitude and latitude. */
  at: [number, number]
  /** 1 for the most famous ones of its area, higher numbers for the others. */
  rank: number
  /** Metres across, and to the top. */
  size: number
  height: number
  /** The side from which it is seen best. */
  view: { bearing: number; pitch: number }
}

export interface LandmarkOptions {
  /** Clay models with round badges, or flat grey drawings. Default: what goes with the look. */
  as?: 'models' | 'drawings'
  /** Default: the theme of the style. */
  theme?: Theme
  /** Default: the language of the style. */
  lang?: string
  /** Which landmarks to show, for example `({ area }) => area === 'Athens'`. Default: all. */
  filter?: (landmark: Landmark) => boolean
  /** Called when a badge is clicked. Default: flies there. `false` for nothing. */
  onClick?: ((landmark: Landmark) => void) | false
  /** Where the folder `landmarks/` lies. Default: jsDelivr. */
  url?: string
  /** Your own way to fetch the files. Default: the one of the browser. */
  fetch?: (address: string) => Promise<Response>
  /** Letters of the names. Default: those of the device, or Noto Sans when the style brings its own letters. */
  font?: string[]
  /** `false` lets models appear at once. Default: true. */
  animate?: boolean
}

export interface Landmarks {
  /** Resolves when the list of landmarks is there. */
  ready: Promise<void>
  list(): Landmark[]
  /**
   * Flies to a landmark, to the side from which it is seen best. It keeps its name beside more famous ones.
   * Also takes the options of `map.flyTo`.
   */
  flyTo(id: string, options?: Record<string, any>): Promise<void>
  update(options: LandmarkOptions): Landmarks
  /** The ids of the models one can see now. */
  visible(): string[]
  /** Resolves once every model in sight is drawn. */
  settled(): Promise<void>
  remove(): void
}

/** Puts the landmarks on a map. Called again for the same map, it gives them back and changes the named options. */
export function addLandmarks(map: AnyMap, options?: LandmarkOptions): Landmarks

export interface PlaceOptions {
  /** The layer of the style that holds the places. Default: 'place-pins', as in the looks of this package. */
  layer?: string
  /** Default: the theme of the style. */
  theme?: Theme
  /** Called when a sign or a dot is clicked. */
  onClick?: (place: Place, event: any) => void
  /** `false` lets signs and dots come and go at once. Default: true. */
  animate?: boolean
}

export interface Place {
  /** Its number in the tiles. */
  id?: number
  /** As the map writes it. */
  name: string
  /** What it is, in the words of OpenMapTiles: 'cafe', 'shop' and so on. */
  class?: string
  subclass?: string
  /** Longitude and latitude. */
  at: [number, number]
  /** Whether it carries a sign now, or is a dot. */
  sign: boolean
  /** Where it is on the screen. */
  point: [number, number]
  /** What the tiles say about it, such as its names. */
  properties: Record<string, any>
}

export interface Places {
  /** The signs and dots one sees now. */
  visible(): Place[]
  /** The place at a spot of the screen. `reach` is how many pixels beside it still count, 4 when you say nothing. */
  at(point: { x: number; y: number } | [number, number], reach?: number): Place | null
  update(options: PlaceOptions): Places
  /** Resolves once all signs and dots in sight are there and stand still. */
  settled(): Promise<void>
  /** Gives the map its own pins back. */
  remove(): void
}

/**
 * Shows the places of a map as signs and dots that stand on the roofs. It takes over a layer of the style with pictures
 * named like `pin|cafe|#f58220`, in MapLibre GL JS 5 and newer. Called again for the same map, it gives them back and
 * changes the named options.
 */
export function addPlaces(map: AnyMap, options?: PlaceOptions): Places

/** Lets a map follow the hand as Apple Maps does. `createMap` does it by itself. For MapLibre GL JS 5 and newer. */
export function evenDrag(map: AnyMap): void

/** One value, or a list of zoom levels with the value at each, blended in between: `{ 10: '#fff', 14: '#eee' }`. */
export type ByZoom<T> = T | Record<number, T>

export interface Road {
  fill: ByZoom<string>
  edge?: ByZoom<string>
  /** First zoom level with an edge. */
  edgeFrom?: number
}

/** The colours of a look. Everything but `land`, `water`, `roads` and `text` can be left out. */
export interface Colors {
  name?: string
  land: ByZoom<string>
  water: ByZoom<string>
  town?: ByZoom<string>
  farm?: ByZoom<string>
  grass?: ByZoom<string>
  wood?: ByZoom<string>
  park?: ByZoom<any>
  rock?: ByZoom<string>
  sand?: ByZoom<string>
  ice?: ByZoom<string>
  shops?: ByZoom<string>
  campus?: ByZoom<string>
  school?: ByZoom<string>
  hospital?: ByZoom<string>
  airport?: ByZoom<string>
  runway?: string
  pitch?: ByZoom<string>
  cemetery?: ByZoom<string> | null
  building?: ByZoom<string>
  buildingFade?: ByZoom<number>
  buildingLine?: string
  /** Houses in 3D. */
  houses?: string
  /** A glow around shops and cafés: from afar and from near, as `rgb(…)`. */
  busy?: { far: string; near: string; more?: number }
  hills?: { power: ByZoom<number>; shadow: string; light: string }
  roads: Partial<Record<'motorway' | 'trunk' | 'primary' | 'secondary' | 'tertiary' | 'minor' | 'service', Road>>
  /** Width of the roads in pixels, and of their edges. */
  widths?: Record<string, Record<number, number>>
  edge?: number
  path?: ByZoom<string>
  rail?: ByZoom<string>
  ferry?: string
  ferryWidth?: number
  ferryDash?: number[]
  border?: string
  region?: string
  /** Arrows on one-way streets. */
  arrows?: string
  /** Road signs, as `colour|edge`. */
  signs?: { road: string; motorway: string }
  /** Colours of the names. */
  text: {
    halo: string
    city: string
    town: string
    district?: string
    street?: string
    streetBig?: string
    water?: string
    country?: string
  }
  /** Pins of places: `food`, `shop`, `hotel`, `culture`, `sight`, `green`, `health`, `transit` and `grey`. */
  pins?: { drop?: boolean; icon: Record<string, string>; text: Record<string, string> }
  /** First letters to try, before those of the device. */
  font?: string[]
  /** `false` writes streets and districts in small letters. */
  capitals?: boolean
  districtCaps?: boolean
  /** The local name below the English one. */
  twoNames?: boolean
  /** Dots beside towns and cities. */
  dots?: boolean
  suburbsAsTowns?: boolean
  /** Fewer names. */
  quiet?: boolean
  landmarks?: 'models' | 'drawings'
}

/** All colours of the looks, to copy and change: `style({ ...looks.minimal.light, water: '#cfe6f5' })`. */
export const looks: Record<LookName, Record<Theme, Colors>>
