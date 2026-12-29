// The kinds of places one can look for, and the words people type for them.
// `is` reads a point of the map tiles, `ask` is the word for Nominatim when the map is too far away to hold every place.
import MapUI from './parts/map-ui.mjs'

const kindOf = (p) => MapUI.kindOf[p.subclass] ?? MapUI.kindOf[p.class]
const of = (...kinds) => (p) => kinds.includes(kindOf(p))
const sub = (...names) => (p) => names.includes(p.subclass) || names.includes(p.class)

export const GROUPS = {
  fuel: { name: 'Gas Stations', kind: 'fuel', is: sub('fuel'), ask: 'fuel', words: 'gas gas-station petrol fuel βενζινη βενζιναδικο' },
  restaurant: { name: 'Restaurants', kind: 'restaurant', is: of('restaurant'), ask: 'restaurant', words: 'restaurant food eat dinner lunch taverna pizza burger φαγητο εστιατοριο ταβερνα' },
  cafe: { name: 'Coffee', kind: 'cafe', is: of('cafe', 'bakery'), ask: 'cafe', words: 'coffee cafe breakfast καφες καφε καφετερια' },
  bar: { name: 'Bars', kind: 'bar', is: of('bar'), ask: 'bar', words: 'bar pub drink nightlife μπαρ ποτο' },
  bank: { name: 'Banks', kind: 'bank', is: sub('bank'), ask: 'bank', words: 'bank τραπεζα' },
  atm: { name: 'ATMs', kind: 'bank', is: sub('atm', 'bank'), ask: 'atm', words: 'atm cash μετρητα' },
  pharmacy: { name: 'Pharmacies', kind: 'pharmacy', is: of('pharmacy'), ask: 'pharmacy', words: 'pharmacy chemist drugstore φαρμακειο' },
  grocery: { name: 'Groceries', kind: 'grocery', is: of('grocery'), ask: 'supermarket', words: 'grocery groceries supermarket market σουπερμαρκετ μαρκετ' },
  parking: { name: 'Parking', kind: 'parking', is: of('parking'), ask: 'parking', words: 'parking car-park παρκινγκ παρκιν' },
  hotel: { name: 'Hotels', kind: 'hotel', is: of('hotel'), ask: 'hotel', words: 'hotel hostel stay sleep ξενοδοχειο' },
  sight: { name: 'Things to do', kind: 'sight', is: of('sight', 'museum', 'theatre', 'park'), ask: 'attraction', words: 'sights attractions things-to-do monuments αξιοθεατα μνημεια' },
  museum: { name: 'Museums', kind: 'museum', is: (p) => p.subclass !== 'artwork' && kindOf(p) === 'museum', ask: 'museum', words: 'museum gallery μουσειο' },
  transit: { name: 'Transit', kind: 'station', is: of('station', 'train', 'bus'), ask: 'station', words: 'transit station metro subway tram train bus σταθμος μετρο τραμ' },
  hospital: { name: 'Hospitals', kind: 'hospital', is: of('hospital'), ask: 'hospital', words: 'hospital clinic doctor νοσοκομειο' },
  charger: { name: 'Charging', kind: 'charger', is: of('charger'), ask: 'charging station', words: 'charging charger ev φορτιστης' },
  park: { name: 'Parks', kind: 'park', is: of('park'), ask: 'park', words: 'park garden παρκο' },
  gym: { name: 'Gyms', kind: 'gym', is: of('gym'), ask: 'gym', words: 'gym fitness γυμναστηριο' },
  shop: { name: 'Shopping', kind: 'shop', is: of('shop'), ask: 'clothes shop', words: 'shop shopping store clothes mall μαγαζια' },
}
export { kindOf }

/** Letters without accents and capitals, for comparing: 'Καφές' → 'καφεσ' */
export const plain = (text = '') => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ς/g, 'σ').trim()

const WORDS = Object.entries(GROUPS).flatMap(([id, g]) => [g.name, ...g.words.split(' ')].map((w) => [plain(w).replace(/-/g, ' '), id]))
/** 'coffee', 'Museums' or 'φαρμακείο' → the id of the group, or null */
export function groupOf(text) {
  const t = plain(text).replace(/\s+(near ?by|near me|κοντα)$/, '')
  return WORDS.find(([w]) => w === t || w + 's' === t || w === t + 's')?.[1] ?? null
}
/** Groups that begin like what is typed, for suggestions */
export const groupsLike = (text) => {
  const t = plain(text)
  return t.length < 2 ? [] : [...new Set(WORDS.filter(([w]) => w.startsWith(t)).map(([, id]) => id))].slice(0, 2)
}
