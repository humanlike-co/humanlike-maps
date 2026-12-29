// Draws the models as a layer of the map, in the map's own 3D space.
import { HOUSES_FROM, risen } from '../buildings.js'
import { clamp, ease } from './math.js'
import { solid, STRIDE } from './solid.js'

/** More models than this stay on the graphics card only while they are near. */
const MOST = 40
const FADE = 260 // milliseconds

/**
 * Between which zoom levels a model fades in. Raised houses leave its place empty, so with them it comes as early as
 * they do: `houses` says how far they have risen, from 0 to 1.
 */
function arrival({ from }, houses) {
  const start = from - Math.max(0, from - HOUSES_FROM) * houses
  const full = from + 0.6
  return [start, Math.max(start + 0.2, full - Math.max(0, full - HOUSES_FROM - 0.2) * houses)]
}

/** Ponds and lawns keep the colours of the map around them. */
const GROUND = {
  light: { water: [0.553, 0.859, 0.965], lawn: [0.737, 0.886, 0.635] },
  dark: { water: [0.11, 0.204, 0.478], lawn: [0.008, 0.353, 0.353] },
}
const DAY = [1, 1, 1]
const NIGHT = [0.43, 0.521, 0.656]

const VERTEX = `
precision highp float;
uniform mat4 matrix;
uniform float foot;
uniform vec4 area;
attribute vec3 position;
attribute vec3 skin;
attribute vec4 paint;
varying vec3 wall;
varying vec4 color;
varying float low;
varying vec2 plan;

void main() {
  wall = skin;
  color = paint;
  plan = (position.xy - area.xy) / area.zw;
  low = 1. - clamp(position.z / foot, 0., 1.);
  gl_Position = matrix * vec4(position, 1.);
}`

// wall.xy = place in the picture of the walls. wall.z = light: below 0 a roof, lit by the picture from above; 2 and more
// a steep roof, seen as a wall once the map is tilted. color.a = whether a wall has a picture, and which roofs are
// water or lawn. The walls' own alpha is 0 where there is glass, which glows at night.
const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D roofs, walls;
uniform vec3 tint, water, lawn;
uniform float alpha, painted, night;
varying vec3 wall;
varying vec4 color;
varying float low;
varying vec2 plan;

