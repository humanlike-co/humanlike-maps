// Makes shared/places.tsv.gz: the well-known places of the world, for the suggestions while someone types. So no letter that
// is typed leaves the browser, and no free search service is asked with every key.
//   node tools/places.mjs [folder]      the folder keeps the answers, so a second run asks nothing
// The places come from Wikidata (CC0), asked at https://qlever.dev, the fast copy of the University of Freiburg.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const folder = process.argv[2] ?? path.join(os.tmpdir(), 'map-places'), out = fileURLToPath(new URL('../shared/places.tsv.gz', import.meta.url))
fs.mkdirSync(folder, { recursive: true })

// ── the questions ──
const KNOWN = (from, to) => `?i wikibase:sitelinks ?n . FILTER(?n >= ${from}${to ? ` && ?n < ${to}` : ''}) ?i wdt:P625 ?at .`
const NAMES = `?i rdfs:label ?en . FILTER(LANG(?en) = "en") OPTIONAL { ?i rdfs:label ?el . FILTER(LANG(?el) = "el") } OPTIONAL { ?i wdt:P1705 ?own }`
const MORE = 'OPTIONAL { ?i wdt:P17/wdt:P297 ?cc } OPTIONAL { ?i wdt:P402 ?r } OPTIONAL { ?i wdt:P10689 ?w } OPTIONAL { ?i wdt:P11693 ?nd } OPTIONAL { ?i wdt:P576 ?end }'
const GIVE = '?i (MAX(?n) AS ?links) (SAMPLE(?at) AS ?p) (SAMPLE(?en) AS ?name) (SAMPLE(?el) AS ?greek) (SAMPLE(?own) AS ?native) (SAMPLE(?cc) AS ?land) (SAMPLE(?r) AS ?rel) (SAMPLE(?w) AS ?way) (SAMPLE(?nd) AS ?node) (SAMPLE(?end) AS ?ended)'
const QUESTIONS = {
  places25: `SELECT ${GIVE} (MAX(?pop) AS ?people) WHERE { ${KNOWN(25)} ?i wdt:P31 ?t . ${NAMES} ${MORE} OPTIONAL { ?i wdt:P1082 ?pop } } GROUP BY ?i`,
  sights12: `SELECT ${GIVE} (GROUP_CONCAT(DISTINCT STR(?t); separator=" ") AS ?types) WHERE { ${KNOWN(12, 25)} ?i wdt:P31 ?t . ?i wdt:P18 ?pic . MINUS { ?i wdt:P1082 ?pop } ${NAMES} ${MORE} } GROUP BY ?i`,
  types25: `SELECT ?i ?t WHERE { ${KNOWN(25)} ?i wdt:P31 ?t }`,
  labels: `SELECT DISTINCT ?t ?l WHERE { ${KNOWN(12)} ?i wdt:P31 ?t . ?t rdfs:label ?l . FILTER(LANG(?l) = "en") }`,
  area: `SELECT ?i (MAX(?a) AS ?km) WHERE { ${KNOWN(25)} ?i wdt:P2046 ?a } GROUP BY ?i`,
  // other names people type: 'NYC', 'JFK', 'Salonica'
  also: `SELECT ?i (GROUP_CONCAT(DISTINCT ?a; separator="|") AS ?names) WHERE { ${KNOWN(70)} ?i skos:altLabel ?a . FILTER(LANG(?a) = "en") } GROUP BY ?i`,
  alsoGreece: `SELECT ?i (GROUP_CONCAT(DISTINCT ?a; separator="|") AS ?names) WHERE { ?i wdt:P17 wd:Q41 . ${KNOWN(12, 70)} ?i skos:altLabel ?a . FILTER(LANG(?a) = "en") } GROUP BY ?i`,
  // the state of a town, where many towns have the same name: United States, Canada, Australia
  states: `SELECT ?i (SAMPLE(?l) AS ?state) WHERE { ${KNOWN(25)} VALUES ?c { wd:Q30 wd:Q16 wd:Q408 } ?i wdt:P17 ?c . ?i wdt:P131+ ?s . ?s wdt:P31 ?k . VALUES ?k { wd:Q35657 wd:Q11828004 wd:Q5852411 wd:Q9357527 } ?s rdfs:label ?l . FILTER(LANG(?l) = "en") } GROUP BY ?i`,
}
const PREFIXES = 'PREFIX wdt: <http://www.wikidata.org/prop/direct/> PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wikibase: <http://wikiba.se/ontology#> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> PREFIX skos: <http://www.w3.org/2004/02/skos/core#> '
for (const [name, query] of Object.entries(QUESTIONS)) {
  const file = path.join(folder, `${name}.csv`)
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8').startsWith(name === 'labels' ? 't,' : 'i,')) continue
  for (let tries = 0; ; tries++) {
    const answer = await fetch('https://qlever.dev/api/wikidata', { method: 'POST', headers: { accept: 'text/csv', 'user-agent': 'map-kit-test/1.0', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ query: PREFIXES + query }) })
    if (answer.ok) { fs.writeFileSync(file, await answer.text()); break }
    if (answer.status !== 429 || tries > 20) throw new Error(`${name}: ${answer.status} ${(await answer.text()).slice(0, 300)}`)
    const pause = +/retry in (\d+)s/.exec(await answer.text())?.[1] || 30
    console.log(`${name}: a pause of ${pause} s, as the service asks`)
    await new Promise((go) => setTimeout(go, (pause + 1) * 1000))
  }
  console.log(`${name}: ${(fs.statSync(file).size / 1e6).toFixed(1)} MB`)
}

