// Only read by the type checker: everything the guide shows has to fit.
import * as maplibregl from 'maplibre-gl'
import {
  addBuildings,
  addIcons,
  addLandmarks,
  addPlaces,
  createMap,
  evenDrag,
  looks,
  setLook,
  style,
} from '../src/index.js'

const map: maplibregl.Map = createMap(maplibregl, {
  container: 'map',
  look: 'cupertino',
  theme: 'auto',
  center: [23.7257, 37.9715],
  zoom: 15.5,
  pitch: 60,
})
setLook(map, { look: 'material', theme: 'dark' })
setLook(map, { places: 'signs' })
setLook(map, { places: { as: 'signs', onClick: ({ name, at }) => alert(`${name} ${at}`) } })
map.on('click', ({ point }) => console.log(addPlaces(map).at(point)?.name))
map.setStyle(style('minimal', { theme: 'dark', lang: 'de', fonts: 'noto' }))
map.setStyle(style({ ...looks.minimal.light, water: '#cfe6f5' }))

const other = new maplibregl.Map({ container: 'map', style: style('cupertino', { sprite: false }) })
addIcons(other)
evenDrag(other)
addPlaces(other, { theme: 'dark', onClick: ({ class: kind }) => alert(kind) })
addBuildings(other, { color: '#eee' })
const landmarks = addLandmarks(other, { filter: ({ area }) => area === 'Athens', onClick: ({ name }) => alert(name) })
landmarks.flyTo('parthenon', { duration: 3000 })
const withClass: maplibregl.Map = createMap(maplibregl.Map, { container: 'map' })
withClass.remove()

// @ts-expect-error there is no such look
createMap(maplibregl, { container: 'map', look: 'nothing' })
// @ts-expect-error the zoom level is a number
createMap(maplibregl, { container: 'map', zoom: 'near' })
// @ts-expect-error there is no such way to show places
createMap(maplibregl, { container: 'map', places: 'flags' })
