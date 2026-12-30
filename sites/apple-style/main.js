// A map site in the style of Apple Maps on the web. What it can do is in ../shared; here is how it looks and answers.
import './style.css'
import { GROUPS, MapUI, createApp, kinds, metres, same } from '../shared/app.js'
import { guideNamed, guides, guidesWith } from '../shared/guides.js'
import { plain } from '../shared/kinds.js'
import * as links from '../shared/links.js'
import { addressLines, osmCode, streetOf } from '../shared/live.js'
import { photoViewer } from '../shared/photos.js'
import { streetView } from '../shared/street.js'
import { $, actions, chooseAll, closeMenus, copy, dialog, draw, keepTyping, marked, moved, popover, printPage, say, sheet, sortable, suggestions } from '../shared/view.js'

const app = createApp({ look: 'apple', container: 'map', phone: 700 })
const { map, ui, trip } = app
const { html, dom } = ui
const icon = ui.raw.icon

const side = $('.side'), panel = $('.panel'), head = $('.head'), field = $('.field'), body = $('.body'), hits = $('.hits'), pageBox = $('.page'), street = $('.street')
const phone = () => ui.size === 'phone'

// ── pages of the panel ──
// `now` is what the panel shows; `past` are the pages one can go back to.
let now = null
let past = []
let me = null // where the person is, once they asked for it
const HEADS = { search: 'Search', results: 'Search', guides: 'Guides', guide: '', directions: 'Directions', steps: 'Route Details', recents: 'Recents', saved: 'Saved', place: '' }
const ROOTS = { search: 'search', results: 'search', recents: 'search', directions: 'directions', steps: 'directions', guides: 'guides', guide: 'guides', saved: 'saved' }

function go(page, data = {}, { from = true } = {}) {
  closeMenus()
  if (now && from && now.page !== page) past.push({ ...now, scroll: body.scrollTop })
  if (page === 'search' || page === 'directions' || page === 'guides' || page === 'saved') past = []
  now = { page, ...data }
  paint()
  body.scrollTop = 0
  if (phone()) { if (pull.level === 'peek') pull.set('half') }
}
function back() {
  const last = past.pop()
  if (now?.page === 'place') { app.close(); return }
  if (!last) { shut(); return }
  now = last
  paint()
  body.scrollTop = last.scroll ?? 0
}
/** Closes the panel, phones keep the search field */
function shut() {
  now = null
  past = []
  app.home()
  paint()
}

function paint() {
  const page = now?.page ?? (phone() ? 'search' : null)
  panel.hidden = !page
  const root = page === 'place' ? ROOTS[past.findLast((p) => ROOTS[p.page])?.page] ?? '' : ROOTS[page]
  panel.dataset.page = page ?? ''
  drawSide(root)
  place()
  if (!page) return
  field.hidden = !(page === 'search' || page === 'results')
  const title = page === 'guide' ? app.results?.text ?? '' : HEADS[page]
  panel.setAttribute('aria-label', page === 'place' ? app.place?.name ?? 'Place' : title || 'Guide')
  const canGoBack = past.length > 0 || page === 'results' || page === 'steps' || page === 'guide' || page === 'recents'
  draw(head, html`
    ${phone() && page === 'search' ? html`<button type="button" class="logo" data-do="home"><img src="./logo.svg" alt="" width="26" height="26"><span>Maps</span></button>` : html`${canGoBack ? html`<button type="button" class="dot" data-do="back" aria-label="Back">${icon('back', 14)}</button>` : ''}<h1>${page === 'place' ? app.place?.name ?? '' : title}</h1>`}
    ${page === 'place' && app.place ? html`<button type="button" class="dot" data-do="save" aria-pressed="${String(app.saved.has(app.place))}" aria-label="Save">${icon(app.saved.has(app.place) ? 'saved' : 'save', 15)}</button>` : ''}
    ${page === 'place' || page === 'guide' || (page === 'directions' && trip.complete) || page === 'steps' ? html`<button type="button" class="dot" data-do="share" aria-label="Share">${icon('share', 15)}</button>` : ''}
    ${phone() && page === 'search' ? html`<button type="button" class="dot blue" data-do="page" data-page="guides" aria-label="Guides">${icon('guides', 16)}</button><button type="button" class="dot blue" data-do="page" data-page="directions" aria-label="Directions">${icon('bend', 16)}</button>` : ''}
    ${!canGoBack && !(phone() && page === 'search') ? html`<button type="button" class="dot x" data-do="shut" aria-label="Close">${icon('close', 13)}</button>` : ''}`)
  PAGES[page]()
  far()
}
// places and guides have their name in the page: the head shows it only when that one has scrolled away
const far = () => panel.toggleAttribute('data-far', body.scrollTop > (now?.page === 'guide' ? 215 : 34))
body.addEventListener('scroll', far, { passive: true })

// ── the sidebar ──
const NAV = [['search', 'Search', 'search'], ['guides', 'Guides', 'guides'], ['directions', 'Directions', 'bend']]
function drawSide(root = '') {
  const saved = app.saved.all()
  draw($('.nav'), [...NAV, ...(saved.length ? [['saved', 'Saved', 'save']] : [])].map(([page, word, sign]) => html`<li><button type="button" data-do="page" data-page="${page}" ${page === root ? ui.html`aria-current="page"` : ''} title="${word}"><span class="tile">${icon(sign, 18)}</span><span class="word">${word}</span></button></li>`))
  const recent = app.recents.all().slice(0, 6)
  draw($('.lists'), recent.length ? html`<button type="button" class="list-name" data-do="page" data-page="recents">Recents ${icon('next', 10)}</button><ul>${recent.map((p, i) => html`<li><button type="button" data-do="recent" data-i="${i}" title="${p.name}" ${app.place && same(p, app.place) ? ui.html`aria-current="true"` : ''}>${sign(p, 30)}<span class="word">${p.name}</span></button></li>`)}</ul>` : '')
}
const fold = (yes, keep) => {
  document.body.classList.toggle('folded', yes)
  $('.side .fold').setAttribute('aria-label', yes ? 'Show the sidebar' : 'Hide the sidebar')
  if (keep) app.set({ folded: yes })
  place()
}
/** Tells the map how much of it the panels cover */
function place() {
  // the sidebar glides: what counts is the width it will have
  const small = phone(), sideWide = parseFloat(getComputedStyle(document.body).getPropertyValue('--side-wide')), left = small ? 0 : sideWide + (panel.hidden ? 0 : panel.offsetWidth), bottom = small && !riding ? Math.min(pull.height, innerHeight * 0.55) : 0
  document.body.style.setProperty('--left', `${left}px`)
  ui.frame.style.setProperty('--pane', `${left}px`)
  if (!riding) app.frame({ left, bottom })
  else app.cover({ left, bottom })
}
const pull = sheet(panel, body, {
  levels: () => ({ peek: 122, half: Math.round(Math.min(420, innerHeight * 0.5, Math.max(200, innerHeight - 280))), full: innerHeight - 56 }),
  onmove: (height, level) => { document.body.style.setProperty('--sheet', `${Math.min(height, innerHeight * 0.62)}px`); if (level !== 'full') place() },
})

