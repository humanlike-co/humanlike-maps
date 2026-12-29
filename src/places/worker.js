// Has tiles read in a worker, so that the map never stops for it. Where a page allows no worker, they are read here.
import { makeReader } from './reader.js'

let reader
/** The reader for this side: `readHere().eachCell(…)`. */
export const readHere = () => (reader ??= makeReader())

let worker // undefined until it is needed, null where there is none
let last = 0
const waiting = new Map()

function start() {
  const text = `const reader = (${makeReader})()
    onmessage = ({ data: [id, what, args] }) => {
      try {
        const result = reader[what](...args)
        postMessage([id, result], [result.field.buffer])
      } catch {
        postMessage([id])
      }
    }`
  const address = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }))
  const made = new Worker(address)
  URL.revokeObjectURL(address)
  made.onmessage = ({ data: [id, result] }) => {
    const { done, here } = waiting.get(id) ?? {}
    if (!waiting.delete(id)) return
    // a fault of the worker is no fault yet: here it may go well, and otherwise says what it is
    if (result) done(result)
    else here()
  }
  made.onerror = () => {
    worker = null
    for (const { here } of waiting.values()) here()
    waiting.clear()
  }
  return made
}

/** `read('square', …)` or `read('roofs', …)`, see reader.js. */
export function read(what, ...args) {
  return new Promise((done, failed) => {
    const here = () => {
      try {
        done(readHere()[what](...args))
      } catch (error) {
        failed(error)
      }
    }
    try {
      if (worker === undefined) worker = start()
    } catch {
      worker = null
    }
    if (!worker) return here()
    waiting.set(++last, { done, here })
    worker.postMessage([last, what, args])
  })
}
