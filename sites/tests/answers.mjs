// The free services get each question once: their answers are kept in answers.json.gz and given again in every test.
//   node tests/answers.mjs tests/out/missing-*.json      asks what was missing, one question at a time for each service
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'answers.json.gz')
const SERVICES = /^https:\/\/(nominatim\.openstreetmap\.org|routing\.openstreetmap\.de|valhalla1\.openstreetmap\.de|[a-z-]+\.open-meteo\.com|api\.panoramax\.xyz\/api\/search|[a-z]+\.wikipedia\.org\/(w\/api|api)|commons\.wikimedia\.org\/w\/api|www\.wikidata\.org\/w\/api)/
// only what the sites read is kept: what a stranger's camera wrote into a photo and the e-mail addresses of shops have no place here
const pick = (o = {}, names) => Object.fromEntries(names.filter((n) => o[n] !== undefined).map((n) => [n, o[n]]))
const photo = (f) => ({ ...pick(f, ['id', 'type', 'geometry']), links: f.links?.filter((l) => /^(prev|next)$/.test(l.rel)).map((l) => pick(l, ['rel', 'id'])), assets: Object.fromEntries(['sd', 'hd'].filter((k) => f.assets?.[k]).map((k) => [k, { href: f.assets[k].href }])), properties: { ...pick(f.properties, ['datetime', 'license', 'view:azimuth', 'geovisio:producer']), 'pers:interior_orientation': pick(f.properties?.['pers:interior_orientation'], ['field_of_view']) } })
const less = (v) => (Array.isArray(v) ? v.map(less) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !/e-?mail/i.test(k)).map(([k, x]) => [k, k === 'extmetadata' ? pick(x, ['Artist', 'LicenseShortName', 'DateTimeOriginal']) : less(x)])) : v)
const slim = (text) => {
  let all
  try { all = JSON.parse(text) } catch { return text }
  if (Array.isArray(all?.features) && all.features[0]?.assets) all = { features: all.features.map(photo) }
  return JSON.stringify(less(all))
}
let kept
const read = () => (kept ??= fs.existsSync(FILE) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(FILE))) : {})

/** What the file holds for a question: null when nothing is recorded, undefined when nobody there is one of the services */
export const recorded = (url, body) => (SERVICES.test(url) ? read()[body ? `${url} ${body}` : url] ?? null : undefined)

/** Answers the questions of a page from the file; what is not there goes to `missing` and is asked for real, or with `strict` refused */
// `spoil` is put behind every word of every answer, and in the place of every website; `lose` says which questions get no answer
export async function replay(page, { missing = new Set(), strict = false, picture, spoil, lose } = {}) {
  const known = read(), KEEP = /^(type|osm_\w+|category|class|addresstype|geometry|shape|mime|thumburl|descriptionurl|url|canonicalurl|fullurl|href|rel|id|wikidata|modifier|mode|units|lat|lon|time|datetime|code|status)$/
  const evil = (v, k = '') => (typeof v === 'string' ? (KEEP.test(k) ? v : /website|^url$/.test(k) ? 'javascript:hacked=1' : v + spoil) : Array.isArray(v) ? v.map((x) => evil(x, k)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([n, x]) => [n, evil(x, n)])) : v)
  const spoiled = (body) => { try { return JSON.stringify(evil(JSON.parse(body))) } catch { return body } }
  await page.setRequestInterception(true)
  page.on('request', (r) => {
    const url = r.url(), key = r.postData() ? `${url} ${r.postData()}` : url
    if (lose?.(url)) return r.abort('failed')
    if (picture && /^https:\/\/(upload\.wikimedia\.org|commons\.wikimedia\.org\/wiki\/Special)/.test(url)) return r.respond({ status: 200, contentType: 'image/jpeg', headers: { 'access-control-allow-origin': '*' }, body: picture })
    if (!SERVICES.test(url) || r.method() === 'OPTIONS') return r.continue()
    const a = known[key]
    if (a) return r.respond({ status: a.status, contentType: a.type, headers: { 'access-control-allow-origin': '*' }, body: spoil ? spoiled(a.body) : a.body })
    missing.add(key)
    return strict ? r.abort() : r.continue()
  })
  return missing
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const known = read(), wanted = [...new Set(process.argv.slice(2).flatMap((f) => JSON.parse(fs.readFileSync(f, 'utf8'))))].filter((u) => !known[u])
  const lanes = Object.groupBy(wanted, (u) => new URL(u.split(' ')[0]).host)
  await Promise.all(Object.entries(lanes).map(async ([host, urls]) => {
    for (const u of urls) {
      const [url, ...post] = u.split(' '), body = post.join(' ')
      let a, text
      for (let again = 0; again < 4; again++) {
        a = await fetch(url, { headers: { 'user-agent': 'map-kit-test/1.0', ...(body && { 'content-type': 'application/json' }) }, ...(body && { method: 'POST', body }), signal: AbortSignal.timeout(25000) }).catch((e) => ({ status: 0, text: () => e.message, headers: new Headers() }))
        text = await a.text()
        if (a.status !== 429 && !/too.busy/.test(text)) break
        await new Promise((go) => setTimeout(go, 25000)) // the service asks for a pause
      }
      if ((a.status === 200 && !/^\{"error"/.test(text)) || a.status === 400) known[u] = { status: a.status, type: a.headers.get('content-type') ?? 'application/json', body: slim(text) }
      else console.log(`${host}: ${a.status} ${text.slice(0, 100)}`)
      await new Promise((go) => setTimeout(go, /wiki/.test(host) ? 6500 : 1300 /* Wikipedia: ten a minute */))
    }
  }))
  fs.writeFileSync(FILE, zlib.gzipSync(JSON.stringify(known), { level: 9 }))
  console.log(`${Object.keys(known).length} answers, ${wanted.filter((u) => !known[u]).length} still missing, ${(fs.statSync(FILE).size / 1e6).toFixed(1)} MB`)
}
