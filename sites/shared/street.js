// Photos from the street around a point: Panoramax where people have driven or walked with a camera (many of them all
// around, to be turned with the finger), and the photos of Wikimedia Commons taken right there elsewhere.
import { $, calm, draw, say } from './view.js'

// ── a photo that shows everything around, drawn as one sees it from its middle ──
const VERTEX = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'
const FRAGMENT = `precision highp float;uniform sampler2D photo;uniform vec2 size;uniform vec3 look;
void main(){
  vec2 p=(gl_FragCoord.xy*2.-size)/size.y;
  vec3 d=normalize(vec3(p,1./tan(look.z*.5)));
  float c=cos(look.y),s=sin(look.y);
  d=vec3(d.x,d.y*c+d.z*s,d.z*c-d.y*s);
  gl_FragColor=texture2D(photo,vec2(fract((atan(d.x,d.z)+look.x)/6.2831853+.5),.5-asin(clamp(d.y,-1.,1.))/3.14159265));
}`
function panorama(canvas, picture, turn, onturn) {
  const gl = canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: true })
  if (!gl) return null
  const part = (type, source) => { const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); return s }
  const program = gl.createProgram()
  gl.attachShader(program, part(gl.VERTEX_SHADER, VERTEX))
  gl.attachShader(program, part(gl.FRAGMENT_SHADER, FRAGMENT))
  gl.linkProgram(program)
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.bindAttribLocation(program, 0, 'p')
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, picture)
  for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  const at = { size: gl.getUniformLocation(program, 'size'), look: gl.getUniformLocation(program, 'look') }
  const look = { yaw: turn, pitch: 0, wide: 1.35 }
  let frame = 0
  const paint = () => {
    frame = 0
    const w = Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio)), h = Math.round(canvas.clientHeight * Math.min(2, devicePixelRatio))
    if (!w || !h) return
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h })
    gl.viewport(0, 0, w, h)
    gl.uniform2f(at.size, w, h)
    gl.uniform3f(at.look, look.yaw, look.pitch, look.wide)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    onturn?.(look.yaw)
  }
  const ask = () => { frame ||= requestAnimationFrame(paint) }
  const fingers = new Map()
  canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]) }
  canvas.onpointermove = (e) => {
    const was = fingers.get(e.pointerId)
    if (!was) return
    const k = look.wide / canvas.clientHeight
    if (fingers.size === 1) { look.yaw -= (e.clientX - was[0]) * k; look.pitch = Math.max(-1.3, Math.min(1.3, look.pitch + (e.clientY - was[1]) * k)) }
    else { const other = [...fingers].find(([id]) => id !== e.pointerId)[1], far = (p) => Math.hypot(p[0] - other[0], p[1] - other[1]); look.wide = Math.max(0.5, Math.min(1.9, look.wide * far(was) / Math.max(1, far([e.clientX, e.clientY])))) }
    fingers.set(e.pointerId, [e.clientX, e.clientY])
    ask()
  }
  canvas.onpointerup = canvas.onpointercancel = (e) => fingers.delete(e.pointerId)
  canvas.onwheel = (e) => { e.preventDefault(); look.wide = Math.max(0.5, Math.min(1.9, look.wide * Math.exp(e.deltaY * 0.0015))); ask() }
  canvas.onkeydown = (e) => { const step = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[e.key]; if (!step) return; e.preventDefault(); e.stopPropagation(); look.yaw += step[0]; look.pitch = Math.max(-1.3, Math.min(1.3, look.pitch + step[1])); ask() }
  const watch = new ResizeObserver(ask)
  watch.observe(canvas)
  paint()
  return () => { cancelAnimationFrame(frame); watch.disconnect(); gl.getExtension('WEBGL_lose_context')?.loseContext() }
}

const load = (src) => new Promise((resolve, reject) => { const img = new Image(); img.crossOrigin = 'anonymous'; img.onload = () => resolve(img); img.onerror = () => reject(new Error('no photo')); img.src = src })

/**
 * Shows the photos in `box` and where each was taken on the map.
 * `view.open({ at })` looks around a point, `view.open({ id })` shows that one: true when there is a photo, false when
 * there is none, an error with a sentence when the service does not answer. `onstate(photo | null)` hears every change.
 */
