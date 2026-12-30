// Small things both sites draw with: filling a box, suggestions under a field, menus, messages, the sheet on phones.
import MapUI from './parts/map-ui.mjs'
import extra from './icons.json'

Object.assign(MapUI.icons, extra)

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export const $ = (selector, root = document) => root.querySelector(selector)

/** Puts new html into a box. Pictures that stay keep their element, so nothing flickers. */
export function draw(box, raw) {
  const next = document.createElement('template')
  next.innerHTML = [raw].flat().join('')
  const old = new Map([...box.querySelectorAll('img')].map((img) => [img.getAttribute('src'), img]))
  for (const img of next.content.querySelectorAll('img')) {
    const was = old.get(img.getAttribute('src'))
    if (!was || was.parentElement?.className !== img.parentElement?.className) continue
    old.delete(img.getAttribute('src'))
    was.alt = img.alt
    img.replaceWith(was)
  }
  box.replaceChildren(next.content)
}
// a photo that does not load leaves no broken frame
document.addEventListener('error', ({ target }) => { if (target.tagName === 'IMG') target.closest('[data-photo]')?.remove() ?? target.remove() }, true)

/** Buttons say what they do with data-do="name"; one table of actions answers all of them. */
export function actions(root, table) {
  root.addEventListener('click', (e) => {
    const button = e.target.closest('[data-do]')
    if (!button || !root.contains(button)) return
    const action = table[button.dataset.do]
    if (!action) { console.warn(`no action "${button.dataset.do}"`); return }
    if (button.tagName !== 'A') e.preventDefault()
    action(button, e)
  })
}

/**
 * Suggestions under a text field, with arrows, Enter and Escape.
 * `find(text, tell)` looks for them, `show(items, state)` gives the html: one [data-pick="0"] for each item.
 */
let lists = 0
export function suggestions(input, box, { find, show, onpick, onenter, onopen, onclose }) {
  const id = `list-${++lists}`
  let items = []
  let now = -1
  let asked = 0 // answers that come after the list was closed are too late
  Object.assign(box, { id, hidden: true })
  box.setAttribute('role', 'listbox')
  for (const [k, v] of Object.entries({ role: 'combobox', 'aria-autocomplete': 'list', 'aria-controls': id, 'aria-expanded': 'false', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search' })) input.setAttribute(k, v)
  const rows = () => [...box.querySelectorAll('[data-pick]')]
  const mark = (next) => {
    const all = rows()
    now = all.length ? (next + all.length + 1) % (all.length + 1) : -1 // one step past the end is the field itself
    if (now === all.length) now = -1
    all.forEach((row, i) => row.setAttribute('aria-selected', i === now))
    if (now < 0) input.removeAttribute('aria-activedescendant')
    else { input.setAttribute('aria-activedescendant', all[now].id); all[now].scrollIntoView({ block: 'nearest' }) }
  }
  const open = (html, list) => {
    items = list
    draw(box, html)
    rows().forEach((row, i) => { row.id = `${id}-${i}`; row.setAttribute('role', 'option'); row.tabIndex = -1 })
    now = -1
    input.removeAttribute('aria-activedescendant')
    const was = box.hidden
    box.hidden = !String(html).trim()
    input.setAttribute('aria-expanded', !box.hidden)
    if (was && !box.hidden) onopen?.()
  }
  const close = () => {
    asked++
    if (box.hidden) return
    box.hidden = true
    input.setAttribute('aria-expanded', 'false')
    input.removeAttribute('aria-activedescendant')
    onclose?.()
  }
  const look = () => {
    const my = ++asked
    now = -1
    // later answers join the list, but not while someone is choosing with the arrows
    find(input.value.trim(), (list, busy, state) => { if (my === asked && now < 0 && document.activeElement === input) open(show(list, { busy, state, text: input.value.trim() }), list) })
  }
  input.addEventListener('input', look)
  input.addEventListener('focus', look)
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (box.hidden) look(); else mark(now + (e.key === 'ArrowDown' ? 1 : -1)) }
    else if (e.key === 'Enter') {
      e.preventDefault()
      const picked = now >= 0 && items[rows()[now].dataset.pick]
      if (!picked && !input.value.trim()) return
      close()
      input.blur()
      if (picked) onpick(picked)
      else onenter?.(input.value.trim(), items)
    } else if (e.key === 'Escape') {
      e.preventDefault() // the browser would empty the field
      e.stopPropagation()
      if (box.hidden) input.blur()
      else close()
    }
  })
  // the field keeps the focus while a finger or the mouse is on the list
  box.addEventListener('mousedown', (e) => e.preventDefault())
  box.addEventListener('click', (e) => {
    const row = e.target.closest('[data-pick]')
    if (!row) return
    const picked = items[row.dataset.pick]
    close()
    input.blur()
    onpick(picked)
  })
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input && !box.contains(document.activeElement)) close() }, 120))
  return { look, close, get open() { return !box.hidden } }
}

