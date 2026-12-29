/**
 * A fault of MapLibre GL JS 5: when the data or the layers of a GeoJSON source change twice while one of its tiles is
 * still being made, the second round throws away what the first has made. The tile stays drawn, but a click there finds
 * nothing and throws an error. Here the second round waits for the first.
 *
 * The map UI kit does the same and marks it with the same word, so both together are fine.
 */
export function makeSteady(library) {
  const source = library?.GeoJSONSource?.prototype
  const { loadTile, abortTile } = source ?? {}
  // version 4 has another way to load tiles, version 6 is without the fault
  if (loadTile?.length !== 1 || !abortTile || source.steady || parseInt(library.getVersion?.()) > 5) return
  source.steady = true
  const making = new WeakMap()

  source.loadTile = function (tile) {
    const now = making.get(tile)
    if (now) {
      now.next ??= now.done.then(() => {
        tile.state = 'reloading'
        return this.loadTile(tile)
      })
      return now.next
    }
    const made = loadTile.call(this, tile)
    const job = {}
    const free = () => {
      if (making.get(tile) === job) making.delete(tile)
    }
    job.done = made.then(free, free)
    making.set(tile, job)
    return made
  }

  source.abortTile = function (tile) {
    making.delete(tile)
    return abortTile.call(this, tile)
  }
}
