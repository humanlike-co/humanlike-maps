// The built sites on a server of this computer, with the same rules as online: what a page may load, from its _headers.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '../dist')
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2', json: 'application/json', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', txt: 'text/plain' }

// a page of someone else, with a map in it: home/outside?/google-style/#@37.97,23.72,15z with the # written as %23
const outside = (src) => `<!doctype html><title>Outside</title><body><h1>A page of someone else</h1><iframe src="${src}" width="600" height="450" frameBorder="0" title="Map"></iframe><p style="height:3000px">Text</p></body>`

/** { home: 'http://127.0.0.1:…', close() }: the sites stand at home/apple-style/ and home/google-style/ */
export async function serve() {
  const rules = Object.fromEntries(fs.readdirSync(dist).map((site) => [site, fs.readFileSync(path.join(dist, site, '_headers'), 'utf8').match(/Content-Security-Policy: (.+)/)[1]]))
  const server = http.createServer((ask, answer) => {
    const { pathname, search } = new URL(ask.url, 'http://x')
    if (pathname === '/outside') { answer.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); answer.end(outside(decodeURIComponent(search.slice(1)))); return }
    const file = path.join(dist, decodeURIComponent(pathname), pathname.endsWith('/') ? 'index.html' : ''), rule = rules[pathname.split('/')[1]]
    fs.readFile(file, (e, data) => { answer.writeHead(e ? 404 : 200, { 'content-type': `${TYPES[file.split('.').pop()] ?? 'application/octet-stream'}; charset=utf-8`, ...(rule && { 'content-security-policy': rule }) }); answer.end(data) })
  }).listen(0, '127.0.0.1')
  await new Promise((go) => server.once('listening', go))
  return { home: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }
}
