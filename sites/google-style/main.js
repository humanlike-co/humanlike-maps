// A map site in the style of Google Maps on the web. What it can do is in ../shared; here is how it looks and answers.
import './letters.css'
import './style.css'
import { GROUPS, MapUI, createApp, kinds, landmarks, metres, same } from '../shared/app.js'
import { guideNamed, guides, guidesWith } from '../shared/guides.js'
import { plain } from '../shared/kinds.js'
import * as links from '../shared/links.js'
import { addressLines, osmCode, streetOf } from '../shared/live.js'
import { photoViewer } from '../shared/photos.js'
import { store } from '../shared/store.js'
import { streetView } from '../shared/street.js'
import { $, actions, chooseAll, closeMenus, copy, dialog, draw, keepTyping, marked, moved, popover, printPage, say, sheet, sortable, suggestions } from '../shared/view.js'
import { tile, town } from './pictures.js'

const app = createApp({ look: 'google', container: 'map', phone: 700, resultColour: '#ea4335' })
const { map, ui, trip } = app
const { html, dom } = ui
const icon = ui.raw.icon
const raw = (text) => html([text])

const rail = $('.rail'), panel = $('.panel'), body = $('.panel .body'), pageBox = $('.panel .page'), foot = $('.foot'), search = $('.search'), hits = $('.hits'), beside = $('.beside'), tripTop = $('.trip-top'), chipsTop = $('.chips-top'), layersBox = $('.layers'), street = $('.street')
const phone = () => ui.size === 'phone'

// ── pages of the panel ──
// `now` is what the panel shows; `past` are the pages one can go back to. A place opened from a list stands beside the list when there is room.
let now = null
let past = []
let me = null // where the person is, once they asked for it
let kept = {} // what is unfolded in the page of a place
const BARE = new Set(['directions', 'steps', 'saved', 'list', 'recents']) // pages with a head of their own, without the search box
const NAMES = { results: 'Results', place: 'Place', directions: 'Directions', steps: 'Steps', saved: 'Saved', list: 'List', recents: 'Recents' }
const listed = () => now?.page === 'results' && !!app.results // a landmark found by its name leaves no list
const roomBeside = () => !phone() && innerWidth >= 1240 && listed()

function go(page, data = {}, { from = true } = {}) {
  closeMenus()
  field.close()
  if (now && from && now.page !== page) past.push({ ...now, scroll: body.scrollTop })
  now = { page, ...data }
  unfold()
  paint()
  body.scrollTop = 0
  if (phone() && pull.level === 'peek') pull.set('half')
}
function shut() {
  now = null
  past = []
  app.home()
  paint()
}
body.addEventListener('scroll', () => document.body.classList.toggle('far', body.scrollTop > 150), { passive: true })
const unfold = () => document.body.classList.remove('folded')

function paint() {
  const page = now?.page ?? null
  panel.hidden = !page && !phone()
  document.body.dataset.page = page ?? 'home'
  panel.setAttribute('aria-label', page === 'place' ? app.place?.name ?? 'Place' : NAMES[page] ?? 'Directions and places nearby')
  beside.hidden = !(app.place && roomBeside())
  search.hidden = BARE.has(page)
  tripTop.hidden = !(phone() && page === 'directions')
  foot.hidden = !(page === 'results' && !app.results?.guide && app.results?.state !== 'silent' && !phone())
  $('.fold').setAttribute('aria-label', document.body.classList.contains('folded') ? 'Show the side panel' : 'Hide the side panel')
  $('.fold').innerHTML = icon(document.body.classList.contains('folded') ? 'next' : 'left', 20)
  drawRail()
  drawBox()
  drawTop()
  PAGES[page ?? 'home']()
  if (!beside.hidden) drawPlace($('.page', beside))
  place()
}
/** Tells the map how much of it the panels cover */
function place() {
  // asked anew each time: only Chrome tells a field that is taken off the page that it lost the focus, so a list cannot say when it is gone
  const aiming = [...document.querySelectorAll('.stop-hits')].some((list) => list.getClientRects().length > 0)
  document.body.classList.toggle('aiming', aiming)
  if (phone() && aiming) return // the list of places lies over the whole map for a moment
  const small = phone(), open = !panel.hidden && !document.body.classList.contains('folded')
  const left = small || looking() ? 0 : 72 + (open ? panel.offsetWidth : 0) + (beside.hidden ? 0 : beside.offsetWidth + 8)
  const bottom = small && !riding && !looking() ? Math.min(pull.height, innerHeight * 0.55) : 0, top = small && !looking() ? (tripTop.hidden ? 56 : tripTop.offsetHeight) : 0
  document.body.style.setProperty('--left', `${left}px`)
  document.body.style.setProperty('--top', `${top}px`)
  document.body.toggleAttribute('data-tight', innerWidth - left < 600)
  nameThumb()
  ui.frame.style.setProperty('--pane', `${left}px`)
  if (riding) app.cover({ left, top: 0, bottom })
  else app.frame({ left, top, bottom })
}
const PEEK = { home: 154, results: 62, place: 178, directions: 150, steps: 148, saved: 62, list: 62, recents: 62 }
const pull = sheet(panel, body, {
  levels: () => ({ peek: PEEK[now?.page ?? 'home'], half: Math.round(Math.min(430, innerHeight * 0.5, Math.max(170, innerHeight - 280))), full: innerHeight - (now?.page === 'directions' ? tripTop.offsetHeight + 8 : BARE.has(now?.page) ? 40 : 64) }),
  onmove: (height, level) => { document.body.style.setProperty('--sheet', `${Math.min(height, innerHeight * 0.62)}px`); if (level !== 'full') place() },
})

// ── small pieces ──
const colour = (kind) => (kinds[kind] ?? kinds.place)[1]
const signOf = (kind) => (kinds[kind] ?? kinds.place)[0]
const sign = (p, size = 28) => html`<span class="sign" data-c="${colour(p.kind)}" style="--s:${size}px">${icon(signOf(p.kind), size * 0.58)}</span>`
const dots = (...parts) => parts.flat().filter(Boolean).join(' · ')
const sentence = (word = '') => word.replace(/^./, (c) => c.toUpperCase())
const kindOf = (p) => sentence(p.label ?? kinds[p.kind]?.[2] ?? 'Place')
const spinner = (word) => html`<div class="wait" role="status"><svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="13"/></svg>${word}</div>`
const note = (text, more) => html`<div class="empty"><p>${text}</p>${more ? html`<p>${more}</p>` : ''}</div>`
const openText = (p) => {
  const s = ui.openNow(p.hours)
  return s && { ...s, line: html`<em class="${s.open ? (s.soon ? 'warn' : 'good') : 'bad'}">${s.word}</em>${s.more ? ` · ${s.more}` : ''}` }
}
const headOf = (title, close = true) => html`<header class="title-row"><h1>${title}</h1>${close ? html`<button type="button" class="round-x" data-do="back" aria-label="Close">${icon('close', 22)}</button>` : ''}</header>`

// ── the rail at the left ──
function drawRail() {
  const recent = app.recents.all().slice(0, 4), page = now?.page
  draw(rail, html`<button type="button" class="bare" data-do="menu" aria-label="Menu" aria-haspopup="true">${icon('burger', 24)}</button>
    <button type="button" data-do="saved" ${page === 'saved' || page === 'list' ? html`aria-current="page"` : ''}>${icon('save', 24)}<span>Saved</span></button>
    <button type="button" data-do="recents" ${recent.length ? '' : html`disabled`} ${page === 'recents' ? html`aria-current="page"` : ''}>${icon('recent', 24)}<span>Recents</span></button>
    ${recent.length ? html`<ul>${recent.map((p, i) => html`<li><button type="button" class="last" data-do="recent" data-i="${i}" title="${p.name}" ${app.place && same(p, app.place) ? html`aria-current="true"` : ''}><i ${p.photo ? '' : html`data-c="${colour(p.kind)}"`}>${p.photo ? html`<img src="${p.photo}" alt="" loading="lazy">` : icon(signOf(p.kind), 18)}</i><span>${p.name}</span></button></li>`)}</ul>` : ''}
    <button type="button" class="low" data-do="send">${icon('phone', 24)}<span>On phone</span></button>`)
}

// ── the search box ──
draw(search, html`<button type="button" class="burger" data-do="menu" aria-label="Menu">${icon('burger', 24)}</button><button type="button" class="leave" data-do="stop-typing" aria-label="Back">${icon('arrow', 24)}</button>
  <input type="search" name="q" placeholder="Search Maps" aria-label="Search Maps"><button type="submit" aria-label="Search">${icon('search', 24)}</button><button type="button" class="to" data-do="directions" aria-label="Directions">${icon('directions', 24)}</button><button type="button" class="clear" data-do="clear" aria-label="Clear the search" hidden>${icon('close', 24)}</button>`)
const input = $('input', search)
const typed = (text) => { input.value = text; drawBox() }
const drawBox = () => {
  const full = now?.page === 'results' || now?.page === 'place' || (phone() && !!input.value)
  search.toggleAttribute('data-typed', !!input.value && !full)
  $('.clear', search).hidden = !full
  $('.to', search).hidden = full
}
search.onsubmit = (e) => { e.preventDefault(); if (input.value.trim()) { input.blur(); field.close(); find(input.value.trim()) } else input.focus() }
input.addEventListener('input', drawBox)
const find = (text) => { past = []; app.search(text) }

