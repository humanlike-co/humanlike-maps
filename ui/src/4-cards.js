// ───────────────────────────── cards of places, shops, stations, stays and chargers ─────────────────────────────
// One place object feeds both looks. Only what the place has is shown.
// { name, local, kind, label, area, at, address, phone, website, hours, rating, ratings, price, about, source, photos: [{ src, by, licence, page }],
//   good: ['wheelchair', 'wifi'], pays: ['card', 'phone', 'cash'], away: { mode: 'walk', min: 7 }, entry, products, dishes, departures, lines, plugs, spaces, stay, busy, scores, reviews, actions }
const GOOD = { wheelchair: ['wheelchair', 'Step-free access'], wifi: ['wifi', 'Free Wi-Fi'], toilet: ['toilet', 'Toilets'], outside: ['seats', 'Tables outside'], pets: ['pets', 'Dogs welcome'], card: ['card', 'Takes cards'], parking: ['parking', 'Parking'], eco: ['eco', 'Low emission'], elevator: ['elevator', 'Lift'], air: ['air', 'Air conditioning'], cafe: ['cafe', 'Café inside'], theatre: ['theatre', 'Open-air stage'] }
const ACTS = { call: ['call', 'Call'], web: ['web', 'Website'], tickets: ['ticket', 'Tickets'], menu: ['menu', 'Menu'], reserve: ['calendar', 'Reserve'], order: ['bag', 'Order'], shop: ['cart', 'Shop'], book: ['calendar', 'Book'], save: ['save', 'Save'], share: ['share', 'Share'], send: ['send', 'Send to phone'], near: ['search', 'Nearby'], timetable: ['clock', 'Times'], pay: ['card', 'Pay'], start: ['bolt', 'Start'] }

