// Only read by the type checker: everything the guide shows has to fit.
import * as maplibregl from 'maplibre-gl'
import { addBuildings, addIcons, addLandmarks, createMap, looks, setLook, style } from '../src/index.js'

const map: maplibregl.Map = createMap(maplibregl, {
  container: 'map',
  look: 'cupertino',
  theme: 'auto',
  center: [23.7257, 37.9715],
  zoom: 15.5,
  pitch: 60,
})
setLook(map, { look: 'material', theme: 'dark' })
map.setStyle(style('minimal', { theme: 'dark', lang: 'de', fonts: 'noto' }))
map.setStyle(style({ ...looks.minimal.light, water: '#cfe6f5' }))

const other = new maplibregl.Map({ container: 'map', style: style('cupertino', { sprite: false }) })
addIcons(other)
addBuildings(other, { color: '#eee' })
const landmarks = addLandmarks(other, { filter: ({ area }) => area === 'Athens', onClick: ({ name }) => alert(name) })
landmarks.flyTo('parthenon', { duration: 3000 })
const withClass: maplibregl.Map = createMap(maplibregl.Map, { container: 'map' })
withClass.remove()

// @ts-expect-error there is no such look
createMap(maplibregl, { container: 'map', look: 'nothing' })
// @ts-expect-error the zoom level is a number
createMap(maplibregl, { container: 'map', zoom: 'near' })
