// Live answers from free services: Nominatim (search with the Return key, addresses, hours), Wikipedia and Wikimedia Commons
// (texts, photos), Open-Meteo (weather), Panoramax (street photos), FOSSGIS (routes). Meant for trying out and small sites:
// one question a second for each service. For more visitors run your own and change the addresses here.
// What comes up while someone types is from a list of our own: places.js.
import { clean } from './text.js'
import MapUI from './parts/map-ui.mjs'
import guides from './guides.json'
import { landmarks } from './landmarks.js'
import { GROUPS, plain } from './kinds.js'
import { placesLike, pullOf } from './places.js'

export { pullOf }

const NOMINATIM = 'https://nominatim.openstreetmap.org'
const VALHALLA = 'https://valhalla1.openstreetmap.de'
const PANORAMAX = 'https://api.panoramax.xyz/api'

// `ask` leaves a second between two questions to the same service
const { polite: ask, latin: toLatin, fromTags, tagsOf, metres, kinds, kindOf } = MapUI
/** Every way in which a thing of the map can be written: Ερμού is found with "ερμ" and with "erm" */
export const spellings = (p) => [...new Set([p.name, p['name:en'], p['name:latin'], toLatin(p.name ?? '')])]
// names in English letters, or as people write them there: words.lang = 'el'
export const words = { lang: 'en' }
const latin = (name = '') => (words.lang === 'en' ? toLatin(name) : name)
export const both = (own, english) => { const name = words.lang === 'en' ? toLatin(english || own) : own || english, other = name === own ? english : own; return { name, local: other && other !== name ? other : undefined } }
const pause = (ms) => new Promise((go) => setTimeout(go, ms))
const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''))
const first = (word = '') => word.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

// the same question is asked once
const known = new Map()
const once = (key, get) => {
  if (!known.has(key)) {
    const answer = get()
    known.set(key, answer)
    answer.catch(() => known.delete(key))
  }
  return known.get(key)
}

// what can come late, texts and photos, gets a second try after a few seconds
const patient = async (get) => { try { return await get() } catch { await pause(3500); return get() } }

// ── search ──
const AREAS = { city: 'City', town: 'Town', village: 'Village', district: 'District', locality: 'Neighbourhood', county: 'Region', state: 'Region', country: 'Country', street: 'Street', house: 'Address' }
// a long street stands in the data in many pieces
const unique = (places) => places.filter((p, i) => p.name && !places.slice(0, i).some((q) => q.name === p.name && metres(q.at, p.at) < (p.label === 'Street' ? 5000 : 220)))

/** What people type → well-known places, the best first; from our own list, so that nothing typed leaves the browser */
export const suggest = (text, { at, zoom, limit = 7 } = {}) => placesLike(text, { at, zoom, limit, lang: words.lang })
/** The place that everyone knows by exactly this name: 'Paris', 'Θεσσαλονίκη' */
export const wellKnown = async (text, { at, zoom }) => { const [best] = await suggest(text, { at, zoom, limit: 1 }).catch(() => []); return best?.exact && best.score > 0.6 ? best : null }

const boxOf = ([[w, s], [e, n]]) => [w, n, e, s].map((v) => v.toFixed(4)).join(',')
const look = async (query, at) => unique((await ask(`${NOMINATIM}/search?${new URLSearchParams({ ...query, ...full() })}`)).map((f) => fromNominatim(f, at)))
/** Places with a name like this in a part of the map: bounds = [[west, south], [east, north]] */
export const named = (text, { at, bounds, limit = 30 }) => look({ q: text, viewbox: boxOf(bounds), bounded: 1, limit }, at)
/** One search all over the world, for the Return key; places near `at` come first */
export async function anywhere(text, { at, zoom, limit = 10 }) {
  const known = await wellKnown(text, { at, zoom })
  return known ? [known] : look({ q: text, viewbox: boxOf([[at[0] - 0.2, at[1] - 0.2], [at[0] + 0.2, at[1] + 0.2]]), limit }, at)
}
const ROAD = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|service|track|footway|path|steps|road)$/
const fromNominatim = (f, from) => {
  const at = [+f.lon, +f.lat], more = facts(f, at), [s, n, w, e] = (f.boundingbox ?? []).map(Number), house = f.category === 'building' || f.type === 'house'
  const area = !house && ['boundary', 'place'].includes(f.category), given = more.name || latin(f.name), street = streetOf(more)
  // a house has no name but its address, and a nameless café is called what it is
  const name = given || (house && street) || (!area && more.label !== 'Place' && more.label) || latin(f.display_name.split(', ')[0])
  return defined({ ...more, id: f.osm_type[0].toUpperCase() + f.osm_id, name, at, area: [more.town, more.country].filter((v) => v && v !== name).join(', '), known: true, ...(area && { city: f.addresstype ?? f.type, kind: 'place', label: AREAS[f.addresstype] ?? first(f.addresstype ?? 'Place') }), ...(house && !given && { kind: 'place', label: 'Address' }), ...(ROAD.test(f.type) && f.category === 'highway' && { kind: 'place', label: 'Street' }), extent: area && f.boundingbox ? [[w, s], [e, n]] : undefined, metres: from && metres(from, at) })
}

