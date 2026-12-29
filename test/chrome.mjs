// A small server for the files of this folder, and an empty Chrome that opens them.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const root = fileURLToPath(new URL('..', import.meta.url))
const TYPES = {
  html: 'text/html',
  js: 'text/javascript',
  mjs: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
  webp: 'image/webp',
  png: 'image/png',
}

export async function serve() {
  const server = http.createServer((request, answer) => {
    const file = path.join(root, decodeURIComponent(new URL(request.url, 'http://x').pathname))
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory())
      return answer.writeHead(404).end()
    answer.writeHead(200, { 'content-type': TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream' })
    fs.createReadStream(file).pipe(answer)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return { address: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }
}

/** The Chrome of this computer, or another one: CHROME=/path/to/chrome npm test */
const CHROME = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }
const mac = process.platform === 'darwin'
const GRAPHICS = mac
  ? ['--use-angle=metal']
  : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--disable-dev-shm-usage']

export const launch = () =>
  puppeteer.launch({
    ...CHROME,
    headless: true,
    protocolTimeout: 120000,
    args: [
      ...GRAPHICS,
      '--ignore-gpu-blocklist',
      '--hide-scrollbars',
      '--no-first-run',
      '--mute-audio',
      '--force-color-profile=srgb',
    ],
  })