// ── small pieces ──
const colour = (kind) => (kinds[kind] ?? kinds.place)[1]
const sign = (p, size = 26) => html`<span class="sign" data-c="${colour(p.kind)}" style="--s:${size}px">${icon((kinds[p.kind] ?? kinds.place)[0], size * 0.56)}</span>`
const dots = (...parts) => parts.flat().filter(Boolean).join(' · ')
const spinner = (word) => html`<div class="wait" role="status"><i>${Array.from({ length: 8 }, (_, i) => html`<b style="--n:${i}"></b>`)}</i>${word}</div>`
const note = (text, more) => html`<div class="empty"><p>${text}</p>${more ? html`<p>${more}</p>` : ''}</div>`
const openText = (p) => {
  const s = ui.openNow(p.hours)
  return s && { ...s, line: s.open ? (s.more === '24 hours' ? 'Open 24 hours' : s.more.replace('Closes', 'Open till')) : dots('Closed', s.more) }
}
const chip = (action, text, on, sign, down) => html`<button type="button" class="chip" data-do="${action}" aria-pressed="${String(!!on)}">${sign ? icon(sign, 14) : ''}${text}${down ? icon('down', 11) : ''}</button>`
const sentence = (word = '') => word.replace(/^./, (c) => c.toUpperCase())

// ── search ──
draw(field, html`${icon('search', 17)}<input type="search" name="q" placeholder="Search Maps" aria-label="Search Maps"><button type="button" class="clear" data-do="clear" aria-label="Clear" hidden>${icon('close', 9)}</button>`)
const input = $('input', field), clear = $('.clear', field)
const typed = (text) => { input.value = text; clear.hidden = !text }
field.onsubmit = (e) => e.preventDefault()
input.addEventListener('input', () => { clear.hidden = !input.value })
input.addEventListener('focus', () => { if (phone()) pull.set('full') })
const hit = (p, i, text) => (p.group
  ? html`<button type="button" class="hit" data-pick="${i}">${sign(p)}<span><b>${p.name}</b><small>Search Nearby</small></span></button>`
  : html`<button type="button" class="hit" data-pick="${i}">${p.recent ? html`<span class="sign plain">${icon('recent', 17)}</span>` : sign(p)}<span><span>${marked(html, p.name, text, plain)}</span><small>${dots(p.dot ? '' : p.metres > 0 && p.metres < 3e5 && !p.city ? ui.dist(p.metres) : '', p.area ?? p.address ?? p.label)}</small></span></button>`)
suggestions(input, hits, {
  find: app.suggest,
  show: (list, { busy, state, text }) => (!text ? '' : list.length ? html`<div class="rows">${list.map((p, i) => hit(p, i, text))}</div>` : busy ? spinner('Searching…') : state === 'silent' ? note('The search does not answer right now.', 'Press Return to try again.') : note('No Results', 'Press Return to look for it on the map.')),
  onopen: () => { pageBox.hidden = true },
  onclose: () => { pageBox.hidden = false },
  onpick: (p) => { if (p.group) { typed(p.name); app.search(p.name, { group: p.group }) } else { typed(p.name); app.open(p) } },
  onenter: (text) => app.search(text),
})

const NEAR = ['fuel', 'pharmacy', 'restaurant', 'grocery', 'bank', 'parking', 'cafe', 'hotel', 'bar']
const COLOURS = { fuel: 'blue', pharmacy: 'red', restaurant: 'orange', grocery: 'yellow', bank: 'grey', parking: 'blue', cafe: 'orange', hotel: 'purple', bar: 'orange' }
const recentRow = (p, i, action = 'recent') => html`<button type="button" class="recent" data-do="${action}" data-i="${i}">${action === 'kept' ? sign(p, 26) : icon(p.kind === 'pin' ? 'pin' : 'search', 17)}<span>${p.name}<small>${p.address || p.area ? ` · ${p.address ?? p.area}` : ''}</small></span></button>`