// A card is drawn anew when more is known about its place, a list when more is found. A button that goes between press and release would lose the click: the same button in its place gets it.
// A finger needs no help, its click comes when it goes up
let held = null
const button = (e) => e?.closest?.('[data-do], [data-pick]'), says = (b) => JSON.stringify({ ...b.dataset, ...(b.dataset.pick && { text: b.textContent }) })
addEventListener('pointerdown', (e) => { const b = e.pointerType === 'mouse' && e.button === 0 && button(e.target); held = b ? { b, says: says(b) } : null }, true)
addEventListener('pointerup', (e) => {
  const was = held, next = was && !was.b.isConnected && button(document.elementFromPoint(e.clientX, e.clientY))
  held = null
  if (next && says(next) === was.says) setTimeout(() => next.click())
}, true)

/** Someone may be typing in a field while its page is drawn anew. Call this before the drawing, and what it gives after it: they go on where they were, if the field still stands for the same thing */
export function keepTyping(box, field) {
  const f = document.activeElement
  if (!box.contains(f) || !f.matches(field) || f.getAttribute('aria-expanded') !== 'true') return () => {}
  const { value, defaultValue, selectionStart, selectionEnd } = f
  return () => {
    const next = box.querySelector(`${field}[data-i="${f.dataset.i}"]`)
    if (next?.defaultValue !== defaultValue) return
    next.value = value
    next.focus({ preventScroll: true })
    next.setSelectionRange(selectionStart, selectionEnd)
  }
}

/** The whole text of a field is chosen when one comes to it, so typing replaces it. Safari takes the choice back when the mouse button goes up: that does not count then */
export function chooseAll(field) {
  field.addEventListener('focus', () => { field.select(); field.addEventListener('mouseup', (e) => e.preventDefault(), { once: true }) })
}

/** A small card beside a button. Closes with Escape, with a tap elsewhere and with the button. */
let menu = null
export function popover(anchor, content, { side = 'bottom', cls = '', gap = 8, at, onclose } = {}) {
  const again = menu?.anchor === anchor && !at
  menu?.close()
  if (again) return null
  const el = document.createElement('div')
  el.className = `pop ${cls}`
  el.tabIndex = -1
  el.setAttribute('role', 'dialog')
  el.append(content)
  ;(anchor.closest('dialog') ?? document.body).append(el)
  const place = () => {
    const a = at ? { left: at.x, right: at.x, top: at.y, bottom: at.y } : anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight
    const spots = { bottom: [a.left, a.bottom + gap], top: [a.left, a.top - gap - h], left: [a.left - gap - w, a.top], right: [a.right + gap, a.top] }
    let [x, y] = spots[side]
    if (side === 'bottom' && y + h > innerHeight - 8 && a.top - gap - h > 8) y = a.top - gap - h
    el.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x))}px`
    el.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, y))}px`
  }
  place()
  const inside = (t) => el.contains(t) || (!at && anchor.contains(t))
  const away = (e) => { if (!inside(e.target)) close() }
  const keys = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); if (!at) anchor.focus() } }
  const close = () => {
    if (!el.isConnected) return
    el.remove()
    menu = null
    anchor.setAttribute('aria-expanded', 'false')
    removeEventListener('pointerdown', away, true)
    removeEventListener('keydown', keys, true)
    removeEventListener('resize', close)
    onclose?.()
  }
  addEventListener('pointerdown', away, true)
  addEventListener('keydown', keys, true)
  addEventListener('resize', close)
  if (!at) anchor.setAttribute('aria-expanded', 'true')
  menu = { anchor, close }
  ;(el.querySelector('button, input, a') ?? el).focus({ preventScroll: true })
  return { el, close, place }
}
export const closeMenus = () => menu?.close()