// what one sees before typing: the last places, and what is known of the town in the middle of the map
let area = null
const townHere = async () => {
  const at = app.middle(), round = at.map((v) => Math.round(v * 50) / 50)
  if (area && metres(area.at, round) < 100) return area
  const nearest = landmarks.map((l) => ({ l, far: metres(l.at, at) })).sort((a, b) => a.far - b.far)[0]
  const next = { at: round, guide: nearest.far < 25000 ? guides.find((g) => g.where === nearest.l.area) : null }
  const [name, sky] = await Promise.all([map.getZoom() > 8 ? app.live.addressAt(round).catch(() => null) : null, app.live.weather(at).catch(() => null)])
  area = { ...next, name: name?.town || (nearest.far < 25000 ? app.live.cityName(nearest.l.area) : ''), sky }
  return area
}
const drawArea = (a) => (a && (a.name || a.sky) ? html`<section class="town-card"><h2>${a.name || 'Here'}</h2>
  ${a.sky ? html`<div class="fact">${icon(a.sky.sky, 24)}<span>${ui.options.units === 'miles' ? Math.round(a.sky.temp * 1.8 + 32) : a.sky.temp}° · ${a.sky.word}<small>${a.sky.air != null ? `Air quality ${a.sky.air}, ${a.sky.air <= 50 ? 'good' : a.sky.air <= 100 ? 'fair' : 'poor'}` : 'The weather now'}</small></span></div>` : ''}
  ${a.guide ? html`<button type="button" class="fact" data-do="guide" data-id="${a.guide.id}">${icon('sight', 24)}<span>${a.guide.title}<small>${a.guide.ids.length} landmarks in 3D</small></span>${icon('next', 20)}</button>` : ''}</section>` : '')
const hit = (p, i, text) => html`<button type="button" class="hit" data-pick="${i}">${icon(p.recent ? 'recent' : p.group ? 'search' : p.ask || p.me ? 'here' : 'goal', 24)}<span><b>${p.recent && !text ? p.name : marked(html, p.name, text, plain)}</b> <small>${p.group ? 'near here' : p.area ?? p.address ?? (p.kind === 'place' ? '' : kindOf(p))}</small></span></button>`
const field = suggestions(input, hits, {
  find: (text, tell) => {
    if (text && !(now?.page === 'place' && text === app.place?.name) && !(now?.page === 'results' && text === app.results?.text)) { app.suggest(text, tell); return }
    app.stopTyping()
    tell(app.recents.all().slice(0, 6).map((p) => ({ ...p, recent: true })))
    townHere().then((a) => { if (document.activeElement === input && !hits.hidden) { const spot = $('.town-here', hits); if (spot) draw(spot, drawArea(a)) } })
  },
  show: (list, { busy, state, text }) => html`<div class="list">${list.length ? list.slice(0, phone() ? 8 : 5 + (text ? 0 : 1)).map((p, i) => hit(p, i, p.recent && text === app.place?.name ? '' : text)) : !text ? '' : busy ? spinner('Searching') : note(state === 'silent' ? 'The search does not answer right now' : 'Nothing found for that yet', 'Press Enter to look for it on the map.')}</div>${!phone() || list.every((p) => p.recent) ? html`<div class="town-here">${area ? drawArea(area) : ''}</div>` : ''}`,
  onopen: () => search.classList.add('open'),
  onclose: () => search.classList.remove('open'),
  onpick: (p) => { past = []; if (p.group) { typed(p.name); app.search(p.name, { group: p.group }) } else { typed(p.name); app.open(p, { keep: false }) } },
  onenter: find,
})

// ── over the map: kinds of places, or filters for the results ──
const CHIPS = [['restaurant', 'Restaurants'], ['hotel', 'Hotels'], ['sight', 'Things to do'], ['museum', 'Museums'], ['transit', 'Transit'], ['pharmacy', 'Pharmacies'], ['atm', 'ATMs'], ['cafe', 'Coffee'], ['grocery', 'Groceries'], ['fuel', 'Gas stations'], ['parking', 'Parking'], ['park', 'Parks']]
const GOOD = [['wheelchair', 'Wheelchair accessible'], ['wifi', 'Wi-Fi'], ['outside', 'Outdoor seating'], ['card', 'Takes cards'], ['pets', 'Dogs welcome']]
let shownTop = ''
function drawTop() {
  const r = app.results, filters = now?.page === 'results' && r && !r.guide && beside.hidden, what = filters ? 'filters' : 'kinds'
  chipsTop.hidden = BARE.has(now?.page) || !beside.hidden || (now?.page === 'results' && !!r?.guide)
  if (filters) {
    const f = now.filters ?? {}, some = GOOD.filter(([k]) => f[k]).length, hours = r.places.some((p) => openText(p)), more = GOOD.some(([k]) => r.places.some((p) => p.good?.includes(k)))
    draw(chipsTop, html`${hours ? html`<button type="button" class="chip" data-do="hours-filter" aria-haspopup="true" aria-pressed="${String(!!f.open)}">${f.open === 'always' ? 'Open 24 hours' : f.open ? 'Open now' : 'Hours'} ${icon('down', 18)}</button>` : ''}${more ? html`<button type="button" class="chip" data-do="all-filters" aria-haspopup="true" aria-pressed="${String(some > 0)}">${icon('filter', 18)}${some ? `All filters · ${some}` : 'All filters'}</button>` : ''}`)
  } else if (shownTop !== what) {
    draw(chipsTop, html`<div class="strip">${CHIPS.map(([group, word]) => html`<button type="button" class="chip" data-do="kind" data-group="${group}">${icon(signOf(GROUPS[group].kind), 18)}${word}</button>`)}</div><button type="button" class="chip-more" data-do="more-chips" aria-label="More kinds of places">${icon('next', 18)}</button>`)
    $('.strip', chipsTop).addEventListener('scroll', chipEnds, { passive: true })
  }
  shownTop = what
  chipEnds()
}
const chipEnds = () => { const s = $('.strip', chipsTop); if (s) $('.chip-more', chipsTop).hidden = s.scrollLeft + s.clientWidth > s.scrollWidth - 8 }

// ── pages ──
const item = (p, i, number) => {
  const open = openText(p)
  return html`<article class="item" data-on="${String(!!app.place && same(p, app.place))}"><button type="button" class="open" data-do="result" data-i="${i}"><b>${number ? `${number}. ` : ''}${p.name}</b>${number && p.local ? html`<small>${p.local}</small>` : html`<small>${dots(kindOf(p), streetOf(p), me && ui.dist(metres(me.at, p.at)))}</small>`}${open ? html`<small>${open.line}</small>` : ''}${p.about ? html`<small class="two">${p.about}</small>` : ''}</button>${p.photos?.length ? html`<button type="button" class="photo" data-do="result" data-i="${i}" data-photo tabindex="-1" aria-hidden="true"><img src="${p.photos[0].src}" alt="" loading="lazy" draggable="false"></button>` : ''}</article>`
}
const row = (p, i, action, off) => html`<li class="row-of"><button type="button" data-do="${action}" data-i="${i}">${p.photo ? html`<img src="${p.photo}" alt="" loading="lazy">` : sign(p, 40)}<span><b>${p.name}</b><small>${dots(kindOf(p), p.area)}</small></span></button>${off ? html`<button type="button" class="round-x" data-do="${off}" data-i="${i}" aria-label="Take ${p.name} off this list">${icon('close', 18)}</button>` : ''}</li>`