/** Places of one kind around a point, for maps that are too far away to hold them all */
export async function around(group, { at, km, limit = 40 }) {
  const dy = Math.min(40, km) / 111, dx = dy / Math.cos((at[1] * Math.PI) / 180)
  const found = await look({ q: `[${GROUPS[group].ask}]`, viewbox: boxOf([[at[0] - dx, at[1] - dy], [at[0] + dx, at[1] + dy]]), bounded: 1, limit }, at)
  return found.sort((a, b) => a.metres - b.metres)
}

// ── what OpenStreetMap knows ──
const full = () => ({ format: 'jsonv2', extratags: 1, namedetails: 1, addressdetails: 1, 'accept-language': words.lang === 'en' ? 'en' : words.lang + ',en' })
// hours, phone, website … and the links to Wikipedia; from one answer of Nominatim
const facts = (found, at) => {
  const tags = tagsOf(found), town = townOf(found.address)
  if (tags['addr:city']) tags['addr:city'] = town
  const known = fromTags(tags, at, latin), named = words.lang === 'en' ? {} : both(tags.name ?? known.name, tags['name:en'])
  return { ...known, ...named, wikidata: tags.wikidata, wikipedia: tags.wikipedia, stars: tags.stars, country: found.address?.country, town: town || undefined }
}
// 'Municipality of Kallithea' is Kallithea for people
const townOf = (a = {}) => latin(a.city ?? a.town ?? a.village ?? a.municipality ?? a.suburb ?? '').replace(/^(City|Town|Municipality|Municipal Unit|Community) of /, '')
export const osmCode = (id) => {
  if (/^[NWR]\d+$/.test(id ?? '')) return id
  const kind = { 1: 'N', 2: 'W', 3: 'R' }[Number(id) % 10] // the numbers in the map tiles end with the kind of thing
  return kind && Number(id) > 10 ? kind + Math.floor(Number(id) / 10) : null
}

/** Hours, phones and more for many places in one question; places without news stay as they are */
export async function enrich(places) {
  const ids = [...new Set(places.filter((p) => !p.known).map((p) => osmCode(p.id)).filter(Boolean))].slice(0, 50)
  if (!ids.length) return places
  const found = await once(`many ${ids}`, () => ask(`${NOMINATIM}/lookup?${new URLSearchParams({ osm_ids: ids.join(','), ...full() })}`))
  const byId = Object.fromEntries(found.map((f) => [f.osm_type[0].toUpperCase() + f.osm_id, f]))
  return places.map((p) => {
    const f = byId[osmCode(p.id)]
    if (!f) return p
    const more = facts(f, p.at)
    return { ...p, ...defined(more), name: p.name, kind: p.kind === 'place' ? more.kind : p.kind, label: /^(Place|Shop|Restaurant|Café|Sight)$/.test(p.label ?? 'Place') ? more.label : p.label, area: p.area, known: true }
  })
}

/** Everything OpenStreetMap says about one place, by its number or by its name near that point */
async function osm(place) {
  const id = osmCode(place.id)
  let found = id && (await ask(`${NOMINATIM}/lookup?${new URLSearchParams({ osm_ids: id, ...full() })}`))[0]
  const names = [place.name, place.local].filter(Boolean)
  const fits = found && (/^[NWR]/.test(place.id) || Object.values({ ...found.namedetails, n: found.name }).some((n) => names.includes(n) || names.includes(latin(n))))
  if (!fits) {
    const [x, y] = place.at, d = place.landmark ? 0.004 : 0.0016
    found = (await ask(`${NOMINATIM}/search?${new URLSearchParams({ q: place.local ?? place.name, viewbox: [x - d, y + d, x + d, y - d].map((v) => v.toFixed(5)).join(','), bounded: 1, limit: 1, ...full() })}`))[0]
  }
  return found ? facts(found, place.at) : {}
}