/** One line at the bottom of the window that goes away by itself */
let line = null
export function say(text, { action, run } = {}) {
  line?.remove()
  const el = line = document.createElement('div')
  el.className = 'say'
  el.setAttribute('role', 'status')
  el.append(text)
  if (action) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: action })
    b.onclick = () => { el.remove(); run() }
    el.append(b)
  }
  document.body.append(el)
  setTimeout(() => el.remove(), action ? 7000 : 3200)
}

export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    // pages opened as a file may not use the clipboard directly
    const field = Object.assign(document.createElement('textarea'), { value: text })
    field.style.cssText = 'position:fixed;opacity:0'
    document.body.append(field)
    field.select()
    document.execCommand('copy')
    field.remove()
  }
}

/** A window over the page: dialog(html, { cls }) */
export function dialog(content, { cls = '', onclose } = {}) {
  const el = document.createElement('dialog')
  el.className = cls
  el.append(content)
  document.body.append(el)
  el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('[data-close]')) el.close() })
  el.addEventListener('close', () => { el.remove(); onclose?.() })
  el.showModal()
  return el
}

/**
 * The sheet that phones have in place of the panels. It is pulled by its head, and by its content when that is at the top.
 * `levels()` gives the heights { peek, half, full } in pixels.
 */
export function sheet(el, body, { levels, onmove }) {
  let level = 'peek'
  let height = 0
  let on = false
  const set = (next, { soft = true } = {}) => {
    level = next
    if (!on) return
    height = levels()[level]
    el.style.transition = soft && !calm() ? 'height .32s cubic-bezier(.32,.72,0,1)' : 'none'
    el.style.height = `${height}px`
    el.dataset.level = level
    onmove?.(height, level)
  }
  let from = null
  const start = (y, inside) => { from = { y, height, inside, moved: false, t: performance.now() } }
  const move = (y, e) => {
    if (!from) return
    const dy = from.y - y
    if (!from.moved) {
      if (Math.abs(dy) < 6) return
      // inside the content only the pulls count that the content does not need itself
      if (from.inside && (level === 'full' ? dy > 0 || body.scrollTop > 0 : false)) { from = null; return }
      from.moved = true
      el.style.transition = 'none'
    }
    e.preventDefault()
    const { peek, full } = levels()
    height = Math.max(peek * 0.8, Math.min(full, from.height + dy))
    el.style.height = `${height}px`
  }
  const end = () => {
    if (from?.moved) {
      const all = levels(), speed = (height - from.height) / Math.max(1, performance.now() - from.t), aim = height + speed * 180
      set(Object.keys(all).reduce((a, b) => (Math.abs(all[b] - aim) < Math.abs(all[a] - aim) ? b : a)))
    }
    from = null
  }
  el.addEventListener('touchstart', (e) => { if (on && e.touches.length === 1 && !e.target.closest('input, textarea, [data-drag], .strip')) start(e.touches[0].clientY, body.contains(e.target)) }, { passive: true })
  el.addEventListener('touchmove', (e) => move(e.touches[0].clientY, e), { passive: false })
  for (const name of ['touchend', 'touchcancel']) el.addEventListener(name, end)
  // with the mouse the grip works, and a click on it
  const grip = $('.grip', el)
  grip.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return
    start(e.clientY, false)
    grip.setPointerCapture(e.pointerId)
    grip.onpointermove = (m) => move(m.clientY, m)
    grip.onpointerup = grip.onpointercancel = () => { grip.onpointermove = null; const pulled = from?.moved; end(); grip.dataset.pulled = pulled ? 'yes' : '' }
  })
  grip.addEventListener('click', () => { if (grip.dataset.pulled) { grip.dataset.pulled = ''; return } set(level === 'full' ? 'half' : level === 'half' ? 'full' : 'half') })
  return {
    set,
    get level() { return level },
    get height() { return on ? height : 0 },
    /** Phones have the sheet, wide windows don't */
    turn(yes) {
      on = yes
      if (yes) set(level, { soft: false })
      else { el.style.height = ''; el.style.transition = ''; delete el.dataset.level }
    },
  }
}

