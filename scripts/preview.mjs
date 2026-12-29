// Makes preview/index.html: the page of docs/ with everything of this package beside it, so that it opens as a plain
// file, before anything is online. A page that is a file may not fetch other files, so they come as scripts.
import fs from 'node:fs'

const root = new URL('../', import.meta.url)
const out = new URL('preview/', root)
const read = (path, kind) => fs.readFileSync(new URL(path, root), kind)
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(new URL('landmarks/', out), { recursive: true })

const list = read('landmarks/index.json', 'utf8')
const script = (files) => `Object.assign(FILES, ${JSON.stringify(files)})\n`
const picture = (path) => fs.existsSync(new URL(path, root)) && read(path).toString('base64')
for (const { id } of JSON.parse(list)) {
  const files = { [`models/${id}.json`]: read(`landmarks/models/${id}.json`, 'utf8') }
  for (const end of ['', '-dark']) {
    for (const path of [`badges/${id}${end}.webp`, `drawings/${id}${end}.png`])
      files[path] = picture(`landmarks/${path}`)
  }
  fs.writeFileSync(new URL(`landmarks/${id}.js`, out), script(files))
}
fs.writeFileSync(
  new URL('files.js', out),
  `const FILES = ${JSON.stringify({ 'index.json': list, 'houses.json': read('landmarks/houses.json', 'utf8') })}
const scripts = {}
const load = (id) => (scripts[id] ??= new Promise((done) => document.head.append(Object.assign(document.createElement('script'), { src: 'landmarks/' + id + '.js', onload: done, onerror: done }))))
window.localLandmarks = {
  url: '/',
  async fetch(address) {
    const path = address.slice(1)
    if (!(path in FILES)) await load(path.match(/([a-z0-9]+)(-dark)?\\.\\w+$/)[1])
    const file = FILES[path]
    if (!file) return new Response('', { status: 404 })
    return new Response(path.endsWith('.json') ? file : Uint8Array.from(atob(file), (letter) => letter.charCodeAt(0)))
  },
}
`,
)
fs.copyFileSync(new URL('dist/humanlike-maps.min.js', root), new URL('humanlike-maps.min.js', out))
fs.copyFileSync(new URL('docs/logo.png', root), new URL('logo.png', out))
const page = read('docs/index.html', 'utf8')
  .replace('</head>', '  <style>\n      body {\n        padding: 0;\n      }\n    </style>\n  </head>')
  .replace(
    /<script src="[^"]*humanlike-maps[^"]*"><\/script>/,
    '<script src="humanlike-maps.min.js"></script>\n    <script src="files.js"></script>',
  )
fs.writeFileSync(new URL('index.html', out), page)
console.log('preview/index.html')
