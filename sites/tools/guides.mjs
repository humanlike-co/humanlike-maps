// Asks Wikipedia once about every landmark: a short text and one photo with its maker and licence → shared/guides.json
// usage: node tools/guides.mjs [id …]     with ids only these are asked, the others stay as they are
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { clean } from '../shared/text.js'

const shared = path.join(path.dirname(fileURLToPath(import.meta.url)), '../shared')
const all = JSON.parse(fs.readFileSync(`${shared}/parts/landmarks.json`, 'utf8')), only = process.argv.slice(2)
const list = only.length ? all.filter((p) => only.includes(p.id)) : all, had = only.length ? JSON.parse(fs.readFileSync(`${shared}/guides.json`, 'utf8')) : {}

// where the article is not called like the landmark
const TITLE = {
  sounion: 'Temple of Poseidon, Sounion', olympieion: 'Temple of Olympian Zeus, Athens', parliament: 'Old Royal Palace', lycabettus: 'Mount Lycabettus',
  archaeological: 'National Archaeological Museum, Athens', snfcc: 'Stavros Niarchos Foundation Cultural Center', academy: 'Academy of Athens (modern)',
  propylaea: 'Propylaia (Acropolis of Athens)', hadrian: 'Arch of Hadrian (Athens)', cathedral: 'Metropolitan Cathedral of Athens', nike: 'Temple of Athena Nike',
  university: 'National and Kapodistrian University of Athens', library: 'National Library of Greece', observatory: 'National Observatory of Athens',
  whitetower: 'White Tower of Thessaloniki', rotunda: 'Arch of Galerius and Rotunda', galerius: 'Arch of Galerius and Rotunda', agiasofia: 'Hagia Sophia, Thessaloniki',
  heptapyrgion: 'Heptapyrgion (Thessaloniki)', chalkeon: 'Church of Panagia Chalkeon', archmuseum: 'Archaeological Museum of Thessaloniki',
  knossos: 'Knossos', koules: 'Koules Fortress', phaistos: 'Phaistos', gortyna: 'Gortyn', agiosminas: 'Agios Minas Cathedral, Heraklion', yialitzami: 'Yiali Tzami',
  met: 'Metropolitan Museum of Art', rockefeller: '30 Rockefeller Plaza', memorial: 'National September 11 Memorial & Museum', oculus: 'World Trade Center station (PATH)',
  stpatricks: "St. Patrick's Cathedral (Midtown Manhattan)", guggenheim: 'Solomon R. Guggenheim Museum', nypl: 'New York Public Library Main Branch', un: 'Headquarters of the United Nations',
  nyse: 'New York Stock Exchange Building', vessel: 'Vessel (structure)', edge: '30 Hudson Yards', lincolncenter: 'Lincoln Center for the Performing Arts', barclays: 'Barclays Center', trinitychurch: 'Trinity Church (Manhattan)',
  finearts: 'Palace of Fine Arts', ferry: 'San Francisco Ferry Building', baybridge: 'San Francisco–Oakland Bay Bridge', gracecathedral: 'Grace Cathedral, San Francisco', sfmoma: 'San Francisco Museum of Modern Art',
  oldsaintmary: "Old St. Mary's Cathedral (San Francisco)", peterpaul: 'Saints Peter and Paul Church (San Francisco)', missiondolores: 'Mission San Francisco de Asís', fortpoint: 'Fort Point, San Francisco', paintedladies: 'Painted ladies',
  notredame: 'Notre-Dame de Paris', louvre: 'Louvre Pyramid', sacrecoeur: 'Sacré-Cœur, Paris', luxembourg: 'Luxembourg Palace', madeleine: 'La Madeleine, Paris', carrousel: 'Arc de Triomphe du Carrousel',
  hoteldeville: 'Hôtel de Ville, Paris', saintsulpice: 'Church of Saint-Sulpice, Paris', concordeobelisk: 'Luxor Obelisks', bastille: 'Opéra Bastille', pantheonparis: 'Panthéon', stpeters: "St. Peter's Basilica",
  shard: 'The Shard', pantheonrome: 'Pantheon, Rome', vittoriano: 'Victor Emmanuel II Monument', santangelo: "Castel Sant'Angelo", mariamaggiore: 'Santa Maria Maggiore', sagradafamilia: 'Sagrada Família',
  hagiasophia: 'Hagia Sophia', montsaintmichel: 'Mont-Saint-Michel Abbey', giza: 'Great Pyramid of Giza', stbasil: "Saint Basil's Cathedral", pentagon: 'The Pentagon', gherkin: 'The Gherkin', liberty: 'Statue of Liberty',
}