/** A point on the map → its address */
export async function addressAt(at) {
  const f = await once(`at ${at.map((v) => v.toFixed(5))}`, () => ask(`${NOMINATIM}/reverse?${new URLSearchParams({ lat: at[1].toFixed(6), lon: at[0].toFixed(6), zoom: 18, ...full() })}`))
  if (f.error) return { name: 'Dropped pin', kind: 'pin', label: 'No address here', at }
  const a = f.address ?? {}
  const street = latin([a.road ?? a.pedestrian ?? a.footway ?? a.square, a.house_number].filter(Boolean).join(' '))
  const town = townOf({ ...a, suburb: undefined })
  return { name: street || latin(f.name || a.neighbourhood || a.suburb || town || 'Dropped pin'), kind: 'pin', label: 'Dropped pin', at, address: [street, [a.postcode, town].filter(Boolean).join(' ')].filter(Boolean).join(', ') || undefined, area: [town, a.country].filter(Boolean).join(', '), town }
}

// ── texts and photos ──
const wikiApi = (host, params) => ask(`https://${host}/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: 2, origin: '*', ...params })}`)
const text = (html = '') => { const t = document.createElement('template'); t.innerHTML = html; return t.content.textContent.replace(/\s+/g, ' ').trim() }
const credit = (info, title) => ({ src: info.thumburl, title: title.replace(/^File:|\.\w+$/g, ''), by: text(info.extmetadata?.Artist?.value).slice(0, 60) || undefined, licence: text(info.extmetadata?.LicenseShortName?.value) || undefined, page: info.descriptionurl })
// a few sentences
const tidy = (long, most = 520) => {
  const whole = clean(long)
  if (whole.length <= most) return whole
  const cut = whole.slice(0, most), end = cut.lastIndexOf('. ')
  return end > most / 3 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))} …`
}
const NO_PHOTO = /logo|\bmap\b|\bplan\b|plan of|location|locator|coat of|flag|icon|diagram|seal of|drawing|engrav|sketch|painting|svg/i

/** The article about a place in English, or in the language of the place */
async function article({ wikidata, wikipedia, guide }) {
  let lang = guide?.lang ?? 'en'
  let title = guide?.title
  if (!title && wikidata) {
    const { entities } = await ask(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: 'wbgetentities', format: 'json', origin: '*', ids: wikidata, props: 'sitelinks' })}`)
    const links = Object.values(entities)[0]?.sitelinks ?? {}
    const own = wikipedia?.split(':')[0]
    title = links.enwiki?.title ?? links[`${own}wiki`]?.title ?? links.elwiki?.title
    lang = links.enwiki ? 'en' : links[`${own}wiki`] ? own : 'el'
  }
  if (!title && wikipedia) [lang, title] = [wikipedia.split(':')[0], wikipedia.split(':').slice(1).join(':')]
  if (!title) return {}
  const host = `${lang}.wikipedia.org`
  const { query } = await wikiApi(host, { titles: title, redirects: 1, prop: 'extracts|pageimages|info', exintro: 1, explaintext: 1, piprop: 'name', inprop: 'url' })
  const page = query.pages[0]
  if (!page || page.missing) return {}
  return { about: page.extract && tidy(page.extract), source: { name: `Wikipedia${lang === 'en' ? '' : ` in ${{ el: 'Greek', fr: 'French', it: 'Italian', de: 'German', es: 'Spanish' }[lang] ?? lang}`}`, url: page.canonicalurl ?? page.fullurl }, article: { host, title: page.title, lead: page.pageimage } }
}
async function picturesOf({ host, title, lead }, names) {
  const { query } = await wikiApi(host, { generator: 'images', titles: title, gimlimit: 60, prop: 'imageinfo', iiprop: 'url|extmetadata|mime|size', iiurlwidth: 640 })
  const good = (query?.pages ?? []).filter((p) => { const i = p.imageinfo?.[0]; return i && /jpe?g|webp/.test(i.mime) && i.width >= 700 && !NO_PHOTO.test(p.title.replace(/_/g, ' ')) })
  // first the picture the article opens with, then the ones that are named after the place
  const wanted = names.flatMap((n) => plain(n).split(/[^\p{L}\d]+/u)).filter((w) => w.length > 3)
  const worth = (p) => { const file = p.title.replace(/^[^:]+:/, '').replace(/ /g, '_'); return (lead && file === lead.replace(/ /g, '_') ? 9 : 0) + wanted.filter((w) => plain(file).includes(w)).length }
  return good.map((p) => [worth(p), p]).sort((a, b) => b[0] - a[0]).slice(0, 8).map(([, p]) => p).map((p) => credit(p.imageinfo[0], p.title.replace(/^[^:]+:/, 'File:')))
}

