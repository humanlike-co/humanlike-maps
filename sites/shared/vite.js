// One set-up for both sites. The result also opens as a file (double click), so it is one plain script, not a module.
import fs from 'node:fs'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'

const at = (path) => fileURLToPath(new URL(path, import.meta.url))
const plainScript = {
  name: 'plain-script',
  enforce: 'post',
  transformIndexHtml: {
    order: 'post',
    handler: (html) => html.replace(/<script type="module" crossorigin/g, '<script defer').replace(/(<link rel="stylesheet") crossorigin/g, '$1'),
  },
}

/** What a public site needs beside the map, from shared/papers: sources and privacy, licences, the rules for the server. */
const papers = (name, address, env) => {
  const google = name.startsWith('google'), link = (url, word) => `<a href="${url}">${word}</a>`, own = env.VITE_SATELLITE && new URL(env.VITE_SATELLITE.replace(/[{}]/g, ''))
  const words = {
    address, own: own ? ` ${own.origin}` : '', Company: google ? 'Google' : 'Apple',
    contact: env.VITE_CONTACT ? `<p>Contact: ${link(`mailto:${env.VITE_CONTACT}`, env.VITE_CONTACT)}</p>` : '',
    satellite: own ? own.host : `${link('https://versatiles.org/privacy/', 'VersaTiles')}, in the United States ${link('https://www.usgs.gov/office-of-the-director/privacy-policies', 'USGS')}`,
    pictures: own ? (env.VITE_SATELLITE_CREDIT ?? own.host) : `${link('https://versatiles.org/sources/', 'the sources of VersaTiles')}, in the United States ${link('https://www.usgs.gov', 'USGS')}`,
    letters: google ? ` Letters: ${link('./licences/google-sans-flex.txt', 'Google Sans Flex')} and ${link('./licences/roboto.txt', 'Roboto')}.` : '',
  }
  const fill = (text) => text.replace(/\{\{(\w+)\}\}/g, (_, word) => words[word])
  const files = () => fs.readdirSync(at('./papers/'), { recursive: true }).filter((file) => /\.\w+$|_headers$/.test(file) && (google || !/roboto|google-sans/.test(file)))
  const read = (file) => (/html$|_headers$/.test(file) ? fill(fs.readFileSync(at(`./papers/${file}`), 'utf8')) : fs.readFileSync(at(`./papers/${file}`)))
  return {
    name: 'papers',
    transformIndexHtml: { order: 'pre', handler: fill },
    generateBundle() { for (const file of files()) this.emitFile({ type: 'asset', fileName: file, source: read(file) }) },
    configureServer({ middlewares }) {
      middlewares.use((ask, answer, next) => {
        const file = decodeURI(ask.url.split(/[?#]/)[0]).slice(1)
        if (!files().includes(file)) return next()
        answer.setHeader('Content-Type', { html: 'text/html; charset=utf-8', png: 'image/png' }[file.split('.').pop()] ?? 'text/plain; charset=utf-8')
        answer.end(read(file))
      })
    },
  }
}

/** The list of well-known places for the suggestions, cut into parts by the first two or three letters of every word of a name. */
const places = () => {
  const plain = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ς/g, 'σ'), wordsOf = (t) => plain(t).split(/[\s\-–(),/.'’´`&:!]+/).filter(Boolean)
  const partName = (letters) => letters.replace(/[^a-z\d]/g, (c) => `_${c.codePointAt(0).toString(16)}`)
  // words in very many names lead to a place only when they come first, or when all the world knows it
  const COMMON = new Set("the of and de la le el les los las du des di del della do da al en in on am an der die das und sur sous upon st saint san santa sankt agios agia museum national park airport international station university river lake mount mountain island islands church cathedral castle palace bridge temple tower square street stadium city central north south east west new old county country commune municipality republic state district province region prefecture department metropolitan royal grand great little town village hill hills beach bay park garden gardens house building center centre hotel hall college school academy institute library theatre theater opera arena field ground line memorial monument mosque abbey monastery fort port square μουσειο σταθμοσ αεροδρομιο νησι λιμνη ποταμοσ οροσ ορη βουνα κομητεια πανεπιστημιο εθνικο παρκο δημοκρατια επαρχια περιφερεια δημοσ νομοσ πολη πολιτεια γεφυρα ναοσ καθεδρικοσ εκκλησια μονη πυργοσ παλατι καστρο πλατεια σταδιο βιβλιοθηκη θεατρο κολπο κολποσ θαλασσα ηφαιστειο κρατησ διεθνησ διεθνεσ αρχαιο αρχαιολογικο των του τησ τησ και αγιοσ αγια".split(' '))
  const SPLIT = 1200 // a longer list is cut again by the third letter
  let files
  const cut = () => {
    if (files) return files
    const rows = zlib.gunzipSync(fs.readFileSync(at('./places.tsv.gz'))).toString().replaceAll('${', '').split('\n') // the best known come first
    const lists = new Map(), put = (key, row, most) => { const list = lists.get(key) ?? []; if (list.length < most && list.at(-1) !== row) { list.push(row); lists.set(key, list) } }
    for (const row of rows) {
      const [name, greek, native, , , , , weight, , , , , , also = ''] = row.split('\t'), keys = new Set()
      for (const n of [name, greek, native, ...also.split('|')]) wordsOf(n).forEach((w, i) => { if (!i || +weight > 60 || (!COMMON.has(w) && w.length > 1)) for (const l of [1, 2, 3]) if (w.length >= l) keys.add(w.slice(0, l)) })
      for (const key of keys) put(key, row, key.length === 1 ? 60 : Infinity)
    }
    // a list with few places stands in the file of the letters before it: 'pz' in p.js, 'sab' in sa.js
    const say = (key, list, deeper = '') => `placeList(${JSON.stringify(key)},\`${list.join('\n')}\`${deeper ? `,${JSON.stringify(deeper)}` : ''})`
    const text = new Map(), keys = [...lists.keys()].sort((a, b) => a.length - b.length)
    for (const key of keys) {
      const list = lists.get(key), split = key.length === 2 && list.length > SPLIT
      if (key.length === 3 && !(lists.get(key.slice(0, 2)).length > SPLIT)) continue // all of them are in the list of two letters
      const line = say(key, split ? list.slice(0, 400) : list, split ? keys.filter((k) => k.length === 3 && k.startsWith(key)).map((k) => k[2]).join('') : '')
      const home = key.length > 1 && list.length < 60 ? key.slice(0, -1) : key, file = text.has(home) ? home : key.length > 2 ? key : home
      text.set(file, [...(text.get(file) ?? []), line])
    }
    files = new Map([...text].map(([key, lines]) => [`places/${partName(key)}.js`, lines.join('\n')]))
    files.set('places/all.js', say('', [[...text.keys()].join(' ')]))
    return files
  }
  return {
    name: 'places',
    generateBundle() { for (const [fileName, source] of cut()) this.emitFile({ type: 'asset', fileName, source }) },
    configureServer({ middlewares }) {
      middlewares.use((ask, answer, next) => {
        const source = cut().get(decodeURI(ask.url.split(/[?#]/)[0]).slice(1))
        if (!source) return next()
        answer.setHeader('Content-Type', 'text/javascript; charset=utf-8')
        answer.end(source)
      })
    },
  }
}

export const site = (name, port, address) => {
  const root = at(`../${name}/`), envDir = at('..')
  return defineConfig(({ command, mode }) => ({
    root,
    base: './',
    envDir,
    // both sites can run side by side, each with prepared packages of its own
    cacheDir: at(`../node_modules/.vite/${name}/`),
    optimizeDeps: { include: ['maplibre-gl', 'uqr'] },
    plugins: [papers(name, address, loadEnv(mode, envDir)), places(), ...(command === 'build' ? [plainScript] : [])],
    server: { host: '127.0.0.1', port, strictPort: true, fs: { allow: ['..'] } },
    preview: { host: '127.0.0.1', port, strictPort: true },
    build: {
      outDir: at(`../dist/${name}/`),
      emptyOutDir: true,
      target: 'es2023',
      assetsInlineLimit: 0,
      modulePreload: false,
      cssCodeSplit: false, // one stylesheet of its own, so the page never shows without it
      chunkSizeWarningLimit: 2500,
      rolldownOptions: { output: { format: 'iife', entryFileNames: 'site.js', assetFileNames: 'files/[name][extname]' } },
    },
  }))
}