function addCards(ui, o) {
  const apple = o.look === 'apple', { icon } = ui.raw, today = () => localNow(o.zone, o.now?.()), weekHere = (hours) => weekOf(hours, o.zone, o.now?.())
  const spot = (min) => ui.clock(((min % 1440) + 1440) % 1440)

  // the seven days of a place from today on, in its own time: { today: 0 for Monday, week: [[[from, to], …], …] or null }
  ui.week = (hours) => ({ today: today().day, week: weekHere(hours) })
  // open or closed right now, from the hours OpenStreetMap has: { open, soon, word, more }
  ui.openNow = (hours) => {
    const week = weekHere(hours); if (!week) return null; const { day, min } = today(), spans = []
    for (let d = -1; d < 8; d++) for (const [a, b] of week[(day + d + 7) % 7]) spans.push([a + d * 1440, b + d * 1440, (day + d + 7) % 7]); spans.sort((a, b) => a[0] - b[0])
    const now = spans.find(([a, b]) => a <= min && min < b)
    if (now) { let end = now[1]; for (const [a, b] of spans) if (a <= end && b > end) end = b; const left = end - min; return left > 5000 ? { open: true, word: 'Open', more: '24 hours' } : { open: true, soon: left <= 60, word: left <= 60 ? 'Closes soon' : 'Open', more: `Closes ${spot(end)}` } }
    const next = spans.find(([a]) => a > min); if (!next) return { open: false, word: 'Closed', more: '' }
    const d = Math.floor(next[0] / 1440); return { open: false, word: 'Closed', more: `Opens ${d === 0 ? '' : d === 1 ? 'tomorrow ' : NAMES[next[2]].slice(0, 3) + ' '}${spot(next[0])}` }
  }
  const openWord = (s) => html`<span class="mu-${s.soon ? 'warn' : s.open ? 'good' : 'bad'}">${s.word}</span>`
  const hoursTable = (hours) => { const week = weekHere(hours); if (!week) return html`<p>${hoursText(hours)}</p>`; const { day } = today(); return html`<table class="mu-hours">${DAYS.map((_, k) => { const i = (day + k) % 7; return html`<tr${k ? '' : new Raw(' class="now"')}><th scope="row">${NAMES[i]}</th><td>${week[i].length ? week[i].map(([a, b], n) => html`${n ? ', ' : ''}${b - a >= 1440 ? 'Open 24 hours' : `${spot(a)} to ${spot(b)}`}`) : 'Closed'}</td></tr>` })}</table>` }

  // ── pieces both looks share ──
  const S = {
    photos: (p) => p.photos?.length ? html`<div class="mu-photos" data-tab="over">${p.photos.slice(0, apple ? 3 : 4).map((x, i) => html`<button type="button" data-act="photo" data-i="${i}" aria-label="Photo ${i + 1} of ${p.name}"><img src="${x.src}" alt="${x.title ?? ''}" loading="lazy"></button>`)}</div>` : '',
    strip: (title, list, tab) => list?.length ? html`<section data-tab="${tab}"><h4>${title}</h4><div class="mu-strip">${list.map((x) => html`<button type="button" data-act="item" data-name="${x.name}">${x.photo ? html`<img src="${x.photo}" alt="" loading="lazy">` : ''}<span>${x.name}</span><b>${x.price}</b></button>`)}</div></section>` : '',
    list: (title, list, tab) => list?.length ? html`<section data-tab="${tab}"><h4>${title}</h4><div class="mu-box mu-priced">${list.map((x) => html`<div><span>${x.name}${x.note ? html`<small>${x.note}</small>` : ''}</span><b>${x.price}</b></div>`)}</div></section>` : '',
    departures: (list) => list?.length ? html`<section data-tab="over"><h4>Departures</h4><div class="mu-box mu-departs">${list.map((d) => html`<div>${ui.raw.line(d.line, d.colour, d.shape)}<span>${d.to}${d.track ? html`<small>${d.track}</small>` : ''}</span><b class="${d.min <= 1 ? 'mu-good' : ''}">${d.min <= 0 ? 'Now' : html`${d.min}<small> min</small>`}</b></div>`)}</div></section>` : '',
    plugs: (list) => list?.length ? html`<section data-tab="over"><h4>Plugs</h4><div class="mu-box mu-departs">${list.map((d) => html`<div>${ui.raw.free(d.free, d.of, 'charger')}<span>${d.name}<small>up to ${d.kw} kW</small></span><b>${d.price}</b></div>`)}</div></section>` : '',
    spaces: (s) => s ? html`<section data-tab="over"><h4>Free spaces</h4><div class="mu-box mu-spaces"><p><b>${s.free}</b> of ${s.of}</p><div class="mu-meter" data-state="${s.free / s.of < .1 ? 'few' : 'ok'}" role="img" aria-label="${s.free} of ${s.of} free"><i style="width:${(s.free / s.of * 100).toFixed(1)}%"></i></div>${s.rates?.map((r) => html`<div class="mu-rate"><span>${r[0]}</span><b>${r[1]}</b></div>`)}</div></section>` : '',
    stay: (s) => s ? html`<section data-tab="over"><div class="mu-box mu-stay"><button type="button" data-act="dates">${icon('calendar', 18)}<span>${s.dates}<small>${s.guests}</small></span></button>${s.offers.map((x) => html`<div><span>${x.name}<small>${x.note}</small></span><b>${x.price}</b></div>`)}</div></section>` : '',
    busy: (b) => b ? html`<section data-tab="over"><h4>${apple ? 'Busy times' : 'Popular times'}</h4>${busyChart(b)}</section>` : '',
    good: (list) => list?.length ? html`<section data-tab="about"><h4>Good to know</h4><ul class="mu-box mu-goods">${list.map((g) => html`<li>${icon(GOOD[g][0], 18)}${GOOD[g][1]}</li>`)}</ul></section>` : '',
    about: (p) => p.about ? html`<section data-tab="${apple ? 'over' : 'about'}"><h4>About</h4><div class="mu-box mu-about"><p class="cut">${p.about}</p><button type="button" data-act="more" aria-expanded="false">More</button>${p.source ? html`<a href="${web(p.source.url)}" target="_blank" rel="noopener">${p.source.name}</a>` : ''}</div></section>` : '',
    scores: (p) => p.scores ? html`<section data-tab="reviews"><h4>Ratings</h4><div class="mu-box mu-scores">${Object.entries(p.scores).map(([k, v]) => html`<div><span>${k}</span><b>${icon('thumb', 16)}${v}%</b></div>`)}</div></section>` : '',
  }
  // how busy it is hour by hour: bars from one hue, the hour now in full colour; every bar says its value
  function busyChart({ from = 8, hours, now }) {
    const h = now ?? Math.floor(today().min / 60), n = hours.length, word = (v) => v < 25 ? 'Quiet' : v < 50 ? 'Not too busy' : v < 75 ? 'Busy' : 'Very busy', at = Math.max(0, Math.min(n - 1, h - from)), W = 320, step = W / n, bw = Math.min(16, step - 3)
    return html`<figure class="mu-busy"><figcaption><b>${spot(h * 60)}</b> ${h >= from && h < from + n ? word(hours[h - from]) : 'Closed'}</figcaption><svg viewBox="0 0 ${W} 84" role="img" aria-label="Busy times by hour">
      <line x1="0" x2="${W}" y1="66.5" y2="66.500"/>${hours.map((v, i) => { const y = Math.max(3, v * .6), x = i * step + (step - bw) / 2; return html`<g data-hour="${from + i}" data-word="${word(v)}" tabindex="0" role="img" aria-label="${spot((from + i) * 60)}, ${word(v)}"><rect class="hit" x="${(i * step).toFixed(1)}" y="0" width="${step.toFixed(1)}" height="68"/><path class="${i === at && h >= from && h < from + n ? 'now' : ''}" d="M${x.toFixed(1)} 66V${(66 - y + 3).toFixed(1)}q0-3 3-3h${(bw - 6).toFixed(1)}q3 0 3 3V66z"/></g>${(from + i) % 3 === 0 ? html`<text x="${(i * step + step / 2).toFixed(1)}" y="80">${from + i}</text>` : ''}` })}</svg></figure>`
  }
  const rows = (p, s) => [
    p.address && ['pin', html`${p.address}`, 'copy', p.address], s ? ['clock', html`${openWord(s)}${s.more ? ` · ${s.more}` : ''}`, 'hours'] : p.hours && ['clock', html`${hoursText(p.hours)}`],
    p.website && ['web', html`<a href="${web(p.website)}" target="_blank" rel="noopener">${p.website.replace(/^https?:\/\/(www\.)?|\/$/g, '')}</a>`, 'copy', p.website], p.phone && ['call', html`<a href="tel:${p.phone.replace(/[^\d+]/g, '')}">${p.phone}</a>`, 'copy', p.phone],
  ].filter(Boolean)
  const actionsOf = (p) => (p.actions ?? [p.phone && 'call', p.website && 'web', { museum: 'tickets', restaurant: 'menu', cafe: 'order', shop: 'shop', hotel: 'book', station: 'timetable', charger: 'start', parking: 'pay' }[p.kind] ?? 'save']).filter(Boolean)
  const act = (p, name, cls) => { const [i, word] = ACTS[name], href = name === 'call' && p.phone ? `tel:${p.phone.replace(/[^\d+]/g, '')}` : name === 'web' ? web(p.website) : ''; const inside = html`<span>${icon(i, apple ? 22 : 18)}</span>${word}`; return href ? html`<a class="${cls}" href="${href}" ${name === 'web' ? new Raw('target="_blank" rel="noopener"') : ''} data-act="${name}">${inside}</a>` : html`<button type="button" class="${cls}" data-act="${name}">${inside}</button>` }
  const signs = { car: 'car', walk: 'walk', bike: 'bike', transit: 'transit' }

  const appleCard = (p, s) => {
    const facts = [
      s && ['Hours', openWord(s)], p.lines && ['Lines', html`<span class="mu-inline">${p.lines.map((l) => ui.raw.line(l.ref, l.colour))}</span>`], p.rating && [`${ui.count(p.ratings)} ratings`, html`<span class="mu-inline mu-soft-i">${icon('thumb', 18)}<em>${Math.round(p.rating * 20)}%</em></span>`],
      p.entry && ['Entry', p.entry], p.free && ['Free', html`${p.free[0]} of ${p.free[1]}`], p.price && ['Price', ui.raw.price(p.price)], p.metres && ['Distance', ui.dist(p.metres)], p.pays && ['Accepts', html`<span class="mu-inline mu-soft-i">${p.pays.includes('card') ? icon('card', 20) : ''}${p.pays.includes('phone') ? icon('send', 19) : ''}${p.pays.includes('cash') ? icon('bank', 20) : ''}</span>`],
    ].filter(Boolean).slice(0, 4)
    return html`<article class="mu-card" aria-label="${p.name}">
      <header class="mu-head"><div><h3>${p.name}</h3>${p.local && p.local !== p.name ? html`<p class="mu-local">${p.local}</p>` : ''}<p>${p.label ?? KINDS[p.kind]?.[2]}${p.area ? ` · ${p.area}` : ''}</p></div><button type="button" class="mu-round" data-act="share" aria-label="Share">${icon('share', 16)}</button><button type="button" class="mu-round" data-act="close" aria-label="Close">${icon('close', 14)}</button></header>
      <div class="mu-acts"><button type="button" class="main" data-act="directions"><span>${icon(p.away ? signs[p.away.mode] : 'directions', 22)}</span>${p.away ? ui.time(p.away.min) : 'Directions'}</button>${actionsOf(p).slice(0, 3).map((a) => act(p, a, ''))}</div>
      ${facts.length ? html`<dl class="mu-facts">${facts.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>` : ''}
      ${S.photos(p)}${S.stay(p.stay)}${S.departures(p.departures)}${S.plugs(p.plugs)}${S.spaces(p.spaces)}${S.strip('Popular', p.products ?? p.dishes, 'over')}${S.about(p)}${S.busy(p.busy)}${S.scores(p)}${S.good(p.good)}
      ${rows(p, s).length ? html`<section><h4>Details</h4><div class="mu-box mu-rows">${rows(p, s).map(([i, v, a, copy]) => html`<div><small>${{ pin: 'Address', clock: 'Hours', web: 'Website', call: 'Phone' }[i]}</small><p>${v}</p>${a === 'hours' ? html`<button type="button" data-act="hours" aria-expanded="false" aria-label="All hours">${icon('down', 14)}</button>` : a ? html`<button type="button" data-act="copy" data-copy="${copy}" aria-label="Copy">${icon('copy', 15)}</button>` : ''}</div>${a === 'hours' ? html`<div class="mu-fold" hidden>${hoursTable(p.hours)}</div>` : ''}`)}</div></section>` : ''}
    </article>`
  }
  const googleCard = (p, s) => {
    const goods = p.products ?? p.dishes, tabs = [['over', 'Overview'], goods && ['goods', p.products ? 'Products' : 'Menu'], (p.reviews || p.scores) && ['reviews', 'Reviews'], (p.about || p.good) && ['about', 'About']].filter(Boolean)
    return html`<article class="mu-card" aria-label="${p.name}" data-now="over">
      <div class="mu-hero">${p.photos?.[0] ? html`<button type="button" data-act="photo" data-i="0" aria-label="Photos of ${p.name}"><img src="${p.photos[0].src}" alt="${p.photos[0].title ?? ''}">${p.photos.length > 1 ? html`<span>${icon('photos', 18)}See photos</span>` : ''}</button>` : ''}<button type="button" class="mu-round" data-act="close" aria-label="Close">${icon('close', 20)}</button></div>
      <header class="mu-head"><div><h3>${p.name}</h3>${p.local && p.local !== p.name ? html`<p class="mu-local">${p.local}</p>` : ''}${p.rating ? html`<p class="mu-rate-row">${p.rating.toFixed(1)} ${ui.raw.stars(p.rating)} (${ui.count(p.ratings)})</p>` : ''}<p>${p.label ?? KINDS[p.kind]?.[2]}${p.price ? html` · ${'€'.repeat(p.price)}` : ''}${p.entry ? html` · ${p.entry}` : ''}${p.good?.includes('wheelchair') ? html` · ${icon('wheelchair', 16)}` : ''}${p.lines ? html` <span class="mu-inline">${p.lines.map((l) => ui.raw.line(l.ref, l.colour))}</span>` : ''}</p></div></header>
      ${tabs.length > 1 ? html`<div class="mu-tabs" role="tablist">${tabs.map(([k, w], i) => html`<button type="button" role="tab" data-act="tab" data-to="${k}" aria-selected="${String(!i)}">${w}</button>`)}</div>` : html`<hr>`}
      <div class="mu-acts" data-tab="over"><button type="button" class="main" data-act="directions"><span>${icon('directions', 18)}</span>Directions</button>${['save', 'near', 'send', 'share'].map((a) => act(p, a, ''))}</div>
      ${actionsOf(p).filter((a) => !['call', 'web', 'save', 'timetable'].includes(a)).slice(0, 1).map((a) => html`<button type="button" class="mu-wide" data-tab="over" data-act="${a}">${icon(ACTS[a][0], 18)}${{ order: 'Order online', menu: 'See the menu', reserve: 'Reserve a table', shop: 'Shop online', tickets: 'Tickets', book: 'Check availability', start: 'Start charging', pay: 'Pay for parking' }[a] ?? ACTS[a][1]}</button>`)}
      ${S.stay(p.stay)}${S.departures(p.departures)}${S.plugs(p.plugs)}${S.spaces(p.spaces)}
      ${rows(p, s).length ? html`<div class="mu-rows" data-tab="over">${rows(p, s).map(([i, v, a, copy]) => html`<div>${icon(i, 24)}<p>${v}</p>${a === 'hours' ? html`<button type="button" data-act="hours" aria-expanded="false" aria-label="All hours">${icon('down', 20)}</button>` : a ? html`<button type="button" data-act="copy" data-copy="${copy}" aria-label="Copy">${icon('copy', 18)}</button>` : ''}</div>${a === 'hours' ? html`<div class="mu-fold" hidden>${hoursTable(p.hours)}</div>` : ''}`)}</div>` : ''}
      ${S.strip(p.products ? 'Products' : 'Popular dishes', goods, 'over')}${S.list(p.products ? 'Products' : 'Menu', goods, 'goods')}${S.busy(p.busy)}
      ${p.rating ? html`<section data-tab="reviews"><h4>Reviews</h4><div class="mu-sum"><div><b>${p.rating.toFixed(1)}</b>${ui.raw.stars(p.rating)}<small>${ui.count(p.ratings)} reviews</small></div><div class="mu-bars">${(p.spread ?? [72, 18, 6, 2, 2]).map((v, i) => html`<div><small>${5 - i}</small><span><i style="width:${v}%"></i></span></div>`)}</div></div>${p.reviews?.map((r) => html`<div class="mu-review"><p><i>${r.by[0]}</i><b>${r.by}</b></p><p>${ui.raw.stars(r.stars)} <small>${r.when}</small></p><p>${r.text}</p></div>`)}</section>` : ''}
      ${S.about(p)}${S.good(p.good)}
    </article>`
  }

  // the card of one place. on = { directions(place), close(), item(name, place), order(place), … }: every button has a name you can listen to
  ui.card = (place, on = {}) => {
    const s = ui.openNow(place.hours), el = dom((apple ? appleCard : googleCard)(place, s)); el.classList.add('mu-c-' + (KINDS[place.kind] ?? KINDS.place)[1])
    const cut = el.querySelector('.mu-about .cut'); if (cut && place.about.length < 190) { cut.classList.remove('cut'); el.querySelector('[data-act=more]').remove() }
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act
      if (on[a]) { on[a](a === 'item' ? b.dataset.name : place, place); return }
      if (a === 'close') ui.closePanel?.()
      else if (a === 'photo') viewer(el, place.photos, +b.dataset.i)
      else if (a === 'more') { ui.raise?.(); const open = cut.classList.toggle('cut'); b.setAttribute('aria-expanded', !open); b.textContent = open ? 'More' : 'Less' }
      else if (a === 'hours') { ui.raise?.(); const f = b.closest('div').nextElementSibling; f.hidden = !f.hidden; b.setAttribute('aria-expanded', !f.hidden) }
      else if (a === 'tab') { ui.raise?.(); el.dataset.now = b.dataset.to; el.querySelectorAll('[role=tab]').forEach((t) => t.setAttribute('aria-selected', t === b)) }
      else if (a === 'copy') copy(b, b.dataset.copy)
      else if (a === 'save') { const saved = b.classList.toggle('on'); b.lastChild.textContent = saved ? 'Saved' : 'Save'; b.setAttribute('aria-pressed', saved) }
      else if (a === 'share') copy(b, `https://www.openstreetmap.org/?mlat=${place.at?.[1]}&mlon=${place.at?.[0]}#map=18/${place.at?.[1]}/${place.at?.[0]}`)
    })
    el.querySelectorAll('.mu-busy g').forEach((g) => { const c = el.querySelector('.mu-busy figcaption'), was = c.innerHTML, show = () => c.replaceChildren(Object.assign(document.createElement('b'), { textContent: spot(g.dataset.hour * 60) }), ` ${g.dataset.word}`); g.onpointerenter = g.onfocus = show; g.onpointerleave = g.onblur = () => { c.innerHTML = was } })
    return el
  }
  const copy = (b, text) => { navigator.clipboard?.writeText(text).catch(() => {}); b.classList.add('done'); setTimeout(() => b.classList.remove('done'), 1200) }
  // the photos one at a time, over the card, with who took them
  function viewer(card, photos, i) {
    const v = dom(html`<div class="mu-viewer" role="dialog" aria-label="Photos"><div><img alt=""><button type="button" class="mu-round" data-v="x" aria-label="Close">${icon('close', 16)}</button>${photos.length > 1 ? html`<button type="button" class="mu-round" data-v="-1" aria-label="Previous photo">${icon('back', 16)}</button><button type="button" class="mu-round" data-v="1" aria-label="Next photo">${icon('next', 16)}</button>` : ''}<p></p></div></div>`)
    const show = () => { const x = photos[i], a = Object.assign(document.createElement('a'), { textContent: [x.by, x.licence].filter(Boolean).join(', '), target: '_blank', rel: 'noopener' }); if (web(x.page)) a.href = x.page; v.querySelector('img').src = x.src; v.querySelector('p').replaceChildren(`${i + 1} of ${photos.length}`, a) }
    v.onclick = (e) => { e.stopPropagation(); const b = e.target.closest('[data-v]'); if (!b) return; if (b.dataset.v === 'x') { v.remove(); return } i = (i + +b.dataset.v + photos.length) % photos.length; show() }
    show(); (card.closest('.mu-panel') ?? card).append(v); v.querySelector('button').focus({ preventScroll: true })
  }

  // one line of a list of places: ui.row(place, { number: 1 })
  ui.row = (p, { number, onpick } = {}) => { const s = ui.openNow(p.hours), [i, group, word] = KINDS[p.kind] ?? KINDS.place, el = dom(html`<button type="button" class="mu-row mu-c-${group}"><span class="mu-row-i">${number ? html`<b>${number}</b>` : icon(i, 17)}</span><span class="mu-row-t"><b>${p.name}</b>${apple ? html`<small>${[p.label ?? word, p.metres && ui.dist(p.metres), p.area].filter(Boolean).join(' · ')}</small>${p.rating || s ? html`<small>${p.rating ? html`<span class="mu-inline">${icon('thumb', 13)}${Math.round(p.rating * 20)}%</span>` : ''}${p.rating && s ? ' · ' : ''}${s ? openWord(s) : ''}</small>` : ''}` : html`${p.rating ? html`<small>${p.rating.toFixed(1)} ${ui.raw.stars(p.rating)} (${ui.count(p.ratings)})</small>` : ''}<small>${[p.label ?? word, p.price && '€'.repeat(p.price), p.area].filter(Boolean).join(' · ')}</small>${s ? html`<small>${openWord(s)}${s.more ? ` · ${s.more}` : ''}</small>` : ''}`}</span>${p.photos?.[0] ? html`<img src="${p.photos[0].src}" alt="" loading="lazy">` : ''}</button>`); if (onpick) el.onclick = () => onpick(p); return el }
  // a small card with a picture, for a stay or an offer
  ui.mini = (p, { onpick, onclose } = {}) => { const el = dom(html`<article class="mu-mini">${p.photos?.[0] ? html`<img src="${p.photos[0].src}" alt="">` : ''}<button type="button" class="mu-round" data-m="x" aria-label="Close">${icon('close', 13)}</button><div><b>${p.name}</b>${p.rating ? html`<span class="mu-rating">${icon('star', 13)}<b>${p.rating.toFixed(1)}</b></span>` : ''}<small>${p.note ?? p.label ?? ''}</small><p><b>${p.price}</b> ${p.per ?? ''}</p></div></article>`); el.onclick = (e) => e.target.closest('[data-m]') ? onclose?.() : onpick?.(p); return el }
  // while the facts of a place are on their way
  ui.loading = (name) => dom(html`<article class="mu-card mu-wait" aria-busy="true"><header class="mu-head"><div><h3>${name}</h3><p><i></i></p></div></header><div class="mu-acts"><i></i><i></i><i></i><i></i></div><i class="wide"></i><i class="wide"></i></article>`)
}