/** The landmark that this place is, with its text and photo */
export function guideOf(place) {
  const mark = place.landmark
    ? landmarks.find((l) => l.id === place.landmark)
    : landmarks.find((l) => {
        const far = metres(l.at, place.at)
        if (far > 60 + (l.size ?? 50) / 2) return false
        const names = [l.name, ...Object.values(l.names ?? {}), ...(l.aliases ?? []), guides[l.id]?.title ?? ''].map(plain)
        return [place.name, place.local].filter(Boolean).some((n) => names.includes(plain(n)))
      })
  return mark ? { ...guides[mark.id], landmark: mark.id } : null
}
const fileOf = ({ page = '', src }) => decodeURIComponent(page.split('/').pop() || src)
const leadOf = (guide) => guide?.photo && { src: guide.photo.src, title: guide.title, by: guide.photo.by, licence: guide.photo.licence, page: guide.photo.page }

/** The address in lines, each town once: ['Dionysiou Areopagitou 15', '117 42 Athens', 'Greece'] */
export const addressLines = ({ address, area }) => {
  const lines = (address ?? '').split(', ').filter(Boolean)
  const rest = (area ?? '').split(', ').filter((part) => part && !lines.some((line) => line === part || line.endsWith(` ${part}`)))
  return rest.length ? [...lines, rest.join(', ')] : lines
}
/** Its street, for one short line */
export const streetOf = ({ address }) => (address ?? '').split(', ')[0]

// the towns of the landmarks, for a map with Greek names
const IN_GREEK = { Athens: 'Αθήνα', Thessaloniki: 'Θεσσαλονίκη', Crete: 'Κρήτη', 'New York': 'Νέα Υόρκη', 'San Francisco': 'Σαν Φρανσίσκο', Washington: 'Ουάσινγκτον', Paris: 'Παρίσι', London: 'Λονδίνο', Rome: 'Ρώμη', Agra: 'Άγκρα', Barcelona: 'Βαρκελώνη', Berlin: 'Βερολίνο', Chambord: 'Σαμπόρ', Chicago: 'Σικάγο', Dubai: 'Ντουμπάι', Giza: 'Γκίζα', Istanbul: 'Κωνσταντινούπολη', Marseille: 'Μασσαλία', 'Mont-Saint-Michel': 'Μον Σεν Μισέλ', Moscow: 'Μόσχα', 'Nîmes': 'Νιμ', Pisa: 'Πίζα', Salisbury: 'Σόλσμπερι', Seattle: 'Σιάτλ', Shanghai: 'Σαγκάη', Singapore: 'Σιγκαπούρη', 'St. Louis': 'Σεντ Λούις', Sydney: 'Σίδνεϊ', Taipei: 'Ταϊπέι', Tokyo: 'Τόκιο', Toronto: 'Τορόντο' }
export const cityName = (area) => (words.lang === 'el' && IN_GREEK[area]) || area

/** A landmark as a place of the cards */
export const fromLandmark = ({ id, name, names, local, area, at }) => {
  const guide = guides[id], museum = /museum|gallery|sfmoma/i.test(name)
  return defined({ id: `L-${id}`, landmark: id, ...both((words.lang !== 'en' && names?.[words.lang]) || names?.[local] || name, name), kind: museum ? 'museum' : 'sight', label: museum ? 'Museum' : 'Landmark', area: cityName(area), at, about: guide?.text, source: guide && { name: `Wikipedia${guide.lang ? ' in Greek' : ''}`, url: `https://${guide.lang ?? 'en'}.wikipedia.org/wiki/${encodeURIComponent(guide.title.replace(/ /g, '_'))}` }, photos: guide?.photo ? [leadOf(guide)] : undefined })
}

/**
 * Fills a place step by step and calls `tell(place)` with each step: hours and address, then the text, then the photos.
 * What a service does not answer stays away, the rest comes all the same.
 */