void main() {
  vec3 above = texture2D(roofs, plan).rgb;
  vec4 side = texture2D(walls, wall.xy);
  bool roof = wall.z < 0., steep = wall.z > 1.6, picture = !roof && color.a > .5;
  float light = roof ? above.r / .937 : steep ? wall.z - 2. : wall.z;
  float glass = picture ? 1. - side.a : 0.;

  vec3 clay = (roof || steep ? above : vec3(.985, .972, .94) * light) * tint;
  vec3 paint = picture ? side.rgb : color.rgb;
  vec3 day = paint * (roof ? .28 + .78 * light : .30 + .94 * light);
  vec3 lamps = vec3(1., .69, .37) * (roof ? .10 : .22 + .42 * low * low) * light;
  vec3 dusk = paint * (vec3(.30, .37, .52) * light + lamps) + glass * vec3(1., .80, .47) * .85;

  vec3 seen = mix(clay, mix(day, dusk, night), painted);
  if (roof && color.a > .2 && color.a < .8) seen = (color.a < .5 ? water : lawn) * mix(1., light, .6);
  gl_FragColor = vec4(seen * alpha, alpha);
}`

const ATTRIBUTES = ['position', 'skin', 'paint']
const UNIFORMS = ['matrix', 'foot', 'area', 'roofs', 'walls', 'tint', 'water', 'lawn', 'alpha', 'painted', 'night']

function createProgram(gl) {
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
  }
  ATTRIBUTES.forEach((name, index) => gl.bindAttribLocation(program, index, name))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program))
  return { program, at: Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)])) }
}

function createTexture(gl, image) {
  const mipmaps = 'createVertexArray' in gl // WebGL 2 takes pictures of any size
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
  if (mipmaps) {
    gl.generateMipmap(gl.TEXTURE_2D)
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic')
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4)
  }
  return texture
}

/** The models of one map. `view` holds its landmarks, options and files. */
export class ModelLayer {
  id = 'landmarks'
  type = 'custom'
  renderingMode = '3d'

  #view
  #gl
  #shader
  #life = 0 // counts how often the graphics card began anew
  #loading = 0
  #waiting = []

  constructor(view) {
    this.#view = view
  }

  onAdd(_, gl) {
    if (this.#gl === gl || gl.isContextLost()) return
    this.#gl = gl
    this.#life++
    this.#shader = createProgram(gl)
    for (const landmark of this.#view.landmarks) landmark.state = landmark.model = undefined
  }

  render(gl, args) {
    const { map, options } = this.#view
    const matrix = args.defaultProjectionData?.mainMatrix ?? args // up to MapLibre GL JS 4 the matrix itself
    this.#view.matrix = matrix
    const visible = this.look()
    if (!visible.length) return

    const { program, at } = this.#shader
    const zoom = map.getZoom()
    const tilt = map.getPitch()
    const dark = options.theme === 'dark'
    const ground = GROUND[dark ? 'dark' : 'light']
    // seen from straight above nothing leans, tilting the map raises the models and paints them
    const raised = Math.max(0.02, ease(clamp(tilt / 30, 0, 1)))

    gl.useProgram(program)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.disable(gl.CULL_FACE)
    gl.uniform1i(at.roofs, 0)
    gl.uniform1i(at.walls, 1)
    gl.uniform1f(at.night, dark ? 1 : 0)
    gl.uniform1f(at.painted, ease(clamp((tilt - 5) / 27, 0, 1)))
    gl.uniform3fv(at.tint, dark ? NIGHT : DAY)
    gl.uniform3fv(at.water, ground.water)
    gl.uniform3fv(at.lawn, ground.lawn)

    let fading = false
    const houses = risen(map)
    for (const landmark of visible) {
      const { model, unit, x, y } = landmark
      const age = options.animate === false ? 1 : clamp((performance.now() - model.born) / FADE, 0, 1)
      if (age < 1) fading = true
      const [start, full] = arrival(landmark, houses)
      const alpha = ease(clamp((zoom - start) / (full - start), 0, 1)) * age
      if (alpha <= 0) continue

      gl.uniformMatrix4fv(at.matrix, false, placed(matrix, x, y, unit, raised))
      gl.uniform1f(at.alpha, alpha)
      gl.uniform1f(at.foot, model.foot)
      gl.uniform4f(at.area, ...model.area)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, model.walls ?? model.roof)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, model.roof)
      gl.bindBuffer(gl.ARRAY_BUFFER, model.buffer)
      for (const index of ATTRIBUTES.keys()) gl.enableVertexAttribArray(index)
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE, 0)
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, STRIDE, 12)
      gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, STRIDE, 24)
      gl.drawArrays(gl.TRIANGLES, 0, model.count)
    }
    if (fading) map.triggerRepaint()
  }

  /** Finds the models in sight, fetches those that come near and lets go of those left behind. */
  look() {
    const { map, landmarks } = this.#view
    const zoom = map.getZoom()
    const tilted = map.getPitch() > 0
    const houses = risen(map)
    const { west, east, north, south } = this.#view.bounds()
    const margin = (east - west) * 0.15
    const visible = []
    for (const landmark of landmarks) {
      const { x, y, unit, size, height, off } = landmark
      const [start] = arrival(landmark, houses)
      const reach = (size * 0.75 + (tilted ? height : 0)) * unit + margin
      const inside = x > west - reach && x < east + reach && y > north - reach && y < south + reach
      landmark.near = !off && inside && zoom >= start - 0.5
      landmark.visible = landmark.near && zoom > start
      if (!landmark.near) continue
      landmark.seen = performance.now()
      if (!landmark.state && this.#gl) this.#load(landmark)
      if (landmark.visible && landmark.state === 'ready') visible.push(landmark)
    }
    const ready = landmarks.filter((landmark) => landmark.state === 'ready')
    if (ready.length > MOST) {
      const left = ready.filter((landmark) => !landmark.near).sort((a, b) => a.seen - b.seen)
      for (const landmark of left.slice(0, ready.length - MOST)) this.#free(landmark)
    }
    return visible
  }

  async #load(landmark) {
    const { files, map } = this.#view
    const gl = this.#gl
    const life = this.#life
    landmark.state = 'loading'
    this.#loading++
    try {
      const file = await files.model(landmark.id)
      if (gl !== this.#gl || life !== this.#life) return // the card has begun anew, and so has this landmark
      if (gl.isContextLost()) return void (landmark.state = undefined)
      const { data, count, foot } = solid(file, landmark.stone)
      const buffer = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
      gl.activeTexture(gl.TEXTURE0)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
      const roof = createTexture(gl, file.roof)
      const walls = file.walls ? createTexture(gl, file.walls) : null
      map.painter?.context?.setDirty?.() // the map must not trust what it remembers of the graphics card

      const [x0, y0, x1, y1] = file.box
      const area = [x0, y1, x1 - x0, y0 - y1]
      landmark.model = { buffer, count, foot, roof, walls, area, parts: file.parts, born: performance.now() }
      landmark.top = file.top ?? [(x0 + x1) / 2, (y0 + y1) / 2, landmark.height]
      landmark.state = 'ready'
    } catch (error) {
      landmark.state = 'missing'
      console.warn(error.message)
    } finally {
      this.#loading--
      if (landmark.over && landmark.state === 'ready') this.#view.replaceRoads()
      map.triggerRepaint()
      if (!this.#loading) for (const go of this.#waiting.splice(0)) go()
    }
  }

  #free(landmark) {
    const { buffer, roof, walls } = landmark.model
    this.#gl.deleteBuffer(buffer)
    this.#gl.deleteTexture(roof)
    if (walls) this.#gl.deleteTexture(walls)
    landmark.state = landmark.model = undefined
  }

  /** Resolves once every model in sight is there. */
  async settled() {
    this.look()
    while (this.#loading) {
      await new Promise((go) => this.#waiting.push(go))
      this.look()
    }
  }

  /** Gives the graphics card its memory back. Models that are still on their way are not put there any more. */
  clear() {
    for (const landmark of this.#view.landmarks) if (landmark.state === 'ready') this.#free(landmark)
    this.#gl = undefined
  }

  /** The graphics card has lost everything. */
  forget() {
    this.#gl = undefined
    for (const landmark of this.#view.landmarks) landmark.state = landmark.model = undefined
  }
}

/** The map's matrix, moved to a landmark and counted in metres. Worked out in 64 bit, so that nothing trembles. */
function placed(matrix, x, y, unit, raised) {
  const result = new Float32Array(16)
  for (let row = 0; row < 4; row++) {
    result[row] = matrix[row] * unit
    result[4 + row] = -matrix[4 + row] * unit
    result[8 + row] = matrix[8 + row] * unit * raised
    result[12 + row] = matrix[row] * x + matrix[4 + row] * y + matrix[12 + row]
  }
  return result
}