const PAGES = {
  // only phones have a sheet when nothing is open
  home() {
    if (!phone()) { pageBox.replaceChildren(); return }
    draw(pageBox, html`<h2 class="mid">Directions</h2><div class="ways-in">${MODES.map(([id, sign, word]) => html`<button type="button" data-do="go-by" data-mode="${id}"><i>${icon(sign, 26)}</i>${word}</button>`)}</div>
      <h2 class="mid">Nearby</h2><div class="kinds-grid">${CHIPS.slice(0, 8).map(([group, word]) => html`<button type="button" data-do="kind" data-group="${group}"><i>${icon(signOf(GROUPS[group].kind), 22)}</i>${word}</button>`)}</div>
      <h2 class="mid">Landmarks in 3D</h2><div class="guide-row strip">${guides.map((g) => html`<button type="button" data-do="guide" data-id="${g.id}"><img src="${g.photo}" alt="" loading="lazy">${g.title}</button>`)}</div>
      <p class="fine">A map on open data, in the style of Google Maps. Not made by Google.</p>`)
  },

  results() {
    const r = app.results
    if (!r) return
    const guide = r.guide && guideNamed(r.guide)
    draw(pageBox, html`<header class="title-row"><h1>${guide ? guide.title : 'Results'}</h1><button type="button" class="text" data-do="share">${icon('share', 18)}Share</button></header>
      ${r.state === 'busy' ? spinner('Searching')
        : r.state === 'silent' ? html`${note('The search does not answer right now.')}<button type="button" class="tonal" data-do="again">Try again</button>`
        : !r.shown.length ? note(r.places.length ? 'Nothing here fits these filters' : `Nothing found for “${r.text}” here`, r.places.length ? '' : 'Move the map or search for something else.')
        : r.shown.map((p, i) => item(p, i, p.number))}
      ${guide ? html`<p class="fine">Texts from Wikipedia, photos from Wikimedia Commons. Their makers are named with each photo.</p>` : ''}`)
  },

  place() { drawPlace(pageBox) },

  saved() {
    draw(pageBox, html`${headOf('Saved')}<ul class="lists">${allLists().map((l) => { const n = inList(l.id).length; return html`<li class="row-of"><button type="button" data-do="list" data-id="${l.id}"><span class="sign plain" style="--s:40px">${icon(l.icon, 22)}</span><span><b>${l.name}</b><small>${n === 1 ? '1 place' : `${n} places`}</small></span></button></li>` })}</ul>
      <button type="button" class="text new" data-do="new-list">${icon('plus', 20)}New list</button><p class="fine">Kept only in this browser.</p>`)
  },
  list() {
    const l = allLists().find((x) => x.id === now.id)
    if (!l) { go('saved', {}, { from: false }); return }
    const places = inList(l.id)
    draw(pageBox, html`${headOf(l.name)}${places.length ? html`<ul class="lists">${places.map((p, i) => row(p, i, 'kept', 'unkeep'))}</ul>` : note('Nothing here yet', 'Open a place and press Save to put it on this list.')}${l.own ? html`<button type="button" class="text new" data-do="drop-list">${icon('trash', 20)}Delete this list</button>` : ''}`)
  },
  recents() {
    const list = app.recents.all()
    draw(pageBox, html`${headOf('Recents')}${list.length ? html`<ul class="lists">${list.map((p, i) => row(p, i, 'recent', 'forget'))}</ul><button type="button" class="text new" data-do="forget-all">${icon('trash', 20)}Clear all</button>` : note('No recents', 'Places you open are kept here, only in this browser.')}`)
  },

  directions() { drawTrip() },
  steps() {
    const r = trip.route
    if (!r) { app.home(); return }
    const [from, to] = trip.ends, { from: leave, to: arrive } = trip.times(r)
    const line = (p) => [p.name, streetOf(p), p.area].filter((v, i, all) => v && all.indexOf(v) === i).join(', ')
    draw(pageBox, html`<header class="way-head"><button type="button" class="round-x" data-do="to-routes" aria-label="Back to the ways">${icon('arrow', 24)}</button><p><span>from</span> ${line(from)}<br><span>to</span> ${line(to)}</p></header>
      <div class="way-sum"><h1>${ui.time(r.min)} <span>(${ui.dist(r.km * 1000)})</span></h1><div><button type="button" class="round-x" data-do="send" aria-label="Send to a phone">${icon('phone', 24)}</button><button type="button" class="round-x" data-do="share" aria-label="Share">${icon('share', 24)}</button><button type="button" class="round-x" data-do="print" aria-label="Print">${icon('print', 24)}</button></div>
        <p>${r.via ? `via ${r.via}` : MODES.find(([id]) => id === trip.mode)[2]}</p><p>${ui.clock(leave)} to ${ui.clock(arrive)}, without traffic</p><button type="button" class="filled" data-do="ride">${icon(riding ? 'close' : 'play', 18)}${riding ? 'Stop' : 'Preview'}</button></div>
      <ol class="steps"><li class="end"><i class="ring"></i><button type="button" data-do="end" data-i="0"><b>${from.name}</b><small>${from.area ?? ''}</small></button></li>
        ${r.steps.map((s, i) => (s.type === 'arrive' ? '' : html`<li><i>${ui.raw.turn(s.turn, 22)}</i><button type="button" data-do="step" data-i="${i}">${s.text}<small>${ui.dist(s.m)}</small></button></li>`))}
        <li class="end"><i class="pin">${icon('spotpin', 22)}</i><button type="button" data-do="end" data-i="1"><b>${to.name}</b><small>${addressLines(to).join(', ')}</small></button></li></ol>
      <p class="fine">Ways from OpenStreetMap by FOSSGIS. Look at the signs on the road too.</p>`)
  },
}

// ── a place ──
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const hoursTable = (hours) => {
  const { week, today } = ui.week(hours)
  return week ? html`<table class="hours">${[...DAYS.keys()].map((n) => (n + today) % 7).map((i) => html`<tr class="${i === today ? 'today' : ''}"><th scope="row">${DAYS[i]}</th><td>${week[i].length ? week[i].map(([a, b], n) => html`${n ? html`<br>` : ''}${b - a >= 1440 ? 'Open 24 hours' : `${ui.clock(a)} to ${ui.clock(b)}`}`) : 'Closed'}</td></tr>`)}</table>` : ''
}
const GOODS = { wheelchair: 'Wheelchair accessible', elevator: 'Lift', wifi: 'Free Wi-Fi', toilet: 'Toilets', outside: 'Outdoor seating', pets: 'Dogs welcome', card: 'Takes cards', parking: 'Parking', air: 'Air conditioning' }
const PAYS = { card: 'Cards', phone: 'Phone payments', cash: 'Cash' }
function drawPlace(box) {
  const p = app.place
  if (!p) return
  const open = openText(p), saved = app.saved.get(p), code = osmCode(p.id), web = /^https?:/.test(p.website ?? '') ? p.website : null
  const photos = p.photos ?? [], lines = addressLines(p), good = (p.good ?? []).filter((g) => GOODS[g]), more = p.about || good.length || p.pays?.length
  const tabs = [['look', 'Overview'], photos.length > 1 && ['photos', 'Photos'], more && ['about', 'About']].filter(Boolean), tab = tabs.some(([id]) => id === kept.tab) ? kept.tab : 'look'
  const button = (action, sign, word, main) => html`<button type="button" class="${main ? 'main' : ''}" data-do="${action}"><i>${icon(sign, 20)}</i>${word}</button>`
  const line = (action, sign, text, { end, extra = '' } = {}) => html`<button type="button" class="line" data-do="${action}" ${extra}>${icon(sign, 24)}<span>${text}</span>${end ? icon(end, 20) : ''}</button>`
  const names = (saved?.lists ?? (saved ? ['favourites'] : [])).map((id) => allLists().find((l) => l.id === id)?.name).filter(Boolean)
  const inside = p.landmark ? guidesWith(p.landmark).slice(0, 2) : []
  const over = {
    look: () => html`
      <div class="rounds">${button('ways', 'directions', 'Directions', true)}<button type="button" data-do="save" aria-haspopup="true" aria-pressed="${String(!!saved)}"><i>${icon(saved ? 'saved' : 'save', 20)}</i>${saved ? 'Saved' : 'Save'}</button>${button('around', 'search', 'Nearby')}${button('send', 'phone', 'Send to phone')}${button('share', 'share', 'Share')}</div>
      ${p.about ? html`<button type="button" class="about" data-do="tab" data-id="about"><span>${p.about}</span>${icon('next', 20)}</button>` : now?.busy ? html`<div class="about bare"><i></i><i></i></div>` : ''}
      <div class="lines">
        ${names.length ? line('save', 'saved', `Saved in ${names.join(', ')}`) : ''}
        ${line('copy', 'address', lines.length ? lines.join(', ') : links.spot(p.at), { extra: html`data-text="${lines.join(', ') || links.spot(p.at)}"`, end: 'copy' })}
        ${open ? html`${line('hours', 'clock', open.line, { end: kept.hours ? 'up' : 'down', extra: html`aria-expanded="${String(!!kept.hours)}"` })}${kept.hours ? hoursTable(p.hours) : ''}` : p.hours ? html`<div class="line">${icon('clock', 24)}<span>${MapUI.hoursText(p.hours)}</span></div>` : ''}
        ${web ? html`<a class="line" href="${web}" target="_blank" rel="noopener">${icon('web', 24)}<span>${web.replace(/^https?:\/\/(www\.)?|\/$/g, '')}</span>${icon('out', 20)}</a>` : ''}
        ${p.phone ? html`<a class="line" href="tel:${p.phone.replace(/[^\d+]/g, '')}">${icon('call', 24)}<span>${p.phone}</span></a>` : ''}
        ${p.entry ? html`<div class="line">${icon('ticket', 24)}<span>${p.entry === 'Free' ? 'Free entry' : `Entry ${p.entry}`}</span></div>` : ''}
        ${lines.length ? line('copy', 'target', links.spot(p.at), { extra: html`data-text="${links.spot(p.at)}"`, end: 'copy' }) : ''}
        ${p.landmark ? line('stand', 'box', 'See it in 3D') : ''}
        ${line('look-here', 'camera', 'Photos from the street')}
        ${p.kind === 'pin' ? html`<a class="line" href="${links.osmEdit(p.at, 18)}" target="_blank" rel="noopener">${icon('addplace', 24)}<span>Add a missing place</span>${icon('out', 20)}</a>` : html`<a class="line" href="${links.osmEdit(p.at, 18, code)}" target="_blank" rel="noopener">${icon('edit', 24)}<span>Suggest an edit</span>${icon('out', 20)}</a>`}
      </div>
      ${photos.length > 1 ? html`<h2>Photos</h2><div class="few">${photos.slice(0, 3).map((x, i) => html`<button type="button" data-do="photo" data-i="${i}" data-photo aria-label="Photo ${i + 1} of ${p.name}"><img src="${x.src}" alt="${x.title ?? ''}" loading="lazy" draggable="false"></button>`)}</div>` : ''}
      ${inside.length ? html`<h2>On these lists</h2><ul class="lists">${inside.map((g) => html`<li class="row-of"><button type="button" data-do="guide" data-id="${g.id}"><img src="${g.photo}" alt="" loading="lazy"><span><b>${g.title}</b><small>${g.ids.length} landmarks</small></span></button></li>`)}</ul>` : ''}`,
    photos: () => html`<div class="all">${photos.map((x, i) => html`<button type="button" data-do="photo" data-i="${i}" data-photo aria-label="Photo ${i + 1} of ${p.name}"><img src="${x.src}" alt="${x.title ?? ''}" loading="lazy" draggable="false"></button>`)}</div>`,
    about: () => html`${p.about ? html`<p class="story">${p.about}</p>${p.source ? html`<a class="text" href="${p.source.url}" target="_blank" rel="noopener">More on ${p.source.name}${icon('out', 16)}</a>` : ''}` : ''}
      ${good.length ? html`<h2>Good to know</h2><ul class="ticks">${good.map((g) => html`<li>${icon('check', 20)}${GOODS[g]}</li>`)}</ul>` : ''}
      ${p.pays?.length ? html`<h2>Payments</h2><ul class="ticks">${p.pays.map((g) => html`<li>${icon('check', 20)}${PAYS[g]}</li>`)}</ul>` : ''}`,
  }
  draw(box, html`<div class="hero">${photos.length ? html`<button type="button" data-do="photo" data-i="0" data-photo aria-label="Photos of ${p.name}"><img src="${photos[0].src}" alt="${photos[0].title ?? ''}" draggable="false"></button>` : raw(town)}</div>
    ${now?.page === 'place' && past.length ? html`<button type="button" class="text back" data-do="back">${icon('arrow', 18)}${past.at(-1).page === 'results' ? 'Back to results' : 'Back'}</button>` : ''}
    <div class="name"><h1>${p.name}</h1>${p.local && p.local !== p.name ? html`<p>${p.local}</p>` : ''}<p>${dots(kindOf(p), p.stars && `${p.stars} stars`, me && ui.dist(metres(me.at, p.at)))}</p></div>
    ${tabs.length > 1 ? html`<div class="tabs" role="tablist">${tabs.map(([id, word]) => html`<button type="button" role="tab" data-do="tab" data-id="${id}" aria-selected="${String(id === tab)}">${word}</button>`)}</div>` : ''}
    <div class="tab-page" data-tab="${tab}">${over[tab]()}</div>`)
}
const redrawPlace = () => { if (!app.place) return; if (!beside.hidden) drawPlace($('.page', beside)); else if (now?.page === 'place') drawPlace(pageBox) }

