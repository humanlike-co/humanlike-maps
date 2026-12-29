// Turns one small list of colours into a complete map style over free OpenStreetMap tiles.
import { looks, ROAD_WIDTHS } from './looks.js'
import { SPRITES } from './addresses.js'
import { spelling } from './names.js'

const TILES = 'https://tiles.openfreemap.org/planet'
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'
const TERRAIN = 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'

// What the corner of the map says. The licences of OpenMapTiles and OpenStreetMap ask for their names.
const CREDITS = [
  '<a href="https://humanlike-co.github.io/humanlike-maps/" target="_blank" rel="nofollow">Humanlike Maps</a>',
  '<a href="https://www.openmaptiles.org/" target="_blank">© OpenMapTiles</a>',
  '<a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a>',
].join(' ')
const HILLS_CREDIT = '<a href="https://mapterhorn.com/attribution" target="_blank">© Mapterhorn</a>'

/**
 * Makes the style of a look.
 *
 * @param {string | object} look 'cupertino', 'material', 'minimal', or your own list of colours
 * @param {object} [options]
 * @param {'light' | 'dark'} [options.theme]
 * @param {string} [options.lang] 'en', 'local' for the names people use there, or a code such as 'de'
 * @param {'device' | 'noto'} [options.fonts] 'device' needs MapLibre GL JS 5.20, 'noto' works in every library
 * @param {boolean} [options.places] pins for restaurants, museums, stations and so on
 * @param {string | false} [options.sprite] address of the pins and road signs, false when `addIcons` draws them
 * @param {string} [options.tiles] other tiles in the OpenMapTiles schema: their TileJSON, or an address with {z}/{x}/{y}
 * @returns {object} a style for `new Map({ style })` or `map.setStyle()`
 */