export function streetView(app, box, { onstate, buttons = '' }) {
  const { html, raw: { icon } } = app.ui
  let turn = 0
  let marker = null
  let end = null
  let list = []
  let now = null
  let busy = false
  const clean = () => { end?.(); end = null }
  const close = () => {
    turn++
    clean()
    marker?.remove()
    marker = null
    now = null
    busy = false
    box.hidden = true
    box.replaceChildren()
    onstate(null)
  }
  const point = (photo, heading) => {
    if (!marker) marker = app.ui.put(app.ui.dom(html`<span class="street-dot"><i></i><b></b></span>`), photo.at)
    marker.setLngLat(photo.at)
    const cone = marker.getElement().querySelector('i')
    cone.hidden = heading == null
    cone.style.transform = `rotate(${(heading ?? 0) - app.map.getBearing()}deg)`
  }
  const show = async (photo) => {
    const my = ++turn
    clean()
    busy = false
    now = photo
    const i = list.findIndex((p) => p.id === photo.id), previous = photo.previous ?? list[i - 1]?.id, next = photo.next ?? list[i + 1]?.id
    box.hidden = false
    draw(box, html`<div class="street-in" data-round="${String(!!photo.round)}">
      ${photo.round ? html`<canvas tabindex="0" role="img" aria-label="Photo of everything around. Pull it to turn."></canvas>` : html`<img class="street-back" src="${photo.src}" alt=""><img class="street-photo" src="${photo.src}" alt="${photo.title ?? 'Photo from the street'}">`}
      <div class="street-top">${buttons}</div>
      <p class="street-by"><b>${photo.title ?? (photo.round ? 'Pull the photo to look around' : 'From the street')}</b><span>${photo.page ? html`<a href="${photo.page}" target="_blank" rel="noopener">${[photo.by, photo.licence].filter(Boolean).join(', ') || photo.from}</a>` : ''}${photo.when ? ` · ${photo.when}` : ''} · ${photo.from}</span></p>
      ${previous ? html`<button type="button" class="round prev" data-street="${previous}" aria-label="Previous photo">${icon('left', 20)}</button>` : ''}${next ? html`<button type="button" class="round next" data-street="${next}" aria-label="Next photo">${icon('next', 20)}</button>` : ''}
    </div>`)
    point(photo, photo.heading)
    if (!app.sees(photo.at)) app.map.easeTo({ center: photo.at, duration: calm() ? 0 : 500 })
    onstate(photo)
    if (!photo.round) return
    const canvas = $('canvas', box)
    try {
      const picture = await load(photo.src)
      if (my !== turn) return
      end = panorama(canvas, picture, 0, (yaw) => point(photo, (photo.heading ?? 0) + (yaw * 180) / Math.PI))
      canvas.focus({ preventScroll: true })
    } catch {
      if (my === turn) canvas.replaceWith(Object.assign(new Image(), { src: photo.src, className: 'street-photo', alt: 'Photo from the street' }))
    }
  }
  const open = async ({ at, id, far = 90 }) => { // far: how many metres around the point count
    const my = ++turn
    busy = true
    onstate({ busy: true })
    list = []
    try {
      if (id) { const photo = await app.live.streetPhoto(id); if (my === turn) await show(photo); return true }
      const near = await app.live.streetNear(at, far).catch(() => null)
      if (my !== turn) return true
      if (near) { await show(near); return true }
      list = await app.live.commonsNear(at, Math.max(220, far))
      if (my !== turn) return true
      if (list.length) { await show(list[0]); return true }
    } catch {
      if (my !== turn) return true
      close()
      throw new Error('The photos do not answer right now. Try again in a minute.')
    }
    close()
    return false
  }
  box.addEventListener('click', (e) => {
    const to = e.target.closest('[data-street]')?.dataset.street
    if (!to) return
    const known = list.find((p) => p.id === to)
    if (known) show(known)
    else open({ id: to }).catch((error) => say(error.message))
  })
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close() }
    if (e.target.tagName !== 'CANVAS' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) $(`.round.${e.key === 'ArrowLeft' ? 'prev' : 'next'}`, box)?.click()
  })
  return {
    open, close,
    get photo() { return now },
    /** Something else was opened: a photo that is still on its way must not lie down on it */
    forget() { if (busy) close() },
  }
}
