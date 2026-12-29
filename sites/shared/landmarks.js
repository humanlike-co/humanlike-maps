// Hands the landmarks' files to humanlike-maps. They come as small scripts (tools/parts.mjs makes them), so they also
// load when the page is opened as a file, where fetch() is not allowed.
import list from './parts/landmarks.json'

export { list as landmarks }

const CLEAR = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='
const here = new Map() // file → its content
const loading = new Map() // script → promise
globalThis.landmarkFiles = (files) => {
  for (const [name, content] of Object.entries(files)) here.set(name, content)
}

const tag = (src) => new Promise((resolve, reject) => {
  document.head.append(Object.assign(document.createElement('script'), { src, async: true, onload: resolve, onerror: () => reject(new Error(`no ${src}`)) }))
})
/** Loads a small script beside the page, once; when it gets lost on the way, there is a second try */
export const script = (src) => {
  if (!loading.has(src)) {
    const promise = tag(src).catch(() => new Promise((go) => setTimeout(go, 1500)).then(() => tag(src)))
    promise.catch(() => loading.delete(src))
    loading.set(src, promise)
  }
  return loading.get(src)
}

/** The `fetch` of humanlike-maps: index.json, houses.json (which houses the landmarks stand in for), models/parthenon.json, badges/parthenon.webp, drawings/parthenon-dark.png */
export async function landmarkFetch(address) {
  const [folder, file] = address.split('/').slice(-2)
  if (file === 'index.json') return new Response(JSON.stringify(list))
  if (file === 'houses.json') { await script('./landmarks/houses.js'); return new Response(here.get(file)) }
  const id = file.replace(/(-dark)?\.\w+$/, '')
  await script(`./landmarks/${id}.${folder === 'models' ? 'model' : 'sign'}.js`)
  const content = here.get(`${folder}/${file}`)
  if (!content && folder === 'badges') return fetch(CLEAR) // the Google-style map writes names only
  if (!content) return new Response('', { status: 404 })
  return content.startsWith('data:') ? fetch(content) : new Response(content)
}
