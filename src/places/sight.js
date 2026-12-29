/** From a place of the world to the screen and back, with the matrix of the map. */
export class Sight {
  constructor(matrix, width, height) {
    Object.assign(this, { matrix, width, height })
  }

  /** How far away a place is from the camera. 0 and less is behind it. */
  depth(x, y, z = 0) {
    const m = this.matrix
    return m[3] * x + m[7] * y + m[11] * z + m[15]
  }

  /** The spot of a place in pixels, or nothing when it is behind the camera. */
  spot(x, y, z = 0) {
    const m = this.matrix
    const depth = this.depth(x, y, z)
    if (depth <= 0) return null
    return [
      (((m[0] * x + m[4] * y + m[8] * z + m[12]) / depth + 1) / 2) * this.width,
      ((1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / depth) / 2) * this.height,
    ]
  }

  /** The place on the ground behind a spot of the screen, and how far away it is. Nothing in the sky. */
  ground(left, top) {
    const m = this.matrix
    const [across, up] = [(2 * left) / this.width - 1, 1 - (2 * top) / this.height]
    const [a, b, c] = [m[0] - across * m[3], m[4] - across * m[7], across * m[15] - m[12]]
    const [d, e, f] = [m[1] - up * m[3], m[5] - up * m[7], up * m[15] - m[13]]
    const whole = a * e - b * d
    const [x, y] = [(c * e - b * f) / whole, (a * f - c * d) / whole]
    const depth = this.depth(x, y)
    return depth > 0 ? [x, y, depth] : null
  }

  /** Where the camera stands. */
  eye() {
    const m = this.matrix
    const rows = [0, 1, 3].map((row) => [m[row], m[4 + row], m[8 + row], -m[12 + row]])
    const [p, q, r] = rows
    const solve = (i, j, k) =>
      p[i] * (q[j] * r[k] - q[k] * r[j]) - p[j] * (q[i] * r[k] - q[k] * r[i]) + p[k] * (q[i] * r[j] - q[j] * r[i])
    const whole = solve(0, 1, 2)
    return [solve(3, 1, 2) / whole, solve(0, 3, 2) / whole, solve(0, 1, 3) / whole]
  }

  /** Whether another matrix shows the same picture. */
  isLike(other) {
    return Boolean(other) && this.matrix.every((value, i) => Math.abs(value - other[i]) <= 1e-9 * (1 + Math.abs(value)))
  }
}