// how far the map must open for a country: the box around its main land, from Natural Earth (public domain)
const lands = path.join(folder, 'countries.json')
if (!fs.existsSync(lands)) fs.writeFileSync(lands, await (await fetch('https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson')).text())
const boxes = Object.fromEntries(JSON.parse(fs.readFileSync(lands, 'utf8')).features.map(({ properties: { ISO_A2_EH: code }, geometry: g }) => {
  const box = (ring) => [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))]
  const rings = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(([ring]) => box(ring)).sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1])), far = code === 'MY' ? 6 : 3.5
  let [w, s, e, n] = rings.shift()
  for (let again = true; again;) { again = false; for (const [i, [a, b, c, d]] of rings.entries()) if (Math.max(a - e, w - c, b - n, s - d) < far) { [w, s, e, n] = [Math.min(w, a), Math.min(s, b), Math.max(e, c), Math.max(n, d)]; rings.splice(i, 1); again = true; break } }
  return [code, [w, s, e, n].map((v) => +v.toFixed(1)).join(',')]
}))

/** The rows of a table with commas, quotes and all */
function table(name) {
  const text = fs.readFileSync(path.join(folder, `${name}.csv`), 'utf8'), rows = []
  let row = [], field = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c !== '"') field += c; else if (text[i + 1] === '"') { field += c; i++ } else quoted = false } else if (c === '"') quoted = true
    else if (c === ',' || c === '\n') { row.push(field.replace(/\r$/, '')); field = ''; if (c === '\n') { rows.push(row); row = [] } } else field += c
  }
  const [head, ...rest] = rows
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])))
}
const last = (url = '') => url.split('/').pop()