// where the first picture of the article is not the best view of the place
const PHOTO = {
  library: 'Griechische Nationalbibliothek.jpg', phaistos: 'Festos1(js).jpg', heraklionmuseum: 'Knossos bull leaping fresco.jpg', deyoung: 'M. H. de Young Memorial Museum.jpg',
  trinitychurch: 'Birds-Eye View of Trinity Church.jpg', knossos: 'KnossosNorthEntranceCropped.jpg', chrysler: 'Chrysler Building spire, Manhattan, by Carol Highsmith (LOC highsm.04444).jpg',
  acropolismuseum: 'The Acropolis Museum as seen from the top of the Acropolis hill.jpg', taipei101: 'Taipei 101 from Xiangshan 20260927 (cropped).jpg',
}

// one question every second and a half, longer when Wikipedia says so; answers are kept, so that a second run asks only what is new
const wait = (ms) => new Promise((go) => setTimeout(go, ms))
const KEPT = path.join(shared, '../node_modules/.guides.json')
const kept = fs.existsSync(KEPT) ? JSON.parse(fs.readFileSync(KEPT, 'utf8')) : {}
const ask = async (host, params) => {
  const url = `https://${host}/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: 2, ...params })}`
  if (kept[url]) return kept[url]
  for (let turn = 0; ; turn++) {
    await wait(1500)
    const answer = await fetch(url, { headers: { 'User-Agent': 'map-kit-test/1.0' } }).catch(() => null)
    const found = answer?.ok ? await answer.json() : null
    if (found && !found.error) { // the search of Wikimedia says 'too busy' with a good status
      kept[url] = found
      fs.writeFileSync(KEPT, JSON.stringify(kept))
      return found
    }
    if (turn > 2) throw new Error(`${host} ${answer?.status} ${found?.error?.info ?? ''}`)
    await wait(1000 * (Number(answer?.headers.get('retry-after')) || 5 * (turn + 1)))
  }
}
const RAD = Math.PI / 180
const metres = ([a, b], [c, d]) => Math.hypot((c - a) * Math.cos(b * RAD), d - b) * RAD * 6371008.8
const words = (s) => new Set(s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-zα-ω0-9]{3,}/g) ?? [])
// how much of the name stands in the title: 'Chania' alone says too little about 'Municipal Market of Chania'
const alike = (title, name) => { const x = words(title), y = words(name); return [...y].filter((w) => x.has(w)).length / Math.max(1, y.size) }
const PAGE = { prop: 'extracts|pageimages|coordinates', exintro: 1, explaintext: 1, exlimit: 20, piprop: 'name', pilimit: 50, colimit: 50 }
const near = (place, page) => !page.coordinates || metres(place.at, [page.coordinates[0].lon, page.coordinates[0].lat]) < (TITLE[place.id] ? 15000 : 2500) + (place.size ?? 0)

// the article's first picture is not always a photo: logos, maps and drawings are left out
const isPhoto = (file = '') => /\.(jpe?g|webp)$/i.test(file) && !/logo|\bmap|_map|plan[_.]|location|locator|coat_of|flag|diagram|drawing|engrav|sketch|painting|model/i.test(file)
const found = {}
const take = (place, page, lang) => { found[place.id] = { lang, title: page.title, text: page.extract, ...(isPhoto(page.pageimage) && { file: page.pageimage }) } }

