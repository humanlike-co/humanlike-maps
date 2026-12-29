// A map library asks for each thing once. One lost answer about where the tiles are, and the map stays empty for the whole
// visit. So what did not come is asked for again, after longer and longer pauses, and at once when the network is back.

const PAUSES = [1, 3, 8, 20, 30] // seconds
/** 404 is an answer: there is no such tile. */
const isLost = ({ status } = {}) => !status || status === 408 || status === 429 || status > 499

export function askAgain(map) {
  if (map.asksAgain) return // a page may do the same by itself
  map.asksAgain = true
  const failed = new Map() // source → its tiles that did not come; none while it does not even know where they are
  let tries = 0
  let clock

  const later = (after = tries) => {
    clearTimeout(clock)
    tries = after
    clock = setTimeout(ask, 1000 * PAUSES[Math.min(tries, PAUSES.length - 1)])
  }
  const ask = () => {
    tries++
    for (const [id, tiles] of failed) {
      const source = map.getSource(id)
      const canAsk = source?.tiles ? map.refreshTiles : source?.setUrl
      if (!canAsk) failed.delete(id)
      else if (source.tiles) map.refreshTiles(id, [...tiles.values()])
      else if (source.loaded()) source.setUrl(source.url) // it calls itself loaded when it has given up
    }
    if (failed.size) later()
  }
  const online = () => {
    if (!failed.size) return
    tries = 0
    ask()
  }

  map.on('error', ({ sourceId, tile, error }) => {
    const source = sourceId && map.getSource(sourceId)
    if (!source || !isLost(error) || !(tile ? source.tiles : source.url && source.setUrl && !source.tiles)) return
    if (!failed.size) later(0)
    if (!failed.has(sourceId)) failed.set(sourceId, new Map())
    if (tile) failed.get(sourceId).set(tile.tileID.key, tile.tileID.canonical)
  })
  map.on('sourcedata', ({ sourceId, tile, sourceDataType }) => {
    const tiles = failed.get(sourceId)
    if (!tiles || !(tile ? tiles.delete(tile.tileID.key) : sourceDataType === 'metadata')) return
    if (!tiles.size) failed.delete(sourceId)
    if (!failed.size) clearTimeout(clock)
  })
  map.on('moveend', () => {
    if (failed.size) later(0) // a tile that was left behind may be in sight again
  })
  globalThis.addEventListener?.('online', online)
  map.on('remove', () => {
    globalThis.removeEventListener?.('online', online)
    clearTimeout(clock)
  })
}