// ── what a thing is, by the words Wikidata has for it: the first rule that fits one of them counts ──
const NEVER = /battle|\bsiege|\bwars?\b(?! memorial| museum)|military (operation|campaign)|massacre|\battack|bombing|murder|assassination|accident|\bcrash|disaster|earthquake|eruption|explosion|shooting|hostage|rebellion|offensive|treaty|conclave|election|\bedition|\bevent\b(?! venue)|eclipse|outbreak|season|championship|grand prix|language|dialect|lunar|impact crater|\bmons\b|\bmare\b|planitia|destroyer|cruiser|battleship|u-boat|aircraft carrier|shipwreck|historical country|geography of|^(international |land )?border$|boundary|diplomatic|time zone|concentration camp|archaeological culture|conflagration|airstrike|genocide|protest|\bfault\b|ecoregion|asteroid|martian|crater on|cadastral municipality/
const GONE = /^former|abolished|former (entity|settlement|municipality|freguesia|administrative)/ // counts for small places only: Rome, too, once was a municipality of another kind
const RULES = [
  ['country', /^(sovereign state|country|island country|island nation|landlocked country|constituent country.*|microstate)$/],
  ['volcano', /volcano/], ['mountain', /^(mountain|summit|peak|hill|sacred mountain|two-thousander|eight-thousander|four-thousander|highest point)$/],
  ['sea', /^(sea|ocean|marginal sea|gulf|bay|strait)$/],
  ['region', /metropolitan (city|municipality|area)/],
  ['settlement', /^(city|big city|metropolis|megacity|national capital|capital city|capital|largest city|port city|town|city or town|municipality)$|^(city|town|municipality|commune|comune|urban municipality) (in|of) |^municipality with/],
  ['ruins', /archaeological (site|park)|amphitheatre|necropolis|pyramid/], ['museum', /museum|art gallery|pinacotheca/],
  ['train', /railway station|central station|union station|train station|dead-end|interchange station|junction station|terminus|S-Bahn station/i],
  ['metro', /metro station|underground station|subway station|U-Bahn station|station located|elevated station|light railway station/i],
  ['airport', /airport|commercial traffic aerodrome|aeroport/],
  ['nationalpark', /national (nature )?park/],
  ['neighbourhood', /neighbou?rhood|^quarter|quarter of|suburb|area of london|^borough of (berlin|hamburg|new york|london)|^district of (berlin|hamburg|vienna|paris|munich)|stadtteil|old town|^barrio|^ortsteil|historic district|arrondissement of (paris|lyon|marseille)|city district/],
  ['settlement', /\b(city|cities|town|towns|metropolis|megacity|municipality|commune|comune|village|settlement|locality|capital|county seat|human settlement|ortschaft|freguesia|census-designated place|big city|borough|township|port settlement|spa|resort|frazione|kecamatan|populated place|hamlet|parish seat|bashkia|einheitsgemeinde|ortsgemeinde|market municipality|unincorporated community|urban area|rural municipality|imada|civil parish|commune of .*)\b(?!.*(hall|gate|palace|wall|park|museum))/i],
  ['region', /^(u\.s\. state|state of|province|region of|region$|federated state|autonomous community|autonomous region|oblast|prefecture|canton of switzerland|department of france|county of|federal subject|governorate|voivodeship|ceremonial county|state$|union territory|emirate|historical region|cultural region|natural region|peninsula|historical province|administrative region|dependent territory|overseas|special administrative region|territory)/i],
  ['islands', /archipelago|island group|group of islands/], ['island', /island|atoll|islet|\bisle\b/],
  ['volcano', /volcano/], ['mountains', /mountain range|mountain chain|massif|mountain system/], ['mountain', /mountain(?! pass)|summit|\bpeak|two-thousander|\bhill\b|eight-thousander|four-thousander/],
  ['waterfall', /waterfall/], ['lake', /\blake|reservoir|lagoon|\bloch\b/], ['river', /river|stream|watercourse|main stem/],
  ['sea', /\bsea$|marginal sea|ocean|gulf|\bbay|strait|fjord|\bbight|\bsound\b|channel$/], ['beach', /beach/], ['cape', /\bcape\b|headland/],
  ['stadium', /stadium|football venue|football pitch|sports venue|arena|baseball venue|rugby|cricket (field|ground)|racing track|street circuit|race ?course|tennis venue|velodrome|ice rink/],
  ['zoo', /\bzoo\b|aquarium/], ['theme', /amusement park|theme park|water park/],
  ['university', /universit|college|academy|conservatory|grande école|higher education|institute of technology|business school|engineering school/],
  ['opera', /opera house|concert hall|music venue/], ['theatre', /theat(re|er)|cinema|performing arts|cultural cent(er|re)/],
  ['castle', /castle|château|fortress|\bfort\b|citadel|fortification|alcázar|kremlin/], ['palace', /palace|palazzo|official residence|royal residence|english country house|mansion|villa\b/],
  ['cathedral', /cathedral|minor basilica/], ['church', /church|chapel|basilica/], ['mosque', /mosque/], ['monastery', /monastery|abbey|convent|priory/], ['synagogue', /synagogue/], ['temple', /temple|shrine|\bwat\b|pagoda|madrasa|stupa/],
  ['ruins', /archaeolog|ruin|ancient|polis\b|pyramid|necropolis|tomb|mausoleum|hypogeum|roman (city|bridge|structure|theatre|amphitheatre)|castrum|\btell\b|megalith|prehistoric|rock-cut/],
  ['bridge', /bridge|viaduct|aqueduct/], ['square', /\bsquare\b|plaza|piazza/], ['street', /street|avenue|boulevard|thoroughfare|promenade|pedestrian zone/],
  ['skyscraper', /skyscraper|tower block/], ['tower', /tower|lighthouse/], ['monument', /monument|memorial|statue|sculpture|triumphal arch|city gate|fountain|obelisk|colossal/],
  ['garden', /botanical garden|\bgarden/], ['park', /urban park|\bpark\b|nature reserve|protected area|natura 2000|biosphere reserve|forest/], ['cemetery', /cemetery/],
  ['cave', /\bcave/], ['valley', /valley|canyon|gorge|plain$|plateau|depression/], ['pass', /mountain pass/], ['desert', /desert/], ['glacier', /glacier/], ['rock', /rock formation|cliff/],
  ['shopping', /shopping (center|centre|mall)|department store|market hall|bazaar/], ['hotel', /hotel|casino/], ['hospital', /hospital/], ['library', /library/], ['dam', /\bdam\b|hydroelectric/], ['port', /^(sea)?port$|harbou?r|ferry/], ['observatory', /observatory/],
  ['government', /parliament building|capitol building|city hall|rathaus|building of public administration|courthouse/], ['ski', /ski resort/], ['spaceport', /spaceport/],
  ['landmark', /architectural (landmark|heritage|ensemble)|cultural (property|heritage)|heritage site|world heritage|tourist|^building$|building complex|office building|built structure|historic (site|building)|convention cent|landmark|exhibition/],
]
const AREAS = new Set(['country', 'region', 'settlement', 'neighbourhood', 'island', 'islands'])
const TOWNS = new Set(['museum', 'airport', 'train', 'metro', 'stadium', 'zoo', 'theme', 'university', 'opera', 'theatre', 'castle', 'palace', 'cathedral', 'church', 'mosque', 'monastery', 'synagogue', 'temple', 'ruins', 'bridge', 'square', 'street', 'skyscraper', 'tower', 'monument', 'garden', 'park', 'cemetery', 'shopping', 'hotel', 'hospital', 'library', 'port', 'observatory', 'government', 'landmark', 'neighbourhood', 'beach'])