export async function fill(place, tell) {
  let now = { ...place }
  const add = (more) => { now = { ...now, ...defined(more) }; tell(now) }
  const guide = guideOf(place)
  if (guide?.text && !now.about) add(defined({ about: guide.text, photos: guide.photo ? [leadOf(guide)] : undefined, source: { name: `Wikipedia${guide.lang ? ' in Greek' : ''}`, url: `https://${guide.lang ?? 'en'}.wikipedia.org/wiki/${encodeURIComponent(guide.title.replace(/ /g, '_'))}` } }))
  const found = place.known ? now : await once(`osm ${place.id ?? place.name + place.at}`, () => osm(place)).catch(() => null)
  if (found) {
    const { name, local, kind, label, at, ...more } = found
    add({ ...more, known: true, kind: now.kind === 'place' ? kind : now.kind, label: !now.label || /^(Landmark|Place|Shop|Sight|Restaurant|Café|Yes)$/.test(now.label) ? label : now.label, local: now.local ?? local, area: now.area ?? found.town })
  }
  const story = await patient(() => once(`wiki ${place.id ?? place.name + place.at}`, () => article({ wikidata: found?.wikidata ?? place.wikidata, wikipedia: found?.wikipedia, guide }))).catch(() => ({}))
  if (story.article) {
    const { article: page, ...about } = story
    add(guide?.text ? {} : about) // the guides hold a shorter text of the same article
    const photos = await patient(() => once(`photos ${page.title}`, () => picturesOf(page, [place.name, place.local, page.title].filter(Boolean)))).catch(() => [])
    const front = guide?.photo ? [leadOf(guide)] : []
    if (photos.length) add({ photos: [...front, ...photos.filter((p) => !front.some((f) => fileOf(f) === fileOf(p)))].slice(0, 9) })
  }
  return now
}

