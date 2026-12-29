// Boxes on the screen: [left, top, right, bottom] in pixels.

const SQUARE = 100

/** The squares of a net that a box touches, as numbers. */
function squaresOf([left, top, right, bottom], x = 0, y = 0) {
  const line = (value) => Math.floor(value / SQUARE)
  const all = []
  for (let i = line(left - x); i <= line(right + x); i++) {
    for (let j = line(top - y); j <= line(bottom + y); j++) all.push(i * 4096 + j)
  }
  return all
}

/** Whether a box touches one of the others, or comes nearer to it than x and y pixels. */
export const touches = ([left, top, right, bottom], others, x = 0, y = 0) =>
  others.some((each) => left - x < each[2] && right + x > each[0] && top - y < each[3] && bottom + y > each[1])

/** Boxes in a net, so that a layout far beyond the edges costs little. */
export class Net {
  boxes = []
  #squares = new Map()

  add(box) {
    this.boxes.push(box)
    for (const square of squaresOf(box)) {
      if (this.#squares.has(square)) this.#squares.get(square).push(box)
      else this.#squares.set(square, [box])
    }
  }

  touches(box, x, y) {
    return squaresOf(box, x, y).some((square) => touches(box, this.#squares.get(square) ?? [], x, y))
  }
}

/**
 * Signs that push each other aside. Each knows how much nearer one has to come until it finds room: 1 is now, 2 is one
 * zoom level closer.
 */
export class Crowd {
  #squares = new Map()
  #asked = 0

  /** @param {[number, number]} spot the place itself, from which its box stays the same while the map grows */
  add([x, y], [left, top, right, bottom], from) {
    const sign = { x, y, box: [left - x, top - y, right - x, bottom - y], from, asked: 0 }
    for (const square of squaresOf([left, top, right, bottom])) {
      if (this.#squares.has(square)) this.#squares.get(square).push(sign)
      else this.#squares.set(square, [sign])
    }
  }

  /** How much nearer until this sign stands clear of all more important ones that are there by then. */
  room([x, y], box, gapX, gapY) {
    const asked = ++this.#asked
    const [left, top, right, bottom] = [box[0] - x - gapX, box[1] - y - gapY, box[2] - x + gapX, box[3] - y + gapY]
    const apart = (way, before, after) => (way > 0 ? before / way : way < 0 ? after / -way : 99)
    let from = 0
    for (const square of squaresOf(box, gapX, gapY)) {
      for (const other of this.#squares.get(square) ?? []) {
        if (other.asked === asked) continue
        other.asked = asked
        const clear = Math.min(
          apart(x - other.x, other.box[2] - left, right - other.box[0]),
          apart(y - other.y, other.box[3] - top, bottom - other.box[1]),
        )
        if (clear > 1 && other.from < clear) from = Math.max(from, clear)
      }
    }
    return from
  }
}