const PAGES = {
  search() {
    const recent = app.recents.all()
    draw(pageBox, html`
      ${recent.length ? html`<h2><button type="button" data-do="page" data-page="recents">Recently Searched ${icon('next', 12)}</button></h2><div class="rows">${recent.slice(0, 3).map((p, i) => recentRow(p, i))}</div>` : ''}
      <h2>Find Nearby</h2>
      <div class="near">${NEAR.map((id) => html`<button type="button" data-do="near" data-group="${id}"><span class="sign" data-c="${COLOURS[id]}" style="--s:30px">${icon(kinds[GROUPS[id].kind][0], 17)}</span>${GROUPS[id].name}</button>`)}</div>
      ${phone() ? html`<h2><button type="button" data-do="page" data-page="guides">Guides ${icon('next', 12)}</button></h2><div class="covers">${guides.slice(0, 4).map(cover)}</div>` : ''}
      <p class="fine">A map on open data, in the style of Apple Maps. Not made by Apple.</p>`)
  },

  results() {
    const r = app.results
    if (!r) { PAGES.search(); return }
    const chosen = now.filters ?? {}
    const has = (good) => r.places.some((p) => p.good?.includes(good))
    const chips = [
      r.places.some((p) => openText(p)?.open) && chip('filter', 'Open Now', chosen.open, '', false),
      ...[['wheelchair', 'Step-Free'], ['wifi', 'Wi-Fi'], ['outside', 'Tables Outside'], ['card', 'Takes Cards'], ['pets', 'Dogs Welcome']].filter(([k]) => has(k)).map(([k, word]) => html`<button type="button" class="chip" data-do="filter" data-good="${k}" aria-pressed="${String(!!chosen[k])}">${word}</button>`),
    ].filter(Boolean)
    draw(pageBox, html`
      ${chips.length ? html`<div class="chips strip">${chips}</div>` : ''}
      ${r.state === 'busy' ? spinner('Searching…')
        : r.state === 'silent' ? html`${note('The search does not answer right now.')}<button type="button" class="wide" data-do="again">Try Again</button>`
        : !r.shown.length ? note('No Results', r.places.length ? 'Nothing here fits all of these filters.' : 'Move the map or search for something else.')
        : r.shown.map((p, i) => card(p, i))}
      ${r.state === 'ready' && r.shown.length ? html`<p class="fine">${r.shown.length === 1 ? '1 place' : `${r.shown.length} places`}, from OpenStreetMap.</p>` : ''}`)
  },

  recents() {
    const list = app.recents.all()
    draw(pageBox, list.length ? html`<div class="rows">${list.map((p, i) => recentRow(p, i))}</div><button type="button" class="wide" data-do="forget">Clear Recents</button>` : note('No Recents', 'Places you open are kept here, only in this browser.'))
  },
  saved() {
    const list = app.saved.all()
    draw(pageBox, list.length ? html`<div class="rows">${list.map((p, i) => recentRow(p, i, 'kept'))}</div>` : note('Nothing Saved', 'The bookmark on a place keeps it here, only in this browser.'))
  },

  guides() {
    const wanted = now.where ?? 'Worldwide', list = guides.filter((g) => wanted === 'Worldwide' || g.section === wanted), [first] = list
    draw(pageBox, html`<button type="button" class="where" data-do="where" aria-haspopup="true">${wanted} ${icon('down', 11)}</button>
      <div class="covers wide-first">${cover(first)}</div>
      ${['Greece', 'Cities', 'Themes'].map((section) => { const part = list.filter((g) => g !== first && g.section === section); return part.length ? html`<h2>${section}</h2><div class="covers">${part.map(cover)}</div>` : '' })}`)
  },
  guide() {
    const guide = guideNamed(app.results?.guide), r = app.results
    if (!guide || !r) return
    draw(pageBox, html`<div class="hero" style="--photo:url('${guide.photo}')"><h1>${guide.title}</h1></div>
      <p class="fine">${r.places.length} landmarks. All of them stand on the map in 3D.</p>
      ${r.shown.map((p, i) => card(p, i, p.number))}
      <p class="fine">Texts from Wikipedia, photos from Wikimedia Commons. Their makers are named with each photo.</p>`)
  },

  place() {
    const p = app.place
    if (!p) return
    const open = openText(p), code = osmCode(p.id), web = /^https?:/.test(p.website ?? '') ? p.website : null
    const kept = now.kept ??= {}
    const facts = [
      open && ['Hours', html`<span class="${open.open ? (open.soon ? 'warn' : 'good') : 'bad'}">${open.word}</span>`],
      p.stars && ['Class', html`${p.stars} ${icon('star', 14)}`],
      p.entry && ['Entry', p.entry],
      p.pays?.length && ['Accepts', html`<span class="signs">${p.pays.includes('card') ? icon('card', 20) : ''}${p.pays.includes('phone') ? icon('phone', 18) : ''}${p.pays.includes('cash') ? icon('bank', 20) : ''}</span>`],
      me && ['Distance', ui.dist(metres(me.at, p.at))],
    ].filter(Boolean)
    const button = (action, sign, word, main) => html`<button type="button" class="${main ? 'main' : ''}" data-do="${action}">${icon(sign, 20)}${word}</button>`
    const buttons = [
      button('ways', 'bend', 'Directions', true),
      p.phone && html`<a href="tel:${p.phone.replace(/[^\d+]/g, '')}">${icon('call', 20)}Call</a>`,
      web && html`<a href="${web}" target="_blank" rel="noopener">${icon('web', 20)}Website</a>`,
      p.landmark && button('stand', 'box', 'See in 3D'),
      button('around', 'search', 'Nearby'),
    ].filter(Boolean).slice(0, 4)
    const long = (p.about ?? '').length > 210
    const photos = p.photos ?? [], lines = addressLines(p)
    const rows = [
      open && html`<button type="button" class="row" data-do="hours" aria-expanded="${String(!!kept.hours)}"><span><small>Hours</small>${open.line}</span>${icon(kept.hours ? 'up' : 'down', 13)}</button>${kept.hours ? hoursTable(p.hours) : ''}`,
      !open && p.hours && html`<div class="row"><span><small>Hours</small>${MapUI.hoursText(p.hours)}</span></div>`,
      p.phone && html`<a class="row" href="tel:${p.phone.replace(/[^\d+]/g, '')}"><span><small>Phone</small><em>${p.phone}</em></span></a>`,
      web && html`<a class="row" href="${web}" target="_blank" rel="noopener"><span><small>Website</small><em>${web.replace(/^https?:\/\/(www\.)?|\/$/g, '')}</em></span></a>`,
      html`<button type="button" class="row" data-do="copy" data-text="${lines.join(', ') || links.spot(p.at)}"><span><small>${lines.length ? 'Address' : 'Coordinates'}</small>${lines.length ? lines.map((line, i) => html`${i ? html`<br>` : ''}${line}`) : links.spot(p.at)}</span>${icon('copy', 15)}</button>`,
    ].filter(Boolean)
    const good = { wheelchair: 'Step-free access', wifi: 'Free Wi-Fi', toilet: 'Toilets', outside: 'Tables outside', pets: 'Dogs welcome', card: 'Takes cards', parking: 'Parking', air: 'Air conditioning', elevator: 'Lift' }
    const inside = p.landmark ? guidesWith(p.landmark).slice(0, 2) : []
    draw(pageBox, html`
      <div class="name"><h1>${p.name}</h1>${p.local && p.local !== p.name ? html`<p class="local">${p.local}</p>` : ''}<p>${dots(sentence(p.label ?? kinds[p.kind]?.[2]), p.area)}</p></div>
      <div class="acts">${buttons}</div>
      ${facts.length ? html`<dl class="facts">${facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>` : ''}
      ${photos.length ? html`<div class="pictures strip">${photos.map((x, i) => html`<button type="button" data-do="photo" data-i="${i}" data-photo aria-label="Photo ${i + 1} of ${p.name}"><img src="${x.src}" alt="${x.title ?? ''}" loading="lazy" draggable="false"></button>`)}</div>` : ''}
      ${p.about ? html`<h2>About</h2><div class="box about"><p class="${long && !kept.about ? 'cut' : ''}">${p.about}</p>${long && !kept.about ? html`<button type="button" data-do="more">More</button>` : ''}</div>${p.source ? html`<a class="out" href="${p.source.url}" target="_blank" rel="noopener">More on ${p.source.name} ${icon('out', 11)}</a>` : ''}` : now.busy ? html`<div class="box about bare"><i></i><i></i><i></i></div>` : ''}
      ${p.good?.some((g) => good[g]) ? html`<h2>Good to Know</h2><ul class="box goods">${p.good.filter((g) => good[g]).map((g) => html`<li>${icon(g === 'outside' ? 'seats' : g, 18)}${good[g]}</li>`)}</ul>` : ''}
      <h2>Details</h2><div class="box rows-in">${rows}</div>
      ${inside.length ? html`<h2>In Guides</h2><div class="covers">${inside.map(cover)}</div>` : ''}
      <div class="box rows-in quiet"><button type="button" class="row" data-do="look-here"><span>Photos From the Street</span>${icon('look', 18)}</button><button type="button" class="row" data-do="send"><span>Send to a Phone</span>${icon('phone', 17)}</button>${p.kind === 'pin' ? '' : html`<a class="row" href="${links.osmEdit(p.at, 18, code)}" target="_blank" rel="noopener"><span>Correct This Place</span>${icon('out', 14)}</a>`}</div>
      <p class="fine">${links.spot(p.at)}</p>`)
  },

  directions() {
    drawTrip()
  },
  steps() {
    const r = trip.route
    if (!r) { back(); return }
    const [from, to] = trip.ends
    const end = (p, role) => html`<li><button type="button" class="step" data-do="end" data-i="${role === 'start' ? 0 : 1}"><span class="bullet" data-role="${role}" data-c="${colour(p.kind)}">${role === 'end' ? icon((kinds[p.kind] ?? kinds.place)[0], 15) : ''}</span><span><b>${p.name}</b><small>${p.address ?? p.area ?? p.label ?? ''}</small></span></button></li>`
    const { from: leave, to: arrive } = trip.times(r)
    draw(pageBox, html`<div class="sum"><div><b>${ui.time(r.min)}</b><p>${ui.clock(leave)} to ${ui.clock(arrive)} · ${ui.dist(r.km * 1000)}</p></div><button type="button" class="pill" data-do="ride">${icon(riding ? 'close' : 'play', 14)}${riding ? 'Stop' : 'Preview'}</button></div>
      <h3>Steps</h3><ol class="box steps">${end(from, 'start')}${r.steps.map((s, i) => (s.type === 'arrive' ? '' : html`<li><button type="button" class="step" data-do="step" data-i="${i}"><span class="turn">${ui.raw.turn(s.turn, 28)}</span><span><b>${ui.dist(s.m)}</b><small>${s.text}</small></span></button></li>`))}${end(to, 'end')}</ol>
      <button type="button" class="wide" data-do="print">${icon('print', 16)}Print</button>
      <p class="fine">Ways from OpenStreetMap by FOSSGIS. Times are without traffic.</p>`)
  },
}

const cover = (g) => html`<button type="button" class="cover" data-do="guide" data-id="${g.id}"><img src="${g.photo}" alt="" loading="lazy" draggable="false"><span>${g.title}</span></button>`
const card = (p, i, number) => {
  const open = openText(p)
  return html`<article class="card"><button type="button" class="open" data-do="result" data-i="${i}"><span class="title">${number ? html`<i>${number}</i>` : ''}${p.name}</span><small>${dots(number ? p.local ?? '' : sentence(p.label ?? ''), number ? '' : streetOf(p), me && ui.dist(metres(me.at, p.at)))}</small>${open ? html`<small>${open.line}</small>` : ''}${p.about ? html`<small class="two">${p.about}</small>` : ''}</button>${p.photos?.length ? html`<button type="button" class="photo" data-do="result" data-i="${i}" data-photo tabindex="-1" aria-hidden="true"><img src="${p.photos[0].src}" alt="" loading="lazy" draggable="false"></button>` : ''}</article>`
}
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const hoursTable = (hours) => {
  const { week, today } = ui.week(hours)
  return week ? html`<table class="hours">${DAYS.map((name, i) => html`<tr class="${i === today ? 'today' : ''}"><th scope="row">${name}</th><td>${week[i].length ? week[i].map(([a, b], n) => html`${n ? html`<br>` : ''}${b - a >= 1440 ? '24 hours' : `${ui.clock(a)} to ${ui.clock(b)}`}`) : 'Closed'}</td></tr>`)}</table>` : ''
}

// ── directions ──
let aim = null // the stop one is typing in
function drawTrip() {
  const { mode, routes, state, avoid, when } = trip
  const modes = [['car', 'car', 'Drive'], ['walk', 'walk', 'Walk'], ['bike', 'cycle', 'Cycle']]
  const bullet = (p, i) => (p ? html`<span class="bullet" data-role="${i === 0 ? 'start' : 'end'}" data-c="${colour(p.kind)}">${i === 0 ? '' : p.me ? icon('person', 13) : icon((kinds[p.kind] ?? kinds.place)[0], 12)}</span>` : html`<span class="bullet" data-role="add">${icon('plus', 11)}</span>`)
  const last = trip.stops.length - 1, goOn = keepTyping(pageBox, '.stop input')
  draw(pageBox, html`
    <div class="modes" role="group" aria-label="How to go">${modes.map(([id, sign, word]) => html`<button type="button" data-do="mode" data-mode="${id}" aria-pressed="${String(id === mode)}" aria-label="${word}${trip.minutes[id] ? `, ${ui.time(trip.minutes[id])}` : ''}" title="${word}${trip.minutes[id] ? `, ${ui.time(trip.minutes[id])}` : ''}">${icon(sign, id === 'bike' ? 24 : 21)}</button>`)}</div>
    <div class="box stops">${trip.stops.map((p, i) => html`<div class="stop">${bullet(p, i)}<input data-i="${i}" value="${p?.name ?? ''}" placeholder="${i === 0 ? 'From' : i === last ? 'To' : 'Stop'}" aria-label="${i === 0 ? 'From' : i === last ? 'To' : `Stop ${i}`}" class="${p ? '' : 'blue'}">${trip.stops.length > 2 ? html`<button type="button" class="off" data-do="drop" data-i="${i}" aria-label="Leave out ${p?.name ?? 'this stop'}">${icon('close', 11)}</button>` : ''}<button type="button" class="drag" data-drag aria-label="Move ${p?.name ?? 'this stop'}, with the arrow keys too"></button></div>`)}
      <button type="button" class="stop add" data-do="add-stop" ${trip.complete && trip.stops.length < 8 ? '' : ui.html`disabled`}><span class="bullet" data-role="add">${icon('plus', 11)}</span>Add Stop</button></div>
    <div class="trip-hits"></div>
    <div class="under">
      <div class="chips"><button type="button" class="chip" data-do="when" aria-haspopup="true">${when ? `${when.type === 'arrive' ? 'Arrive' : 'Leave'} ${dayWord(when.date)}${ui.clock(when.date)}` : 'Now'} ${icon('down', 14)}</button>${mode === 'car' ? html`<button type="button" class="chip" data-do="avoid" aria-haspopup="true" aria-pressed="${String(avoid.size > 0)}">${avoid.size ? `Avoid ${[...avoid].map((a) => WORDS[a].toLowerCase()).join(', ')}` : 'Avoid'} ${icon('down', 14)}</button>` : ''}</div>
      ${state === 'busy' ? spinner('Finding the way…') : state === 'none' ? note('Directions Not Available', 'No way was found between these places. Try another way to go.') : state === 'silent' ? html`${note('The directions do not answer right now.')}<button type="button" class="wide" data-do="retry">Try Again</button>` : ''}
      ${routes.map((r) => way(r))}
      ${routes.length ? html`<p class="fine">Times are without traffic.</p>` : ''}
    </div>`)
  for (const field of pageBox.querySelectorAll('.stop input')) stopField(field)
  if (aim != null) { const f = pageBox.querySelector(`.stop input[data-i="${aim}"]`); aim = null; f?.focus() } else goOn()
}
const dayWord = (date) => { const days = Math.round((new Date(date).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5); return days === 0 ? '' : days === 1 ? 'tomorrow, ' : `${date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ` }
const WORDS = { tolls: 'Tolls', motorways: 'Motorways', ferries: 'Ferries' }
const quickest = () => Math.min(...trip.routes.map((r) => r.min))
const shortest = () => Math.min(...trip.routes.map((r) => r.km))
const way = (r) => {
  const { from, to } = trip.times(r), on = r.id === trip.chosen
  const tag = trip.routes.length < 2 ? '' : r.min === quickest() ? 'Fastest' : r.km === shortest() ? 'Shortest' : ''
  return html`<div class="way" data-on="${String(on)}"><button type="button" data-do="route" data-id="${r.id}" aria-pressed="${String(on)}"><b>${ui.time(r.min)}</b><span>${trip.when?.type === 'arrive' ? `Leave at ${ui.clock(from)}` : `${ui.clock(to)} ETA`} · ${ui.dist(r.km * 1000)}</span><span>${dots(tag, r.via && `Via ${r.via}`)}</span></button><button type="button" class="i" data-do="details" data-id="${r.id}" aria-label="Steps of this way">${icon('info', 22)}</button></div>`
}
/** The ways make room for the list of places */
const under = () => { const ways = $('.under', pageBox); if (ways) ways.hidden = !!$('.trip-hits > .hits:not([hidden])', pageBox) }
function stopField(f) {
  const i = +f.dataset.i, box = document.createElement('div')
  box.className = 'hits'
  $('.trip-hits', pageBox).append(box)
  chooseAll(f)
  f.addEventListener('focus', () => { if (phone()) pull.set('full') })
  const own = () => [...(me ? [me] : [{ name: 'Your location', kind: 'person', dot: true, ask: true, area: 'The browser asks you first' }]), ...app.recents.all().filter((p) => !trip.stops.some((s) => s && same(s, p))).slice(0, 5).map((p) => ({ ...p, recent: true }))]
  suggestions(f, box, {
    find: (text, tell) => (text && text !== trip.stops[i]?.name ? app.suggest(text, (list, busy, state) => tell(list.filter((p) => !p.group), busy, state)) : tell(own())),
    show: (list, { busy, state, text }) => html`<div class="box rows">${list.length ? list.map((p, n) => hit(p, n, text)) : busy ? spinner('Searching…') : note(state === 'silent' ? 'The search does not answer right now.' : 'No Results')}</div>`,
    onopen: under,
    onclose: () => { under(); if (f.isConnected && !f.value.trim() && trip.stops[i]) f.value = trip.stops[i].name },
    onpick: async (p) => {
      if (p.ask) { try { me = p = await app.locate() } catch (e) { say(e.message); f.value = ''; return } }
      setStop(i, p)
    },
    onenter: async (text, list) => { const p = list.find((x) => x.at) ?? (await app.live.anywhere(text, { at: app.middle(), zoom: map.getZoom() }).catch(() => []))?.[0]; if (p) setStop(i, p); else say('Nothing found for that') },
  })
}
function setStop(i, p) {
  const next = trip.stops.findIndex((s, n) => !s && n !== i)
  aim = next >= 0 && !phone() ? next : null
  trip.put(i, p)
}
sortable(pageBox, '.stop:not(.add)', (from, to) => trip.order(moved(trip.stops, from, to)))

let riding = null
const stopRide = () => { const was = riding; riding = null; was?.end() }

// ── what happens in the app ──
app.on('place', (p, { first, busy }) => {
  stopRide()
  if (first) {
    view.forget()
    if (now?.page === 'place') now = { page: 'place', busy }
    else { const from = now && now.page !== 'directions' && now.page !== 'steps' && !(now.page === 'search' && !past.length && phone() && !input.value); if (!from) past = []; go('place', { busy }, { from }) }
    body.scrollTop = 0
  }
  if (now?.page !== 'place') return
  now.busy = busy
  if (first) paint()
  else PAGES.place()
})
app.on('close', () => {
  if (now?.page !== 'place') return
  const last = past.pop()
  now = last ?? null
  if (now?.page === 'results' && !app.results) now = { page: 'search' }
  paint()
  if (last) body.scrollTop = last.scroll ?? 0
})
app.on('results', (r) => {
  if (now?.page === 'place') return
  const page = r.guide ? 'guide' : 'results'
  if (!r.guide) typed(r.text)
  if (now?.page === page && now.of === r) { paint(); return }
  const from = now && now.page !== page
  if (now?.page === page) now = { page, of: r }
  if (from || !now) go(page, { of: r }, { from: r.guide ? now?.page === 'guides' || now?.page === 'search' : now?.page === 'search' })
  else paint()
  if (!r.guide && !past.length) past = [{ page: 'search' }]
  if (r.guide && !past.length) past = [{ page: 'guides' }]
  again.hidden = true
})
app.on('trip', (t, what) => {
  if (what === 'open') { stopRide(); view.forget(); closeMenus(); now = { page: 'directions' }; past = []; if (!t.stops.some(Boolean)) aim = null; paint(); body.scrollTop = 0; if (phone()) pull.set(t.complete ? 'half' : 'full'); return }
  if (now?.page === 'steps' && what === 'chosen') { PAGES.steps(); return }
  if (now?.page !== 'directions') return
  if (what === 'minutes') { for (const b of pageBox.querySelectorAll('[data-mode]')) { const min = t.minutes[b.dataset.mode], word = b.title.split(',')[0]; b.title = min ? `${word}, ${ui.time(min)}` : word; b.setAttribute('aria-label', b.title) } return }
  if (what === 'stops') aim = t.stops.length - 1
  paint()
  if (phone() && what === 'routes' && t.state === 'ready' && pull.level === 'full') pull.set('half') // the way is on the map
})
app.on('guide', (id) => { const g = guideNamed(id); if (g) app.guide(g, { step: false }); else go('guides') })
app.on('home', () => { view.forget(); typed(''); now = null; past = []; paint(); if (phone()) pull.set('peek') })
app.on('saved', () => drawSide())
app.recents.on(() => drawSide(panel.hidden ? '' : ROOTS[now?.page]))
app.on('moved', ({ strayed }) => { again.hidden = !strayed; $('.look').hidden = map.getZoom() < 13 })
app.on('size', (size) => {
  document.body.dataset.size = size
  pull.turn(size === 'phone')
  if (size !== 'phone') { const chosen = app.setting('folded'); fold(chosen ?? innerWidth < 1100) }
  paint()
})
app.on('layers', () => { drawCredits(); drawTilt() })
// a tap on a name opens the place, or fills the stop that is still empty
app.on('tap', (p) => {
  const empty = now?.page === 'directions' ? trip.stops.indexOf(null) : -1
  if (empty >= 0) { setStop(empty, { ...p, metres: undefined }); return }
  app.open(p, { fly: p.city ? 'fit' : false })
})
app.on('ground', (at) => {
  const empty = now?.page === 'directions' ? trip.stops.indexOf(null) : -1
  if (empty >= 0) { const p = { name: links.spot(at), kind: 'pin', at }; setStop(empty, p); app.live.addressAt(at).then((found) => { if (trip.stops[empty]?.at === at) { trip.stops[empty].name = found.name; trip.stops[empty].area = found.area; if (now?.page === 'directions') paint() } }).catch(() => {}); return }
  if (now?.page === 'place') app.close()
})
app.on('street', (spot) => lookAt(spot))
app.on('menu', ({ at, point }) => {
  const box = map.getContainer().getBoundingClientRect(), to = { name: 'Dropped pin', kind: 'pin', at }
  const items = [['Directions to Here', () => app.directions({ from: me, to })], ['Directions From Here', () => app.directions({ from: to })], ['Drop Pin', () => app.open(to, { fly: false })], ['Copy Coordinates', () => { copy(links.spot(at)); say('Coordinates copied') }]]
  const list = dom(html`<ul class="menu">${items.map(([word], i) => html`<li><button type="button" data-n="${i}">${word}</button></li>`)}</ul>`)
  const pop = popover(map.getCanvas(), list, { at: { x: box.left + point.x, y: box.top + point.y }, gap: 0 })
  list.onclick = (e) => { const b = e.target.closest('[data-n]'); if (!b) return; pop.close(); items[b.dataset.n][1]() }
})

// ── buttons on the map ──
const again = $('.again')
draw($('.top-right'), html`<div class="glass stack"><button type="button" data-do="kind" aria-label="Kind of map" aria-haspopup="true">${icon('folded', 20)}</button><button type="button" data-do="me" aria-label="Where am I">${icon('here', 16)}</button></div>
  <button type="button" class="glass compass" data-do="north" aria-label="North up"><svg viewBox="0 0 36 36" aria-hidden="true">${ui.html`${Array.from({ length: 24 }, (_, i) => (i % 6 ? ui.html`<path d="M18 3.2v2" transform="rotate(${i * 15} 18 18)"/>` : ''))}`}<path class="major" d="M3 18h3.500M29.500 18H33M18 29.500V33"/><path class="north" d="M18 1.800l2.600 4.400h-5.200z"/></svg><b>N</b></button>
  <button type="button" class="glass tilt" data-do="tilt" aria-label="See it in 3D">3D</button>`)
draw($('.bottom-right'), html`<p class="credits"></p><div class="glass stack" data-room><button type="button" data-do="in" aria-label="Zoom in">${icon('plus', 16)}</button><button type="button" data-do="out" aria-label="Zoom out">${icon('minus', 16)}</button></div>`)
$('.look').innerHTML = icon('look', 21)
$('.side .fold').innerHTML = icon('sidebar', 20)
draw($('.mend'), html`<b>Something missing here?</b><span>Add It to the Map ${icon('out', 8)}</span>`)
$('.mend').addEventListener('click', (e) => { e.currentTarget.href = links.osmEdit(app.middle(), map.getZoom()) })
$('.mend').href = links.osmEdit(app.middle(), 18)
const drawCredits = () => { $('.credits').dataset.over = app.layers.now.kind === 'standard' ? 'map' : 'photo'; draw($('.credits'), [['© OpenStreetMap', 'https://www.openstreetmap.org/copyright'], ['OpenMapTiles', 'https://openmaptiles.org'], ['OpenFreeMap', 'https://openfreemap.org'], ...(app.layers.now.kind === 'standard' ? [['Mapterhorn', 'https://mapterhorn.com/attribution']] : [[html`<span>Satellite: </span>VersaTiles`, 'https://versatiles.org/sources/']]), ['Privacy', './about.html']].map(([word, url]) => html`<a href="${url}" target="_blank" rel="noopener">${word}</a>`)) }
const drawTilt = () => { const flat = map.getPitch() < 15; $('.tilt').textContent = flat ? '3D' : '2D'; $('.tilt').setAttribute('aria-label', flat ? 'See it in 3D' : 'See it from above') }
const turnCompass = () => { $('.compass').toggleAttribute('data-turned', Math.abs(map.getBearing()) > 1); $('.compass svg').style.transform = `rotate(${-map.getBearing()}deg)`; const b = (map.getBearing() + 360) % 360; $('.compass b').textContent = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(b / 45) % 8] }
map.on('rotate', turnCompass)
map.on('pitchend', drawTilt)
map.on('moveend', drawTilt)

const KINDS = [['standard', 'Standard'], ['hybrid', 'Hybrid'], ['satellite', 'Satellite']]
const picture = (kind) => html`<svg viewBox="0 0 70 57" aria-hidden="true">${kind === 'standard'
  ? html`<path fill="#f7f1e4" d="M0 0h70v57H0z"/><path fill="#b9e39b" d="M0 0h27L18 26 0 33z"/><path fill="#d9d5cb" d="M31 4l13 5-4 12-13-5zM50 32l14 5-4 11-14-5zM34 37l9 3-3 9-9-3z"/><path fill="none" stroke="#fff" stroke-width="4" d="M24 0 12 57M0 40 70 57M33 26 70 38"/><path fill="none" stroke="#8c99ab" stroke-width="8" d="M48-4C44 18 58 26 74 34"/><path fill="none" stroke="#fff" stroke-width="1" stroke-dasharray="4 3" d="M48-4C44 18 58 26 74 34"/>`
  : html`<path fill="#5f6b4c" d="M0 0h70v57H0z"/><path fill="#3f5236" d="M0 0h27L18 26 0 33z"/><path fill="#8d8a78" d="M31 4l13 5-4 12-13-5z"/><path fill="#a79f8d" d="M50 32l14 5-4 11-14-5z"/><path fill="#77765f" d="M34 37l9 3-3 9-9-3zM4 42l10 4-3 8-11-4z"/><g fill="#33452d"><circle cx="8" cy="8" r="4"/><circle cx="17" cy="13" r="3"/><circle cx="7" cy="21" r="3.500"/><circle cx="62" cy="12" r="4"/><circle cx="56" cy="20" r="3"/><circle cx="24" cy="50" r="3"/></g><path fill="none" stroke="${kind === 'hybrid' ? '#f5efe0' : '#8b8b84'}" stroke-width="3" d="M24 0 12 57M0 40 70 57M33 26 70 38"/><path fill="none" stroke="${kind === 'hybrid' ? '#ffd66b' : '#6d6e6b'}" stroke-width="7" d="M48-4C44 18 58 26 74 34"/>`}</svg>`

const view = streetView(app, street, {
  buttons: html`<button type="button" class="round" data-do="grow" aria-label="Larger or smaller">${icon('area', 16)}</button><button type="button" class="round" data-do="unlook" aria-label="Close">${icon('close', 14)}</button>`,
  onstate: (state) => { $('.look').setAttribute('aria-pressed', String(!!state)); $('.look').toggleAttribute('data-busy', !!state?.busy); if (!state) street.classList.remove('grown') },
})
// around a place its next streets count, on the open map everything that is near the middle
const lookAt = async (spot) => { try { if (!(await view.open(spot))) say('No photos from the street here yet') } catch (e) { say(e.message) } }
const wide = () => { const [[w], [e]] = app.inSight(), y = app.middle()[1]; return Math.round(Math.max(90, Math.min(700, metres([w, y], [e, y]) / 5))) }

// ── every button of the page ──
const list = { recent: () => app.recents.all(), kept: () => app.saved.all() }
const openFrom = (name) => (b) => { const p = list[name]()[b.dataset.i]; if (p) { if (p.name && now?.page === 'search') typed(''); app.open(p) } }
actions(document.body, {
  home: () => shut(),
  shut,
  back: () => { if (now?.page === 'steps') { stopRide(); now = { page: 'directions' }; past = []; paint(); return } if (now?.page === 'results') { past = []; shut(); go('search'); return } if (now?.page === 'guide') { const to = past.pop() ?? { page: 'guides' }; app.home(); now = to; past = []; paint(); body.scrollTop = to.scroll ?? 0; return } back() },
  fold: () => fold(!document.body.classList.contains('folded'), true),
  page: (b) => {
    const { page } = b.dataset
    stopRide()
    if (page === 'directions') { app.directions({}); if (!phone()) $('.stop input', pageBox)?.focus(); return }
    if (page === 'recents') { go('recents', {}, { from: now?.page === 'search' || (phone() && !now) }); if (!past.length) past = [{ page: 'search' }]; return }
    if (app.place || app.results || app.tripOn) app.home()
    go(page)
    if (page === 'search' && !phone()) input.focus()
  },
  clear: () => { typed(''); if (now?.page === 'results') { shut(); go('search') } input.focus() },
  near: (b) => { typed(GROUPS[b.dataset.group].name); app.search('', { group: b.dataset.group }) },
  recent: openFrom('recent'),
  kept: openFrom('kept'),
  forget: () => { app.recents.clear(); paint() },
  result: (b) => app.open(app.results.shown[b.dataset.i], { fly: app.results.guide ? undefined : false }),
  again: () => { const r = app.results; if (r) app.search(r.group ? '' : r.text, { group: r.group, stay: true }) },
  filter: (b) => {
    const on = now.filters ??= {}, key = b.dataset.good ?? 'open'
    on[key] = !on[key]
    const { filters } = now
    app.filter((p) => Object.entries(filters).every(([k, wanted]) => !wanted || (k === 'open' ? openText(p)?.open : p.good?.includes(k))))
    PAGES.results()
  },
  guide: (b) => app.guide(guideNamed(b.dataset.id)),
  where: (b) => {
    const el = dom(html`<ul class="menu checks">${['Worldwide', 'Greece', 'Cities', 'Themes'].map((w) => html`<li><button type="button" data-w="${w}" aria-pressed="${String(w === (now.where ?? 'Worldwide'))}">${icon('check', 13)}${w}</button></li>`)}</ul>`), pop = popover(b, el)
    el.onclick = (e) => { const w = e.target.closest('[data-w]'); if (w) { pop.close(); now.where = w.dataset.w; paint() } }
  },
  // a place
  ways: () => { const to = app.place; app.directions({ from: me, to }); if (!me && !phone()) $('.stop input', pageBox)?.focus() },
  stand: () => app.see3d(app.place.landmark),
  save: () => { app.toggleSave(app.place); paint(); $('[data-do=save]', head)?.focus({ preventScroll: true }) },
  around: () => { const at = app.place.at; app.close(); past = []; map.easeTo({ center: at, zoom: Math.max(15, map.getZoom()) }); go('search') },
  hours: () => { now.kept.hours = !now.kept.hours; PAGES.place() },
  more: () => { now.kept.about = true; PAGES.place() },
  copy: (b) => { copy(b.dataset.text); say('Copied') },
  photo: (b) => photoViewer(app, app.place.photos, +b.dataset.i, app.place.name),
  'look-here': () => lookAt({ at: app.place.at }),
  send: () => {
    const link = links.shareLink(app)
    dialog(dom(html`<div class="code"><h2>Send to a Phone</h2><p>Point the camera of the phone at this.</p>${ui.html([links.square(link)])}<button type="button" class="wide" data-close>Done</button></div>`), { cls: 'small-window' })
  },
  share: async () => { const link = links.shareLink(app); if (phone() && navigator.share) { try { await navigator.share({ title: app.place?.name ?? 'Maps', url: link }) } catch {} return } await copy(link); say('Link copied') },
  // directions
  mode: (b) => trip.setMode(b.dataset.mode),
  'add-stop': () => trip.add(),
  drop: (b) => trip.drop(+b.dataset.i),
  retry: () => trip.ask(),
  route: (b) => { if (b.dataset.id === trip.chosen) { go('steps') } else trip.choose(b.dataset.id) },
  details: (b) => { trip.choose(b.dataset.id); go('steps') },
  step: (b) => { const s = trip.route.steps[b.dataset.i]; map.flyTo({ center: s.at, zoom: 17.4, duration: 900 }) },
  end: (b) => { const p = trip.ends[b.dataset.i]; map.flyTo({ center: p.at, zoom: 17, duration: 900 }) },
  when: (b) => {
    const { when } = trip, type = when?.type ?? 'now', day = new Date(when?.date ?? Date.now()), local = new Date(day - day.getTimezoneOffset() * 6e4).toISOString().slice(0, 16)
    const el = dom(html`<div class="when"><div class="seg" role="group">${[['now', 'Now'], ['leave', 'Leave At'], ['arrive', 'Arrive By']].map(([id, word]) => html`<button type="button" data-t="${id}" aria-pressed="${String(id === type)}">${word}</button>`)}</div><input type="datetime-local" value="${local}" aria-label="Day and time" ${type === 'now' ? ui.html`hidden` : ''}></div>`), pop = popover(b, el), time = $('input', el)
    let kind = type
    const set = () => trip.setWhen(kind === 'now' ? null : { type: kind, date: new Date(time.value || Date.now()) })
    el.onclick = (e) => { const t = e.target.closest('[data-t]'); if (!t) return; kind = t.dataset.t; for (const x of el.querySelectorAll('[data-t]')) x.setAttribute('aria-pressed', x === t); time.hidden = kind === 'now'; if (kind === 'now') { pop.close(); trip.setWhen(null) } else { time.focus() } }
    time.onchange = set
    time.onkeydown = (e) => { if (e.key === 'Enter') { set(); pop.close() } }
  },
  avoid: (b) => {
    const el = dom(html`<ul class="menu checks">${Object.entries(WORDS).map(([id, word]) => html`<li><button type="button" data-a="${id}" aria-pressed="${String(trip.avoid.has(id))}">${icon('check', 13)}${word}</button></li>`)}</ul>`), pop = popover(b, el)
    el.onclick = (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return; const next = new Set(trip.avoid); next.has(a) ? next.delete(a) : next.add(a); pop.close(); trip.setAvoid(next) }
  },
  ride: () => {
    if (riding) { stopRide(); PAGES.steps(); return }
    document.body.classList.add('riding')
    place()
    const ride = ui.guide({ ...trip.route, to: trip.ends[1] }, { report: false, onend: (stopped) => { if (stopped) stopRide() } })
    riding = { end: () => { ride.stop(); document.body.classList.remove('riding'); place(); map.jumpTo({ pitch: 0, bearing: 0 }); if (trip.route) ui.fit(MapUI.box(trip.route.line)); if (now?.page === 'steps') PAGES.steps() } }
    ride.play({ speed: Math.max(5, (trip.route.min * 60) / 45) }) // the whole way in about 45 seconds
    PAGES.steps()
  },
  print: () => printPage(app),
  // the map
  in: () => map.zoomIn(),
  out: () => map.zoomOut(),
  north: () => map.easeTo({ bearing: 0, pitch: 0, duration: 500 }),
  tilt: () => map.easeTo(map.getPitch() < 15 ? { pitch: 60, zoom: Math.max(map.getZoom(), 15.6), duration: 800 } : { pitch: 0, duration: 600 }),
  me: async (b) => { b.dataset.busy = ''; try { me = await app.goToMe(); b.setAttribute('aria-pressed', 'true'); draw(b, icon('herenow', 18)) } catch (e) { say(e.message) } delete b.dataset.busy },
  kind: (b) => {
    const el = dom(html`<div class="kinds" role="group" aria-label="Kind of map">${KINDS.map(([id, word]) => html`<button type="button" data-k="${id}" aria-pressed="${String(app.layers.now.kind === id)}"><i>${picture(id)}</i>${word}</button>`)}</div>`), pop = popover(b, el, { side: 'left', gap: 8 })
    el.onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; for (const x of el.querySelectorAll('[data-k]')) x.setAttribute('aria-pressed', x.dataset.k === k); app.layers.set({ kind: k }) }
  },
  look: () => { if (!street.hidden) { view.close(); return } lookAt(app.place ? { at: app.place.at } : { at: app.middle(), far: wide() }) },
  unlook: () => view.close(),
  grow: () => street.classList.toggle('grown'),
})
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.target.closest?.('input, dialog') && now) { if (now.page === 'place') app.close(); else shut() } })
new ResizeObserver(() => place()).observe(side)

if (location.protocol === 'file:') document.documentElement.classList.add('page-file')
if (window !== window.top) document.documentElement.classList.add('page-framed')
app.begin()
drawCredits()
turnCompass()
Object.assign(globalThis, { app })