// ── weather ──
const SKY = [[0, 'Sunny', 'sun'], [1, 'Mostly sunny', 'sun'], [2, 'Partly cloudy', 'partly'], [3, 'Cloudy', 'cloud'], [48, 'Foggy', 'fog'], [57, 'Drizzle', 'rain'], [67, 'Rain', 'rain'], [77, 'Snow', 'snow'], [82, 'Showers', 'rain'], [86, 'Snow showers', 'snow'], [99, 'Thunderstorm', 'storm']]
const NIGHT = { Sunny: ['Clear', 'moon'], 'Mostly sunny': ['Mostly clear', 'moon'], 'Partly cloudy': ['Partly cloudy', 'cloudmoon'] }
const zoneOf = (name) => { try { return new Intl.DateTimeFormat('en', { timeZone: name }).resolvedOptions().timeZone } catch {} } // only one that the browser knows
/** { temp, word, sky, air, zone } at a point, now */
export const weather = (at) => {
  const [x, y] = at.map((v) => v.toFixed(1))
  return once(`weather ${x} ${y} ${Math.floor(Date.now() / 9e5)}`, async () => {
    const [now, air] = await Promise.all([
      ask(`https://api.open-meteo.com/v1/forecast?latitude=${y}&longitude=${x}&current=temperature_2m,weather_code,is_day&timezone=auto`),
      ask(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${y}&longitude=${x}&current=us_aqi`).catch(() => null),
    ])
    const { temperature_2m: temp, weather_code: sky, is_day: day } = now.current
    const [, word, icon] = SKY.find(([to]) => sky <= to) ?? SKY[3]
    const [name, sign] = (!day && NIGHT[word]) || [word, icon]
    return { temp: Math.round(temp), word: name, sky: sign, air: air?.current?.us_aqi, zone: zoneOf(now.timezone) }
  })
}

// ── photos from the street ──
const day = (t) => new Date(t).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
const fromPanoramax = (f) => {
  const p = f.properties, link = (rel) => f.links?.find((l) => l.rel === rel)?.id
  const by = p['geovisio:producer']?.replace(/@[\w.-]+\.\w+$/, '') // some sign with their e-mail address: its first part names them as well, and the link leads to the photo's own page
  return { id: f.id, at: f.geometry.coordinates, heading: p['view:azimuth'], src: f.assets.sd?.href ?? f.assets.hd.href, round: p['pers:interior_orientation']?.field_of_view === 360, by, licence: p.license, when: p.datetime && day(p.datetime), page: `https://panoramax.xyz/?focus=pic&pic=${f.id}`, from: 'Panoramax', previous: link('prev'), next: link('next') }
}
/** One picture of Panoramax by its number, with the ones before and after it on the way */
export const streetPhoto = (id) => once(`street ${id}`, async () => {
  const { features } = await ask(`${PANORAMAX}/search?ids=${encodeURIComponent(id)}`)
  if (!features[0]) throw new Error('This photo is gone')
  return fromPanoramax(features[0])
})
/** The nearest picture of Panoramax around a point, first one that shows everything around; null when there is none */
export const streetNear = (at, far = 90) => once(`near ${at.map((v) => v.toFixed(4))} ${far}`, async () => {
  const dy = far / 111320, dx = dy / Math.cos((at[1] * Math.PI) / 180), [x, y] = at
  const { features } = await ask(`${PANORAMAX}/search?bbox=${[x - dx, y - dy, x + dx, y + dy].map((v) => v.toFixed(6)).join(',')}&limit=60`)
  const all = features.map((f) => { const p = fromPanoramax(f), m = metres(p.at, at); return { ...p, metres: m, far: m - (p.round ? 60 : 0) } }).sort((a, b) => a.far - b.far)
  return all[0] ? streetPhoto(all[0].id) : null
})
// a flower or a coin in a museum shows nothing of the street: such photos come last
const NO_STREET = /flower|geranium|blossom|plant|leaves|\bcats?\b|\bdogs?\b|bird|food|\bcoins?\b|inscription|fragment|\bvase|amphora|figurine|\bhead of|\bbust\b|relief|interior|painting|\bicon\b|portrait|manuscript|exhibit|showcase|logo/i
/** Photos people took right here and gave to Wikimedia Commons, the nearest first */
export const commonsNear = (at, radius = 220) => once(`commons ${at.map((v) => v.toFixed(4))} ${radius}`, async () => {
  const { query } = await wikiApi('commons.wikimedia.org', { generator: 'geosearch', ggscoord: `${at[1].toFixed(5)}|${at[0].toFixed(5)}`, ggsradius: radius, ggslimit: 40, ggsnamespace: 6, prop: 'coordinates|imageinfo', colimit: 50, iiprop: 'url|extmetadata|mime|size', iiurlwidth: 1024 })
  return (query?.pages ?? []).filter((p) => p.coordinates && /jpe?g/.test(p.imageinfo?.[0]?.mime) && p.imageinfo[0].width >= 1000 && !NO_PHOTO.test(p.title.replace(/_/g, ' '))).map((p) => {
    const [{ lat, lon }] = p.coordinates, info = p.imageinfo[0], taken = info.extmetadata?.DateTimeOriginal?.value?.match(/\d{4}-\d{2}-\d{2}/)?.[0]
    return { id: p.title, at: [lon, lat], ...credit(info, p.title), when: taken && day(taken), from: 'Wikimedia Commons', metres: metres(at, [lon, lat]) }
  }).sort((a, b) => NO_STREET.test(a.id) - NO_STREET.test(b.id) || a.metres - b.metres).slice(0, 20)
})

// ── routes ──
/** Ways between the stops; `avoid` is a set of 'tolls', 'motorways', 'ferries' */
export async function routes({ stops, mode = 'car', avoid = new Set() }) {
  const points = stops.map((p) => p.at)
  const key = `route ${mode} ${[...avoid].sort()} ${points.map((p) => p.map((v) => v.toFixed(5))).join(';')}`
  return once(key, async () => {
    if (!avoid.size || mode !== 'car') return MapUI.ask.route({ from: points[0], to: points.at(-1), via: points.slice(1, -1), mode })
    const answer = await ask(`${VALHALLA}/route`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ locations: points.map(([lon, lat]) => ({ lon, lat })), costing: 'auto', costing_options: { auto: { use_tolls: avoid.has('tolls') ? 0 : 0.5, use_highways: avoid.has('motorways') ? 0 : 1, use_ferry: avoid.has('ferries') ? 0 : 0.5 } }, ...(points.length === 2 && { alternates: 2 }), units: 'kilometers' }) })
    return MapUI.fromValhalla(answer, { mode })
  })
}
export const reach = (at, mode, minutes) => once(`reach ${mode} ${at.map((v) => v.toFixed(4))} ${minutes}`, () => MapUI.ask.reach({ at, mode, minutes }))