// ── lists of saved places ──
const LISTS = [{ id: 'favourites', name: 'Favourites', icon: 'heartline' }, { id: 'want', name: 'Want to go', icon: 'flagline' }, { id: 'starred', name: 'Starred places', icon: 'starline' }]
const ownLists = store('lists', [])
const allLists = () => [...LISTS, ...ownLists.get().map((l) => ({ ...l, icon: 'listed', own: true }))]
const inList = (id) => app.saved.all().filter((p) => (p.lists ?? ['favourites']).includes(id))
const askName = (done) => {
  const el = dom(html`<form class="ask"><h2>New list</h2><label>Name<input name="name" maxlength="40" required autocomplete="off"></label><div><button type="button" class="text" data-close>Cancel</button><button class="filled">Create</button></div></form>`), window = dialog(el, { cls: 'card-window' })
  el.onsubmit = (e) => { e.preventDefault(); const name = el.elements.name.value.trim(); if (!name) return; const l = { id: `own-${Date.now()}`, name }; ownLists.set([...ownLists.get(), l]); window.close(); done(l) }
}

// ── directions ──
const MODES = [['car', 'car', 'Drive'], ['walk', 'walk', 'Walk'], ['bike', 'bike', 'Cycle']]
const AVOID = { motorways: 'Motorways', tolls: 'Tolls', ferries: 'Ferries' }
let aim = null // the stop one is typing in
let options = false
const quickest = () => Math.min(...trip.routes.map((r) => r.min))
const dayWord = (date) => { const days = Math.round((new Date(date).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5); return days === 0 ? '' : days === 1 ? 'tomorrow, ' : `${date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ` }
function drawTrip() {
  const { mode, routes, state, avoid, when } = trip, last = trip.stops.length - 1, small = phone()
  const minutes = (id) => (trip.minutes[id] ? ui.time(trip.minutes[id]) : ''), end = trip.ends[1]
  const modes = html`<div class="modes" role="group" aria-label="How to go">${MODES.map(([id, sign, word]) => html`<button type="button" data-do="mode" data-mode="${id}" aria-pressed="${String(id === mode)}" title="${word}" aria-label="${dots(word, minutes(id))}"><i>${icon(sign, 24)}</i><span>${minutes(id) || (small ? word : '')}</span></button>`)}</div>`
  const stops = html`<div class="stops">${trip.stops.map((p, i) => html`<div class="stop" data-role="${i === last ? 'end' : 'way'}"><button type="button" class="mark" data-drag aria-label="Move ${p?.name ?? 'this stop'}, with the arrow keys too">${i === last ? icon('spotpin', 20) : html`<i></i>`}</button><input data-i="${i}" value="${p?.name ?? ''}" placeholder="${i === 0 ? 'From where? Type or click on the map' : 'Where to?'}" aria-label="${i === 0 ? 'Starting point' : i === last ? 'Destination' : `Stop ${i}`}">${last > 1 ? html`<button type="button" class="off" data-do="drop" data-i="${i}" aria-label="Leave out ${p?.name ?? 'this stop'}">${icon('close', 18)}</button>` : ''}</div>`)}
    ${last === 1 ? html`<button type="button" class="swap" data-do="swap" aria-label="Swap start and destination" ${end ? '' : html`disabled`}>${icon('swap', 24)}</button>` : ''}</div>`
  const add = trip.complete && last < 7 ? html`<button type="button" class="add" data-do="add-stop">${icon('plus', 20)}Add destination</button>` : ''
  const headBox = small ? tripTop : pageBox
  const r = trip.route
  const quick = small && r ? html`<div class="quick"><h1>${ui.time(r.min)} <span>(${ui.dist(r.km * 1000)})</span></h1><p>${r.via ? `Via ${r.via}` : MODES.find(([id]) => id === mode)[2]}</p><div><button type="button" class="filled" data-do="ride">${icon('navigate', 18)}Preview</button><button type="button" class="outlined" data-do="steps">${icon('listed', 18)}Steps</button></div></div>` : ''
  const rest = html`${quick}<div class="under">
      ${trip.complete ? html`<div class="when-row"><button type="button" class="pill" data-do="when" aria-haspopup="true">${icon('clock', 18)}${when ? `${when.type === 'arrive' ? 'Arrive by' : 'Depart at'} ${dayWord(when.date)}${ui.clock(when.date)}` : 'Leave now'}${icon('down', 18)}</button><button type="button" class="text" data-do="options" aria-expanded="${String(options)}">${options ? 'Close' : 'Options'}</button></div>` : ''}
      ${options && trip.complete ? html`<div class="options">${mode === 'car' ? html`<fieldset><legend>Avoid</legend>${Object.entries(AVOID).map(([id, word]) => html`<label><input type="checkbox" data-avoid="${id}" ${avoid.has(id) ? html`checked` : ''}>${word}</label>`)}</fieldset>` : ''}<fieldset><legend>Distance units</legend>${[['km', 'km'], ['miles', 'miles']].map(([id, word]) => html`<label><input type="radio" name="units" data-units="${id}" ${ui.options.units === id ? html`checked` : ''}>${word}</label>`)}</fieldset></div>` : ''}
      ${routes.length ? html`<div class="send-row"><button type="button" class="text" data-do="send">${icon('phone', 20)}Send to a phone</button><button type="button" class="text" data-do="copy-link">${icon('link', 20)}Copy link</button></div>` : ''}
      ${state === 'busy' ? spinner('Finding the way') : state === 'none' ? note('No way found', 'Try another way to go, or other places.') : state === 'silent' ? html`${note('The directions do not answer right now.')}<button type="button" class="tonal" data-do="retry">Try again</button>` : ''}
      ${routes.map(way)}
      ${routes.length ? html`<section class="explore"><h2>Explore ${end.name}</h2><div class="kinds-grid">${[['restaurant', 'Restaurants'], ['hotel', 'Hotels'], ['fuel', 'Gas stations'], ['parking', 'Parking']].map(([group, word]) => html`<button type="button" data-do="explore" data-group="${group}"><i>${icon(signOf(GROUPS[group].kind), 22)}</i>${word}</button>`)}</div></section><p class="fine">Times are without traffic. Ways from OpenStreetMap by FOSSGIS.</p>` : ''}
    </div>`
  const top = small
    ? html`<div class="top-line"><button type="button" class="round-x" data-do="back" aria-label="Close directions">${icon('arrow', 24)}</button>${stops}</div>${add}<div class="trip-hits"></div>${modes}`
    : html`<header class="trip-head"><div class="modes-line">${modes}<button type="button" class="round-x" data-do="back" aria-label="Close directions">${icon('close', 24)}</button></div>${stops}${add}</header><div class="trip-hits"></div>`
  const goOn = keepTyping(headBox, '.stop input')
  if (small) { draw(tripTop, top); draw(pageBox, trip.complete || state !== 'empty' ? rest : note('Where to?', 'Type a start and a destination, or tap them on the map.')) } else draw(pageBox, html`${top}${rest}`)
  for (const f of headBox.querySelectorAll('.stop input')) stopField(f, headBox)
  if (aim != null) { const f = headBox.querySelector(`.stop input[data-i="${aim}"]`); aim = null; f?.focus() } else goOn()
}
const way = (r) => {
  const on = r.id === trip.chosen, { from, to } = trip.times(r)
  const tag = trip.routes.length > 1 && r.min === quickest() ? 'Fastest route' : trip.when?.type === 'arrive' ? `Leave at ${ui.clock(from)}` : `Arrive at ${ui.clock(to)}`
  return html`<article class="way" data-on="${String(on)}"><button type="button" data-do="route" data-id="${r.id}" aria-pressed="${String(on)}">${icon(MODES.find(([id]) => id === trip.mode)[1], 24)}<span><b>${r.via ? `via ${r.via}` : MODES.find(([id]) => id === trip.mode)[2]}</b><small>${tag}</small></span><span class="long"><b>${ui.time(r.min)}</b><small>${ui.dist(r.km * 1000)}</small></span></button>${on ? html`<div class="more"><button type="button" class="outlined" data-do="steps">Details</button><button type="button" class="outlined" data-do="ride">${icon('play', 16)}Preview</button></div>` : ''}</article>`
}
function stopField(f, box) {
  const i = +f.dataset.i, list = document.createElement('div')
  list.className = 'stop-hits'
  $('.trip-hits', box).append(list)
  chooseAll(f)
  const own = () => [...(me ? [me] : [{ name: 'Your location', kind: 'person', ask: true, area: 'The browser asks you first' }]), ...app.recents.all().filter((p) => !trip.stops.some((s) => s && same(s, p))).slice(0, 5).map((p) => ({ ...p, recent: true }))]
  suggestions(f, list, {
    find: (text, tell) => (text && text !== trip.stops[i]?.name ? app.suggest(text, (all, busy, state) => tell(all.filter((p) => !p.group), busy, state)) : tell(own())),
    show: (all, { busy, state, text }) => html`<div class="list">${all.length ? all.map((p, n) => hit(p, n, text === trip.stops[i]?.name ? '' : text)) : busy ? spinner('Searching') : note(state === 'silent' ? 'The search does not answer right now' : 'Nothing found')}</div>`,
    onopen: place,
    onclose: () => { if (f.isConnected && !f.value.trim() && trip.stops[i]) f.value = trip.stops[i].name; place() },
    onpick: async (p) => {
      if (p.ask) { try { me = p = await app.locate() } catch (e) { say(e.message); f.value = ''; return } }
      setStop(i, p)
    },
    onenter: async (text, all) => { const p = all.find((x) => x.at) ?? (await app.live.anywhere(text, { at: app.middle(), zoom: map.getZoom() }).catch(() => []))?.[0]; if (p) setStop(i, p); else say('Nothing found for that') },
  })
}
function setStop(i, p) {
  const next = trip.stops.findIndex((s, n) => !s && n !== i)
  aim = next >= 0 && !phone() ? next : null
  trip.put(i, p)
}
for (const box of [pageBox, tripTop]) sortable(box, '.stop', (from, to) => trip.order(moved(trip.stops, from, to)))
pageBox.addEventListener('change', (e) => {
  const { avoid, units } = e.target.dataset
  if (avoid) { const next = new Set(trip.avoid); next.has(avoid) ? next.delete(avoid) : next.add(avoid); trip.setAvoid(next) }
  if (units) app.setUnits(units)
})

let riding = null
const stopRide = () => { const was = riding; riding = null; was?.end() }

// ── what happens in the app ──
app.on('place', (p, { first, busy }) => {
  stopRide()
  if (first) {
    view.forget()
    kept = {}
    typed(roomBeside() ? input.value : p.name)
    if (roomBeside()) { now.busy = busy; paint(); $('.body', beside).scrollTop = 0; return }
    if (now?.page === 'place') { now = { page: 'place', busy }; unfold(); paint(); body.scrollTop = 0; return }
    const from = listed() || now?.page === 'list' || now?.page === 'recents'
    if (!from) past = []
    go('place', { busy }, { from })
    return
  }
  if (now) now.busy = busy
  redrawPlace()
})
app.on('close', () => {
  if (now?.page !== 'place') { paint(); return }
  const last = past.pop()
  now = last ?? null
  if (now?.page === 'results' && !app.results) now = null
  typed(now?.page === 'results' ? app.results.text : '')
  paint()
  if (last) body.scrollTop = last.scroll ?? 0
})
app.on('results', (r) => {
  if (now?.page === 'place') return
  typed(r.guide ? '' : r.text)
  if (now?.page === 'results' && now.of === r) { paint(); return }
  const filters = now?.of?.text === r.text ? now.filters : undefined
  view.forget()
  past = []
  go('results', { of: r, filters }, { from: false })
  if (filters) setFilters()
})
app.on('trip', (t, what) => {
  if (what === 'open') { stopRide(); view.forget(); closeMenus(); field.close(); past = []; options = false; typed(''); if (!t.stops.some(Boolean)) aim = phone() || matchMedia('(pointer: coarse)').matches ? null : 0 /* a finger would bring the keyboard up */; now = { page: 'directions' }; unfold(); paint(); body.scrollTop = 0; if (phone()) pull.set(t.complete ? 'half' : 'peek'); return }
  if (now?.page === 'steps' && what === 'chosen') { PAGES.steps(); return }
  if (now?.page !== 'directions') return
  if (what === 'minutes') { for (const b of document.querySelectorAll('.modes [data-mode]')) if (t.minutes[b.dataset.mode]) { $('span', b).textContent = ui.time(t.minutes[b.dataset.mode]); b.setAttribute('aria-label', dots(b.title, ui.time(t.minutes[b.dataset.mode]))) } return }
  if (what === 'stops') aim = t.stops.length - 1
  drawTrip()
  place()
  if (phone() && what === 'routes' && t.state === 'ready' && pull.level === 'full') pull.set('half')
})
app.on('guide', (id) => { const g = guideNamed(id); if (g) app.guide(g, { step: false }) })
app.on('home', () => { view.forget(); typed(''); now = null; past = []; paint(); if (phone()) pull.set('peek') })
app.on('saved', () => { redrawPlace(); if (now?.page === 'saved' || now?.page === 'list') PAGES[now.page]() })
app.recents.on(() => { drawRail(); if (now?.page === 'recents') PAGES.recents() })
app.on('moved', ({ strayed }) => {
  drawThumb()
  if (strayed && follow() && now?.page === 'results' && !app.place) app.search(app.results.group ? '' : app.results.text, { group: app.results.group, stay: true, step: false })
  again.hidden = !(strayed && !follow() && now?.page === 'results' && !app.place)
})
app.on('size', (size) => {
  document.body.dataset.size = size
  pull.turn(size === 'phone')
  if (size === 'phone') unfold()
  paint()
})
addEventListener('resize', () => { if (app.place && !phone() && (now?.page === 'place' || now?.page === 'results')) paint() })
app.on('layers', () => { drawLayers(); drawCredits() })
app.on('tap', (p) => {
  const empty = now?.page === 'directions' ? trip.stops.indexOf(null) : -1
  if (empty >= 0) { setStop(empty, { ...p, metres: undefined }); return }
  app.open(p, { fly: p.city ? 'fit' : false })
})
app.on('ground', (at) => {
  const empty = now?.page === 'directions' ? trip.stops.indexOf(null) : -1
  if (empty >= 0) { const p = { name: links.spot(at), kind: 'pin', at }; setStop(empty, p); app.live.addressAt(at).then((found) => { if (trip.stops[empty]?.at === at) { trip.stops[empty].name = found.name; trip.stops[empty].area = found.area; if (now?.page === 'directions') drawTrip() } }).catch(() => {}); return }
  if (app.place) app.close()
})
app.on('street', (spot) => lookAt(spot))
app.on('menu', ({ at, point }) => {
  const box = map.getContainer().getBoundingClientRect(), pinned = { name: 'Dropped pin', kind: 'pin', at }
  const items = [[links.spot(at), () => { copy(links.spot(at)); say('Coordinates copied') }], ['Directions from here', () => app.directions({ from: pinned })], ['Directions to here', () => app.directions({ from: me, to: pinned })], ['What’s here?', () => app.open(pinned, { fly: false })], ['Search nearby', () => { shut(); map.easeTo({ center: at, zoom: Math.max(15, map.getZoom()) }); input.focus() }], ['Print', () => printPage(app)], ['Add a missing place', links.osmEdit(at, 19)], ['Report a data problem', links.osmNote(at, 18)], ['Measure distance', () => app.tools.measure()]]
  const list = dom(html`<ul class="menu">${items.map(([word, does], i) => html`<li>${typeof does === 'string' ? html`<a href="${does}" target="_blank" rel="noopener">${word}</a>` : html`<button type="button" data-n="${i}">${word}</button>`}</li>`)}</ul>`)
  const pop = popover(map.getCanvas(), list, { at: { x: box.left + point.x, y: box.top + point.y }, gap: 0 })
  list.onclick = (e) => { const b = e.target.closest('[data-n]'); pop.close(); if (b) items[b.dataset.n][1]() }
})

// ── buttons on the map ──
draw($('.top-right'), html`<button type="button" class="apps" data-do="apps" aria-label="Open maps of this spot" aria-haspopup="true">${icon('apps', 24)}</button><button type="button" class="blue" data-do="share">Share</button>`)
draw($('.bottom-right'), html`<button type="button" class="small compass" data-do="north" aria-label="North up" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path class="n" d="M12 3l3.600 9H8.400z"/><path class="s" d="M12 21l3.600-9H8.400z"/></svg></button><button type="button" class="small" data-do="me" aria-label="Show your location">${icon('herenow', 18)}</button><div class="zoom"><button type="button" data-do="in" aria-label="Zoom in">${icon('nearer', 18)}</button><button type="button" data-do="out" aria-label="Zoom out">${icon('farther', 18)}</button></div><button type="button" class="small" data-do="look" aria-label="Photos from the street">${icon('camera', 18)}</button>`)
$('.off', beside).innerHTML = icon('close', 22)
const again = dom(html`<button type="button" class="chip again" data-do="again" data-room hidden>${icon('search', 18)}Search this area</button>`)
document.body.append(again)
const follow = () => $('input', foot).checked
$('input', foot).addEventListener('change', () => { again.hidden = true; if (follow() && app.results) app.search(app.results.group ? '' : app.results.text, { group: app.results.group, stay: true, step: false }) })
const turnCompass = () => { const c = $('.compass'); c.hidden = Math.abs(map.getBearing()) < 1 && map.getPitch() < 5; $('svg', c).style.transform = `rotate(${-map.getBearing()}deg)` }
for (const name of ['rotate', 'pitch', 'moveend']) map.on(name, turnCompass)

const scale = ui.scale()
function drawCredits() {
  $('.credits').dataset.over = app.layers.now.kind === 'standard' ? 'map' : 'photo'
  draw($('.credits'), html`<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener"><span>Map data </span>© OpenStreetMap</a><a href="https://openmaptiles.org" target="_blank" rel="noopener">OpenMapTiles</a><a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>${app.layers.now.kind === 'standard' ? html`<a href="https://mapterhorn.com/attribution" target="_blank" rel="noopener">Mapterhorn</a>` : html`<a href="https://versatiles.org/sources/" target="_blank" rel="noopener"><span>Satellite: </span>VersaTiles</a>`}<a href="./about.html" target="_blank" rel="noopener">Privacy</a><a href="${links.osmNote(app.middle(), map.getZoom())}" data-note target="_blank" rel="noopener">Report a problem</a>`)
  $('.credits').append(scale)
}
$('.credits').addEventListener('pointerdown', (e) => { const a = e.target.closest('[data-note]'); if (a) a.href = links.osmNote(app.middle(), map.getZoom()) })

// ── layers ──
const LAYERS = [['terrain', 'Terrain'], ['transit', 'Transit'], ['bike', 'Biking'], ['street', 'Street photos']]
const layerButton = ([name, word]) => html`<button type="button" data-do="layer" data-name="${name}" aria-pressed="${String(app.layers.now[name])}"><i>${raw(tile(name))}</i>${word}</button>`
let details = false
function drawLayers() {
  const n = app.layers.now, sat = n.kind !== 'standard'
  if (!$('.thumb', layersBox)) layersBox.innerHTML = '<div class="details"></div><div class="tile-row"><button type="button" class="thumb" data-do="satellite"><i class="drawn"></i><img alt="" hidden><span></span></button><div class="more-layers"></div></div>'
  $('.thumb .drawn', layersBox).innerHTML = tile(sat ? 'standard' : 'satellite')
  $('.thumb span', layersBox).innerHTML = html`${icon('layers', 18)}<b>Layers</b><b class="over">${sat ? 'Map' : 'Satellite'}</b>`
  nameThumb()
  draw($('.more-layers', layersBox), html`${LAYERS.map(([name, word]) => layerButton([name, name === 'street' ? 'Photos' : word]))}<button type="button" data-do="details"><i class="plain">${icon('layers', 22)}</i>More</button>`)
  const box = $('.details', layersBox)
  box.hidden = !details
  if (details) draw(box, html`<header><h2>Map details</h2><button type="button" class="round-x" data-do="details" aria-label="Close">${icon('close', 20)}</button></header><div class="tiles">${LAYERS.map(layerButton)}</div>
    <h2>Map tools</h2><div class="tiles two"><button type="button" data-do="reach"><i>${raw(tile('reach'))}</i>Travel time</button><button type="button" data-do="measure"><i>${raw(tile('measure'))}</i>Measure</button></div>
    <h2>Map type</h2><div class="tiles two"><button type="button" data-do="kind-of-map" data-kind="standard" aria-pressed="${String(!sat)}"><i>${raw(tile('standard'))}</i>Default</button><button type="button" data-do="kind-of-map" data-kind="hybrid" aria-pressed="${String(sat)}"><i>${raw(tile('satellite'))}</i>Satellite</button></div>
    <div class="ticks-row"><label><input type="checkbox" data-turn="globe" ${n.globe ? html`checked` : ''}>Globe view</label><label data-off="${String(!sat)}"><input type="checkbox" data-turn="labels" ${n.kind !== 'satellite' ? html`checked` : ''} ${sat ? '' : html`disabled`}>Labels</label></div>`)
  drawThumb()
}
const nameThumb = () => $('.thumb', layersBox)?.setAttribute('aria-label', needsCard() ? 'Layers' : app.layers.now.kind === 'standard' ? 'Show the satellite view' : 'Show the map')
// without a mouse, or with little room, there is no strip of layers beside the button: it opens the card
const needsCard = () => phone() || document.body.hasAttribute('data-tight') || matchMedia('(hover: none)').matches
const openDetails = (on) => { details = on; if (on && phone()) pull.set('peek'); drawLayers() }
layersBox.addEventListener('change', (e) => { const { turn } = e.target.dataset; if (turn === 'globe') app.layers.set({ globe: e.target.checked }); if (turn === 'labels') app.layers.set({ kind: e.target.checked ? 'hybrid' : 'satellite' }) })
// the small picture on the button is the real view from above, of the spot in the middle of the map
let thumbOf = ''
function drawThumb() {
  const img = $('.thumb img', layersBox)
  if (!img) return
  const z = Math.max(2, Math.min(12, Math.floor(map.getZoom()) - 2)), [x, y] = app.middle(), n = 2 ** z, r = (y * Math.PI) / 180
  const src = `https://tiles.versatiles.org/tiles/satellite/${z}/${Math.floor(((x + 180) / 360) * n)}/${Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n)}`
  if (app.layers.now.kind !== 'standard') { img.hidden = true; thumbOf = ''; return }
  if (src === thumbOf) return
  thumbOf = src
  const next = new Image()
  next.onload = () => { if (thumbOf === src) { img.src = src; img.hidden = false } }
  next.src = src
}

// ── tools: how far one gets, measuring ──
const toolCard = dom(html`<section class="tool-card" aria-live="polite" hidden></section>`)
let reachAt = null // where the travel time counts from
document.body.append(toolCard)
app.on('tool', (name, data) => {
  toolCard.hidden = !name
  toolCard.setAttribute('aria-label', name === 'reach' ? 'Travel time' : 'Measure distance')
  toolCard.dataset.tool = name ?? ''
  if (!name) return
  details = false
  drawLayers()
  if (data.at) reachAt = data.at
  const x = html`<button type="button" class="round-x" data-do="end-tool" aria-label="Close">${icon('close', 20)}</button>`
  if (name === 'measure') draw(toolCard, html`<header><h2>Measure distance</h2>${x}</header><p>${data.points > 1 ? html`Total distance: <b>${ui.dist(data.metres)}</b>` : 'Each click on the map sets a point.'}</p>`)
  else draw(toolCard, html`<header><h2>Travel time</h2>${x}</header><p>From ${app.place && metres(app.place.at, reachAt) < 5 ? app.place.name : 'the marked spot'}</p><div class="modes">${MODES.map(([id, sign, word]) => html`<button type="button" data-do="reach-by" data-mode="${id}" aria-pressed="${String(id === data.mode)}" title="${word}" aria-label="${word}"><i>${icon(sign, 22)}</i></button>`)}</div>${data.state === 'busy' ? spinner('Looking how far one gets') : data.state === 'silent' ? note('This does not answer right now.') : html`<div class="reaches">${data.rows.map((row, i) => html`<button type="button" data-min="${row.min}" aria-pressed="${String(row.min === Math.max(...data.minutes))}"><i style="background:${ui.reachColours[i]}"></i>${ui.time(row.min)}</button>`)}</div>`}`)
  for (const b of toolCard.querySelectorAll('[data-min]')) b.onclick = () => { data.show(+b.dataset.min); for (const o of toolCard.querySelectorAll('[data-min]')) o.setAttribute('aria-pressed', String(o === b)) }
  toolCard.onclick = null
})

// ── photos from the street: they take the window, the map becomes small ──
const looking = () => !street.hidden
const view = streetView(app, street, {
  buttons: html`<button type="button" class="round" data-do="unlook" aria-label="Close">${icon('close', 20)}</button>`,
  onstate: (state) => {
    for (const b of document.querySelectorAll('[data-do=look]')) b.toggleAttribute('data-busy', !!state?.busy)
    const was = document.body.classList.contains('looking'), on = !!state && !state.busy
    if (state?.busy || was === on) return
    document.body.classList.toggle('looking', on)
    map.resize()
    place()
    if (on) map.jumpTo({ center: state.at, zoom: Math.max(15.5, map.getZoom()), pitch: 0 })
  },
})
const lookAt = async (spot) => { try { if (!(await view.open(spot))) say('No photos from the street here yet') } catch (e) { say(e.message) } }
const wide = () => { const [[w], [e]] = app.inSight(), y = app.middle()[1]; return Math.round(Math.max(90, Math.min(700, metres([w, y], [e, y]) / 5))) }

// ── every button of the page ──
const setFilters = () => {
  const f = now.filters ?? {}
  app.filter((p) => { const s = f.open && openText(p); return (!f.open || (f.open === 'always' ? s?.more === '24 hours' || p.hours === '24/7' : s?.open)) && GOOD.every(([k]) => !f[k] || p.good?.includes(k)) })
  paint()
}
const choice = (b, rows, onpick) => { const el = dom(html`<ul class="menu checks">${rows.map(([id, word, on]) => html`<li><button type="button" data-v="${id}" aria-pressed="${String(!!on)}">${icon('check', 18)}${word}</button></li>`)}</ul>`), pop = popover(b, el, { side: 'bottom' }); if (pop) el.onclick = (e) => { const v = e.target.closest('[data-v]'); if (v) onpick(v.dataset.v, pop, v) }; return pop }
const shareWindow = () => {
  const link = links.shareLink(app), code = links.embedCode(app)
  const el = dom(html`<div class="share"><header><h2>Share</h2><button type="button" class="round-x" data-close aria-label="Close">${icon('close', 22)}</button></header><div class="tabs" role="tablist"><button type="button" role="tab" aria-selected="true" data-t="link">Send a link</button><button type="button" role="tab" aria-selected="false" data-t="embed">Embed a map</button></div>
    <div data-page="link"><p>${app.place?.name ?? (app.tripOn && trip.complete ? 'These directions' : app.results?.text ?? 'This part of the map')}</p><div class="copy-row"><input readonly value="${link}" aria-label="Link"><button type="button" class="text" data-copy="link">Copy link</button></div></div>
    <div data-page="embed" hidden><p>Put this into another page:</p><div class="copy-row"><input readonly value="${code}" aria-label="Code"><button type="button" class="text" data-copy="embed">Copy code</button></div></div></div>`)
  dialog(el, { cls: 'card-window' })
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-t]')?.dataset.t, c = e.target.closest('[data-copy]')
    if (t) { for (const b of el.querySelectorAll('[data-t]')) b.setAttribute('aria-selected', String(b.dataset.t === t)); for (const p of el.querySelectorAll('[data-page]')) p.hidden = p.dataset.page !== t }
    if (c) { await copy(c.dataset.copy === 'link' ? link : code); c.textContent = 'Copied' }
  })
}
const MENU = () => {
  const seg = (name, list, on) => html`<div class="seg" role="group" aria-label="${name}">${list.map(([id, word]) => html`<button type="button" data-set="${name}" data-v="${id}" aria-pressed="${String(id === on)}">${word}</button>`)}</div>`
  const link = (href, sign, word) => html`<li><a href="${href}" target="_blank" rel="noopener">${icon(sign, 22)}${word}</a></li>`, act = (id, sign, word) => html`<li><button type="button" data-act="${id}">${icon(sign, 22)}${word}</button></li>`
  return html`<header><img src="./logo.svg" alt="" width="28" height="28"><h2>Maps</h2><button type="button" class="round-x" data-close aria-label="Close">${icon('close', 22)}</button></header>
    <ul>${act('saved', 'save', 'Saved')}${act('recents', 'recent', 'Recents')}</ul>
    <ul>${act('share', 'share', 'Share this map')}${act('print', 'print', 'Print')}${link(links.osmEdit(app.middle(), map.getZoom()), 'addplace', 'Add a missing place')}${link(links.osmNote(app.middle(), map.getZoom()), 'editplace', 'Report a problem')}</ul>
    <div class="sets"><p>Appearance</p>${seg('theme', [['auto', 'Device'], ['light', 'Light'], ['dark', 'Dark']], app.setting('theme') ?? 'auto')}<p>Distances</p>${seg('units', [['km', 'Kilometres'], ['miles', 'Miles']], app.setting('units'))}<p>Names</p>${seg('lang', [['en', 'English'], ['el', 'Greek']], app.setting('lang'))}</div>
    <p class="fine">A map on open data, in the style of Google Maps. Not made by Google.</p>`
}
const openRecent = (b) => { const p = app.recents.all()[b.dataset.i]; if (p) app.open(p) }

