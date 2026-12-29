// The way from here to there: the stops, how to go, what to avoid, when to leave, and the ways there are.
import { routes } from './live.js'

export const MODES = ['car', 'walk', 'bike']

export class Trip {
  stops = [null, null]
  mode = 'car'
  avoid = new Set() // 'tolls', 'motorways', 'ferries'
  when = null // null for now, else { type: 'leave' | 'arrive', date }
  routes = []
  chosen = null
  minutes = {} // how long each mode takes: { car: 6, walk: 15 }
  state = 'empty' // 'empty', 'busy', 'ready', 'none' (no way there) or 'silent' (the service does not answer)
  #turn = 0
  #tell

  constructor(tell) {
    this.#tell = tell
  }

  get complete() {
    return this.stops.length > 1 && this.stops.every(Boolean)
  }
  /** The first and the last place that are chosen: a field that is still empty does not count */
  get ends() {
    const chosen = this.stops.filter(Boolean)
    return [chosen[0], chosen.at(-1)]
  }
  get route() {
    return this.routes.find((r) => r.id === this.chosen) ?? this.routes[0]
  }

  start({ stops, mode = this.mode, avoid = [] }) {
    this.stops = stops.length > 1 ? stops : [...stops, null, null].slice(0, 2)
    this.mode = MODES.includes(mode) ? mode : 'car'
    this.avoid = new Set(avoid)
    this.minutes = {}
    this.ask()
  }
  put(index, place) {
    this.stops = this.stops.map((p, i) => (i === index ? place : p))
    this.minutes = {}
    this.ask()
  }
  /** Room for one more stop at the end */
  add() {
    if (this.stops.length < 8) this.stops = [...this.stops, null]
    this.#tell('stops')
  }
  drop(index) {
    this.stops = this.stops.filter((_, i) => i !== index)
    while (this.stops.length < 2) this.stops.push(null)
    this.minutes = {}
    this.ask()
  }
  order(stops) {
    this.stops = stops
    this.minutes = {}
    this.ask()
  }
  turnRound() {
    this.order([...this.stops].reverse())
  }
  setMode(mode) {
    this.mode = mode
    this.ask()
  }
  setAvoid(avoid) {
    this.avoid = new Set(avoid)
    this.ask()
  }
  setWhen(when) {
    this.when = when
    this.#tell('when')
  }
  choose(id) {
    if (id === this.chosen) return
    this.chosen = id
    this.#tell('chosen')
  }
  clear() {
    this.#turn++
    Object.assign(this, { stops: [null, null], routes: [], chosen: null, minutes: {}, when: null, avoid: new Set(), state: 'empty' })
    this.#tell('clear')
  }

  /** When one leaves and arrives on a route */
  times({ min }) {
    const { type = 'leave', date = new Date() } = this.when ?? {}
    return type === 'arrive' ? { from: new Date(date - min * 6e4), to: date } : { from: date, to: new Date(+date + min * 6e4) }
  }

  async ask() {
    const turn = ++this.#turn
    const stops = this.stops.filter(Boolean)
    if (!this.complete) {
      Object.assign(this, { routes: [], chosen: null, state: 'empty' })
      this.#tell('routes')
      return
    }
    Object.assign(this, { routes: [], chosen: null, state: 'busy' })
    this.#tell('routes')
    try {
      const found = await routes({ stops, mode: this.mode, avoid: this.avoid })
      if (turn !== this.#turn) return
      Object.assign(this, { routes: found, chosen: found[0]?.id ?? null, state: found.length ? 'ready' : 'none' })
      if (found[0]) this.minutes[this.mode] = found[0].min
    } catch (error) {
      if (turn !== this.#turn) return
      this.state = error.status === 400 ? 'none' : 'silent'
    }
    this.#tell('routes')
    // the other ways to go only say how long they take
    for (const mode of MODES) {
      if (mode === this.mode || this.minutes[mode] !== undefined) continue
      const other = await routes({ stops, mode }).catch(() => null)
      if (turn !== this.#turn) return
      this.minutes[mode] = other?.[0]?.min ?? null
      this.#tell('minutes')
    }
  }
}