const word = Object.fromEntries(table('labels').map((r) => [last(r.t), r.l])), kindsOf = {}
for (const r of table('types25')) (kindsOf[r.i] ??= []).push(last(r.t))
const km2 = Object.fromEntries(table('area').map((r) => [r.i, +r.km || 0])), stateOf = Object.fromEntries(table('states').map((r) => [r.i, r.state]))
const also = Object.fromEntries([...table('also'), ...table('alsoGreece')].map((r) => [r.i, r.names.split('|')]))
const number = (v) => (Number.isFinite(+v) ? +v : 0), clip = (v) => Math.min(1, Math.max(0, v))
const LETTERS = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\d\s'’`´.,()\-–/&!:]+$/u

// countries are called as people call them: China, not People's Republic of China
const says = (lang) => new Intl.DisplayNames([lang], { type: 'region', fallback: 'none' }), [english, greek] = [says('en'), says('el')], codeOf = {}
for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) { const code = String.fromCharCode(a, b), name = english.of(code); if (name && !(name in codeOf)) codeOf[name] = code }
const NAMES_OF_OURS = { Q208319: 'Hydra' }

const all = []
for (const r of [...table('places25'), ...table('sights12')]) {
  const words = (kindsOf[r.i] ?? (r.types ?? '').split(' ').map(last)).map((t) => word[t]).filter(Boolean)
  if (!words.length || words.some((w) => NEVER.test(w.toLowerCase())) || (number(r.people) < 50000 && words.some((w) => GONE.test(w)))) continue
  if (kindsOf[r.i] && !r.land && codeOf[r.name]) r.land = codeOf[r.name]
  if (NAMES_OF_OURS[last(r.i)]) r.name = NAMES_OF_OURS[last(r.i)]
  let kind = RULES.find(([, fits]) => words.some((w) => fits.test(w)))?.[0]
  const [lon, lat] = r.p.replace(/[^\d. -]/g, '').trim().split(' ').map(Number), links = +r.links, people = number(r.people)
  if (kind === 'settlement' && !people && words.some((w) => /ancient|polis$|archaeolog|ruin/.test(w))) kind = 'ruins'
  if (!kind || !Number.isFinite(lat) || Math.abs(lat) > 85 || !LETTERS.test(r.name)) continue
  if (kind === 'settlement' && !people && links < 40 && r.land !== 'GR') continue // nothing says how large it is
  if (kind === 'mountain' && /conference|summit$/i.test(r.name)) continue
  if (r.ended && !['ruins', 'castle', 'monastery', 'temple', 'church', 'palace'].includes(kind)) continue
  if (!r.land && !['sea', 'mountains', 'river', 'desert', 'islands', 'island', 'mountain', 'lake', 'region'].includes(kind)) continue
  // how well known it is: by the languages that write about it, for towns also by how many people live there
  const fame = clip(Math.log(links / 10) / Math.log(36)), size = clip((Math.log10(Math.max(people, 1)) - 3.3) / 3.9)
  const weight = kind === 'country' ? 0.3 + 0.55 * fame : kind === 'settlement' ? (fame + size) / 2 : ['region', 'river'].includes(kind) ? fame * 0.7 : fame * 0.9
  const enough = r.land === 'GR' || r.land === 'CY' ? true : kind === 'settlement' ? people >= 12000 || links >= 90 : kind === 'region' ? links >= 45 && (people > 300000 || !/ (County|Parish|Township)$/.test(r.name)) : kind === 'metro' ? links >= 14 : kind === 'river' ? links >= 35 : links >= 15
  if (!enough) continue
  if (kind === 'country' && english.of(r.land || 'ZZ')) { if (r.name !== english.of(r.land)) (also[r.i] ??= []).unshift(r.name); r.name = english.of(r.land); r.greek = greek.of(r.land); r.native = '' }
  all.push({ q: last(r.i), name: r.name, greek: r.greek, native: r.native, kind, land: r.land, lon, lat, links, people, weight, osm: r.rel ? `R${r.rel}` : r.way ? `W${r.way}` : r.node ? `N${r.node}` : '', km2: km2[r.i] ?? 0, state: stateOf[r.i], also: also[r.i] })
}

