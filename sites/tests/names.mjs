// Every icon that a site names must exist, and every button must have an action. Takes no browser and no time.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const read = (file) => fs.readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), 'utf8')
const kit = read('shared/parts/map-ui.mjs'), start = kit.indexOf('const ICONS = {'), icons = new Set(Object.keys(JSON.parse(read('shared/icons.json'))))
for (const [, name] of kit.slice(start, kit.indexOf('\n}', start)).matchAll(/^\s*"?([a-z0-9]+)"?: \[/gm)) icons.add(name)

let wrong = 0
for (const site of ['google-style', 'apple-style']) {
  const script = read(`${site}/main.js`), used = new Set(), does = new Set()
  const all = (pattern, set) => { for (const m of script.matchAll(pattern)) set.add(m.slice(1).find(Boolean)) }
  all(/icon\('([a-z0-9]+)'/g, used)
  all(/(?:line|button)\('[\w-]+', '([a-z0-9]+)'/g, used)
  all(/\['[a-z-]+', '([a-z]+)', '[A-Z]/g, used)
  all(/end: '([a-z]+)'|icon: '([a-z]+)'|(?:act|link)\([^,]+(?:\([^)]*\))?[^,]*, '([a-z]+)'/g, used)
  all(/data-do="([a-z0-9-]+)"/g, does)
  all(/(?:line|button)\('([\w-]+)'/g, does)
  for (const [, name] of read(`${site}/index.html`).matchAll(/data-do="([a-z0-9-]+)"/g)) does.add(name)
  const actions = script.slice(script.indexOf('actions(document.body'))
  const noIcon = [...used].filter((n) => !icons.has(n)), noAction = [...does].filter((n) => !new RegExp(`(^|\\s)'?${n}'?(:|,)`, 'm').test(actions))
  wrong += noIcon.length + noAction.length
  console.log(`${site}: ${used.size} icons, ${does.size} actions${noIcon.length ? `, no icon for ${noIcon.join(' ')}` : ''}${noAction.length ? `, nothing happens on ${noAction.join(' ')}` : ''}`)
}
if (wrong) process.exit(1)
