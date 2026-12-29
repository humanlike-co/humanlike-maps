// Photos in a window over the page, one at a time, with who took them and under which licence.
import { $, dialog } from './view.js'

export function photoViewer(app, photos, i = 0, title = '') {
  const { html, dom, raw: { icon } } = app.ui
  const el = dom(html`<div class="photos">
    <figure><img alt=""><figcaption></figcaption></figure>
    <button type="button" class="round x" data-close aria-label="Close">${icon('close', 18)}</button>
    ${photos.length > 1 ? html`<button type="button" class="round prev" aria-label="Previous photo">${icon('left', 20)}</button><button type="button" class="round next" aria-label="Next photo">${icon('next', 20)}</button>` : ''}
  </div>`)
  const window = dialog(el, { cls: 'dark-window' })
  const show = (step = 0) => {
    i = (i + step + photos.length) % photos.length
    const { src, large, title: name, by, licence, page, when } = photos[i]
    Object.assign($('img', el), { src: large ?? src, alt: name ?? title })
    $('figcaption', el).innerHTML = html`<b>${title || name}</b><span>${photos.length > 1 ? `${i + 1} of ${photos.length} · ` : ''}${page ? html`<a href="${page}" target="_blank" rel="noopener">${[by, licence].filter(Boolean).join(', ') || 'Source'}</a>` : [by, licence].filter(Boolean).join(', ')}${when ? ` · ${when}` : ''}</span>`
  }
  el.querySelector('.prev')?.addEventListener('click', () => show(-1))
  el.querySelector('.next')?.addEventListener('click', () => show(1))
  window.addEventListener('keydown', (e) => { if (photos.length > 1 && e.key === 'ArrowLeft') show(-1); if (photos.length > 1 && e.key === 'ArrowRight') show(1) })
  let x = null
  el.addEventListener('touchstart', (e) => { x = e.touches[0].clientX }, { passive: true })
  el.addEventListener('touchend', (e) => { const dx = e.changedTouches[0].clientX - x; if (photos.length > 1 && Math.abs(dx) > 50) show(dx > 0 ? -1 : 1) })
  show()
  return window
}
