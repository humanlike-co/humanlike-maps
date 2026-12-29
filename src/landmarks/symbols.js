// The flat parts of the landmarks: badges with names, grey drawings, and small pins where a badge finds no room.

/** Colours of the names. */
export const BADGE_TEXT = {
  light: { text: '#7a7466', halo: 'rgba(255,255,255,.95)' },
  dark: { text: '#eceef0', halo: '#25303f' },
}
const DRAWING_TEXT = {
  light: { text: '#3c4043', halo: 'rgba(255,255,255,.95)' },
  dark: { text: '#e8eaed', halo: '#1b2636' },
}

const byZoom = (...stops) => ['interpolate', ['linear'], ['zoom'], ...stops]

const isChosen = (chosen = '') => ['==', ['get', 'id'], chosen]
/** Where two names would touch, the chosen landmark keeps its own, then the more famous one. */
export const inOrder = (chosen) => ['case', isChosen(chosen), -1, ['get', 'rank']]
/** Which badges show from farther away: those of very large landmarks, and the chosen one. */
export const fromAfar = (chosen) => ['any', ['<=', ['get', 'from'], 12.8], isChosen(chosen)]

/** Seen from above, a badge lies on the middle of its building and not on its entrance. */
export const middle = (landmark) => landmark.middle ?? landmark.at

export function collection(landmarks, properties) {
  return {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: landmarks.map((landmark) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: middle(landmark) },
        properties: { id: landmark.id, rank: landmark.rank, ...properties(landmark) },
      })),
    },
  }
}

/** A round badge with its name below. Some show from farther away, in a layer of their own. */
export function badgeLayers({ theme, font, from, chosen }) {
  const { text, halo } = BADGE_TEXT[theme]
  const names = {
    id: 'landmark-names',
    type: 'symbol',
    source: 'landmark-names',
    minzoom: from,
    layout: {
      'icon-image': ['get', 'icon'],
      'icon-size': byZoom(14, 0.66, 16, 1),
      'icon-padding': 1,
      'text-field': ['get', 'label'],
      'text-font': font,
      'text-size': 10.5,
      'text-letter-spacing': 0.03,
      'text-line-height': 1.08,
      'text-max-width': 7.5,
      'text-anchor': 'top',
      'text-offset': byZoom(14, ['literal', [0, 1.75]], 16, ['literal', [0, 2.62]]),
      'text-padding': 2,
      'symbol-sort-key': inOrder(chosen),
    },
    paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.5, 'text-halo-blur': 0.3 },
  }
  const far = { ...names, id: 'landmark-names-far', minzoom: 12, maxzoom: from, filter: fromAfar(chosen) }
  return { names, far }
}

/** Empty pictures under the signs and models: other names of the map keep away from them. */
export const roomLayer = {
  id: 'landmark-room',
  type: 'symbol',
  source: 'landmark-room',
  layout: {
    'icon-image': 'landmark|room',
    'icon-size': ['get', 'scale'],
    'icon-allow-overlap': true,
    'icon-padding': 0,
  },
}

/** A flat drawing that stands on its place, with the name and the local name below. */
export function drawingLayer({ theme, font, chosen }) {
  const { text, halo } = DRAWING_TEXT[theme]
  return {
    id: 'landmark-drawings',
    type: 'symbol',
    source: 'landmark-drawings',
    minzoom: 12.8,
    layout: {
      'icon-image': ['get', 'icon'],
      'icon-anchor': 'bottom',
      'icon-size': byZoom(13, 0.8, 16, 1),
      'text-field': ['format', ['get', 'label'], {}, ['get', 'below'], { 'font-scale': 0.84 }],
      'text-font': font,
      'text-size': 14,
      'text-anchor': 'top',
      'text-offset': [0, 0.15],
      'text-max-width': 9,
      'text-line-height': 1.12,
      'symbol-sort-key': inOrder(chosen),
      'icon-padding': 4,
    },
    paint: { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.5, 'text-halo-blur': 0.3 },
  }
}

/** A small pin like the map's own ones, for landmarks whose badge finds no room. */
export function pinLayer(places) {
  return {
    id: 'landmark-pins',
    type: 'symbol',
    source: 'landmark-pins',
    minzoom: 14.6,
    layout: { ...places.layout, visibility: 'visible', 'symbol-sort-key': ['get', 'rank'] },
    paint: places.paint,
  }
}

/** What the map's own pins read, for a landmark. */
export function pinProperties({ name, names = {}, local, class: kind = 'attraction' }) {
  const there = names[local] ?? ''
  const languages = Object.fromEntries(Object.entries(names).map(([code, text]) => [`name:${code}`, text]))
  return { class: kind, name: there || name, 'name:latin': name, 'name:nonlatin': there, ...languages, 'name:en': name }
}