// a landmark with a number in Wikidata has its article there: no guessing by name
const NUMBERS = path.join(shared, '../../../humanlike-maps/landmarks/sources.json')
const numbers = fs.existsSync(NUMBERS) ? JSON.parse(fs.readFileSync(NUMBERS, 'utf8')) : {}
const known = list.filter((p) => !TITLE[p.id] && /^Q\d+$/.test(numbers[p.id]?.wikidata)), LOCAL = {} // LOCAL: articles that only exist in the language of the place
for (let i = 0; i < known.length; i += 50) {
  const some = known.slice(i, i + 50)
  const { entities } = await ask('www.wikidata.org', { action: 'wbgetentities', ids: some.map((p) => numbers[p.id].wikidata).join('|'), props: 'sitelinks', sitefilter: ['en', ...new Set(some.map((p) => p.local ?? 'en'))].map((lang) => `${lang}wiki`).join('|') })
  for (const p of some) { const title = entities[numbers[p.id].wikidata]?.sitelinks?.enwiki?.title; if (title) TITLE[p.id] = title; else { const own = entities[numbers[p.id].wikidata]?.sitelinks?.[`${p.local}wiki`]?.title; if (own) LOCAL[p.id] = own } }
}

// first by name, twenty at a time
for (let i = 0; i < list.length; i += 20) {
  const some = list.slice(i, i + 20), title = (p) => TITLE[p.id] ?? p.name
  const { query } = await ask('en.wikipedia.org', { ...PAGE, redirects: 1, titles: [...new Set(some.map(title))].join('|') })
  const step = Object.fromEntries([...(query.normalized ?? []), ...(query.redirects ?? [])].map((r) => [r.from, r.to]))
  for (const place of some) {
    let name = title(place); while (step[name]) name = step[name]
    const page = query.pages.find((p) => p.title === name)
    if (page && !page.missing && page.extract && near(place, page) && !/may refer to/.test(page.extract.slice(0, 200))) take(place, page, 'en')
  }
}
for (const place of list.filter((p) => !found[p.id] && LOCAL[p.id])) {
  const { query } = await ask(`${place.local}.wikipedia.org`, { ...PAGE, titles: LOCAL[place.id] }), page = query.pages[0]
  if (page?.extract) take(place, page, place.local)
}
// then what stands closest and is called alike, in English or in the language of the place
for (const place of list.filter((p) => !found[p.id])) {
  for (const [lang, name] of [['en', place.name], [place.local ?? 'en', place.names?.[place.local] ?? place.name]]) {
    const { query } = await ask(`${lang}.wikipedia.org`, { ...PAGE, generator: 'geosearch', ggscoord: `${place.at[1]}|${place.at[0]}`, ggsradius: 700, ggslimit: 20 })
    const best = (query?.pages ?? []).map((page) => ({ page, score: alike(page.title, name) })).sort((a, b) => b.score - a.score)[0]
    if (best?.score > 0.5 && best.page.extract) { take(place, best.page, lang); break }
    }
}
// then by searching for the name in the language of the place
for (const place of list.filter((p) => !found[p.id] && p.local)) {
  const name = place.names?.[place.local]
  if (!name) continue
  const { query } = await ask(`${place.local}.wikipedia.org`, { ...PAGE, generator: 'search', gsrsearch: `${name} ${place.area === 'Crete' ? '' : place.area}`, gsrlimit: 5 })
  const best = (query?.pages ?? []).filter((page) => page.extract && near(place, page)).map((page) => ({ page, score: alike(page.title, name) })).sort((a, b) => b.score - a.score)[0]
  if (best?.score > 0.5) take(place, best.page, place.local)
}
for (const [id, file] of Object.entries(PHOTO)) if (found[id]) found[id].file = file
// who made the photos, and under which licence
const files = [...new Set(Object.values(found).map((f) => f.file).filter(Boolean))], photo = {}
const plain = (html = '') => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim()
for (let i = 0; i < files.length; i += 40) {
  const { query } = await ask('commons.wikimedia.org', { prop: 'imageinfo', iiprop: 'url|extmetadata|size', iiurlwidth: 640, titles: files.slice(i, i + 40).map((f) => `File:${f}`).join('|') })
  const step = Object.fromEntries((query.normalized ?? []).map((n) => [n.to, n.from]))
  for (const page of query.pages) {
    const info = page.imageinfo?.[0]; if (!info) continue
    const meta = info.extmetadata ?? {}
    photo[(step[page.title] ?? page.title).slice(5).replace(/ /g, '_')] = { src: info.thumburl.replace(/\?utm_.*$/, ''), by: plain(meta.Artist?.value).slice(0, 60) || undefined, licence: plain(meta.LicenseShortName?.value) || undefined, page: info.descriptionurl, wide: info.width >= info.height }
  }
}
// articles without a photo: a good one that stands further down in the article, else the first that Wikimedia Commons finds
const good = ({ title, imageinfo: [i] = [] }, name) => i && /jpe?g/.test(i.mime) && i.width >= 1100 && i.width < i.height * 2.2 && alike(title, name) > 0.5 && isPhoto(title.replace(/ /g, '_')) && !/interior|sign|night|construction|damage/i.test(title)
const keep = (place, page) => {
  const info = page.imageinfo[0], meta = info.extmetadata ?? {}, file = page.title.replace(/^[^:]+:/, '').replace(/ /g, '_')
  photo[file] = { src: info.thumburl.replace(/\?utm_.*$/, ''), by: plain(meta.Artist?.value).slice(0, 60) || undefined, licence: plain(meta.LicenseShortName?.value) || undefined, page: info.descriptionurl, wide: info.width >= info.height }
  found[place.id] = { title: place.name, text: '', lang: 'en', ...found[place.id], file }
}
const INFO = { prop: 'imageinfo', iiprop: 'url|extmetadata|size|mime', iiurlwidth: 640 }
for (const place of list.filter((p) => !photo[found[p.id]?.file?.replace(/ /g, '_')])) {
  const names = [`${TITLE[place.id] ?? place.name}`.replace(/ \(.*\)$/, ''), place.name, place.names?.[place.local]].filter(Boolean)
  if (found[place.id]) {
    const { query } = await ask(`${found[place.id].lang}.wikipedia.org`, { ...INFO, generator: 'images', titles: found[place.id].title, gimlimit: 60 })
    const page = (query?.pages ?? []).filter((p) => names.some((n) => good(p, n))).sort((a, b) => (b.imageinfo[0].width > b.imageinfo[0].height) - (a.imageinfo[0].width > a.imageinfo[0].height))[0]
    if (page) { keep(place, page); continue }
  }
  for (const name of new Set(names)) {
    const { query } = await ask('commons.wikimedia.org', { ...INFO, generator: 'search', gsrnamespace: 6, gsrsearch: `"${name}" ${words(name).size < 2 ? place.area : ''} filetype:bitmap`, gsrlimit: 20 }).catch(() => ({}))
    const page = (query?.pages ?? []).sort((a, b) => a.index - b.index).find((p) => good(p, name))
    if (page) { keep(place, page); break }
  }
}
// two or three sentences are enough for a card
// a Greek capital at the head of a Latin word looks right and is not found: "Ιt is" becomes "It is"
const latin = (text) => text.replace(/[ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ](?=[a-z])/g, (c) => 'ABEZHIKMNOPTYX'['ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ'.indexOf(c)])
const short = (text) => { const all = latin(clean(text)); let out = ''; for (const s of all.match(/[^.!?]+(?:[.!?](?!\s+[A-ZΑ-Ω"“]|$)[^.!?]*)*[.!?]+/g) ?? [all]) { if (out && out.length + s.length > 520) break; out += s } return out.trim() }
const fresh = Object.fromEntries(list.filter((p) => found[p.id]).map(({ id }) => { const f = found[id]; return [id, { title: f.title, ...(f.lang !== 'en' && { lang: f.lang }), ...(f.text && { text: short(f.text) }), ...(f.file && photo[f.file.replace(/ /g, '_')] && { photo: photo[f.file.replace(/ /g, '_')] }) }] }))
const out = Object.fromEntries(all.flatMap(({ id }) => { const g = fresh[id] ?? had[id]; return g ? [[id, g]] : [] }))
fs.writeFileSync(`${shared}/guides.json`, JSON.stringify(out, null, 1))
console.log(Object.values(out).filter((g) => g.text).length, 'of', all.length, 'have a text,', Object.values(out).filter((g) => g.photo).length, 'a photo')
console.log('no text for:', list.filter((p) => !out[p.id]?.text).map((p) => p.id).join(', '))
console.log('no photo for:', list.filter((p) => out[p.id] && !out[p.id].photo).map((p) => p.id).join(', '))
console.log('found nearby:', list.filter((p) => out[p.id] && !TITLE[p.id] && out[p.id].title !== p.name).map((p) => `${p.id} → ${out[p.id].lang ?? ''} ${out[p.id].title}`).join(' | '))