// ── the town a sight belongs to: a large one a little away counts more than a small one next to it ──
const towns = all.filter((p) => p.kind === 'settlement' && p.people > 15000), cells = new Map(), cell = (lon, lat) => `${Math.floor(lon * 2)} ${Math.floor(lat * 2)}`
for (const t of towns) { const k = cell(t.lon, t.lat); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t) }
const away = (a, b) => Math.hypot((a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180), a.lat - b.lat) * 111.3
const townOf = (p) => {
  let best = null, most = 0
  for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (const t of cells.get(cell(p.lon + x / 2, p.lat + y / 2)) ?? []) {
    const far = away(p, t), pull = t.people / (far + 1.5) ** 2
    if (t.land === p.land && t !== p && far < 6 + Math.sqrt(t.people) / 45 && pull > most) [best, most] = [t, pull]
  }
  return best
}
const greekState = Object.fromEntries(all.filter((p) => p.kind === 'region' && p.greek).map((p) => [p.name, p.greek]))
const zoomOf = (p) => { // how near the map goes so that all of an area is seen: from its size, or from its people
  const width = Math.sqrt(p.km2 || (p.people ? p.people / 2500 : 4))
  return Math.min(15, Math.max(3, Math.log2((40075 * Math.cos((p.lat * Math.PI) / 180) * 1.3) / (1.5 * Math.max(width, 1.2)))))
}
// one entry for each name at one point: the best known
all.sort((a, b) => b.weight - a.weight)
const near = new Map(), list = all.filter((p) => { const k = `${p.name}|${p.land}`, had = near.get(k) ?? []; if (had.some((q) => away(p, q) < (AREAS.has(p.kind) ? 40 : 3))) return false; near.set(k, [...had, p]); return true })
const plain = (t = '') => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), safe = (t = '') => t.replace(/[\t\n\\`]/g, ' ').trim()
const nations = new Set(list.filter((p) => p.kind === 'country').map((p) => p.name))
const lines = list.filter((p) => p.kind === 'country' || p.land || !nations.has(p.name)).map((p) => {
  const town = TOWNS.has(p.kind) ? townOf(p) : null, state = p.kind === 'settlement' || !town ? p.state : ''
  const zoom = p.kind === 'country' && boxes[p.land] ? boxes[p.land] : AREAS.has(p.kind) ? Math.round(zoomOf(p) * 10) : ''
  // up to five other names, short ones like NYC and JFK first, none that only says the same with more words
  const said = plain(p.name).split(/[^\p{L}\d]+/u), others = [...new Set((p.also ?? []).flatMap((n) => [/\(([A-Z]{2,4})\)/.exec(n)?.[1], n]).filter(Boolean))].filter((n) => LETTERS.test(n) && n.length < 24 && n.length > 1 && n.split(' ').length < 4 && !said.every((w) => plain(n).split(/[^\p{L}\d]+/u).includes(w)) && !plain(p.name).startsWith(plain(n))).sort((a, b) => /^[A-Z]{2,4}$/.test(b) - /^[A-Z]{2,4}$/.test(a)).slice(0, 5)
  const native = p.native && plain(p.native) !== plain(p.name) && p.native !== p.greek && LETTERS.test(p.native) && p.native.length < 60 ? p.native : ''
  return [safe(p.name), p.greek && p.greek !== p.name ? safe(p.greek) : '', safe(native), p.kind, p.land, p.lon.toFixed(4), p.lat.toFixed(4), Math.round(p.weight * 99), p.osm, p.q.slice(1), zoom, safe(town?.name ?? (state === p.name ? '' : state) ?? ''), safe(town ? (town.greek && town.greek !== town.name ? town.greek : '') : (greekState[state] ?? '')), safe(others.join('|'))].join('\t').trimEnd()
})
fs.writeFileSync(out, zlib.gzipSync(lines.join('\n'), { level: 9 }))
const count = {}
for (const p of list) count[p.kind] = (count[p.kind] ?? 0) + 1
console.log(`${list.length} places, ${(lines.join('\n').length / 1e6).toFixed(1)} MB, packed ${(fs.statSync(out).size / 1e6).toFixed(2)} MB`)
console.log(Object.entries(count).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', '))