/** Rows that can be pulled into another order by [data-drag] */
export function sortable(list, rows, onorder) {
  list.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('[data-drag]')
    if (!handle) return
    e.preventDefault()
    const all = [...list.querySelectorAll(rows)], row = handle.closest(rows), from = all.indexOf(row), high = row.offsetHeight
    let to = from
    row.classList.add('lifted')
    const move = (m) => {
      const dy = m.clientY - e.clientY
      to = Math.max(0, Math.min(all.length - 1, from + Math.round(dy / high)))
      row.style.transform = `translateY(${dy}px)`
      all.forEach((other, i) => { if (other !== row) other.style.transform = i > from && i <= to ? `translateY(${-high}px)` : i < from && i >= to ? `translateY(${high}px)` : '' })
    }
    const stop = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', stop)
      removeEventListener('pointercancel', stop)
      row.classList.remove('lifted')
      for (const other of all) other.style.transform = ''
      if (to !== from) onorder(from, to)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', stop)
    addEventListener('pointercancel', stop)
  })
  // the same with the arrow keys
  list.addEventListener('keydown', (e) => {
    const handle = e.target.closest('[data-drag]'), step = { ArrowUp: -1, ArrowDown: 1 }[e.key]
    if (!handle || !step) return
    e.preventDefault()
    const all = [...list.querySelectorAll(rows)], from = all.indexOf(handle.closest(rows)), to = from + step
    if (to >= 0 && to < all.length) onorder(from, to)
  })
}
export const moved = (list, from, to) => { const next = [...list]; next.splice(to, 0, ...next.splice(from, 1)); return next }

/** The text with the letters someone typed set apart: 'Acropolis Museum', 'acro' → <b>Acro</b>polis Museum */
export function marked(html, name, typed, plain) {
  const at = typed ? plain(name).indexOf(plain(typed)) : -1
  return at < 0 || plain(name).length !== name.length ? html`${name}` : html`${name.slice(0, at)}<b>${name.slice(at, at + typed.length)}</b>${name.slice(at + typed.length)}`
}

/**
 * Prints the page with a picture of the map as it is now: browsers leave a live map white on paper.
 * A web view inside an app often cannot print: `print()` then does nothing at all, and nobody hears about it.
 */
export async function printPage(app) {
  const { map } = app
  const picture = await new Promise((go) => { map.once('render', () => go(map.getCanvas().toDataURL('image/jpeg', 0.9))); map.triggerRepaint() })
  const img = Object.assign(new Image(), { className: 'on-paper', alt: 'The map' })
  img.src = picture
  await img.decode().catch(() => {})
  document.body.append(img)
  let prints = false
  addEventListener('beforeprint', () => { prints = true }, { once: true })
  addEventListener('afterprint', () => img.remove(), { once: true })
  print()
  await new Promise((go) => { setTimeout(go, 700) })
  if (prints) return
  img.remove()
  say('This window cannot print. Open the page in a browser for that.')
}