actions(document.body, {
  menu: () => {
    const el = dom(html`<nav class="drawer-in">${MENU()}</nav>`), window = dialog(el, { cls: 'drawer' })
    el.addEventListener('click', (e) => {
      const s = e.target.closest('[data-set]'), a = e.target.closest('[data-act]')?.dataset.act
      if (s) { const { set, v } = s.dataset; if (set === 'theme') app.setTheme(v); if (set === 'units') app.setUnits(v); if (set === 'lang') app.setLang(v); draw(el, MENU()); el.querySelector(`[data-set="${set}"][data-v="${v}"]`)?.focus() }
      if (a) { window.close(); ({ saved: openSaved, recents: openRecents, share: shareWindow, print: () => printPage(app) })[a]() }
      if (e.target.closest('a')) window.close()
    })
  },
  saved: () => openSaved(),
  recents: () => openRecents(),
  recent: openRecent,
  kept: (b) => { const p = inList(now.id)[b.dataset.i]; if (p) app.open(p) },
  unkeep: (b) => { const p = inList(now.id)[b.dataset.i], from = now.id; app.keep(p, (p.lists ?? ['favourites']).filter((l) => l !== from)); say(`Taken off ${allLists().find((l) => l.id === from).name}`, { action: 'Undo', run: () => app.keep(p, p.lists ?? ['favourites']) }) },
  forget: (b) => app.recents.remove(app.recents.all()[b.dataset.i]),
  'forget-all': () => { const was = app.recents.all(); app.recents.clear(); say('Recents cleared', { action: 'Undo', run: () => { for (const p of [...was].reverse()) app.recents.add(p) } }) },
  list: (b) => go('list', { id: b.dataset.id }),
  'new-list': () => askName(() => { if (now?.page === 'saved') PAGES.saved() }),
  'drop-list': () => { const { id } = now; for (const p of inList(id)) app.keep(p, p.lists.filter((l) => l !== id)); ownLists.set(ownLists.get().filter((l) => l.id !== id)); past = []; go('saved', {}, { from: false }) },
  // search
  clear: () => { if (phone()) field.close(); past = []; shut(); if (!phone()) input.focus() },
  'stop-typing': () => { field.close(); input.blur() },
  directions: () => app.directions({ from: app.place ? me : null, to: app.place }),
  kind: (b) => { past = []; typed(GROUPS[b.dataset.group].name); app.search('', { group: b.dataset.group }) },
  'more-chips': () => $('.strip', chipsTop).scrollBy({ left: 280, behavior: 'smooth' }),
  result: (b) => app.open(app.results.shown[b.dataset.i], { fly: app.results.guide ? undefined : false }),
  again: () => { again.hidden = true; const r = app.results; if (r) app.search(r.group ? '' : r.text, { group: r.group, stay: true }) },
  'hours-filter': (b) => { const f = now.filters ??= {}; choice(b, [['', 'Any time', !f.open], ['now', 'Open now', f.open === 'now'], ['always', 'Open 24 hours', f.open === 'always']], (v, pop) => { f.open = v || undefined; pop.close(); setFilters() }) },
  'all-filters': (b) => { const f = now.filters ??= {}; choice(b, GOOD.filter(([k]) => app.results.places.some((p) => p.good?.includes(k))).map(([k, word]) => [k, word, f[k]]), (v, pop, el) => { f[v] = !f[v]; el.setAttribute('aria-pressed', String(f[v])); setFilters() }) },
  guide: (b) => { field.close(); input.blur(); app.guide(guideNamed(b.dataset.id)) },
  // the panel
  fold: () => { document.body.classList.toggle('folded'); paint() },
  back: () => {
    if (now?.page === 'place') { app.close(); return }
    const last = past.pop()
    if (!last) { shut(); return }
    now = last
    paint()
    body.scrollTop = last.scroll ?? 0
  },
  'close-place': () => app.close(),
  // a place
  tab: (b) => { kept.tab = b.dataset.id; redrawPlace(); (beside.hidden ? body : $('.body', beside)).scrollTo({ top: b.classList.contains('about') ? 0 : undefined }) },
  ways: () => app.directions({ from: me, to: app.place }),
  save: (b) => {
    const p = app.place, mine = () => app.saved.get(p)?.lists ?? (app.saved.has(p) ? ['favourites'] : [])
    const rows = () => html`${allLists().map((l) => html`<li><button type="button" data-l="${l.id}" aria-pressed="${String(mine().includes(l.id))}">${icon(l.icon, 20)}<span>${l.name}</span>${icon('check', 18)}</button></li>`)}<li class="new-one"><button type="button" data-l="new">${icon('plus', 20)}<span>New list</span></button></li>`
    const el = dom(html`<ul class="menu lists-menu" aria-label="Save in your lists">${rows()}</ul>`), pop = popover(b, el)
    if (pop) el.onclick = (e) => {
      const l = e.target.closest('[data-l]')?.dataset.l
      if (!l) return
      if (l === 'new') { pop.close(); askName((made) => app.keep(p, [...mine(), made.id])); return }
      const lists = mine(), on = lists.includes(l)
      pop.close()
      app.keep(p, on ? lists.filter((x) => x !== l) : [...lists, l])
      say(on ? `Taken off ${allLists().find((x) => x.id === l).name}` : `Saved in ${allLists().find((x) => x.id === l).name}`)
    }
  },
  around: () => { const { at } = app.place; shut(); map.easeTo({ center: at, zoom: Math.max(15, map.getZoom()) }); input.focus() },
  hours: () => { kept.hours = !kept.hours; redrawPlace() },
  copy: (b) => { copy(b.dataset.text); say('Copied') },
  photo: (b) => photoViewer(app, app.place.photos, +b.dataset.i, app.place.name),
  stand: () => { if (phone()) pull.set('peek'); app.see3d(app.place.landmark) },
  'look-here': () => lookAt({ at: app.place.at }),
  send: () => { const link = links.shareLink(app); dialog(dom(html`<div class="code"><h2>Open on your phone</h2><p>Point the camera of the phone at this.</p>${raw(links.square(link))}<button type="button" class="text" data-close>Done</button></div>`), { cls: 'card-window narrow' }) },
  share: async () => { if (phone() && navigator.share) { try { await navigator.share({ title: app.place?.name ?? 'Maps', url: links.shareLink(app) }) } catch {} return } shareWindow() },
  // directions
  'go-by': (b) => app.directions({ mode: b.dataset.mode }),
  mode: (b) => trip.setMode(b.dataset.mode),
  swap: () => trip.turnRound(),
  'add-stop': () => trip.add(),
  drop: (b) => trip.drop(+b.dataset.i),
  retry: () => trip.ask(),
  options: () => { options = !options; drawTrip() },
  'copy-link': async () => { await copy(links.shareLink(app)); say('Link copied') },
  route: (b) => { if (b.dataset.id === trip.chosen) go('steps'); else trip.choose(b.dataset.id) },
  steps: () => go('steps'),
  details: () => openDetails(!details),
  'to-routes': () => { stopRide(); now = { page: 'directions' }; past = []; paint() },
  step: (b) => { const s = trip.route.steps[b.dataset.i]; map.flyTo({ center: s.at, zoom: 17.4, duration: 900 }) },
  end: (b) => { const p = trip.ends[b.dataset.i]; map.flyTo({ center: p.at, zoom: 17, duration: 900 }) },
  print: () => printPage(app),
  explore: (b) => { const to = trip.ends[1]; past = []; map.jumpTo({ center: to.at, zoom: 15.5 }); typed(GROUPS[b.dataset.group].name); app.search('', { group: b.dataset.group }) },
  when: (b) => {
    const { when } = trip, day = new Date(when?.date ?? Date.now()), local = new Date(day - day.getTimezoneOffset() * 6e4).toISOString().slice(0, 16)
    let kind = when?.type ?? 'now'
    const el = dom(html`<div class="when"><ul class="menu checks">${[['now', 'Leave now'], ['leave', 'Depart at'], ['arrive', 'Arrive by']].map(([id, word]) => html`<li><button type="button" data-t="${id}" aria-pressed="${String(id === kind)}">${icon('check', 18)}${word}</button></li>`)}</ul><input type="datetime-local" value="${local}" aria-label="Day and time" ${kind === 'now' ? html`hidden` : ''}></div>`), pop = popover(b, el), time = $('input', el)
    if (!pop) return
    const set = () => trip.setWhen({ type: kind, date: new Date(time.value || Date.now()) })
    el.onclick = (e) => { const t = e.target.closest('[data-t]'); if (!t) return; kind = t.dataset.t; if (kind === 'now') { pop.close(); trip.setWhen(null); return } for (const x of el.querySelectorAll('[data-t]')) x.setAttribute('aria-pressed', String(x === t)); time.hidden = false; time.focus() }
    time.onchange = set
    time.onkeydown = (e) => { if (e.key === 'Enter') { set(); pop.close() } }
  },
  ride: () => {
    if (riding) { stopRide(); if (now?.page === 'steps') PAGES.steps(); return }
    if (now?.page !== 'steps') go('steps')
    document.body.classList.add('riding')
    place()
    const ride = ui.guide({ ...trip.route, to: trip.ends[1] }, { report: false, onend: (stopped) => { if (stopped) stopRide() } })
    riding = { end: () => { ride.stop(); document.body.classList.remove('riding'); place(); map.jumpTo({ pitch: 0, bearing: 0 }); if (trip.route) ui.fit(MapUI.box(trip.route.line)); if (now?.page === 'steps') PAGES.steps() } }
    ride.play({ speed: Math.max(5, (trip.route.min * 60) / 45) }) // the whole way in about 45 seconds
    PAGES.steps()
  },
  // the map
  in: () => map.zoomIn(),
  out: () => map.zoomOut(),
  north: () => map.easeTo({ bearing: 0, pitch: 0, duration: 500 }),
  me: async (b) => { b.dataset.busy = ''; try { me = await app.goToMe(); b.setAttribute('aria-pressed', 'true') } catch (e) { say(e.message) } delete b.dataset.busy },
  look: () => { if (looking()) view.close(); else lookAt(app.place ? { at: app.place.at } : { at: app.middle(), far: wide() }) },
  unlook: () => view.close(),
  satellite: () => { if (needsCard()) { openDetails(!details); return } app.layers.set({ kind: app.layers.now.kind === 'standard' ? 'hybrid' : 'standard' }) },
  layer: (b) => app.layers.set({ [b.dataset.name]: !app.layers.now[b.dataset.name] }),
  'kind-of-map': (b) => app.layers.set({ kind: b.dataset.kind }),
  measure: () => { details = false; app.tools.measure() },
  reach: () => { details = false; app.tools.reach(app.place?.at ?? app.middle(), 'walk') },
  'reach-by': (b) => app.tools.reach(reachAt, b.dataset.mode),
  'end-tool': () => app.tools.stop(),
  apps: (b) => {
    const [x, y] = app.middle(), z = Math.round(map.getZoom()), at = `${z}/${y.toFixed(4)}/${x.toFixed(4)}`
    const list = [['map', 'OpenStreetMap', links.osmView([x, y], z, false)], ['edit', 'Edit the map', links.osmEdit([x, y], z)], ['camera', 'Panoramax', `https://panoramax.xyz/#focus=map&map=${at}`], ['listed', 'Wikipedia', `https://en.wikipedia.org/wiki/Special:Nearby#/coord/${y.toFixed(4)},${x.toFixed(4)}`], ['bike', 'Cycling map', `https://www.cyclosm.org/#map=${at}/cyclosm`], ['mountain', 'Hiking map', `https://hiking.waymarkedtrails.org/#?map=${at}`]]
    popover(b, dom(html`<div class="apps-grid">${list.map(([sign, word, url]) => html`<a href="${url}" target="_blank" rel="noopener"><i>${icon(sign === 'map' ? 'folded' : sign, 24)}</i>${word}</a>`)}</div>`))
  },
})
function openSaved() { if (app.place || app.results || app.tripOn) app.home(); past = []; go('saved', {}, { from: false }) }
function openRecents() { if (app.place || app.results || app.tripOn) app.home(); past = []; go('recents', {}, { from: false }) }

addEventListener('keydown', (e) => {
  if (e.key === '/' && !e.target.closest?.('input, textarea, dialog')) { e.preventDefault(); input.focus() }
  if (e.key !== 'Escape' || e.target.closest?.('input, dialog')) return
  if (looking()) view.close()
  else if (app.tools.now) app.tools.stop()
  else if (details) { details = false; drawLayers() } else if (app.place) app.close()
  else if (now) shut()
})
addEventListener('pointerdown', (e) => { if (details && !layersBox.contains(e.target)) { details = false; drawLayers() } }, true)

if (location.protocol === 'file:') document.documentElement.classList.add('page-file')
if (window !== window.top) document.documentElement.classList.add('page-framed')
drawLayers()
drawCredits()
app.begin()
turnCompass()
Object.assign(globalThis, { app })