export function style(look = 'cupertino', options = {}) {
  const { theme = 'light', lang = 'en', fonts = 'device', places = true, tiles = TILES } = options
  const colors = typeof look === 'string' ? looks[look]?.[theme] : look
  if (!colors?.land)
    throw new Error(`humanlike-maps has no look "${look}" (${theme}). There are ${Object.keys(looks).join(', ')}.`)

  const portable = fonts === 'noto'
  const sprite = options.sprite ?? (typeof look === 'string' ? `${SPRITES}${look}-${theme}` : false)
  const context = { colors, portable, font: fontStacks(colors, portable), names: spelling({ colors, lang, portable }) }

  return {
    version: 8,
    name: colors.name ?? 'Own look',
    // landmarks and buildings read this, and follow the style by themselves
    metadata: { 'humanlike-maps': { theme, lang, houses: colors.houses, landmarks: colors.landmarks } },
    ...(portable && { glyphs: GLYPHS }),
    ...(sprite && { sprite }),
    sources: {
      osm: {
        type: 'vector',
        ...(tiles.includes('{z}') ? { tiles: [tiles], maxzoom: 14 } : { url: tiles }),
        attribution: CREDITS,
      },
      ...(colors.hills && {
        hills: {
          type: 'raster-dem',
          tiles: [TERRAIN],
          encoding: 'terrarium',
          tileSize: 512,
          maxzoom: 12,
          attribution: HILLS_CREDIT,
        },
      }),
    },
    // a soft light, for houses in 3D
    light: { anchor: 'viewport', color: '#ffffff', intensity: 0.2, position: [1.2, 210, 35] },
    layers: [...ground(context), ...roads(context), ...borders(context), ...labels(context, places)],
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Small helpers for the map's own language

/** One value, or { zoom: value } blended between the zoom levels. */
function byZoom(value, curve) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value
  const stops = Object.entries(value)
    .map(([zoom, at]) => [Number(zoom), at])
    .sort((a, b) => a[0] - b[0])
  if (stops.length === 1) return stops[0][1]
  return ['interpolate', curve ? ['exponential', curve] : ['linear'], ['zoom'], ...stops.flat()]
}

const isOne = (field, values) => ['match', ['get', field], values, true, false]
const isClass = (...classes) => isOne('class', classes)
const isSubclass = (...subclasses) => isOne('subclass', subclasses)
const all = (...filters) => ['all', ...filters]
const not = (filter) => ['!', filter]
const notInTunnel = ['!=', ['get', 'brunnel'], 'tunnel']

// ---------------------------------------------------------------------------------------------------------------------
// Letters

const DEVICE = ['-apple-system', 'system-ui', 'Roboto', 'sans-serif']
const NARROW = ['Avenir Next Condensed', 'sans-serif-condensed', 'Roboto Condensed', 'Arial Narrow', ...DEVICE]

/** The letters of the device itself, or Noto Sans from the tile server for libraries that cannot use those. */
function fontStacks(colors, portable) {
  if (portable) {
    const [regular, bold, italic] = [['Noto Sans Regular'], ['Noto Sans Bold'], ['Noto Sans Italic']]
    return { regular, medium: regular, semibold: bold, bold, narrow: bold, italic }
  }
  const own = colors.font ?? []
  const stack = [...own, ...DEVICE]
  return {
    regular: ['regular', ...stack],
    medium: ['medium', ...stack],
    semibold: ['semibold', ...stack],
    bold: ['bold', ...stack],
    narrow: ['semibold', ...(own.length ? stack : NARROW)],
    italic: ['medium italic', ...stack],
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Land, water, parks and buildings

const PARKS = ['park', 'garden', 'golf_course', 'recreation_ground', 'village_green']
const BUILT_UP = [
  'residential',
  'suburb',
  'neighbourhood',
  'quarter',
  'commercial',
  'industrial',
  'retail',
  'garages',
  'railway',
]
const BUSY = [
  ...['shop', 'cafe', 'restaurant', 'clothing_store', 'fast_food', 'bar', 'grocery', 'bakery', 'hairdresser', 'bank'],
  ...['pharmacy', 'lodging', 'beer', 'ice_cream', 'alcohol_shop', 'butcher', 'office', 'laundry', 'post'],
]

function ground({ colors }) {
  const layers = [{ id: 'land', type: 'background', paint: { 'background-color': byZoom(colors.land) } }]

  const area = (id, sourceLayer, filter, color, { minzoom, maxzoom } = {}) => {
    if (!color) return
    layers.push({
      id,
      type: 'fill',
      source: 'osm',
      'source-layer': sourceLayer,
      filter,
      ...(minzoom && { minzoom }),
      ...(maxzoom && { maxzoom }),
      paint: { 'fill-color': byZoom(color) },
    })
  }

  area('farmland', 'landcover', isClass('farmland'), colors.farm)
  area('built-up', 'landuse', isClass(...BUILT_UP), colors.town, { maxzoom: 14 })
  area('grass', 'landcover', all(isClass('grass'), not(isSubclass(...PARKS))), colors.grass)
  area('wetland', 'landcover', isClass('wetland'), colors.grass)
  area('wood', 'landcover', isClass('wood'), colors.wood)
  area('rock', 'landcover', isClass('rock'), colors.rock)
  area('sand', 'landcover', isClass('sand'), colors.sand)
  area('ice', 'landcover', isClass('ice'), colors.ice)
  area('retail', 'landuse', isClass('retail', 'commercial'), colors.shops, { minzoom: 11 })
  area('campus', 'landuse', isClass('university', 'college'), colors.campus, { minzoom: 11 })
  area('school', 'landuse', isClass('school', 'kindergarten'), colors.school, { minzoom: 13 })
  area('hospital', 'landuse', isClass('hospital'), colors.hospital, { minzoom: 11 })
  area('airport', 'aeroway', isClass('aerodrome'), colors.airport)
  area('cemetery', 'landuse', isClass('cemetery'), colors.cemetery ?? colors.park)
  if (colors.busy) layers.push(...busyStreets(colors.busy))
  area('park', 'landcover', all(isClass('grass'), isSubclass(...PARKS)), colors.park)
  area('pitch', 'landuse', isClass('pitch', 'stadium', 'playground', 'track'), colors.pitch, { minzoom: 13 })
  area('zoo', 'landuse', isClass('zoo', 'theme_park'), colors.park)

  if (colors.hills) {
    layers.push({
      id: 'hills',
      type: 'hillshade',
      source: 'hills',
      maxzoom: 15,
      paint: {
        'hillshade-exaggeration': byZoom(colors.hills.power),
        'hillshade-shadow-color': colors.hills.shadow,
        'hillshade-highlight-color': colors.hills.light,
        'hillshade-accent-color': 'rgba(0,0,0,0)',
        'hillshade-illumination-direction': 315,
      },
    })
  }

  area('water', 'water', notInTunnel, colors.water)
  layers.push({
    id: 'river',
    type: 'line',
    source: 'osm',
    'source-layer': 'waterway',
    minzoom: 8,
    filter: all(notInTunnel, ['!=', ['get', 'intermittent'], 1]),
    paint: { 'line-color': byZoom(colors.water), 'line-width': byZoom({ 8: 0.4, 12: 0.9, 14: 1.6, 18: 8 }, 1.4) },
  })

  if (colors.runway) {
    const runwayOr = (runway, taxiway) => ['match', ['get', 'class'], 'runway', runway, taxiway]
    layers.push({
      id: 'runway',
      type: 'line',
      source: 'osm',
      'source-layer': 'aeroway',
      minzoom: 10,
      filter: isClass('runway', 'taxiway'),
      paint: {
        'line-color': colors.runway,
        'line-width': byZoom({ 10: 0.6, 13: runwayOr(5, 1.2), 16: runwayOr(40, 9) }, 1.6),
      },
    })
  }

  if (colors.building) {
    layers.push({
      id: 'building',
      type: 'fill',
      source: 'osm',
      'source-layer': 'building',
      minzoom: 14,
      paint: {
        'fill-color': byZoom(colors.building),
        'fill-opacity': byZoom(colors.buildingFade ?? { 14: 0, 14.6: 0.4, 15: 1 }),
        ...(colors.buildingLine && { 'fill-outline-color': colors.buildingLine }),
      },
    })
  }
  return layers
}

/** The free data has no shopping districts, so a glow around shops, cafés and restaurants stands in for them. */
function busyStreets({ far, near, more = 1 }) {
  const strength = Object.fromEntries(
    Object.entries({ 14: 0.32, 15: 0.42, 16: 0.55, 17: 0.7 }).map(([zoom, v]) => [zoom, v * more]),
  )
  const glow = (id, minzoom, maxzoom, color, opacity) => {
    const clear = color.replace('rgb(', 'rgba(').replace(')', ',0)')
    return {
      id,
      type: 'heatmap',
      source: 'osm',
      'source-layer': 'poi',
      minzoom,
      maxzoom,
      filter: isClass(...BUSY),
      paint: {
        'heatmap-weight': 1,
        'heatmap-intensity': byZoom(strength),
        'heatmap-radius': byZoom({ 14: 13, 15: 26, 16: 52, 17: 104, 18: 208 }, 2),
        'heatmap-opacity': opacity,
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, clear, 0.3, clear, 0.36, color, 1, color],
      },
    }
  }
  return [glow('busy', 13.5, 14.7, far, byZoom({ 13.5: 0, 14: 1 })), glow('busy-near', 14.7, 24, near, 1)]
}

// ---------------------------------------------------------------------------------------------------------------------
// Roads, paths, rails and ferries

/** Which classes of the data belong to each kind of road, and from which zoom level it shows. */
const ROADS = {
  motorway: { classes: ['motorway'], from: 5 },
  trunk: { classes: ['trunk'], from: 6 },
  primary: { classes: ['primary'], from: 8 },
  secondary: { classes: ['secondary'], from: 9 },
  tertiary: { classes: ['tertiary'], from: 10 },
  minor: { classes: ['minor', 'busway'], from: 11.5 },
  service: { classes: ['service', 'track'], from: 14.5 },
}
const HAS_RAMPS = ['motorway', 'trunk', 'primary']
const ROUND = { 'line-cap': 'round', 'line-join': 'round' }

function roads({ colors }) {
  const layers = []
  const line = (id, filter, paint, { minzoom, layout } = {}) =>
    layers.push({
      id,
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      minzoom,
      filter,
      ...(layout && { layout }),
      paint,
    })

  const widths = colors.widths ?? ROAD_WIDTHS
  const width = (kind, extra = 0) => {
    const at = (px) =>
      HAS_RAMPS.includes(kind) ? ['case', ['==', ['get', 'ramp'], 1], px * 0.6 + extra, px + extra] : px + extra
    return byZoom(Object.fromEntries(Object.entries(widths[kind]).map(([zoom, px]) => [zoom, at(px)])))
  }

  if (colors.path) {
    const paint = {
      'line-color': byZoom(colors.path),
      'line-width': byZoom(ROAD_WIDTHS.path),
      'line-opacity': byZoom({ 13.5: 0, 14.2: 1 }),
    }
    line('path', all(isClass('path'), notInTunnel, not(isSubclass('platform'))), paint, {
      minzoom: 13.5,
      layout: ROUND,
    })
  }
  if (colors.rail) {
    const paint = { 'line-color': byZoom(colors.rail), 'line-width': byZoom({ 11: 0.4, 14: 1.1, 17: 2.4 }) }
    line('rail', all(isClass('rail', 'transit'), notInTunnel, not(isSubclass('subway'))), paint, { minzoom: 11 })
  }

  // all the edges first, then all the surfaces, from small roads to large ones: crossings stay open
  const kinds = Object.keys(colors.roads)
  for (const kind of kinds) {
    const { edge, edgeFrom } = colors.roads[kind]
    if (!edge) continue
    const paint = { 'line-color': byZoom(edge), 'line-width': width(kind, colors.edge ?? 1.2) }
    const minzoom = edgeFrom ?? Math.max(ROADS[kind].from, 12)
    line(`${kind}-edge`, all(isClass(...ROADS[kind].classes), notInTunnel), paint, { minzoom, layout: ROUND })
  }
  for (const kind of kinds) {
    const paint = { 'line-color': byZoom(colors.roads[kind].fill), 'line-width': width(kind) }
    line(kind, all(isClass(...ROADS[kind].classes), notInTunnel), paint, { minzoom: ROADS[kind].from, layout: ROUND })
  }

  if (colors.ferry) {
    const paint = {
      'line-color': colors.ferry,
      'line-width': colors.ferryWidth ?? 0.45,
      'line-opacity': 0.6,
      ...(colors.ferryDash && { 'line-dasharray': colors.ferryDash }),
    }
    line('ferry', isClass('ferry'), paint, { minzoom: 6 })
  }
  return layers
}

function borders({ colors }) {
  const layers = []
  const onLand = ['!=', ['get', 'maritime'], 1]
  if (colors.region) {
    layers.push({
      id: 'region',
      type: 'line',
      source: 'osm',
      'source-layer': 'boundary',
      minzoom: 4.6, // from farther away they would drown the borders of the countries
      maxzoom: 10,
      filter: all(['==', ['get', 'admin_level'], 4], onLand),
      layout: ROUND,
      paint: { 'line-color': colors.region, 'line-width': 0.9 },
    })
  }
  if (colors.border) {
    layers.push({
      id: 'border',
      type: 'line',
      source: 'osm',
      'source-layer': 'boundary',
      filter: all(['==', ['get', 'admin_level'], 2], onLand),
      layout: ROUND,
      paint: { 'line-color': colors.border, 'line-width': byZoom({ 3: 0.7, 8: 1.6 }) },
    })
  }
  return layers
}

// ---------------------------------------------------------------------------------------------------------------------
// Names, road signs and the pins of places

/** The kinds of places in the free data, with the icon (Maki) and the colour group each one gets. */
export const PLACES = [
  { classes: ['restaurant'], icon: 'restaurant', group: 'food' },
  { classes: ['fast_food'], icon: 'fast-food', group: 'food' },
  { classes: ['cafe'], icon: 'cafe', group: 'food' },
  { classes: ['bar', 'beer'], icon: 'bar', group: 'food' },
  { classes: ['bakery'], icon: 'bakery', group: 'food' },
  { classes: ['ice_cream'], icon: 'ice-cream', group: 'food' },
  { classes: ['shop', 'clothing_store', 'gift', 'music'], icon: 'shop', group: 'shop' },
  { classes: ['grocery'], icon: 'grocery', group: 'shop' },
  { classes: ['lodging'], icon: 'lodging', group: 'hotel' },
  { classes: ['museum', 'art_gallery'], icon: 'museum', group: 'culture' },
  { classes: ['theatre'], icon: 'theatre', group: 'culture' },
  { classes: ['cinema'], icon: 'cinema', group: 'culture' },
  { classes: ['library'], icon: 'library', group: 'culture' },
  { classes: ['attraction', 'castle', 'monument', 'historic'], icon: 'star', group: 'sight' },
  { classes: ['place_of_worship'], icon: 'place-of-worship', group: 'grey' },
  { classes: ['park', 'garden', 'dog_park'], icon: 'park', group: 'green' },
  { classes: ['stadium', 'pitch', 'sports_centre', 'golf'], icon: 'pitch', group: 'green' },
  { classes: ['zoo', 'aquarium'], icon: 'zoo', group: 'green' },
  { classes: ['hospital', 'doctors', 'clinic'], icon: 'hospital', group: 'health' },
  { classes: ['pharmacy'], icon: 'pharmacy', group: 'health' },
  { classes: ['railway'], icon: 'rail', group: 'transit' },
  { classes: ['bank'], icon: 'bank', group: 'grey' },
  { classes: ['post'], icon: 'post', group: 'grey' },
  { classes: ['school', 'college', 'university'], icon: 'college', group: 'grey' },
  { classes: ['fuel'], icon: 'fuel', group: 'grey' },
  { classes: ['townhall', 'embassy', 'police'], icon: 'town-hall', group: 'grey' },
  { classes: ['swimming_pool', 'beach'], icon: 'swimming', group: 'transit' },
]

// The free data counts every old wall and rock-cut door as a sight, every doctor's office as a hospital and every
// bookshop as a museum. Those wait until one is close.
const MINOR = ['ruins', 'viewpoint', 'archaeological_site', 'wayside_shrine', 'clinic', 'doctors', 'library', 'books']

function labels({ colors, portable, font, names }, places) {
  const layers = []
  const ink = colors.text
  const small = colors.capitals === false
  const { quiet, dots } = colors

  const halo = (width = 1.4, blur = 0.4) => ({
    'text-halo-color': ink.halo,
    'text-halo-width': width,
    'text-halo-blur': blur,
  })
  const text = (id, sourceLayer, { minzoom, maxzoom, filter }, layout, paint) =>
    layers.push({
      id,
      type: 'symbol',
      source: 'osm',
      'source-layer': sourceLayer,
      ...(minzoom && { minzoom }),
      ...(maxzoom && { maxzoom }),
      filter,
      layout: { 'text-field': names.title, ...layout },
      paint,
    })

  if (colors.arrows) {
    layers.push({
      id: 'one-way',
      type: 'symbol',
      source: 'osm',
      'source-layer': 'transportation',
      minzoom: 14,
      filter: all(
        ['has', 'oneway'],
        ['!=', ['get', 'oneway'], 0],
        isClass('primary', 'secondary', 'tertiary', 'minor', 'trunk'),
      ),
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': byZoom({ 14: 110, 16: 190 }),
        'icon-image': `arrow|${colors.arrows}`,
        'icon-rotate': ['case', ['==', ['get', 'oneway'], -1], 180, 0],
        'icon-size': byZoom({ 14: 0.62, 17: 1 }),
        'icon-padding': byZoom({ 14: 2, 16: 6 }),
      },
    })
  }

  if (ink.water) {
    text(
      'water-name',
      'water_name',
      { maxzoom: 13, filter: ['==', ['geometry-type'], 'Point'] },
      {
        'text-field': names.plain,
        'text-font': quiet ? font.regular : font.italic,
        'text-size': byZoom({ 4: 11, 12: 12.5 }),
        'text-letter-spacing': 0.04,
        'text-max-width': 5,
      },
      { 'text-color': ink.water },
    )
  }

  if (ink.street) {
    const street = (id, minzoom, classes, stack, size, color, spacing) =>
      text(
        id,
        'transportation_name',
        { minzoom, filter: isClass(...classes) },
        {
          'text-field': names.everyday.title,
          'symbol-placement': 'line',
          'text-font': stack,
          'text-size': byZoom(size),
          'text-letter-spacing': small ? 0 : 0.06,
          'symbol-spacing': byZoom(spacing),
          'text-max-angle': 32,
          'text-padding': 3,
        },
        { 'text-color': color, ...halo(1.6, 0.2) },
      )
    if (!quiet) {
      const size = small ? { 14: 10.4, 16: 12, 18: 14 } : { 14: 8.4, 16: 10, 18: 12 }
      const stack = small ? font.regular : font.medium
      street('street-small', 14, ['minor', 'service', 'track', 'path'], stack, size, ink.street, { 14: 190, 16: 260 })
    }
    const middle = small ? { 13.6: 11, 16: 12.6, 18: 15 } : { 13.6: 9.4, 16: 10.6, 18: 13 }
    street('street-mid', quiet ? 15 : 13.6, ['secondary', 'tertiary'], font.medium, middle, ink.street, 300)
    const large = small ? { 12: 10.6, 16: 13.4, 18: 16 } : { 12: 9.8, 16: 11.6, 18: 14 }
    const stack = small ? font.medium : font.semibold
    street(
      'street-big',
      quiet ? 14 : 12,
      ['motorway', 'trunk', 'primary'],
      stack,
      large,
      ink.streetBig ?? ink.street,
      340,
    )
  }

  if (colors.signs) {
    const sign = (id, classes, image) =>
      text(
        id,
        'transportation_name',
        {
          minzoom: 6,
          maxzoom: 16,
          filter: all(isClass(...classes), ['has', 'ref'], ['<=', ['length', ['get', 'ref']], 5]),
        },
        {
          'text-field': ['get', 'ref'],
          'text-font': font.bold,
          'text-size': 9.5,
          'icon-image': `sign|${image}`,
          'icon-text-fit': 'both',
          'icon-text-fit-padding': [2.5, 4.5, 2.5, 4.5],
          'symbol-placement': 'line',
          'symbol-spacing': 520,
          'text-rotation-alignment': 'viewport',
          'icon-rotation-alignment': 'viewport',
          'text-padding': 30,
        },
        { 'text-color': '#ffffff' },
      )
    sign('sign-motorway', ['motorway'], colors.signs.motorway)
    sign('sign-road', ['trunk', 'primary'], colors.signs.road)
  }

  if (places && colors.pins) placePins(text, { colors, portable, font, names, halo })

  const districtSize = small ? { 12: 10.5, 14: 12.5, 16: 14 } : { 12: 11.5, 14: 14.5, 16: 16 }
  text(
    'district',
    'place',
    {
      minzoom: 11.8,
      maxzoom: 16.6,
      filter: isClass(...(quiet ? ['suburb', 'quarter'] : ['neighbourhood', 'quarter', 'suburb'])),
    },
    {
      'text-field': colors.districtCaps
        ? names.withLocal(names.everyday.capitals, names.capitals(names.local))
        : names.everyday.title,
      'text-font': small ? font.medium : font.narrow,
      'text-size': byZoom(districtSize),
      'text-letter-spacing': colors.districtCaps ? 0.1 : small ? 0.01 : 0.035,
      'text-max-width': 7,
      'text-line-height': 1.02,
      'symbol-sort-key': ['get', 'rank'],
      'text-padding': byZoom({ 12: 16, 15: 6 }),
    },
    { 'text-color': ink.district ?? ink.town, ...halo(1.5, 0.4) },
  )

  text(
    'island',
    'place',
    { minzoom: 8, maxzoom: 15, filter: isClass('island', 'islet') },
    { 'text-field': names.plain, 'text-font': font.italic, 'text-size': 12.5, 'text-max-width': 7 },
    { 'text-color': ink.district ?? ink.town, ...halo() },
  )
  text(
    'village',
    'place',
    { minzoom: quiet ? 13 : 10.5, maxzoom: 15, filter: isClass(...(quiet ? ['village'] : ['village', 'hamlet'])) },
    {
      'text-field': names.plain,
      'text-font': font.semibold,
      'text-size': byZoom({ 10: 11.5, 14: 14 }),
      'text-max-width': 7,
    },
    { 'text-color': ink.town, ...halo() },
  )

  // towns and cities: seen from far with a dot beside the name, larger ones in larger letters
  const byRank = (...steps) => ['step', ['get', 'rank'], ...steps]
  const spacing = dots && { 'text-letter-spacing': 0.02 }
  const besideDot = (id, kind, size, color) =>
    text(
      id,
      'place',
      { minzoom: 4, maxzoom: 8, filter: isClass(kind) },
      {
        'text-field': names.plain,
        'icon-image': byRank(`dot|${ink.city}|ring`, 7, `dot|${ink.city}|full`),
        'icon-size': byZoom({ 4: 0.8, 8: 1 }),
        'text-font': font.semibold,
        'text-size': byZoom(size),
        ...beside(['bottom-left', 'bottom-right', 'top-left', 'top-right'], 0.22, portable),
        'text-letter-spacing': 0.02,
        'text-max-width': 8,
        'symbol-sort-key': ['get', 'rank'],
        'icon-padding': 0,
        'text-padding': 1,
      },
      { 'text-color': color, ...halo(1.3, 0.3) },
    )

  if (dots) besideDot('town-dot', 'town', { 5: 10, 8: 12 }, ink.town)
  const suburbFromFar = all(isClass('suburb'), ['<', ['zoom'], 11.8])
  text(
    'town',
    'place',
    {
      minzoom: dots ? 8 : 7.5,
      maxzoom: 14,
      filter: colors.suburbsAsTowns ? ['any', isClass('town'), suburbFromFar] : isClass('town'),
    },
    {
      'text-field': names.plain,
      'text-font': font.semibold,
      'text-size': byZoom({ 8: 11.5, 11: byRank(17, 11, 15.5, 13, 13), 13: 18 }),
      'text-max-width': 7,
      'symbol-sort-key': ['get', 'rank'],
      'text-padding': 6,
      ...spacing,
    },
    { 'text-color': ink.town, ...halo() },
  )

  if (dots) besideDot('city-dot', 'city', { 4: byRank(13, 4, 12, 8, 10), 8: byRank(18, 5, 15, 9, 13) }, ink.city)
  text(
    'city',
    'place',
    { minzoom: dots ? 8 : 3.5, maxzoom: 12, filter: isClass('city') },
    {
      'text-field': names.plain,
      'text-font': font.semibold,
      'text-size': byZoom({ 4: byRank(14, 4, 12, 8, 10.5), 8: byRank(21, 5, 16, 9, 13), 11: byRank(25, 5, 19, 9, 16) }),
      'text-max-width': 7,
      'symbol-sort-key': ['get', 'rank'],
      ...spacing,
    },
    { 'text-color': ink.city, ...halo(1.8, 0.5) },
  )

  text(
    'country',
    'place',
    { maxzoom: 6.8, filter: isClass('country') },
    {
      'text-field': ink.country ? names.title : names.plain,
      'text-font': font.bold,
      'text-size': byZoom({ 2: 10, 6: 14 }),
      'text-max-width': 7,
      ...(ink.country && { 'text-letter-spacing': 0.08 }),
    },
    { 'text-color': ink.country ?? ink.city, ...halo(1.2, 0.4) },
  )
  return layers
}

/** Puts a name beside its picture, on the first side with room. OpenLayers only knows one side, and gets the first. */
function beside(sides, away, portable) {
  const [x, y] = sides[0] === 'left' ? [away, 0] : [away * 0.7, away * -0.7]
  return {
    'text-variable-anchor': sides,
    'text-radial-offset': away,
    'text-justify': 'auto',
    ...(portable && { 'text-anchor': sides[0], 'text-offset': [Number(x.toFixed(3)), Number(y.toFixed(3))] }),
  }
}

/** Pins of places: the famous ones first, then more of each kind the closer one gets. */
function placePins(text, { colors, portable, font, names, halo }) {
  const { drop, icon, text: ink } = colors.pins
  const perClass = (key, rest) => [
    'match',
    ['get', 'class'],
    ...PLACES.flatMap((place) => [place.classes, place[key]]),
    rest,
  ]
  const group = perClass('group', 'grey')
  const perGroup = (values, rest) => ['match', group, ...Object.entries(values).flat(), rest]
  const color = ({ grey, ...others }) => perGroup(others, grey)
  const known = (limit) => ['case', isSubclass(...MINOR), 0, limit]

  // how many of each kind may show, counted inside one tile
  const far = { sight: 4, transit: 9, culture: 9, green: 9, hotel: 2, health: 1, food: 1, shop: 1 }
  const near = { sight: 5, transit: 60, culture: 40, green: 40, hotel: 7, food: 9, shop: 6, health: 3 }
  const close = { sight: 8, food: 60, shop: 45, health: 25, grey: 12 }
  const limit = [
    ...['step', ['zoom'], known(perGroup(far, 0))],
    ...[15, known(perGroup(near, 1)), 16, known(perGroup(close, 200)), 17, known(9999), 17.7, 9999],
  ]
  const order = { sight: 0, transit: 6, culture: 14, green: 12, hotel: 30, food: 24, shop: 30, health: 44 }

  text(
    'place-pins',
    'poi',
    {
      minzoom: 13.8,
      filter: all(
        isClass(...PLACES.flatMap((place) => place.classes)),
        ['has', 'name'],
        ['<=', ['get', 'rank'], limit],
      ),
    },
    {
      'text-field': names.withLocal(names.everyday.plain, names.local),
      'icon-image': ['concat', drop ? 'drop|' : 'pin|', perClass('icon', 'dot'), '|', color(icon)],
      'icon-size': byZoom(drop ? { 14: 0.86, 17: 1 } : { 14: 0.74, 17: 0.92 }),
      'text-font': drop ? font.regular : font.bold,
      'text-size': byZoom(drop ? { 14: 12.6, 17: 14 } : { 14: 10.8, 17: 12 }),
      ...beside(['left', 'right'], drop ? 1.02 : 0.92, portable),
      'text-max-width': 8,
      'text-line-height': 1.06,
      'text-letter-spacing': 0.01,
      'symbol-sort-key': ['+', perGroup(order, 60), ['get', 'rank']],
      'icon-padding': 4,
    },
    { 'text-color': color(ink), ...halo(1.5, 0.3) },
  )
}
