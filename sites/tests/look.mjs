// Takes pictures of the built sites in many states, to look at them.
// usage: node tests/look.mjs tests/scenes.json   (several machines share the scenes by $SHARD of $SHARDS)
// a scene: { name, site: 'apple' | 'google', width, height, scale, dark, touch, at: '#@37.97,23.72,15z', file: 'about.html', do: [[what, …]] }
//   ['wait', ms] ['js', 'code'] ['click', selector] ['type', selector, text] ['key', 'Enter'] ['hover', selector] ['right', x, y] ['tap', x, y] ['shot', name] ['print', name]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { replay } from './answers.mjs'
import { launch } from './chrome.mjs'
import { serve } from './serve.mjs'

const here = path.dirname(fileURLToPath(import.meta.url)), out = path.join(here, 'out')
const scenes = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).filter((_, i) => i % +(process.env.SHARDS ?? 1) === +(process.env.SHARD ?? 1) - 1)
const wait = (ms) => new Promise((go) => setTimeout(go, ms))
fs.mkdirSync(out, { recursive: true })
const missing = new Set()
const { home, close } = await serve()
const browser = await launch(['--lang=en-US', '--allow-file-access-from-files'])

async function run({ name, site, width = 1440, height = 900, scale, dark, touch, at = '', file = '', do: steps = [] }) {
  const context = await browser.createBrowserContext(), page = await context.newPage(), t = Date.now(), notes = []
  page.on('pageerror', (e) => notes.push(`ERROR ${e.message.slice(0, 200)}`))
  page.on('console', (m) => { if (/error|warn/.test(m.type()) && !/swiftshader|GPU stall|Failed to load resource|WebGL/i.test(m.text())) notes.push(`${m.type()} ${m.text().slice(0, 200)}`) })
  try {
    await replay(page, { missing })
    await page.setViewport({ width, height, deviceScaleFactor: scale ?? (touch ? 2 : 1), isMobile: !!touch, hasTouch: !!touch })
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }])
    const url = `${home}/${site}-style/${file}`
    await page.goto(url + at, { waitUntil: 'load' })
    for (let i = 0; !file && !(await page.evaluate('!!globalThis.app?.map.isStyleLoaded()')); i++) { if (i > 300) { notes.push('the map did not get ready'); break } await wait(100) }
    const picture = async (n) => { await page.screenshot({ path: path.join(out, `${n}.jpg`), type: 'jpeg', quality: 82 }) }
    let shots = 0
    for (const [what, ...a] of steps) {
      try {
        if (what === 'wait') await wait(a[0])
        else if (what === 'idle') await page.evaluate(() => app.settled(9000))
        else if (what === 'js') { const r = await page.evaluate(`(async () => { ${a[0]} })()`); if (r !== undefined) notes.push(`js → ${JSON.stringify(r).slice(0, 600)}`) }
        else if (what === 'click') await page.click(a[0])
        else if (what === 'type') { await page.click(a[0]); await page.keyboard.type(a[1], { delay: 40 }) }
        else if (what === 'key') await page.keyboard.press(a[0])
        else if (what === 'hover') await page.hover(a[0])
        else if (what === 'right') await page.mouse.click(a[0], a[1], { button: 'right' })
        else if (what === 'tap') await (touch ? page.touchscreen.tap(a[0], a[1]) : page.mouse.click(a[0], a[1]))
        else if (what === 'shot') { await picture(a[0]); shots++ }
        else if (what === 'print') { await page.emulateMediaType('print'); await wait(500); await page.screenshot({ path: path.join(out, `${a[0]}.jpg`), type: 'jpeg', quality: 82, fullPage: true }); await page.emulateMediaType('screen'); shots++ }
        else throw new Error('what?')
      } catch (e) { notes.push(`${what} ${String(a[0]).slice(0, 60)}: ${e.message.slice(0, 140)}`) }
    }
    if (!shots) await picture(name)
  } catch (e) { notes.push(`FAILED ${e.message.slice(0, 200)}`) }
  await context.close().catch(() => {})
  console.log(`${name} ${((Date.now() - t) / 1000).toFixed(0)} s${notes.length ? '\n  ' + [...new Set(notes)].join('\n  ') : ''}`)
}
// a few at a time: each one draws a whole map without a graphics card
const queue = [...scenes]
await Promise.all(Array.from({ length: +(process.env.PAGES ?? 3) }, async () => { while (queue.length) await run(queue.shift()) }))
await browser.close(); close()
if (missing.size) { fs.writeFileSync(path.join(out, `missing-${process.env.SHARD ?? 1}.json`), JSON.stringify([...missing])); console.log(`${missing.size} answers are not recorded yet`) }
process.exit(0)
