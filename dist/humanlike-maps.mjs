/*! humanlike-maps 1.1.3 | MIT | earcut (c) Mapbox, ISC | place icons from Maki, CC0 */

// src/again.js
var PAUSES = [1, 3, 8, 20, 30];
var isLost = ({ status } = {}) => !status || status === 408 || status === 429 || status > 499;
function askAgain(map) {
  if (map.asksAgain) return;
  map.asksAgain = true;
  const failed = /* @__PURE__ */ new Map();
  let tries = 0;
  let clock;
  const later = (after = tries) => {
    clearTimeout(clock);
    tries = after;
    clock = setTimeout(ask, 1e3 * PAUSES[Math.min(tries, PAUSES.length - 1)]);
  };
  const ask = () => {
    tries++;
    for (const [id, tiles] of failed) {
      const source = map.getSource(id);
      const canAsk = source?.tiles ? map.refreshTiles : source?.setUrl;
      if (!canAsk) failed.delete(id);
      else if (source.tiles) map.refreshTiles(id, [...tiles.values()]);
      else if (source.loaded()) source.setUrl(source.url);
    }
    if (failed.size) later();
  };
  const online = () => {
    if (!failed.size) return;
    tries = 0;
    ask();
  };
  map.on("error", ({ sourceId, tile, error }) => {
    const source = sourceId && map.getSource(sourceId);
    if (!source || !isLost(error) || !(tile ? source.tiles : source.url && source.setUrl && !source.tiles)) return;
    if (!failed.size) later(0);
    if (!failed.has(sourceId)) failed.set(sourceId, /* @__PURE__ */ new Map());
    if (tile) failed.get(sourceId).set(tile.tileID.key, tile.tileID.canonical);
  });
  map.on("sourcedata", ({ sourceId, tile, sourceDataType }) => {
    const tiles = failed.get(sourceId);
    if (!tiles || !(tile ? tiles.delete(tile.tileID.key) : sourceDataType === "metadata")) return;
    if (!tiles.size) failed.delete(sourceId);
    if (!failed.size) clearTimeout(clock);
  });
  map.on("moveend", () => {
    if (failed.size) later(0);
  });
  globalThis.addEventListener?.("online", online);
  map.on("remove", () => {
    globalThis.removeEventListener?.("online", online);
    clearTimeout(clock);
  });
}

// src/houses.js
var PROTOCOL = "raised-houses";
var known = /* @__PURE__ */ new Map();
var libraries = /* @__PURE__ */ new WeakSet();
var last = 0;
var canCut = (library, { tiles }) => typeof library?.addProtocol === "function" && tiles.every((each) => /^https?:/.test(each) && !each.replace(/\{[zxy]\}/g, "").includes("{"));
function housesSource(library, map, { tiles, scheme = "xyz", maxzoom }, leftOut) {
  if (!libraries.has(library)) library.addProtocol(PROTOCOL, answer);
  libraries.add(library);
  const id = ++last;
  known.set(id, { map, tiles, scheme, leftOut });
  const address = `${PROTOCOL}://${id}/{z}/{x}/{y}`;
  return {
    source: { type: "vector", tiles: [address], scheme, minzoom: Math.min(14, maxzoom), maxzoom },
    forget: () => known.delete(id)
  };
}
function answer({ url }, how) {
  if (typeof how !== "function") return read(url, how?.signal).then((data) => ({ data }));
  const stop = new AbortController();
  read(url, stop.signal).then((data) => how(null, data), how);
  return { cancel: () => stop.abort() };
}
async function read(url, signal) {
  const [id, z, x, y] = url.split("/").slice(-4).map(Number);
  if (!known.has(id)) return new ArrayBuffer(0);
  const { map, leftOut, ...source } = known.get(id);
  const [tile, points] = await Promise.all([fetchTile(map, source, [z, x, y], signal), leftOut()]);
  if (!tile.length) return new ArrayBuffer(0);
  const size2 = 2 ** z;
  const row = source.scheme === "tms" ? size2 - 1 - y : y;
  const near = points.map((point) => [point[0] * size2 - x, point[1] * size2 - row]).filter((point) => point.every((each) => each > -0.1 && each < 1.1));
  return cutHouses(tile, near);
}
async function fetchTile(map, { tiles }, [z, x, y], signal) {
  const address = tiles[(x + y) % tiles.length].replace(/\{([zxy])\}/g, (_, key) => ({ z, x, y })[key]);
  const request = await map._requestManager?.transformRequest?.(address, "Tile") ?? { url: address };
  const { headers, credentials } = request;
  const tile = await fetch(request.url, { headers, credentials, signal });
  if (tile.status === 204 || tile.status === 404) return new Uint8Array(0);
  if (!tile.ok) throw new Error(`${tile.status} ${address}`);
  return new Uint8Array(await tile.arrayBuffer());
}
var LAYER = 3;
var [NAME, OBJECT, KEY, EXTENT] = [1, 2, 3, 5];
var [TAGS, GEOMETRY] = [2, 4];
var [MOVE, LINE, CLOSE] = [1, 2, 7];
function cutHouses(tile, points) {
  const text = ({ from, to }) => new TextDecoder().decode(tile.subarray(from, to));
  const isHouses = ({ from, to }) => fields(tile, from, to).some((each) => each.field === NAME && text(each) === "building");
  const layer = fields(tile).find((each) => each.field === LAYER && isHouses(each));
  if (!layer) return new ArrayBuffer(0);
  const parts = fields(tile, layer.from, layer.to);
  const hide = parts.filter(({ field }) => field === KEY).findIndex((key) => text(key) === "hide_3d");
  if (!points.length && hide < 0) return tile.slice(layer.start, layer.to).buffer;
  const extent = parts.find(({ field }) => field === EXTENT)?.value ?? 4096;
  const objects = /* @__PURE__ */ new Map();
  for (const part of parts) if (part.field === OBJECT) objects.set(part, objectOf(tile, part, hide));
  const near = lookup([...objects.values()].flatMap(({ houses }) => houses));
  const places = points.map(([x, y]) => [x * extent, y * extent]);
  const gone = new Set(places.flatMap(([x, y]) => near(x, y).filter((house) => holds(house, x, y))));
  const isDrawn = ([x, y]) => near(x, y).some((house) => !house.hidden && holds(house, x, y));
  const hasParts = (outline) => {
    const spots = spotsIn(outline);
    return spots.filter(isDrawn).length >= spots.length / 2;
  };
  const kept = parts.map((part) => {
    const object = objects.get(part);
    if (!object) return [tile.subarray(part.start, part.to)];
    const { hidden, houses } = object;
    const stay = houses.filter((house) => !gone.has(house) && !(hidden && hasParts(house)));
    if (!stay.length) return [];
    if (!hidden && stay.length === houses.length) return [tile.subarray(part.start, part.to)];
    return message(OBJECT, written(tile, object, stay, hide));
  });
  return joined(message(LAYER, kept.flat())).buffer;
}
function objectOf(tile, { from, to }, hide) {
  const parts = fields(tile, from, to);
  const content = (wanted, read3) => parts.filter(({ field }) => field === wanted).flatMap((part) => read3(tile, part));
  const tags = content(TAGS, numbers);
  const hidden = tags.some((key, i) => i % 2 === 0 && key === hide);
  const houses = [];
  let turn = 0;
  for (const ring of content(GEOMETRY, ringsOf)) {
    const way = Math.sign(areaOf(ring));
    turn ||= way;
    if (way && way === turn) houses.push({ rings: [ring], box: boxOf(ring), hidden });
    else houses.at(-1)?.rings.push(ring);
  }
  return { parts, tags, hidden, houses };
}
function lookup(houses) {
  const squares2 = /* @__PURE__ */ new Map();
  const line = (value) => Math.floor(value / 64);
  for (const house of houses) {
    const { west, north, east, south } = house.box;
    for (let x = line(west); x <= line(east); x++) {
      for (let y = line(north); y <= line(south); y++) {
        const key = x * 1e3 + y;
        if (squares2.has(key)) squares2.get(key).push(house);
        else squares2.set(key, [house]);
      }
    }
  }
  return (x, y) => squares2.get(line(x) * 1e3 + line(y)) ?? [];
}
function spotsIn(house) {
  const { west, north, east, south } = house.box;
  const step = Math.min(Math.max(east - west, south - north) / 5, 40);
  const spots = [];
  for (let x = west + step / 2; x < east; x += step) {
    for (let y = north + step / 2; y < south; y += step) if (holds(house, x, y)) spots.push([x, y]);
  }
  return spots;
}
function holds({ box, rings: [ring] }, x, y) {
  if (x < box.west || x > box.east || y < box.north || y > box.south) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ay = ring[i + 1];
    const by = ring[j + 1];
    if (ay > y !== by > y && x < (ring[j] - ring[i]) * (y - ay) / (by - ay) + ring[i]) inside = !inside;
  }
  return inside;
}
function written(tile, { parts, tags }, houses, hide) {
  return parts.flatMap(({ field, start: start2, to }) => {
    if (field === GEOMETRY) return message(GEOMETRY, [geometryOf(houses.flatMap(({ rings }) => rings))]);
    if (field !== TAGS) return [tile.subarray(start2, to)];
    const out = [];
    for (let i = 0; i < tags.length; i += 2) if (tags[i] !== hide) write(out, tags[i], tags[i + 1]);
    return message(TAGS, [Uint8Array.from(out)]);
  });
}
function fields(bytes, from = 0, to = bytes.length) {
  const all2 = [];
  const reader2 = { bytes, at: from };
  while (reader2.at < to) {
    const start2 = reader2.at;
    const tag = number(reader2);
    const kind = tag & 7;
    const value = kind === 0 || kind === 2 ? number(reader2) : void 0;
    const content = reader2.at;
    if (kind === 2) reader2.at += value;
    else if (kind !== 0) reader2.at += kind === 1 ? 8 : 4;
    all2.push({ field: tag >> 3, start: start2, from: content, to: reader2.at, value });
  }
  return all2;
}
function number(reader2) {
  let value = 0;
  let place = 1;
  let byte;
  do {
    byte = reader2.bytes[reader2.at++];
    value += (byte & 127) * place;
    place *= 128;
  } while (byte > 127);
  return value;
}
var signed = (value) => value % 2 ? -(value + 1) / 2 : value / 2;
function numbers(bytes, { from, to }) {
  const all2 = [];
  const reader2 = { bytes, at: from };
  while (reader2.at < to) all2.push(number(reader2));
  return all2;
}
function ringsOf(bytes, { from, to }) {
  const rings = [];
  const reader2 = { bytes, at: from };
  let x = 0;
  let y = 0;
  while (reader2.at < to) {
    const command = number(reader2);
    if ((command & 7) === CLOSE) continue;
    if ((command & 7) === MOVE) rings.push([]);
    const ring = rings.at(-1);
    for (let left = command >> 3; left > 0; left--) {
      x += signed(number(reader2));
      y += signed(number(reader2));
      ring.push(x, y);
    }
  }
  return rings;
}
function areaOf(ring) {
  let area2 = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    area2 += ring[j] * ring[i + 1] - ring[i] * ring[j + 1];
  }
  return area2;
}
function boxOf(ring) {
  let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ring.length; i += 2) {
    west = Math.min(west, ring[i]);
    east = Math.max(east, ring[i]);
    north = Math.min(north, ring[i + 1]);
    south = Math.max(south, ring[i + 1]);
  }
  return { west, north, east, south };
}
function geometryOf(rings) {
  const out = [];
  let x = 0;
  let y = 0;
  const step = (value) => write(out, value < 0 ? -value * 2 - 1 : value * 2);
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) {
      if (i === 0) write(out, MOVE + 8);
      if (i === 2) write(out, LINE + 8 * (ring.length / 2 - 1));
      step(ring[i] - x);
      step(ring[i + 1] - y);
      x = ring[i];
      y = ring[i + 1];
    }
    write(out, CLOSE + 8);
  }
  return Uint8Array.from(out);
}
function write(out, ...values) {
  for (let value of values) {
    for (; value > 127; value = Math.floor(value / 128)) out.push(value % 128 + 128);
    out.push(value);
  }
}
function message(field, pieces) {
  const head = [];
  write(head, field * 8 + 2);
  write(head, size(pieces));
  return [Uint8Array.from(head), ...pieces];
}
var size = (pieces) => pieces.reduce((sum, piece) => sum + piece.length, 0);
function joined(pieces) {
  const whole = new Uint8Array(size(pieces));
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.length;
  }
  return whole;
}

// src/images.js
var listeners = /* @__PURE__ */ new WeakMap();
function onMissingImage(map, listener) {
  if (!map.setMissingStyleImageResolver) {
    map.on("styleimagemissing", ({ id }) => listener(id));
    return;
  }
  let all2 = listeners.get(map);
  if (!all2) {
    all2 = [];
    listeners.set(map, all2);
    map.setMissingStyleImageResolver((id) => {
      for (const each of all2) each(id);
    });
  }
  all2.push(listener);
}
function styleReady(map) {
  try {
    return Boolean(map.getStyle()?.layers);
  } catch {
    return false;
  }
}
function about(map) {
  return map.getStyle()?.metadata?.["humanlike-maps"] ?? {};
}

// src/buildings.js
var HOUSES_FROM = 14;
var TILT = 8;
var LAYER2 = "buildings-3d";
var COLORS = { light: "#dddcd5", dark: "#5b7593" };
var OPACITY = 0.94;
var STANDING = ["!=", ["get", "hide_3d"], true];
var lightOf = (theme) => ({
  anchor: "viewport",
  position: [1.29, 247, 39],
  color: "#ffffff",
  intensity: theme === "dark" ? 0.22 : 0.14
});
var isLabel = ({ type }) => type === "symbol";
var onMap = /* @__PURE__ */ new WeakMap();
var replaced = /* @__PURE__ */ new WeakMap();
var listeners2 = /* @__PURE__ */ new WeakMap();
function addBuildings(map, options) {
  const there = onMap.get(map);
  if (there) return options ? there.update(options) : there;
  const buildings = new Buildings(map, options);
  onMap.set(map, buildings);
  return buildings;
}
function replaceBuildings(map, houses) {
  replaced.set(map, houses);
  onMap.get(map)?.again();
  for (const listener of listeners2.get(map) ?? []) listener();
}
var replacedHouses = async (map) => await replaced.get(map)?.() ?? { points: [], ids: [] };
function onReplacedHouses(map, listener) {
  if (!listeners2.has(map)) listeners2.set(map, /* @__PURE__ */ new Set());
  listeners2.get(map).add(listener);
  return () => listeners2.get(map).delete(listener);
}
var risen = (map) => onMap.get(map)?.raised ? Math.min(1, (map.getPitch() - TILT) / 12) : 0;
var keepBuildings = (map, style2) => onMap.get(map)?.keep(style2);
var Buildings = class {
  #map;
  #options;
  #raised = false;
  #source;
  #forget;
  #events = {
    "style.load": () => this.#start(),
    styledata: () => this.#missing() && this.#start(),
    // a source says a little later where its tiles are. Not at once, as a change of style may be under way
    sourcedata: ({ sourceDataType }) => sourceDataType === "metadata" && queueMicrotask(() => this.#missing() && this.#start()),
    pitch: () => this.#raise(),
    remove: () => this.#forget?.()
  };
  constructor(map, options = {}) {
    this.#map = map;
    this.#options = { ...options };
    for (const [name, listener] of Object.entries(this.#events)) map.on(name, listener);
    this.#start();
  }
  /** `color`: the colour of the houses, otherwise the one that goes with the look. */
  update(options) {
    if (Object.entries(options).every(([key, value]) => this.#options[key] === value)) return this;
    Object.assign(this.#options, options);
    this.#clear();
    this.#start();
    return this;
  }
  remove() {
    for (const [name, listener] of Object.entries(this.#events)) this.#map.off(name, listener);
    this.#clear();
    this.#raised = false;
    onMap.delete(this.#map);
  }
  get raised() {
    return this.#raised;
  }
  keep(style2) {
    const map = this.#map;
    if (!styleReady(map) || !map.getLayer(LAYER2)) return;
    const { source } = map.getLayer(LAYER2);
    if (source === LAYER2) style2.sources[LAYER2] = this.#source;
    const { theme, houses } = style2.metadata["humanlike-maps"];
    const layer = this.#layer(source, theme, houses);
    layer.filter = map.getFilter(LAYER2);
    layer.paint["fill-extrusion-opacity"] = map.getPaintProperty(LAYER2, "fill-extrusion-opacity");
    style2.layers.splice(style2.layers.findIndex(isLabel), 0, layer);
    style2.light = lightOf(theme);
  }
  /** Draws them anew, as landmarks have come or gone. */
  again() {
    if (!styleReady(this.#map) || !this.#map.getLayer(LAYER2)) return;
    this.#clear();
    this.#start();
  }
  #start() {
    this.#raised = false;
    this.#raise();
  }
  #missing() {
    return this.#raised && styleReady(this.#map) && !this.#map.getLayer(LAYER2);
  }
  #clear() {
    const map = this.#map;
    this.#forget?.();
    if (!styleReady(map)) return;
    if (map.getLayer(LAYER2)) map.removeLayer(LAYER2);
    if (map.getSource(LAYER2)) map.removeSource(LAYER2);
  }
  #raise() {
    const map = this.#map;
    const raised = map.getPitch() > TILT;
    if (raised === this.#raised || !styleReady(map)) return;
    if (map.getLayer(LAYER2)) map.setPaintProperty(LAYER2, "fill-extrusion-opacity", raised ? OPACITY : 0);
    else if (raised) this.#add();
    this.#raised = raised;
  }
  #add() {
    const map = this.#map;
    const { layers, sources } = map.getStyle();
    const streets = Object.keys(sources).find((id) => sources[id].type === "vector" && id !== LAYER2);
    const source = streets && map.getSource(streets);
    if (!source?.tiles) return;
    const { library = globalThis.maplibregl } = this.#options;
    const own = canCut(library, source);
    if (own) this.#addSource(library, source);
    const { theme = "light", houses } = about(map);
    map.setLight(lightOf(theme));
    map.addLayer(this.#layer(own ? LAYER2 : streets, theme, houses), layers.find(isLabel)?.id);
    if (!own) this.#hide();
  }
  #layer(source, theme, houses) {
    const grown = (field, fallback) => {
      const height = ["coalesce", ["get", field], fallback];
      return ["interpolate", ["linear"], ["zoom"], HOUSES_FROM, 0, HOUSES_FROM + 0.3, height];
    };
    return {
      id: LAYER2,
      type: "fill-extrusion",
      source,
      "source-layer": "building",
      minzoom: HOUSES_FROM,
      filter: STANDING,
      paint: {
        "fill-extrusion-color": this.#options.color ?? houses ?? COLORS[theme],
        "fill-extrusion-height": grown("render_height", 5),
        "fill-extrusion-base": grown("render_min_height", 0),
        "fill-extrusion-opacity": OPACITY,
        "fill-extrusion-vertical-gradient": true
      }
    };
  }
  /** Tiles with the houses alone, without those that landmarks stand in for. */
  #addSource(library, source) {
    const map = this.#map;
    if (map.getSource(LAYER2)) return;
    this.#forget?.();
    const houses = housesSource(library, map, source, async () => (await replacedHouses(map)).points);
    this.#forget = houses.forget;
    this.#source = houses.source;
    map.addSource(LAYER2, houses.source);
  }
  /** Where single houses cannot be taken out, those go that share their object in the tiles with few others. */
  async #hide() {
    const map = this.#map;
    const { ids } = await replacedHouses(map);
    if (!ids.length || !styleReady(map) || !map.getLayer(LAYER2)) return;
    map.setFilter(LAYER2, ["all", STANDING, ["match", ["id"], ids, false, true]]);
  }
};

// src/landmarks/math.js
var RADIAN = Math.PI / 180;
var EARTH = 40075016686e-3;
var clamp = (value, low, high) => Math.max(low, Math.min(high, value));
var ease = (value) => value * value * (3 - 2 * value);
var worldX = (lon) => (lon + 180) / 360;
var worldY = (lat) => (1 - Math.asinh(Math.tan(lat * RADIAN)) / Math.PI) / 2;
var metre = (lat) => 1 / (EARTH * Math.cos(lat * RADIAN));

// src/drag.js
var GLIDE = { flat: 0.2, tilted: 0.4 };
var [SLOWEST, END] = [200, 10];
var NEWEST = 0.8;
var [SAME, LONG] = [2.02, 7];
var RESTING = 60;
var KEPT = 200;
var onMap2 = /* @__PURE__ */ new WeakSet();
function evenDrag(map) {
  const handlers = map.handlers ?? map._handlerManager;
  if (onMap2.has(map) || !handlers) return;
  onMap2.add(map);
  const box = map.getCanvasContainer();
  const hand = followHand(box);
  map.on("remove", hand.forget);
  box.addEventListener("dragstart", (event) => event.preventDefault());
  followGround(map, handlers, box);
  glideOn(map, handlers, hand);
}
function movedCenter({ zoom, bearing, center: [lng, lat] }, x, y) {
  const size2 = 512 * 2 ** zoom;
  const [cos, sin] = [Math.cos(bearing * RADIAN), Math.sin(bearing * RADIAN)];
  const east = worldX(lng) - (x * cos - y * sin) / size2;
  const south = Math.min(1, Math.max(0, worldY(lat) - (x * sin + y * cos) / size2));
  return [east * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * south))) / RADIAN];
}
function speedOf(places, release, finger = false) {
  const speed = [0, 0];
  if (!places.length) return speed;
  const last3 = places.at(-1);
  let from = places[0];
  const add = (to) => {
    const time = to[0] - from[0];
    if (time < SAME) return;
    for (const axis of [0, 1]) {
      const now = (to[axis + 1] - from[axis + 1]) / time * 1e3;
      speed[axis] = speed[axis] ? NEWEST * now + (1 - NEWEST) * speed[axis] : now;
    }
    from = to;
  };
  for (const place of places.slice(1)) if (place === last3 || place[0] - from[0] >= LONG) add(place);
  if (release && finger && release[0] - last3[0] > RESTING) return [0, 0];
  if (release && !finger) {
    from = last3;
    add(release);
  }
  return speed;
}
function glideOf(speed, tilted) {
  if (!(speed > SLOWEST)) return null;
  const share = tilted ? GLIDE.tilted : GLIDE.flat;
  const seconds = share * Math.log(speed / END);
  const whole = 1 - END / speed;
  return { seconds, pixels: speed * share * whole, easing: (part) => (1 - Math.exp(-part * seconds / share)) / whole };
}
function followHand(box) {
  let places = [];
  let held;
  let finger;
  let release;
  const place = ({ timeStamp, clientX, clientY }) => [timeStamp, clientX, clientY];
  const down = (event) => {
    if (!event.isPrimary) return;
    held = event.pointerId;
    finger = event.pointerType === "touch";
    places = [place(event)];
    release = void 0;
  };
  const move = (event) => {
    if (event.pointerId !== held) return;
    places.push(...(event.getCoalescedEvents?.() ?? []).map(place), place(event));
    if (places.length > KEPT) places = places.slice(-KEPT / 2);
  };
  const up = (event) => {
    if (event.pointerId !== held) return;
    release = place(event);
    held = void 0;
  };
  box.addEventListener("pointerdown", down, true);
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", up, true);
  return {
    speed: () => speedOf(places, release, finger),
    forget() {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
    }
  };
}
function ratio(map) {
  const { top = 0, bottom = 0 } = map.getPadding();
  const field = map.getVerticalFieldOfView?.() ?? 36.87;
  const distance = map.getCanvas().clientHeight / 2 / Math.tan(field / 2 * RADIAN);
  return 1 / Math.max(0.25, 1 - (top - bottom) / 2 / distance * Math.tan(map.getPitch() * RADIAN));
}
var isEven = (map, { zoomDelta, bearingDelta, pitchDelta, rollDelta }) => !zoomDelta && !bearingDelta && !pitchDelta && !rollDelta && map.getPitch() > 0.5 && !map.getTerrain?.() && isPlane(map);
var isPlane = (map) => map.getProjection?.()?.type !== "globe";
function moved(map, { x, y }) {
  const { lng, lat } = map.getCenter();
  const more = ratio(map);
  return movedCenter({ zoom: map.getZoom(), bearing: map.getBearing(), center: [lng, lat] }, x * more, y * more);
}
function followGround(map, handlers, box) {
  if (handlers._handleMapControls && handlers._panByPixels) {
    const usual = handlers._handleMapControls;
    handlers._handleMapControls = function(frame) {
      const { deltas, panDelta, state } = frame;
      if (!panDelta || !isEven(map, deltas)) return usual.call(this, frame);
      const middle2 = map.project(map.getCenter());
      const pixels2 = middle2.sub(map.project(moved(map, panDelta)));
      return this._panByPixels(state, this._camera._projectState(state), pixels2);
    };
    return;
  }
  const known2 = /* @__PURE__ */ new WeakSet();
  const change = () => {
    const helper = map.cameraHelper;
    const usual = helper?.handleMapControlsPan;
    if (!usual || known2.has(helper)) return;
    known2.add(helper);
    helper.handleMapControlsPan = function(deltas, view, spot) {
      if (!deltas.panDelta || !isEven(map, deltas)) return usual.call(this, deltas, view, spot);
      const { lng, lat } = view.center;
      const more = ratio(map);
      const { x, y } = deltas.panDelta;
      const at = movedCenter({ zoom: view.zoom, bearing: view.bearing, center: [lng, lat] }, x * more, y * more);
      view.setCenter(new view.center.constructor(...at));
    };
  };
  change();
  box.addEventListener("pointerdown", change, true);
}
function glideOn(map, handlers, hand) {
  const inertia = handlers._inertia;
  const usual = inertia?._onMoveEnd;
  if (!usual) return;
  inertia._onMoveEnd = function(options) {
    const all2 = (this._inertiaBuffer ?? []).map(({ settings }) => settings);
    const turns = ({ zoomDelta, bearingDelta, pitchDelta, rollDelta }) => zoomDelta || bearingDelta || pitchDelta || rollDelta;
    if (!all2.some(({ panDelta }) => panDelta) || all2.some(turns) || !isPlane(map)) return usual.call(this, options);
    this.clear();
    const [x, y] = hand.speed();
    const speed = Math.hypot(x, y);
    const glide = glideOf(speed, map.getPitch() > 0.01);
    if (!glide) return void 0;
    const share = glide.pixels / speed;
    return {
      center: moved(map, { x: x * share, y: y * share }),
      duration: glide.seconds * 1e3,
      easing: glide.easing,
      noMoveStart: true
    };
  };
}

// src/shapes.js
var SHAPES = {
  "bakery": "M5.294,4.382,6,9.5a.979.979,0,0,0,1,1H8a.979.979,0,0,0,1-1l.706-5.118C9.706,3,7.5,3,7.5,3S5.291,3,5.294,4.382ZM3.5,5C2,5,2,6,2,6l1,4H4.5a.793.793,0,0,0,.794-.765L4.5,5Zm-2,2.5a1.533,1.533,0,0,0-1.059.412A1.366,1.366,0,0,0,0,8.794V11H.882A1.02,1.02,0,0,0,2,10ZM11.5,5C13,5,13,6,13,6l-1,4H10.5a.793.793,0,0,1-.794-.765L10.5,5Zm2,2.5a1.533,1.533,0,0,1,1.059.412A1.366,1.366,0,0,1,15,8.794V11h-.882A1.02,1.02,0,0,1,13,10Z",
  "bank": "M1,3C0.446,3,0,3.446,0,4v7c0,0.554,0.446,1,1,1h13c0.554,0,1-0.446,1-1V4c0-0.554-0.446-1-1-1H1z M1,4h1.5  C2.7761,4,3,4.2239,3,4.5S2.7761,5,2.5,5S2,4.7761,2,4.5L1.5,5C1.7761,5,2,5.2239,2,5.5S1.7761,6,1.5,6S1,5.7761,1,5.5V4z M7.5,4  C8.8807,4,10,5.567,10,7.5l0,0C10,9.433,8.8807,11,7.5,11S5,9.433,5,7.5S6.1193,4,7.5,4z M12.5,4H14v1.5C14,5.7761,13.7761,6,13.5,6  S13,5.7761,13,5.5S13.2239,5,13.5,5L13,4.5C13,4.7761,12.7761,5,12.5,5S12,4.7761,12,4.5S12.2239,4,12.5,4z M7.5,5.5  c-0.323,0-0.5336,0.1088-0.6816,0.25h1.3633C8.0336,5.6088,7.823,5.5,7.5,5.5z M6.625,6C6.5795,6.091,6.5633,6.1711,6.5449,6.25  h1.9102C8.4367,6.1711,8.4205,6.091,8.375,6H6.625z M6.5,6.5v0.25h2V6.5H6.5z M6.5,7v0.25h2V7H6.5z M6.5,7.5v0.25h2V7.5H6.5z M6.5,8  L6.25,8.25h2L8.5,8H6.5z M6,8.5c0,0,0.0353,0.1024,0.1016,0.25H8.375L8,8.5H6z M1.5,9C1.7761,9,2,9.2239,2,9.5S1.7761,10,1.5,10  L2,10.5C2,10.2239,2.2239,10,2.5,10S3,10.2239,3,10.5S2.7761,11,2.5,11H1V9.5C1,9.2239,1.2239,9,1.5,9z M6.2383,9  C6.2842,9.0856,6.3144,9.159,6.375,9.25h2.2676C8.7092,9.1121,8.75,9,8.75,9H6.2383z M13.5,9C13.7761,9,14,9.2239,14,9.5V11h-1.5  c-0.2761,0-0.5-0.2239-0.5-0.5s0.2239-0.5,0.5-0.5s0.5,0.2239,0.5,0.5l0.5-0.5C13.2239,10,13,9.7761,13,9.5S13.2239,9,13.5,9z   M6.5664,9.5c0.0786,0.0912,0.1647,0.1763,0.2598,0.25h1.4199C8.3462,9.6727,8.4338,9.5883,8.5,9.5H6.5664z",
  "bar": "M7.5,1c-2,0-7,0.25-6.5,0.75L7,8v4  c0,1-3,0.5-3,2h7c0-1.5-3-1-3-2V8l6-6.25C14.5,1.25,9.5,1,7.5,1z M7.5,2c2.5,0,4.75,0.25,4.75,0.25L11.5,3h-8L2.75,2.25  C2.75,2.25,5,2,7.5,2z",
  "cafe": "M12,5h-2V3H2v4c0.0133,2.2091,1.8149,3.9891,4.024,3.9758C7.4345,10.9673,8.7362,10.2166,9.45,9H12c1.1046,0,2-0.8954,2-2  S13.1046,5,12,5z M12,8H9.86C9.9487,7.6739,9.9958,7.3379,10,7V6h2c0.5523,0,1,0.4477,1,1S12.5523,8,12,8z M10,12.5  c0,0.2761-0.2239,0.5-0.5,0.5h-7C2.2239,13,2,12.7761,2,12.5S2.2239,12,2.5,12h7C9.7761,12,10,12.2239,10,12.5z",
  "cinema": "M14,7.5v2c0,0.2761-0.2239,0.5-0.5,0.5S13,9.7761,13,9.5c0,0,0.06-0.5-1-0.5h-1v2.5c0,0.2761-0.2239,0.5-0.5,0.5h-8  C2.2239,12,2,11.7761,2,11.5v-4C2,7.2239,2.2239,7,2.5,7h8C10.7761,7,11,7.2239,11,7.5V8h1c1.06,0,1-0.5,1-0.5  C13,7.2239,13.2239,7,13.5,7S14,7.2239,14,7.5z M4,3C2.8954,3,2,3.8954,2,5s0.8954,2,2,2s2-0.8954,2-2S5.1046,3,4,3z M4,6  C3.4477,6,3,5.5523,3,5s0.4477-1,1-1s1,0.4477,1,1S4.5523,6,4,6z M8.5,2C7.1193,2,6,3.1193,6,4.5S7.1193,7,8.5,7S11,5.8807,11,4.5  S9.8807,2,8.5,2z M8.5,6C7.6716,6,7,5.3284,7,4.5S7.6716,3,8.5,3S10,3.6716,10,4.5S9.3284,6,8.5,6z",
  "college": "M7.5,1L0,4.5l2,0.9v1.7C1.4,7.3,1,7.9,1,8.5s0.4,1.2,1,1.4V10l-0.9,2.1  C0.8,13,1,14,2.5,14s1.7-1,1.4-1.9L3,10c0.6-0.3,1-0.8,1-1.5S3.6,7.3,3,7.1V5.9L7.5,8L15,4.5L7.5,1z M11.9,7.5l-4.5,2L5,8.4v0.1  c0,0.7-0.3,1.3-0.8,1.8l0.6,1.4v0.1C4.9,12.2,5,12.6,4.9,13c0.7,0.3,1.5,0.5,2.5,0.5c3.3,0,4.5-2,4.5-3L11.9,7.5L11.9,7.5z",
  "fast-food": "M14,8c0,0.5523-0.4477,1-1,1H2C1.4477,9,1,8.5523,1,8s0.4477-1,1-1h11C13.5523,7,14,7.4477,14,8z M3.5,10H2  c0,1.6569,1.3431,3,3,3h5c1.6569,0,3-1.3431,3-3H3.5z M3,6H2V4c0-1.1046,0.8954-2,2-2h7c1.1046,0,2,0.8954,2,2v2H3z M11,4.5  C11,4.7761,11.2239,5,11.5,5S12,4.7761,12,4.5S11.7761,4,11.5,4S11,4.2239,11,4.5z M9,3.5C9,3.7761,9.2239,4,9.5,4S10,3.7761,10,3.5  S9.7761,3,9.5,3S9,3.2239,9,3.5z M7,4.5C7,4.7761,7.2239,5,7.5,5S8,4.7761,8,4.5S7.7761,4,7.5,4S7,4.2239,7,4.5z M5,3.5  C5,3.7761,5.2239,4,5.5,4S6,3.7761,6,3.5S5.7761,3,5.5,3S5,3.2239,5,3.5z M3,4.5C3,4.7761,3.2239,5,3.5,5S4,4.7761,4,4.5  S3.7761,4,3.5,4S3,4.2239,3,4.5z",
  "fuel": "m14 6v5.5c0 .2761-.2239.5-.5.5s-.5-.2239-.5-.5v-2c0-.8284-.6716-1.5-1.5-1.5h-1.5v-6c0-.5523-.4477-1-1-1h-6c-.5523 0-1 .4477-1 1v11c0 .5523.4477 1 1 1h6c.5523 0 1-.4477 1-1v-4h1.5c.2761 0 .5.2239.5.5v2c0 .8284.6716 1.5 1.5 1.5s1.5-.6716 1.5-1.5v-6.5c0-.5523-.4477-1-1-1v-1.51c-.0054-.2722-.2277-.4901-.5-.49-.2816.0047-.5062.2367-.5015.5184.0002.0105.0007.0211.0015.0316v2.45c0 .5523.4477 1 1 1s1-.4477 1-1-.4477-1-1-1zm-5 .5c0 .2761-.2239.5-.5.5h-5c-.2761 0-.5-.2239-.5-.5v-3c0-.2761.2239-.5.5-.5h5c.2761 0 .5.2239.5.5z",
  "grocery": "M 13.199219 1.5 C 13.199219 1.5 11.808806 1.4588 11.253906 2 C 10.720406 2.5202 10.5 2.9177 10.5 4 L 1.1992188 4 L 2.59375 8.8144531 C 2.59725 8.8217531 2.6036219 8.8287375 2.6074219 8.8359375 C 2.8418219 9.4932375 3.4545469 9.9666406 4.1855469 9.9941406 C 4.1885469 9.9954406 4.1992187 10 4.1992188 10 L 10.699219 10 L 10.699219 10.199219 C 10.699219 10.199219 10.7 10.500391 10.5 10.900391 C 10.3 11.300391 10.200391 11.5 9.4003906 11.5 L 2.9003906 11.5 C 1.9003906 11.5 1.9003906 13 2.9003906 13 L 4.0996094 13 L 4.1992188 13 L 9.0996094 13 L 9.1992188 13 L 9.3007812 13 C 10.500781 13 11.399219 12.299609 11.699219 11.599609 C 11.999219 10.899609 12 10.300781 12 10.300781 L 12 10 L 12 4 C 12 3.4764 12.228619 3 12.699219 3 L 13.25 3 C 13.6642 3 14 2.6642 14 2.25 C 14 1.8358 13.6642 1.5 13.25 1.5 L 13.199219 1.5 z M 9.1992188 13 C 8.5992188 13 8.1992188 13.4 8.1992188 14 C 8.1992188 14.6 8.5992187 15 9.1992188 15 C 9.7992187 15 10.199219 14.6 10.199219 14 C 10.199219 13.4 9.7992188 13 9.1992188 13 z M 4.1992188 13 C 3.5992188 13 3.1992188 13.4 3.1992188 14 C 3.1992188 14.6 3.5992187 15 4.1992188 15 C 4.7992188 15 5.1992188 14.6 5.1992188 14 C 5.1992188 13.4 4.7992187 13 4.1992188 13 z ",
  "hospital": "M7,1C6.4,1,6,1.4,6,2v4H2C1.4,6,1,6.4,1,7v1  c0,0.6,0.4,1,1,1h4v4c0,0.6,0.4,1,1,1h1c0.6,0,1-0.4,1-1V9h4c0.6,0,1-0.4,1-1V7c0-0.6-0.4-1-1-1H9V2c0-0.6-0.4-1-1-1H7z",
  "ice-cream": "M5.44,8.17a3.473,3.473,0,0,0,2-.63A3.5,3.5,0,0,0,9,8.14h.44L8,13.7a.5.5,0,0,1-.92,0Zm6-3.473a2,2,0,0,1-4,0h0a2,2,0,1,1-2-2h.12a2,2,0,1,1,3.75,0h.13A2,2,0,0,1,11.439,4.7Z",
  "library": "M1.0819,9.9388C0.9871,9.867,1.0007,9.7479,1.0007,9.7479L1.5259,3.5c0,0,0.0082-0.0688,0.0388-0.104  C1.584,3.374,1.6084,3.342,1.6544,3.3232C2.1826,3.1072,5.0537,1.5519,6.5,3c0.2397,0.2777,0.4999,0.6876,0.4999,1v5.2879  c0,0,0.0062,0.1122-0.0953,0.1801c-0.0239,0.016-0.124,0.0616-0.242,0.0026c-2.2253-1.1134-4.711,0.1546-5.3381,0.4871  C1.1987,10.0244,1.1006,9.9531,1.0819,9.9388z M13.6754,9.9577c-0.6271-0.3325-3.1128-1.6005-5.3381-0.4871  c-0.118,0.059-0.2181,0.0134-0.242-0.0026C7.9939,9.4001,8.0001,9.2879,8.0001,9.2879V4c0-0.3124,0.2602-0.7223,0.4999-1  c1.4463-1.4481,4.2991,0.1071,4.8273,0.3232c0.046,0.0188,0.0704,0.0508,0.0897,0.0728C13.4476,3.4312,13.4558,3.5,13.4558,3.5  l0.5435,6.2479c0,0,0.0136,0.1191-0.0812,0.1909C13.8994,9.9531,13.8013,10.0244,13.6754,9.9577z M8.8647,12.6863  c0.0352-0.0085,0.0964-0.0443,0.1179-0.0775c0.0236-0.0364,0.0378-0.0617,0.0423-0.1088c0.0495-0.9379,1.6245-1.8119,4.6477-0.0298  c0.0775,0.0441,0.1666,0.0396,0.2425-0.0155C14.0014,12.392,14,12.2859,14,12.2859v-0.5542c0,0,0.0003-0.0764-0.0272-0.1184  c-0.0205-0.0312-0.0476-0.0643-0.0926-0.0858c-2.0254-1.3145-4.5858-1.8972-5.8854-0.1592  c-0.0181,0.0423-0.0353,0.0613-0.0728,0.0905C7.8654,11.5028,7.7964,11.5,7.7964,11.5H7.2109c0,0-0.069,0.0028-0.1256-0.0412  c-0.0375-0.0292-0.0547-0.0482-0.0728-0.0905c-1.2996-1.738-3.86-1.1828-5.8854,0.1317c-0.045,0.0215-0.0721,0.0546-0.0926,0.0858  c-0.0275,0.042-0.0272,0.1184-0.0272,0.1184v0.5542c0,0-0.0014,0.1061,0.0849,0.1688c0.0759,0.0551,0.165,0.0596,0.2425,0.0155  c3.0232-1.7821,4.5982-0.8806,4.6477,0.0573c0.0045,0.0471,0.0187,0.0724,0.0423,0.1088c0.0215,0.0332,0.0827,0.069,0.1179,0.0775  C6.8645,12.8656,7.9112,12.9363,8.8647,12.6863z",
  "lodging": "M0.5,2.5C0.2,2.5,0,2.7,0,3v7.5v2C0,12.8,0.2,13,0.5,13S1,12.8,1,12.5V11h13v1.5  c0,0.3,0.2,0.5,0.5,0.5s0.5-0.2,0.5-0.5v-2c0-0.3-0.2-0.5-0.5-0.5H1V3C1,2.7,0.8,2.5,0.5,2.5z M3.5,3C2.7,3,2,3.7,2,4.5l0,0  C2,5.3,2.7,6,3.5,6l0,0C4.3,6,5,5.3,5,4.5l0,0C5,3.7,4.3,3,3.5,3L3.5,3z M7,4C5.5,4,5.5,5.5,5.5,5.5V7h-3C2.2,7,2,7.2,2,7.5v1  C2,8.8,2.2,9,2.5,9H6h9V6.5C15,4,12.5,4,12.5,4H7z",
  "museum": "M7.5,0L1,3.5V4h13V3.5L7.5,0z M2,5v5l-1,1.6V13h13v-1.4L13,10V5H2z M4,6h1v5.5H4V6z M7,6h1v5.5H7V6z M10,6h1  v5.5h-1V6z",
  "park": "M14,5.75c0.0113-0.6863-0.3798-1.3159-1-1.61C12.9475,3.4906,12.4014,2.9926,11.75,3  c-0.0988,0.0079-0.1962,0.0281-0.29,0.06c-0.0607-0.66-0.6449-1.1458-1.3048-1.0851C9.8965,1.9987,9.6526,2.1058,9.46,2.28l0,0  c0-0.6904-0.5596-1.25-1.25-1.25S6.96,1.5896,6.96,2.28C6.96,2.28,7,2.3,7,2.33C6.4886,1.8913,5.7184,1.9503,5.2797,2.4618  C5.1316,2.6345,5.0347,2.8451,5,3.07C4.8417,3.0195,4.6761,2.9959,4.51,3C3.6816,2.9931,3.0044,3.659,2.9975,4.4874  C2.9958,4.6872,3.0341,4.8852,3.11,5.07C2.3175,5.2915,1.8546,6.1136,2.0761,6.9061C2.2163,7.4078,2.6083,7.7998,3.11,7.94  c0.2533,0.7829,1.0934,1.2123,1.8763,0.959C5.5216,8.7258,5.9137,8.2659,6,7.71C6.183,7.8691,6.4093,7.9701,6.65,8v5L5,14h5l-1.6-1  v-2c0.7381-0.8915,1.6915-1.5799,2.77-2c0.8012,0.1879,1.603-0.3092,1.7909-1.1103C12.9893,7.7686,13.0025,7.6444,13,7.52  c0.0029-0.0533,0.0029-0.1067,0-0.16C13.6202,7.0659,14.0113,6.4363,14,5.75z M8.4,10.26V6.82C8.6703,7.3007,9.1785,7.5987,9.73,7.6  h0.28c0.0156,0.4391,0.2242,0.849,0.57,1.12C9.7643,9.094,9.0251,9.6162,8.4,10.26z",
  "pharmacy": "M9.5,4l1.07-1.54c0.0599,0.0046,0.1201,0.0046,0.18,0c0.6904-0.0004,1.2497-0.5603,1.2494-1.2506  C11.999,0.519,11.4391-0.0404,10.7487-0.04C10.0584-0.0396,9.499,0.5203,9.4994,1.2106c0,0.0131,0.0002,0.0262,0.0006,0.0394  c0,0,0,0.07,0,0.1L7,4H9.5z M12,6V5H3v1l1.5,3.5L3,13v1h9v-1l-1-3.5L12,6z M10,10H8v2H7v-2H5V9h2V7h1v2h2V10z",
  "pitch": "M5,3C4.4477,3,4,2.5523,4,2s0.4477-1,1-1s1,0.4477,1,1S5.5523,3,5,3z M12.5,10H10L9,7L8,5.25L9,5l2.3,1l0,0  c0.2761,0.1105,0.5895-0.0239,0.7-0.3S11.9761,5.1105,11.7,5l0,0L9,4H7L5,5L4,6H2.5C2.2239,6,2,6.2239,2,6.5S2.2239,7,2.5,7H5l1-1  l1,2l-2,2v3.5C5,13.7761,5.2239,14,5.5,14S6,13.7761,6,13.5v-3.11L8,9l1,2h3.5c0.2761,0,0.5-0.2239,0.5-0.5S12.7761,10,12.5,10z",
  "place-of-worship": "M7.5,0l-2,2v2h4V2  L7.5,0z M5.5,4.5L4,6h7L9.5,4.5H5.5z M2,6.5c-0.5523,0-1,0.4477-1,1V13h2V7.5C3,6.9477,2.5523,6.5,2,6.5z M4,6.5V13h7V6.5H4z   M13,6.5c-0.5523,0-1,0.4477-1,1V13h2V7.5C14,6.9477,13.5523,6.5,13,6.5z",
  "post": "M13.5 3.65139C13.5 3.86918 13.3912 4.07257 13.2099 4.19338L7.5 8L1.79006 4.19338C1.60885 4.07257 1.5 3.86918 1.5 3.65139C1.5 3.29164 1.79164 3 2.15139 3L12.8486 3C13.2084 3 13.5 3.29164 13.5 3.65139Z M13.5 5.96713V11C13.5 11.5523 13.0523 12 12.5 12H2.5C1.94772 12 1.5 11.5523 1.5 11L1.5 5.96713C1.5 5.76746 1.72254 5.64836 1.88868 5.75912L7.5 9.5L13.1113 5.75912C13.2775 5.64836 13.5 5.76746 13.5 5.96713Z",
  "rail": "M 3 1 C 2.4477 1 2 1.4477 2 2 L 2 10 C 2 10.5523 2.4477 11 3 11 L 12 11 C 12.5523 11 13 10.5523 13 10 L 13 2 C 13 1.4477 12.5523 1 12 1 L 3 1 z M 5.75 1.5 L 5.7597656 1.5 L 9.2597656 1.5 C 9.3978656 1.5 9.5097656 1.6119 9.5097656 1.75 C 9.5097656 1.8881 9.3978656 2 9.2597656 2 L 5.75 2 C 5.6119 2 5.5 1.8881 5.5 1.75 C 5.5 1.6119 5.6119 1.5 5.75 1.5 z M 3.5 3 L 7 3 L 7 7 L 3.5 7 C 3.2239 7 3 6.7761 3 6.5 L 3 3.5 C 3 3.2239 3.2239 3 3.5 3 z M 8 3 L 11.5 3 C 11.7761 3 12 3.2239 12 3.5 L 12 6.5 C 12 6.7761 11.7761 7 11.5 7 L 8 7 L 8 3 z M 5 8 C 5.5523 8 6 8.4477 6 9 C 6 9.5523 5.5523 10 5 10 C 4.4477 10 4 9.5523 4 9 C 4 8.4477 4.4477 8 5 8 z M 10 8 C 10.5523 8 11 8.4477 11 9 C 11 9.5523 10.5523 10 10 10 C 9.4477 10 9 9.5523 9 9 C 9 8.4477 9.4477 8 10 8 z M 10.445312 11.994141 C 10.380597 11.999652 10.314981 12.018581 10.253906 12.050781 C 10.030606 12.168381 9.9302313 12.433922 10.019531 12.669922 L 10.189453 13 L 4.8105469 13 L 4.9394531 12.730469 C 5.0371531 12.472169 4.9067375 12.183637 4.6484375 12.085938 C 4.4124375 11.996738 4.1468969 12.097113 4.0292969 12.320312 L 3.0292969 14.320312 C 3.0080969 14.377912 2.9986 14.4387 3 14.5 C 3 14.7761 3.2239 15 3.5 15 C 3.6802 14.999 3.8450875 14.899434 3.9296875 14.740234 L 3.9296875 14.689453 L 4 14.689453 L 4.3105469 14 L 10.689453 14 L 11 14.689453 L 11 14.740234 C 11.0846 14.899434 11.249488 14.999 11.429688 15 C 11.705787 15 11.929688 14.7761 11.929688 14.5 C 11.949587 14.4212 11.949587 14.338566 11.929688 14.259766 L 10.929688 12.259766 C 10.833163 12.076541 10.639459 11.977608 10.445312 11.994141 z ",
  "restaurant": "M3.5,0l-1,5.5c-0.1464,0.805,1.7815,1.181,1.75,2L4,14c-0.0384,0.9993,1,1,1,1s1.0384-0.0007,1-1L5.75,7.5  c-0.0314-0.8176,1.7334-1.1808,1.75-2L6.5,0H6l0.25,4L5.5,4.5L5.25,0h-0.5L4.5,4.5L3.75,4L4,0H3.5z M12,0  c-0.7364,0-1.9642,0.6549-2.4551,1.6367C9.1358,2.3731,9,4.0182,9,5v2.5c0,0.8182,1.0909,1,1.5,1L10,14c-0.0905,0.9959,1,1,1,1  s1,0,1-1V0z",
  "shop": "m13.33 5h-1.83l-.39-2.33c-.1601-.7182-.7017-1.2905-1.41-1.49-.3493-.1124-.7131-.173-1.08-.18h-2.24c-.3669.007-.7307.0676-1.08.18-.7083.1995-1.2499.7718-1.41 1.49l-.39 2.33h-1.83c-.2761-.0017-.5013.2208-.503.497-.0003.0519.0074.1035.023.153l1.88 6.3c.1964.6246.7753 1.0496 1.43 1.05h6c.651-.0047 1.2247-.4289 1.42-1.05l1.88-6.3c.0829-.2634-.0635-.5441-.3269-.627-.0463-.0146-.0945-.0223-.1431-.023zm-8.81 0 .36-2.17c.0807-.3625.3736-.6395.74-.7.2463-.0776.5019-.1213.76-.13h2.24c.2614.0078.5205.0515.77.13.3664.0605.6593.3375.74.7l.35 2.17h-6z",
  "star": "M7.5,0l-2,5h-5l4,3.5l-2,6l5-3.5  l5,3.5l-2-6l4-3.5h-5L7.5,0z",
  "swimming": "M10.1113,2C9.9989,2,9.6758,2.1465,9.6758,2.1465L6.3535,3.8262  C5.9111,4.0024,5.7358,4.7081,6.002,5.0605l0.9707,1.4082L3.002,8.498L5,9.998l2.502-1.5l2.5,1.5l1.002-1.002l-3-4l2.5566-1.5293  c0.5286-0.2662,0.4434-0.7045,0.4434-0.9707C10.9999,2.2861,10.6437,2,10.1113,2z M12.252,5C11.2847,5,10.5,5.7827,10.5,6.75  s0.7847,1.752,1.752,1.752s1.75-0.7847,1.75-1.752S13.2192,5,12.252,5z M2.5,10L0,11.5V13l2.5-1.5L5,13l2.502-1.5l2.5,1.5L12,11.5  l3,1.5v-1.5L12,10l-1.998,1.5l-2.5-1.5L5,11.5L2.5,10z",
  "theatre": "M2,1c0,0-1,0-1,1v5.1582C1,8.8885,1.354,11,4.5,11H5V8L2.5,9c0,0,0-2.5,2.5-2.5V5  c0-0.7078,0.0868-1.3209,0.5-1.7754C5.8815,2.805,6.5046,1.9674,8.1562,2.7539L9,3.3027V2c0,0,0-1-1-1C7.2922,1,6.0224,2,5,2  S2.7865,1,2,1z M3,3c0.5523,0,1,0.4477,1,1S3.5523,5,3,5S2,4.5523,2,4S2.4477,3,3,3z M7,4c0,0-1,0-1,1v5c0,2,1,4,4,4s4-2,4-4V5  c0-1-1-1-1-1c-0.7078,0-1.9776,1-3,1S7.7865,4,7,4z M8,6c0.5523,0,1,0.4477,1,1S8.5523,8,8,8S7,7.5523,7,7S7.4477,6,8,6z M12,6  c0.5523,0,1,0.4477,1,1s-0.4477,1-1,1s-1-0.4477-1-1S11.4477,6,12,6z M7.5,10H10h2.5c0,0,0,2.5-2.5,2.5S7.5,10,7.5,10z",
  "town-hall": "M13,4H9l0-3L7.5,0L6,1v3H2L1,5v1h13V5L13,4z M7.5,1.5c0.4,0,0.7,0.3,0.7,0.8S7.9,3,7.5,3S6.7,2.7,6.7,2.2  C6.7,1.8,7.1,1.5,7.5,1.5z M13,7H2v4l-1,1.5V14h13v-1.5L13,11V7z M5,12.5H4V8h1V12.5z M8,12.5H7V8h1V12.5z M11,12.5h-1V8h1V12.5z",
  "zoo": "  M8.3879,3.8928C8.3879,3.8928,7.6818,5,7,5H4.5C3.8182,5,3.2016,5.4086,2.7273,5.8636L0.5,8C0.231,8.258,0.0072,8.7681,0,9  c-0.0156,0.5,0,1,0,1s1,0,1-1V8.5l1-1h0.5l0.158,0.2892c0,0-0.9535,1.8244-0.9535,3.5289C1.7046,12,2.3864,12,2.3864,12h0.6818  c0,0,0.3409,0,0-0.3409l-0.3409-0.3409C2.7273,10.6364,3.5002,9.6667,4,9c0,0,0.0168,1.1579,0,2c-0.008,0.4096,0.2721,1,0.6818,1  h0.6818c0,0,0.3409,0,0-0.3409l-0.3409-0.3409C4.7105,10.7495,5.5,8.5,5.5,8.5C6.7716,8.5,7,9,8.5,9l0.3636,2.3182  C8.975,12.0282,9.5,12,9.5,12H11c0.3409,0,0.9611-0.3115,0.3409-0.7736L11,11V9c1.2142-0.1722,2-1,2-2h1c0.3214,0,1,0,1-0.5v-1  l-1.7045-1.6818C12.5444,3.0772,12,2.5,11,2.5C9.5469,2.5,8.8636,3.0688,8.3879,3.8928z"
};

// src/icons.js
var FULL_CIRCLE = 2 * Math.PI;
var SIZES = { pin: [26, 26], drop: [26, 30], sign: [20, 16], dot: [10, 10], arrow: [16, 8] };
function addIcons(map) {
  onMissingImage(map, (name) => {
    if (map.hasImage(name)) return;
    const icon = drawIcon(name);
    if (icon) map.addImage(name, icon.image, icon.options);
  });
}
function drawIcon(name, { scale = 3, createCanvas = pageCanvas, Path = globalThis.Path2D } = {}) {
  const [kind, first, second] = name.split("|");
  if (!Object.hasOwn(SIZES, kind)) return null;
  const [width, height] = SIZES[kind];
  const canvas2 = createCanvas(width * scale, height * scale);
  const context = canvas2.getContext("2d", { willReadFrequently: true });
  context.scale(scale, scale);
  DRAW[kind](context, first, second, { scale, Path });
  return {
    image: context.getImageData(0, 0, canvas2.width, canvas2.height),
    options: { pixelRatio: scale, ...kind === "sign" && stretchable(scale) }
  };
}
function pageCanvas(width, height) {
  const canvas2 = document.createElement("canvas");
  canvas2.width = width;
  canvas2.height = height;
  return canvas2;
}
var DRAW = {
  pin(context, icon, color, { scale, Path }) {
    shadow(context, "rgba(0,0,0,.28)", 2.5 * scale, 0.8 * scale);
    disc(context, 13, 13, 10.2, "#fff");
    shadow(context, "transparent", 0, 0);
    const shine = context.createLinearGradient(0, 3, 0, 23);
    shine.addColorStop(0, lighter(color, 0.18));
    shine.addColorStop(1, color);
    disc(context, 13, 13, 9.4, shine);
    glyph(context, icon, "#fff", Path);
  },
  drop(context, icon, color, { scale, Path }) {
    shadow(context, "rgba(0,0,0,.3)", 2 * scale, 0.7 * scale);
    context.fillStyle = "#fff";
    context.beginPath();
    context.arc(13, 13, 11, Math.PI * 0.82, Math.PI * 0.18);
    context.quadraticCurveTo(17.95, 23.45, 13, 27.5);
    context.quadraticCurveTo(8.05, 23.45, 3.76, 18.94);
    context.fill();
    shadow(context, "transparent", 0, 0);
    disc(context, 13, 13, 9.6, color);
    glyph(context, icon, brightness(color) > 158 ? "#17202f" : "#fff", Path);
  },
  sign(context, color, edge) {
    plate(context, 0, 4, edge);
    plate(context, 1, 3.2, color);
    context.strokeStyle = edge;
    context.lineWidth = 0.9;
    context.beginPath();
    context.roundRect(2.2, 2.2, 15.6, 11.6, 2.2);
    context.stroke();
  },
  dot(context, color, kind) {
    if (kind === "full") return disc(context, 5, 5, 2, color);
    disc(context, 5, 5, 2.7, "#fff");
    context.strokeStyle = color;
    context.lineWidth = 1.7;
    context.stroke();
  },
  arrow(context, color) {
    context.strokeStyle = context.fillStyle = color;
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(1, 4);
    context.lineTo(11, 4);
    context.stroke();
    context.beginPath();
    context.moveTo(15, 4);
    context.lineTo(9.5, 1);
    context.lineTo(9.5, 7);
    context.fill();
  }
};
var stretchable = (scale) => ({
  stretchX: [[7 * scale, 13 * scale]],
  stretchY: [[6 * scale, 10 * scale]],
  content: [4 * scale, 3 * scale, 16 * scale, 13 * scale]
});
function shadow(context, color, blur, down) {
  context.shadowColor = color;
  context.shadowBlur = blur;
  context.shadowOffsetY = down;
}
function disc(context, x, y, radius, fill) {
  context.fillStyle = fill;
  context.beginPath();
  context.arc(x, y, radius, 0, FULL_CIRCLE);
  context.fill();
}
function plate(context, inset, radius, fill) {
  context.fillStyle = fill;
  context.beginPath();
  context.roundRect(inset, inset, 20 - 2 * inset, 16 - 2 * inset, radius);
  context.fill();
}
function glyph(context, icon, color, Path) {
  if (!SHAPES[icon]) return disc(context, 13, 13, 3, color);
  context.translate(7, 7);
  context.scale(0.8, 0.8);
  context.fillStyle = color;
  context.fill(new Path(SHAPES[icon]));
}
var channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function brightness(hex) {
  const [red, green, blue] = channels(hex);
  return red * 0.3 + green * 0.59 + blue * 0.11;
}
function lighter(hex, white) {
  return `rgb(${channels(hex).map((value) => Math.round(value * (1 - white) + 255 * white))})`;
}

// src/addresses.js
var VERSION = "1.1.3";
var HOME = `https://cdn.jsdelivr.net/gh/humanlike-co/humanlike-maps@v${VERSION}/`;
var SPRITES = `${HOME}styles/sprites/`;
var LANDMARKS = `${HOME}landmarks/`;

// src/landmarks/files.js
function landmarkFiles({ url, fetch: fetch2 }) {
  const base = url.endsWith("/") ? url : `${url}/`;
  const pictures = /* @__PURE__ */ new Map();
  let houses;
  const get = async (path) => {
    const answer2 = await fetch2(base + path);
    if (!answer2.ok) throw new Error(`humanlike-maps: no ${base}${path} (${answer2.status})`);
    return answer2;
  };
  return {
    list: async () => (await get("index.json")).json(),
    /** Which houses of the map the landmarks stand in for. Without this file all houses stay. */
    houses() {
      houses ??= get("houses.json").then((answer2) => answer2.json()).catch((error) => (console.warn(error.message), {}));
      return houses;
    },
    async model(id) {
      const model = await (await get(`models/${id}.json`)).json();
      const [roof, walls] = await Promise.all([decoded(model.roof), model.walls && decoded(model.walls)]);
      return { ...model, roof, walls };
    },
    /** A badge or a drawing. It stays in memory, the page and the map both show it. */
    picture(path) {
      if (!pictures.has(path)) {
        const picture = get(path).then(async (answer2) => decoded(URL.createObjectURL(await answer2.blob())));
        picture.catch(() => pictures.delete(path));
        pictures.set(path, picture);
      }
      return pictures.get(path);
    }
  };
}
async function decoded(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}
function pixels(image, width = image.naturalWidth, height = image.naturalHeight) {
  const canvas2 = document.createElement("canvas");
  canvas2.width = width;
  canvas2.height = height;
  const context = canvas2.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0, width, height);
  return context.getImageData(0, 0, width, height);
}
var clearPicture = (width, height = width) => ({ width, height, data: new Uint8Array(4 * width * height) });

// node_modules/earcut/src/earcut.js
var steiners = /* @__PURE__ */ new Set();
var splitStack = [];
var filteredOut = false;
var ringsArea = 0;
var earsArea = 0;
function earcut(data, holeIndices, dim = 2) {
  const hasHoles = holeIndices && holeIndices.length;
  const outerLen = hasHoles ? holeIndices[0] * dim : data.length;
  if (steiners.size) steiners.clear();
  ringsArea = earsArea = 0;
  let outerNode = linkedList(data, 0, outerLen, dim, true);
  const triangles = [];
  if (!outerNode || outerNode.next === outerNode.prev) return triangles;
  let minX = 0, minY = 0, invSize = 0;
  if (hasHoles) outerNode = eliminateHoles(data, holeIndices, outerNode, dim);
  if (data.length > 80 * dim) {
    minX = data[0];
    minY = data[1];
    let maxX = minX;
    let maxY = minY;
    for (let i = dim; i < outerLen; i += dim) {
      const x = data[i];
      const y = data[i + 1];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    invSize = Math.max(maxX - minX, maxY - minY);
    invSize = invSize !== 0 ? 32767 / invSize : 0;
  }
  earcutLinked(outerNode, triangles, minX, minY, invSize);
  while (splitStack.length) earcutLinked(
    /** @type {Node} */
    splitStack.pop(),
    triangles,
    minX,
    minY,
    invSize
  );
  return triangles;
}
function linkedList(data, start2, end, dim, clockwise) {
  let last3 = null;
  const sum = signedArea(data, start2, end, dim);
  ringsArea += clockwise ? Math.abs(sum) : -Math.abs(sum);
  if (clockwise === sum > 0) {
    for (let i = start2; i < end; i += dim) last3 = insertNode(i / dim | 0, data[i], data[i + 1], last3);
  } else {
    for (let i = end - dim; i >= start2; i -= dim) last3 = insertNode(i / dim | 0, data[i], data[i + 1], last3);
  }
  if (last3 && equals(last3, last3.next)) {
    removeNode(last3);
    last3 = last3.next;
  }
  return last3;
}
function filterPoints(start2, end = start2) {
  const full = end === start2;
  let p = start2, again;
  do {
    again = false;
    if (p !== p.next && (steiners.size === 0 || !steiners.has(p)) && (equals(p, p.next) || area(p.prev, p, p.next) === 0)) {
      if (full || p === end) end = p.prev;
      filteredOut = true;
      removeNode(p);
      p = p.prev;
      again = true;
    } else if (full || p !== end) {
      p = p.next;
      again = !full;
    }
  } while (again || p !== end);
  return end;
}
function earcutLinked(ear, triangles, minX, minY, invSize) {
  if (invSize) indexCurve(ear, minX, minY, invSize);
  let stop = ear, cured = false, convex = invSize ? isConvex(ear) : false;
  let sum = 0;
  while (ear.prev !== ear.next) {
    const prev = ear.prev;
    const next = ear.next;
    const earArea = area(prev, ear, next);
    if (earArea < 0 && (convex || (invSize ? isEarHashed(ear, minX, minY, invSize) : isEar(ear)))) {
      triangles.push(prev.i, ear.i, next.i);
      sum -= earArea;
      removeNode(ear);
      ear = next;
      stop = next;
      continue;
    }
    convex = false;
    ear = next;
    if (ear === stop) {
      filteredOut = false;
      ear = filterPoints(ear);
      if (filteredOut) {
        stop = ear;
        continue;
      }
      if (!cured) {
        ear = cureLocalIntersections(ear, triangles);
        stop = ear;
        cured = true;
        continue;
      }
      splitEarcut(ear);
      break;
    }
  }
  earsArea += sum;
}
function isConvex(start2) {
  let p = start2;
  do {
    if (area(p.prev, p, p.next) >= 0) return false;
    p = p.next;
  } while (p !== start2);
  return true;
}
function isEar(ear) {
  const a = ear.prev, b = ear, c = ear.next, ax = a.x, bx = b.x, cx = c.x, ay = a.y, by = b.y, cy = c.y, x0 = Math.min(ax, bx, cx), y0 = Math.min(ay, by, cy), x1 = Math.max(ax, bx, cx), y1 = Math.max(ay, by, cy);
  let p = c.next;
  while (p !== a) {
    if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1 && !(ax === p.x && ay === p.y) && pointInTriangle(ax, ay, bx, by, cx, cy, p.x, p.y) && area(p.prev, p, p.next) >= 0) return false;
    p = p.next;
  }
  return true;
}
function isEarHashed(ear, minX, minY, invSize) {
  const a = ear.prev, b = ear, c = ear.next, ax = a.x, bx = b.x, cx = c.x, ay = a.y, by = b.y, cy = c.y, x0 = Math.min(ax, bx, cx), y0 = Math.min(ay, by, cy), x1 = Math.max(ax, bx, cx), y1 = Math.max(ay, by, cy), minZ = zOrder(x0, y0, minX, minY, invSize), maxZ = zOrder(x1, y1, minX, minY, invSize);
  let p = ear.prevZ;
  while (p && p.z >= minZ) {
    if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1 && p !== c && !(ax === p.x && ay === p.y) && pointInTriangle(ax, ay, bx, by, cx, cy, p.x, p.y) && area(p.prev, p, p.next) >= 0) return false;
    p = p.prevZ;
  }
  let n = ear.nextZ;
  while (n && n.z <= maxZ) {
    if (n.x >= x0 && n.x <= x1 && n.y >= y0 && n.y <= y1 && n !== c && !(ax === n.x && ay === n.y) && pointInTriangle(ax, ay, bx, by, cx, cy, n.x, n.y) && area(n.prev, n, n.next) >= 0) return false;
    n = n.nextZ;
  }
  return true;
}
function cureLocalIntersections(start2, triangles) {
  let p = start2;
  let cured = false;
  do {
    const a = p.prev, b = p.next.next;
    if (intersects(a, p, p.next, b, false) && locallyInside(a, b) && locallyInside(b, a)) {
      triangles.push(a.i, p.i, b.i);
      earsArea += Math.abs(area(a, p, b));
      removeNode(p);
      removeNode(p.next);
      p = start2 = b;
      cured = true;
    }
    p = p.next;
  } while (p !== start2);
  return cured ? filterPoints(p) : p;
}
function splitEarcut(start2) {
  let a = start2;
  do {
    let b = a.next.next;
    while (b !== a.prev) {
      if (a.i !== b.i && isValidDiagonal(a, b)) {
        let c = splitPolygon(a, b);
        a = filterPoints(a, a.next);
        c = filterPoints(c, c.next);
        splitStack.push(c, a);
        return;
      }
      b = b.next;
    }
    a = a.next;
  } while (a !== start2);
}
var indexActive = false;
function eliminateHoles(data, holeIndices, outerNode, dim) {
  const queue = [];
  for (let i = 0, len = holeIndices.length; i < len; i++) {
    const start2 = holeIndices[i] * dim;
    const end = i < len - 1 ? holeIndices[i + 1] * dim : data.length;
    const list = (
      /** @type {Node} */
      linkedList(data, start2, end, dim, false)
    );
    if (list === list.next) steiners.add(list);
    queue.push(getLeftmost(list));
  }
  queue.sort(compareXYSlope);
  buildBlockIndex(data.length / dim, holeIndices.length);
  indexSegment(outerNode, outerNode);
  indexActive = true;
  for (let i = 0; i < queue.length; i++) {
    outerNode = eliminateHole(queue[i], outerNode);
  }
  indexActive = false;
  return filterPoints(outerNode);
}
function compareXYSlope(a, b) {
  return a.x - b.x || a.y - b.y || (a.next.y - a.y) / (a.next.x - a.x) - (b.next.y - b.y) / (b.next.x - b.x);
}
function eliminateHole(hole, outerNode) {
  const bridge = findHoleBridge(hole, outerNode);
  if (!bridge) {
    return outerNode;
  }
  const bridgeReverse = splitPolygon(bridge, hole);
  const bridge2 = bridgeReverse.next;
  indexSegment(bridge, bridge2.next);
  filterPoints(bridgeReverse.prev, bridgeReverse);
  const a = bridge.prev;
  if (area(a, bridge, hole) === 0 && (a.x - bridge.x) * (hole.x - bridge.x) + (a.y - bridge.y) * (hole.y - bridge.y) < 0) return bridge;
  return filterPoints(bridge, bridge.next);
}
var K = 16;
var blockBBox = new Float64Array(0);
var numBlocks = 0;
var blockHead = [];
var blockStop = [];
function buildBlockIndex(maxNodes, numHoles) {
  const maxBlocks = Math.ceil((maxNodes + 2 * numHoles) / K) + numHoles + 2;
  if (blockBBox.length < maxBlocks * 4) blockBBox = new Float64Array(maxBlocks * 4);
  numBlocks = 0;
}
function indexSegment(head, stop) {
  let p = head;
  do {
    const b = numBlocks++;
    blockHead[b] = p;
    let minX = p.x, minY = p.y, maxX = p.x, maxY = p.y;
    let k = 0;
    do {
      const c = p.next;
      p.z = b;
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.y > maxY) maxY = c.y;
      p = c;
    } while (++k < K && p !== stop);
    blockStop[b] = p;
    const g = b * 4;
    blockBBox[g] = minX;
    blockBBox[g + 1] = minY;
    blockBBox[g + 2] = maxX;
    blockBBox[g + 3] = maxY;
  } while (p !== stop);
}
function growBlock(head, tail) {
  const g = head.z * 4;
  if (tail.x < blockBBox[g]) blockBBox[g] = tail.x;
  if (tail.y < blockBBox[g + 1]) blockBBox[g + 1] = tail.y;
  if (tail.x > blockBBox[g + 2]) blockBBox[g + 2] = tail.x;
  if (tail.y > blockBBox[g + 3]) blockBBox[g + 3] = tail.y;
}
function liveBlockStop(b) {
  let stop = blockStop[b];
  while (stop.prev.next !== stop) stop = stop.next;
  blockStop[b] = stop;
  return stop;
}
function liveBlockHead(b) {
  let head = blockHead[b];
  while (head.prev.next !== head) head = head.next;
  blockHead[b] = head;
  return head;
}
function findHoleBridge(hole, outerNode) {
  let p = outerNode;
  const hx = hole.x;
  const hy = hole.y;
  let qx = -Infinity;
  let m;
  if (equals(hole, p)) return p;
  for (let b = 0, g = 0; b < numBlocks; b++, g += 4) {
    if (hy < blockBBox[g + 1] || hy > blockBBox[g + 3] || blockBBox[g] > hx || blockBBox[g + 2] <= qx) continue;
    const stop = liveBlockStop(b);
    p = liveBlockHead(b);
    do {
      if (equals(hole, p.next)) return p.next;
      else if (hy <= p.y && hy >= p.next.y && p.next.y !== p.y) {
        const x = p.x + (hy - p.y) * (p.next.x - p.x) / (p.next.y - p.y);
        if (x <= hx && x > qx) {
          qx = x;
          m = p.x < p.next.x ? p : p.next;
          if (x === hx) return m;
        }
      }
      p = p.next;
    } while (p !== stop);
  }
  if (!m) return null;
  const mx = m.x;
  const my = m.y;
  const tminY = Math.min(hy, my);
  const tmaxY = Math.max(hy, my);
  let tanMin = Infinity;
  for (let b = 0, g = 0; b < numBlocks; b++, g += 4) {
    if (blockBBox[g + 2] < mx || blockBBox[g] > hx || blockBBox[g + 3] < tminY || blockBBox[g + 1] > tmaxY) continue;
    const stop = liveBlockStop(b);
    p = liveBlockHead(b);
    do {
      if (hx >= p.x && p.x >= mx && hx !== p.x && pointInTriangle(hy < my ? hx : qx, hy, mx, my, hy < my ? qx : hx, hy, p.x, p.y)) {
        const tan = Math.abs(hy - p.y) / (hx - p.x);
        if ((locallyInside(p, hole) || p.y === hy && p.next.y === hy && p.next.x > hx) && (tan < tanMin || tan === tanMin && (p.x > m.x || p.x === m.x && sectorContainsSector(m, p)))) {
          m = p;
          tanMin = tan;
        }
      }
      p = p.next;
    } while (p !== stop);
  }
  return m;
}
function sectorContainsSector(m, p) {
  return area(m.prev, m, p.prev) < 0 && area(p.next, m, m.next) < 0;
}
var sortArr = [];
var sortBuf = [];
var zArr = new Uint32Array(0);
var zBuf = new Uint32Array(0);
var counts = new Uint32Array(256);
function indexCurve(start2, minX, minY, invSize) {
  let p = start2;
  let n = 0;
  do {
    p.z = zOrder(p.x, p.y, minX, minY, invSize);
    sortArr[n++] = p;
    p = p.next;
  } while (p !== start2);
  sortNodes(n);
  let prev = null;
  for (let i = 0; i < n; i++) {
    const node = sortArr[i];
    node.prevZ = prev;
    if (prev) prev.nextZ = node;
    prev = node;
  }
  prev.nextZ = null;
  sortArr.fill(
    /** @type {Node} */
    /** @type {unknown} */
    null,
    0,
    n
  );
  sortBuf.fill(
    /** @type {Node} */
    /** @type {unknown} */
    null,
    0,
    n
  );
}
function sortNodes(n) {
  if (n <= 32) {
    for (let i = 1; i < n; i++) {
      const node = sortArr[i], z = node.z;
      let j = i - 1;
      while (j >= 0 && sortArr[j].z > z) {
        sortArr[j + 1] = sortArr[j];
        j--;
      }
      sortArr[j + 1] = node;
    }
    return;
  }
  if (zArr.length < n) {
    zArr = new Uint32Array(n);
    zBuf = new Uint32Array(n);
    sortBuf = new Array(n);
  }
  for (let i = 0; i < n; i++) zArr[i] = sortArr[i].z;
  radixPass(n, sortArr, zArr, sortBuf, zBuf, 0);
  radixPass(n, sortBuf, zBuf, sortArr, zArr, 8);
  radixPass(n, sortArr, zArr, sortBuf, zBuf, 16);
  radixPass(n, sortBuf, zBuf, sortArr, zArr, 24);
}
function radixPass(n, src, srcZ, dst, dstZ, shift) {
  counts.fill(0);
  for (let i = 0; i < n; i++) counts[srcZ[i] >>> shift & 255]++;
  let sum = 0;
  for (let b = 0; b < 256; b++) {
    const c = counts[b];
    counts[b] = sum;
    sum += c;
  }
  for (let i = 0; i < n; i++) {
    const z = srcZ[i];
    const pos = counts[z >>> shift & 255]++;
    dst[pos] = src[i];
    dstZ[pos] = z;
  }
}
function zOrder(x, y, minX, minY, invSize) {
  x = (x - minX) * invSize | 0;
  y = (y - minY) * invSize | 0;
  x = (x | x << 8) & 16711935;
  x = (x | x << 4) & 252645135;
  x = (x | x << 2) & 858993459;
  x = (x | x << 1) & 1431655765;
  y = (y | y << 8) & 16711935;
  y = (y | y << 4) & 252645135;
  y = (y | y << 2) & 858993459;
  y = (y | y << 1) & 1431655765;
  return x | y << 1;
}
function getLeftmost(start2) {
  let p = start2, leftmost = start2;
  do {
    if (p.x < leftmost.x || p.x === leftmost.x && p.y < leftmost.y) leftmost = p;
    p = p.next;
  } while (p !== start2);
  return leftmost;
}
function pointInTriangle(ax, ay, bx, by, cx, cy, px, py) {
  return (cx - px) * (ay - py) >= (ax - px) * (cy - py) && (ax - px) * (by - py) >= (bx - px) * (ay - py) && (bx - px) * (cy - py) >= (cx - px) * (by - py);
}
function isValidDiagonal(a, b) {
  const zeroLength = equals(a, b) && area(a.prev, a, a.next) > 0 && area(b.prev, b, b.next) > 0;
  return a.next.i !== b.i && (zeroLength || locallyInside(a, b) && locallyInside(b, a) && // // locally visible
  (area(a.prev, a, b.prev) !== 0 || area(a, b.prev, b) !== 0)) && // no opposite-facing sectors
  !intersectsPolygon(a, b) && (zeroLength || middleInside(a, b));
}
function area(p, q, r) {
  return (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y);
}
function equals(p1, p2) {
  return p1.x === p2.x && p1.y === p2.y;
}
function intersects(p1, q1, p2, q2, includeBoundary = true) {
  const o1 = area(p1, q1, p2);
  const o2 = area(p1, q1, q2);
  const o3 = area(p2, q2, p1);
  const o4 = area(p2, q2, q1);
  if ((o1 > 0 && o2 < 0 || o1 < 0 && o2 > 0) && (o3 > 0 && o4 < 0 || o3 < 0 && o4 > 0)) return true;
  if (!includeBoundary) return false;
  if (o1 === 0 && onSegment(p1, p2, q1)) return true;
  if (o2 === 0 && onSegment(p1, q2, q1)) return true;
  if (o3 === 0 && onSegment(p2, p1, q2)) return true;
  if (o4 === 0 && onSegment(p2, q1, q2)) return true;
  return false;
}
function onSegment(p, q, r) {
  return q.x <= Math.max(p.x, r.x) && q.x >= Math.min(p.x, r.x) && q.y <= Math.max(p.y, r.y) && q.y >= Math.min(p.y, r.y);
}
function intersectsPolygon(a, b) {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  let p = a;
  do {
    const n = p.next;
    if (p.x > maxX && n.x > maxX || p.x < minX && n.x < minX || p.y > maxY && n.y > maxY || p.y < minY && n.y < minY) {
      p = n;
      continue;
    }
    if (p.i !== a.i && n.i !== a.i && p.i !== b.i && n.i !== b.i && intersects(p, n, a, b)) return true;
    p = n;
  } while (p !== a);
  return false;
}
function locallyInside(a, b) {
  return area(a.prev, a, a.next) < 0 ? area(a, b, a.next) >= 0 && area(a, a.prev, b) >= 0 : area(a, b, a.prev) < 0 || area(a, a.next, b) < 0;
}
function middleInside(a, b) {
  let p = a;
  let inside = false;
  const px = (a.x + b.x) / 2;
  const py = (a.y + b.y) / 2;
  do {
    const n = p.next;
    if (p.y > py !== n.y > py && px < (n.x - p.x) * (py - p.y) / (n.y - p.y) + p.x)
      inside = !inside;
    p = n;
  } while (p !== a);
  return inside;
}
function splitPolygon(a, b) {
  const a2 = createNode(a.i, a.x, a.y), b2 = createNode(b.i, b.x, b.y), an = a.next, bp = b.prev;
  a.next = b;
  b.prev = a;
  a2.next = an;
  an.prev = a2;
  b2.next = a2;
  a2.prev = b2;
  bp.next = b2;
  b2.prev = bp;
  return b2;
}
function insertNode(i, x, y, last3) {
  const p = createNode(i, x, y);
  if (!last3) {
    p.prev = p;
    p.next = p;
  } else {
    p.next = last3.next;
    p.prev = last3;
    last3.next.prev = p;
    last3.next = p;
  }
  return p;
}
function removeNode(p) {
  p.next.prev = p.prev;
  p.prev.next = p.next;
  if (p.prevZ) p.prevZ.nextZ = p.nextZ;
  if (p.nextZ) p.nextZ.prevZ = p.prevZ;
  if (indexActive) growBlock(p.prev, p.next);
}
function createNode(i, x, y) {
  return (
    /** @type {Node} */
    /** @type {unknown} */
    {
      i,
      // vertex index in coordinates array
      x,
      y,
      // vertex coordinates
      prev: null,
      // previous and next vertex nodes in a polygon ring
      next: null,
      z: 0,
      // z-order curve value; doubles as owning block in the hole-bridge index during eliminateHoles
      prevZ: null,
      // previous and next nodes in z-order
      nextZ: null
    }
  );
}
function signedArea(data, start2, end, dim) {
  const y0 = data[start2 + 1];
  let sum = 0;
  for (let i = start2, j = end - dim; i < end; i += dim) {
    sum += (data[j] - data[i]) * (data[i + 1] - y0 + (data[j + 1] - y0));
    j = i;
  }
  return sum;
}

// src/landmarks/triangles.js
function triangulate(flat, holes, slanted) {
  const panels = slanted && holes.length === 1 ? joinRings(flat, holes[0]) : null;
  if (panels) return { triangles: panels, joined: true };
  const triangles = earcut(flat, holes);
  return { triangles: slanted ? widen(triangles, flat) : triangles, joined: false };
}
function isRound(ring) {
  const count = ring.length / 2;
  let [x, y] = [0, 0];
  for (let i = 0; i < count; i++) {
    x += ring[2 * i] / count;
    y += ring[2 * i + 1] / count;
  }
  let [nearest, farthest] = [Infinity, 0];
  for (let i = 0; i < count; i++) {
    const distance = Math.hypot(ring[2 * i] - x, ring[2 * i + 1] - y);
    nearest = Math.min(nearest, distance);
    farthest = Math.max(farthest, distance);
  }
  return farthest < 1.3 * nearest;
}
var turning = (flat) => (a, b, c) => (flat[2 * b] - flat[2 * a]) * (flat[2 * c + 1] - flat[2 * a + 1]) - (flat[2 * c] - flat[2 * a]) * (flat[2 * b + 1] - flat[2 * a + 1]);
function joinRings(flat, count) {
  if (flat.length !== 4 * count) return null;
  const turn = turning(flat);
  const twiceArea = (from) => {
    let sum = 0;
    for (let i = 0; i < count; i++) {
      const [a, b] = [2 * (from + i), 2 * (from + (i + 1) % count)];
      sum += flat[a] * flat[b + 1] - flat[b] * flat[a + 1];
    }
    return sum;
  };
  const [outer, inner] = [twiceArea(0), twiceArea(count)];
  const direction = outer * inner > 0 ? 1 : -1;
  let start2 = 0;
  let nearest = Infinity;
  for (let i = 0; i < count; i++) {
    const distance = Math.hypot(flat[0] - flat[2 * (count + i)], flat[1] - flat[2 * (count + i) + 1]);
    if (distance >= nearest) continue;
    nearest = distance;
    start2 = i;
  }
  const opposite = (i) => count + ((start2 + direction * i) % count + count) % count;
  const triangles = [];
  let covered = 0;
  for (let i = 0; i < count; i++) {
    const lower = [i, (i + 1) % count, opposite(i + 1)];
    const upper = [i, opposite(i + 1), opposite(i)];
    triangles.push(...lower, ...upper);
    covered += Math.abs(turn(...lower)) + Math.abs(turn(...upper));
  }
  const ring = Math.abs(Math.abs(outer) - Math.abs(inner));
  return Math.abs(covered - ring) < 2e-3 * Math.abs(outer) ? triangles : null;
}
function widen(triangles, flat) {
  if (triangles.length < 6) return triangles;
  const turn = turning(flat);
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]];
    if (turn(a, b, c) < 0) write2(triangles, t, a, c, b);
  }
  const corners = flat.length / 2;
  for (let round = 0, busy = true; busy && round < 200; round++) {
    busy = false;
    const opposite = /* @__PURE__ */ new Map();
    const turned = /* @__PURE__ */ new Set();
    for (let t = 0; t < triangles.length; t += 3) {
      for (let k = 0; k < 3 && !turned.has(t); k++) {
        const third = t + (k + 2) % 3;
        const a = triangles[t + k];
        const b = triangles[t + (k + 1) % 3];
        const c = triangles[third];
        const edge = a < b ? a * corners + b : b * corners + a;
        const other = opposite.get(edge);
        if (other === void 0) {
          opposite.set(edge, third);
          continue;
        }
        const u = other - other % 3;
        const d = triangles[other];
        if (u === t || turned.has(u) || !isInCircle(flat, a, b, c, d)) continue;
        if (turn(c, a, d) < 1e-4 || turn(c, d, b) < 1e-4) continue;
        write2(triangles, t, c, a, d);
        write2(triangles, u, c, d, b);
        turned.add(t).add(u);
        busy = true;
      }
    }
  }
  return triangles;
}
function write2(triangles, t, a, b, c) {
  triangles[t] = a;
  triangles[t + 1] = b;
  triangles[t + 2] = c;
}
function isInCircle(flat, a, b, c, d) {
  const [x, y] = [flat[2 * d], flat[2 * d + 1]];
  const ax = flat[2 * a] - x;
  const ay = flat[2 * a + 1] - y;
  const bx = flat[2 * b] - x;
  const by = flat[2 * b + 1] - y;
  const cx = flat[2 * c] - x;
  const cy = flat[2 * c + 1] - y;
  const aa = ax * ax + ay * ay;
  const bb = bx * bx + by * by;
  const cc = cx * cx + cy * cy;
  const inside = aa * (bx * cy - cx * by) - bb * (ax * cy - cx * ay) + cc * (ax * by - bx * ay);
  return inside >= 1e-6 * (aa + bb + cc);
}

// src/landmarks/solid.js
var UNIT = 1 / 20;
var STRIDE = 28;
var DEFAULT_STONE = "#e2d8c3";
var NO_PICTURE = [0, 0];
var STEEP = 0.42;
var GROUND = { water: 90, lawn: 170 };
function readColor(text) {
  if (GROUND[text]) return { rgb: [140, 190, 160], ground: GROUND[text] };
  return { rgb: [1, 3, 5].map((i) => parseInt(text.slice(i, i + 2), 16)), ground: 0 };
}
function solid({ parts, colors = [], paint, wear, faces, inner }, stone = DEFAULT_STONE) {
  const highest = Math.max(...parts.map(([, top]) => Array.isArray(top) ? Math.max(...top) : top)) * UNIT;
  const foot = Math.min(highest, 45) || 1;
  const grounded = (light, z) => light * (0.8 + 0.2 * ease(clamp(z / foot, 0, 1)));
  const corners = cornerList();
  const palette = colors.map(readColor);
  const plain = readColor(stone);
  parts.forEach(([bottom, top, ...rings], index) => {
    const base = heights(bottom);
    const height = heights(top);
    const wallColor = paint ? palette[paint[2 * index]] : plain;
    const roofColor = paint ? palette[paint[2 * index + 1]] : plain;
    const picture = wallPicture(faces?.[wear?.[index] ?? -1]);
    const hidden = inner?.[index];
    const flat = rings.flat().map((value) => value * UNIT);
    const holes = [];
    for (let i = 1, at = rings[0].length / 2; i < rings.length; at += rings[i++].length / 2) holes.push(at);
    const slanted = Array.isArray(top);
    const { triangles, joined: joined2 } = triangulate(flat, holes, slanted);
    const isDome = slanted && holes.length === 1 && Math.min(holes[0], flat.length / 2 - holes[0]) > 7 && isRound(rings[0]);
    if (floats(bottom, top)) {
      for (const i of triangles) corners.add(flat[2 * i], flat[2 * i + 1], base(i), NO_PICTURE, 0.5, wallColor.rgb, 0);
    }
    const triangleAt = (t) => [0, 1, 2].map((k) => {
      const i = triangles[t + k];
      return [flat[2 * i], flat[2 * i + 1], height(i)];
    });
    for (let t = 0; t < triangles.length; t += 3) {
      const triangle = triangleAt(t);
      let normal = normalOf(triangle);
      if (isDome && joined2) {
        const other = normalOf(triangleAt(t % 6 ? t - 3 : t + 3));
        normal = normal.map((value, axis) => value + other[axis]);
      }
      const across = Math.hypot(normal[0], normal[1]) || 1;
      const up = normal[2] / (Math.hypot(...normal) || 1);
      if (up > (isDome ? 0.985 : STEEP)) {
        for (const [x, y, z] of triangle) corners.add(x, y, z, NO_PICTURE, -1, roofColor.rgb, roofColor.ground);
        continue;
      }
      const spots = picture.join(triangle.map(([x, y]) => picture.spot(x, y, normal[0] / across, normal[1] / across)));
      const flatter = isDome ? ease(clamp((up - 0.25) / 0.7, 0, 1)) : 0;
      triangle.forEach(([x, y, z], k) => {
        const face = up > STEEP ? null : spots[k].face;
        const side = spots[k].light + 0.08 * up;
        const light = 2 + side + (0.72 - side) * flatter;
        const color = face ? wallColor : roofColor;
        corners.add(x, y, z, face ? picture.at(spots[k], z) : NO_PICTURE, light, color.rgb, face ? 255 : 0);
      });
    }
    let first = 0;
    rings.forEach((ring, ringIndex) => {
      const count = ring.length / 2;
      const outward = isCounterClockwise(ring) === (ringIndex === 0) ? 1 : -1;
      for (let i = 0; i < count; i++) {
        if (hidden?.includes(first + i)) continue;
        const j = (i + 1) % count;
        const ax = ring[2 * i] * UNIT;
        const ay = ring[2 * i + 1] * UNIT;
        const bx = ring[2 * j] * UNIT;
        const by = ring[2 * j + 1] * UNIT;
        const [topA, topB] = [height(first + i), height(first + j)];
        const [baseA, baseB] = [base(first + i), base(first + j)];
        const length = Math.hypot(bx - ax, by - ay);
        if (length < 0.01 || Math.max(topA - baseA, topB - baseB) < 0.04) continue;
        const nx = (by - ay) / length * outward;
        const ny = -(bx - ax) / length * outward;
        const [a, b] = picture.join([picture.spot(ax, ay, nx, ny), picture.spot(bx, by, nx, ny)]);
        const corner = (x, y, z, spot, place, light) => corners.add(x, y, z, place, light, wallColor.rgb, spot.face ? 255 : 0);
        const lowA = picture.at(a, baseA);
        const highB = picture.at(b, topB);
        const darkA = grounded(a.light, baseA);
        const brightB = grounded(b.light, topB);
        corner(ax, ay, baseA, a, lowA, darkA);
        corner(bx, by, baseB, b, picture.at(b, baseB), grounded(b.light, baseB));
        corner(bx, by, topB, b, highB, brightB);
        corner(ax, ay, baseA, a, lowA, darkA);
        corner(bx, by, topB, b, highB, brightB);
        corner(ax, ay, topA, a, picture.at(a, topA), grounded(a.light, topA));
      }
      first += count;
    });
  });
  return { ...corners.finish(), foot };
}
var heights = (value) => Array.isArray(value) ? (corner) => value[corner] * UNIT : () => value * UNIT;
function floats(bottom, top) {
  if (!Array.isArray(bottom)) return bottom > 10 && (!Array.isArray(top) || Math.min(...top) - bottom > 3);
  return bottom.every((low, corner) => low > 10 && (Array.isArray(top) ? top[corner] : top) - low > 2);
}
function wallPicture(face) {
  const lit = (nx, ny) => 0.8 + 0.1 * (-0.75 * nx + 0.35 * ny);
  if (!face) {
    return {
      spot: (x, y, nx, ny) => ({ light: lit(nx, ny), along: 0, face: null }),
      join: (spots) => spots,
      at: () => NO_PICTURE
    };
  }
  const [cx, cy, degrees] = face.at;
  const [cos, sin] = [Math.cos(degrees * RADIAN), Math.sin(degrees * RADIAN)];
  const spot = (x, y, nx, ny) => {
    const [dx, dy] = [x - cx, y - cy];
    const [X, Y] = [dx * cos + dy * sin, -dx * sin + dy * cos];
    if (face.round) {
      const radius = Math.hypot(dx, dy) || 1;
      const outside = (dx * nx + dy * ny) / radius > 0.3;
      const light = outside ? lit(dx / radius, dy / radius) : lit(nx, ny);
      return { light, along: Math.atan2(X, -Y) * face.round, face: face.front };
    }
    const [NX, NY] = [nx * cos + ny * sin, -nx * sin + ny * cos];
    const side = face.side && Math.abs(NX) > Math.abs(NY) * 1.001;
    const away = face.look && (side ? NX * face.look[1] : NY * face.look[0]) < 0;
    return { light: lit(nx, ny), along: (NX * Y - NY * X) * (away ? -1 : 1), face: side ? face.side : face.front };
  };
  const join = (spots) => {
    const width = spots[0].face?.[4];
    if (!width) return spots;
    const [start2, ...rest] = spots;
    if (face.round) {
      for (const each of rest) {
        if (each.along - start2.along > width / 2) each.along -= width;
        else if (start2.along - each.along > width / 2) each.along += width;
      }
    }
    const middle2 = spots.reduce((sum, each) => sum + each.along, 0) / spots.length;
    const shift = Math.round(middle2 / width) * width;
    for (const each of spots) each.along -= shift;
    return spots;
  };
  const at = ({ along, face: area2 }, z) => {
    if (!area2) return NO_PICTURE;
    const [left, top, right, bottom, width] = area2;
    return [
      left + clamp(along / width + 0.5, 0, 1) * (right - left),
      top + clamp(1 - z / face.h, 0, 1) * (bottom - top)
    ];
  };
  return { spot, join, at };
}
function normalOf([a, b, c]) {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const z = ux * vy - uy * vx;
  const turn = z < 0 ? -1 : 1;
  return [(uy * vz - uz * vy) * turn, (uz * vx - ux * vz) * turn, z * turn];
}
function isCounterClockwise(ring) {
  let area2 = 0;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length;
    area2 += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
  }
  return area2 > 0;
}
function cornerList() {
  let room = 1 << 14;
  let count = 0;
  let floats2 = new Float32Array(room * STRIDE / 4);
  let bytes = new Uint8Array(floats2.buffer);
  const grow = () => {
    room *= 2;
    const larger = new Float32Array(room * STRIDE / 4);
    larger.set(floats2);
    floats2 = larger;
    bytes = new Uint8Array(floats2.buffer);
  };
  return {
    add(x, y, z, place, light, rgb, mark) {
      if (count === room) grow();
      const f = count * STRIDE / 4;
      floats2[f] = x;
      floats2[f + 1] = y;
      floats2[f + 2] = z;
      floats2[f + 3] = place[0];
      floats2[f + 4] = place[1];
      floats2[f + 5] = light;
      const b = count * STRIDE + 24;
      bytes[b] = rgb[0];
      bytes[b + 1] = rgb[1];
      bytes[b + 2] = rgb[2];
      bytes[b + 3] = mark;
      count++;
    },
    finish: () => ({ data: bytes.subarray(0, count * STRIDE), count })
  };
}

// src/landmarks/layer.js
var MOST = 40;
var FADE = 260;
function arrival({ from }, houses) {
  const start2 = from - Math.max(0, from - HOUSES_FROM) * houses;
  const full = from + 0.6;
  return [start2, Math.max(start2 + 0.2, full - Math.max(0, full - HOUSES_FROM - 0.2) * houses)];
}
var GROUND2 = {
  light: { water: [0.553, 0.859, 0.965], lawn: [0.737, 0.886, 0.635] },
  dark: { water: [0.11, 0.204, 0.478], lawn: [8e-3, 0.353, 0.353] }
};
var DAY = [1, 1, 1];
var NIGHT = [0.43, 0.521, 0.656];
var VERTEX = `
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
}`;
var FRAGMENT = `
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
}`;
var ATTRIBUTES = ["position", "skin", "paint"];
var UNIFORMS = ["matrix", "foot", "area", "roofs", "walls", "tint", "water", "lawn", "alpha", "painted", "night"];
function createProgram(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT]
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  ATTRIBUTES.forEach((name, index) => gl.bindAttribLocation(program, index, name));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  return { program, at: Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)])) };
}
function createTexture(gl, image) {
  const mipmaps = "createVertexArray" in gl;
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  if (mipmaps) {
    gl.generateMipmap(gl.TEXTURE_2D);
    const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }
  return texture;
}
var ModelLayer = class {
  id = "landmarks";
  type = "custom";
  renderingMode = "3d";
  #view;
  #gl;
  #shader;
  #life = 0;
  // counts how often the graphics card began anew
  #loading = 0;
  #waiting = [];
  constructor(view) {
    this.#view = view;
  }
  onAdd(_, gl) {
    if (this.#gl === gl || gl.isContextLost()) return;
    this.#gl = gl;
    this.#life++;
    this.#shader = createProgram(gl);
    for (const landmark of this.#view.landmarks) landmark.state = landmark.model = void 0;
  }
  render(gl, args) {
    const { map, options } = this.#view;
    const matrix = args.defaultProjectionData?.mainMatrix ?? args;
    this.#view.matrix = matrix;
    const visible = this.look();
    if (!visible.length) return;
    const { program, at } = this.#shader;
    const zoom = map.getZoom();
    const tilt = map.getPitch();
    const dark = options.theme === "dark";
    const ground2 = GROUND2[dark ? "dark" : "light"];
    const raised = Math.max(0.02, ease(clamp(tilt / 30, 0, 1)));
    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.uniform1i(at.roofs, 0);
    gl.uniform1i(at.walls, 1);
    gl.uniform1f(at.night, dark ? 1 : 0);
    gl.uniform1f(at.painted, ease(clamp((tilt - 5) / 27, 0, 1)));
    gl.uniform3fv(at.tint, dark ? NIGHT : DAY);
    gl.uniform3fv(at.water, ground2.water);
    gl.uniform3fv(at.lawn, ground2.lawn);
    let fading = false;
    const houses = risen(map);
    for (const landmark of visible) {
      const { model, unit, x, y } = landmark;
      const age = options.animate === false ? 1 : clamp((performance.now() - model.born) / FADE, 0, 1);
      if (age < 1) fading = true;
      const [start2, full] = arrival(landmark, houses);
      const alpha = ease(clamp((zoom - start2) / (full - start2), 0, 1)) * age;
      if (alpha <= 0) continue;
      gl.uniformMatrix4fv(at.matrix, false, placed(matrix, x, y, unit, raised));
      gl.uniform1f(at.alpha, alpha);
      gl.uniform1f(at.foot, model.foot);
      gl.uniform4f(at.area, ...model.area);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, model.walls ?? model.roof);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, model.roof);
      gl.bindBuffer(gl.ARRAY_BUFFER, model.buffer);
      for (const index of ATTRIBUTES.keys()) gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE, 0);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, STRIDE, 12);
      gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, STRIDE, 24);
      gl.drawArrays(gl.TRIANGLES, 0, model.count);
    }
    if (fading) map.triggerRepaint();
  }
  /** Finds the models in sight, fetches those that come near and lets go of those left behind. */
  look() {
    const { map, landmarks } = this.#view;
    const zoom = map.getZoom();
    const tilted = map.getPitch() > 0;
    const houses = risen(map);
    const { west, east, north, south } = this.#view.bounds();
    const margin = (east - west) * 0.15;
    const visible = [];
    for (const landmark of landmarks) {
      const { x, y, unit, size: size2, height, off } = landmark;
      const [start2] = arrival(landmark, houses);
      const reach = (size2 * 0.75 + (tilted ? height : 0)) * unit + margin;
      const inside = x > west - reach && x < east + reach && y > north - reach && y < south + reach;
      landmark.near = !off && inside && zoom >= start2 - 0.5;
      landmark.visible = landmark.near && zoom > start2;
      if (!landmark.near) continue;
      landmark.seen = performance.now();
      if (!landmark.state && this.#gl) this.#load(landmark);
      if (landmark.visible && landmark.state === "ready") visible.push(landmark);
    }
    const ready = landmarks.filter((landmark) => landmark.state === "ready");
    if (ready.length > MOST) {
      const left = ready.filter((landmark) => !landmark.near).sort((a, b) => a.seen - b.seen);
      for (const landmark of left.slice(0, ready.length - MOST)) this.#free(landmark);
    }
    return visible;
  }
  async #load(landmark) {
    const { files, map } = this.#view;
    const gl = this.#gl;
    const life = this.#life;
    landmark.state = "loading";
    this.#loading++;
    try {
      const file = await files.model(landmark.id);
      if (gl !== this.#gl || life !== this.#life) return;
      if (gl.isContextLost()) return void (landmark.state = void 0);
      const { data, count, foot } = solid(file, landmark.stone);
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.activeTexture(gl.TEXTURE0);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      const roof = createTexture(gl, file.roof);
      const walls = file.walls ? createTexture(gl, file.walls) : null;
      map.painter?.context?.setDirty?.();
      const [x0, y0, x1, y1] = file.box;
      const area2 = [x0, y1, x1 - x0, y0 - y1];
      landmark.model = { buffer, count, foot, roof, walls, area: area2, parts: file.parts, born: performance.now() };
      landmark.top = file.top ?? [(x0 + x1) / 2, (y0 + y1) / 2, landmark.height];
      landmark.state = "ready";
    } catch (error) {
      landmark.state = "missing";
      console.warn(error.message);
    } finally {
      this.#loading--;
      if (landmark.over && landmark.state === "ready") this.#view.replaceRoads();
      map.triggerRepaint();
      if (!this.#loading) for (const go of this.#waiting.splice(0)) go();
    }
  }
  #free(landmark) {
    const { buffer, roof, walls } = landmark.model;
    this.#gl.deleteBuffer(buffer);
    this.#gl.deleteTexture(roof);
    if (walls) this.#gl.deleteTexture(walls);
    landmark.state = landmark.model = void 0;
  }
  /** Resolves once every model in sight is there. */
  async settled() {
    this.look();
    while (this.#loading) {
      await new Promise((go) => this.#waiting.push(go));
      this.look();
    }
  }
  /** Gives the graphics card its memory back. Models that are still on their way are not put there any more. */
  clear() {
    for (const landmark of this.#view.landmarks) if (landmark.state === "ready") this.#free(landmark);
    this.#gl = void 0;
  }
  /** The graphics card has lost everything. */
  forget() {
    this.#gl = void 0;
    for (const landmark of this.#view.landmarks) landmark.state = landmark.model = void 0;
  }
};
function placed(matrix, x, y, unit, raised) {
  const result = new Float32Array(16);
  for (let row = 0; row < 4; row++) {
    result[row] = matrix[row] * unit;
    result[4 + row] = -matrix[4 + row] * unit;
    result[8 + row] = matrix[8 + row] * unit * raised;
    result[12 + row] = matrix[row] * x + matrix[4 + row] * y + matrix[12 + row];
  }
  return result;
}

// src/landmarks/roads.js
var FROM = 12;
function leaveOutRoads(map, bridges) {
  const outlines = { type: "MultiPolygon", coordinates: bridges.map(({ over }) => [over]) };
  const isUnder = ["all", [">=", ["zoom"], FROM], ["==", ["get", "brunnel"], "bridge"], ["within", outlines]];
  for (const { id, filter, "source-layer": sourceLayer } of map.getStyle().layers) {
    if (sourceLayer !== "transportation") continue;
    const own = ownFilter(filter);
    const next = bridges.length && isExpression(own) ? ["all", ...own ? [own] : [], ["!", isUnder]] : own;
    if (JSON.stringify(next) !== JSON.stringify(filter)) map.setFilter(id, next);
  }
}
function ownFilter(filter) {
  const last3 = Array.isArray(filter) ? filter[filter.length - 1] : void 0;
  const isOurs = last3?.[0] === "!" && last3[1]?.[3]?.[0] === "within";
  if (!isOurs) return filter;
  return filter.length > 2 ? filter[1] : void 0;
}
function isExpression(filter) {
  if (!Array.isArray(filter) || filter[0] === "has") return true;
  const [name, ...rest] = filter;
  if (name === "all" || name === "any") return rest.every(isExpression);
  return !["none", "!in", "!has"].includes(name) && rest.some(Array.isArray);
}

// src/landmarks/signs.js
var CSS = `
.landmark-signs { position: absolute; inset: 0; overflow: hidden; pointer-events: none; opacity: 0; transition: opacity .25s }
.landmark-signs.on { opacity: 1 }
.landmark-sign { position: absolute; left: 0; top: 0; width: 108px; margin: 0; padding: 0; border: 0; background: none; text-align: center; visibility: hidden; opacity: 0; transition: opacity .2s, visibility .2s; will-change: transform; font: 600 10.5px/11.5px -apple-system, system-ui, Roboto, sans-serif; letter-spacing: .03em }
.landmark-signs.on .landmark-sign.on { visibility: visible; opacity: 1 }
button.landmark-sign.on { pointer-events: auto; cursor: pointer }
.landmark-sign img { display: block; width: 57px; height: 57px; margin: 0 auto 1px }
.landmark-sign span { display: inline-block; max-width: 84px }`;
var FARTHEST = 8;
var SEEN = 4.8;
var WIDTH = 108;
var ROOM = 84;
var SMALL = 26;
var isTilted = (map) => map.getPitch() > 18;
var Signs = class {
  boxes = [];
  #view;
  #board;
  #shown = false;
  #room = "";
  #next = 0;
  #later;
  #elements = /* @__PURE__ */ new Map();
  constructor(view) {
    this.#view = view;
  }
  /** Called with every frame. */
  update() {
    const { map, options, matrix, ranked } = this.#view;
    const on = isTilted(map) && Boolean(matrix);
    if (on !== this.#shown) this.#switch(on);
    this.boxes = [];
    if (!on) return;
    const canvas2 = map.getCanvas();
    const [width, height] = [canvas2.clientWidth, canvas2.clientHeight];
    const zoom = map.getZoom();
    const scale = clamp(0.66 + (zoom - 14) * 0.17, 0.66, 1);
    const raised = ease(clamp(map.getPitch() / 30, 0, 1));
    const sight = { matrix, raised, width, height, farthest: FARTHEST * depth(matrix, map.getCenter()) };
    const taken = [];
    const spots = [];
    for (const landmark of ranked) {
      if (landmark.badge === false) continue;
      const place = zoom >= Math.min(options.from, landmark.from) && standing(landmark, sight);
      let element = this.#elements.get(landmark.id);
      let free = false;
      if (place) {
        element ??= this.#create(landmark);
        const tall = element.tall ||= element.node.offsetHeight || 80;
        const bottom = Math.max(place.top - 7, tall * scale + 4);
        const box = [place.x - 40 * scale, bottom - tall * scale, place.x + 40 * scale, bottom];
        free = !taken.some((other) => other[0] < box[2] && other[2] > box[0] && other[1] < box[3] && other[3] > box[1]);
        if (free) {
          taken.push(box);
          spots.push({ id: landmark.id, x: place.x, y: bottom - tall * scale / 2, scale, foot: bottom });
          const left = (place.x - WIDTH / 2).toFixed(1);
          element.node.style.transform = `translate(${left}px,${(bottom - tall).toFixed(1)}px) scale(${scale.toFixed(3)})`;
          element.node.style.transformOrigin = `${WIDTH / 2}px ${tall}px`;
        }
      }
      if (element) element.node.classList.toggle("on", free);
    }
    const small = ranked.filter(({ visible, state, size: size2 }) => visible && state === "ready" && size2 <= SMALL);
    for (const { x, y, scale: scale2 } of small.flatMap((each) => squares(each, matrix, width, height))) {
      const half = ROOM / 2 * scale2;
      taken.push([x - half, y - half, x + half, y + half]);
    }
    this.boxes = taken;
    if (map.isMoving()) return;
    for (const landmark of ranked) {
      if (!landmark.visible || landmark.state !== "ready") continue;
      const covered = landmark.line ? alongRoad : squares;
      spots.push(...covered(landmark, matrix, width, height));
    }
    this.#keepRoom(spots);
  }
  #switch(on) {
    const { map } = this.#view;
    if (!this.#board) {
      const style2 = document.createElement("style");
      style2.textContent = CSS;
      this.#board = document.createElement("div");
      this.#board.className = "landmark-signs";
      this.#board.append(style2);
      map.getCanvas().after(this.#board);
    }
    this.#shown = on;
    this.#board.classList.toggle("on", on);
    for (const id of ["landmark-names", "landmark-names-far", "landmark-pins"]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "none" : "visible");
    }
    this.#view.order(on);
    if (!on) this.#keepRoom([]);
  }
  #create(landmark) {
    const { files, options, colors, click } = this.#view;
    const node = document.createElement(options.onClick ? "button" : "div");
    node.className = "landmark-sign";
    node.style.color = colors.text;
    const around2 = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => [x, y])).filter(([x, y]) => x || y);
    node.style.textShadow = around2.map(([x, y]) => `${x}px ${y}px 1px ${colors.halo}`).join();
    if (options.onClick) node.addEventListener("click", () => click(landmark.id));
    const image = document.createElement("img");
    image.alt = "";
    files.picture(this.#view.badgePath(landmark)).then(
      (picture) => image.src = picture.src,
      () => image.remove()
    );
    const name = document.createElement("span");
    name.textContent = landmark.label;
    node.append(image, name);
    this.#board.append(node);
    const element = { node, tall: 0 };
    this.#elements.set(landmark.id, element);
    return element;
  }
  /** The map's own names make room for the signs and for the models: empty pictures of the map lie under them. */
  #keepRoom(spots) {
    const { map, matrix } = this.#view;
    const source = map.getSource("landmark-room");
    if (!source) return;
    const near = (value) => Math.round(value / 3);
    const zoom = spots.length ? map.getZoom().toFixed(1) : "";
    const room = spots.map(({ id, x, y, scale }) => `${id} ${near(x)} ${near(y)} ${scale.toFixed(1)}`).join() + zoom;
    if (room === this.#room) return;
    const now = performance.now();
    if (spots.length && now < this.#next) {
      this.#later ??= setTimeout(() => {
        this.#later = void 0;
        map.triggerRepaint();
      }, this.#next - now);
      return;
    }
    this.#next = now + 250;
    this.#room = room;
    const middle2 = spots.length ? depth(matrix, map.getCenter()) : 1;
    const inSight = (place) => depth(matrix, place) > 0 && depth(matrix, place) < SEEN * middle2;
    source.setData({
      type: "FeatureCollection",
      features: spots.map(({ x, y, scale, foot }) => {
        let place = map.unproject([x, y]);
        for (let down = y; down < foot + 12 && !inSight(place); down += 6) place = map.unproject([x, down + 6]);
        return {
          type: "Feature",
          properties: { scale: scale / clamp(0.5 + 0.5 * middle2 / depth(matrix, place), 0.5, 4) },
          geometry: { type: "Point", coordinates: place.toArray() }
        };
      })
    });
  }
  /** Forgets everything on the screen: after a new style, or when the landmarks go. */
  clear() {
    clearTimeout(this.#later);
    this.#later = void 0;
    this.#next = 0;
    for (const { node } of this.#elements.values()) node.remove();
    this.#elements.clear();
    this.#board?.remove();
    this.#board = void 0;
    this.#shown = false;
    this.#room = "";
    this.boxes = [];
  }
};
var depth = (m, { lng, lat }) => m[3] * worldX(lng) + m[7] * worldY(lat) + m[15];
function onScreen(m, x, y, z, width, height) {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (w <= 0) return null;
  return [
    ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2 * width,
    (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2 * height
  ];
}
function standing({ x, y, unit, top, state, at: [lng, lat] }, { matrix, raised, width, height, farthest }) {
  if (depth(matrix, { lng, lat }) > farthest) return null;
  const [east, north, up] = top;
  const [X, Y] = [x + east * unit, y - north * unit];
  const tip = onScreen(matrix, X, Y, state === "ready" ? up * unit * raised : 0, width, height);
  const foot = onScreen(matrix, X, Y, 0, width, height);
  if (!tip || !foot || tip[0] < -20 || tip[0] > width + 20 || foot[1] < 0 || tip[1] > height + 10) return null;
  return { x: tip[0], top: tip[1] };
}
function alongRoad({ id, x, y, unit, line: [x0, y0, x1, y1] }, matrix, width, height) {
  const spots = [];
  for (let step = 0; step <= 200; step++) {
    const [east, north] = [x0 + (x1 - x0) * step / 200, y0 + (y1 - y0) * step / 200];
    const spot = onScreen(matrix, x + east * unit, y - north * unit, 0, width, height);
    if (!spot || spot[0] < -20 || spot[1] < -20 || spot[0] > width + 20 || spot[1] > height + 20) continue;
    const last3 = spots[spots.length - 1];
    if (last3 && Math.hypot(spot[0] - last3.x, spot[1] - last3.y) <= 30) continue;
    spots.push({ id: id + step, x: spot[0], y: spot[1], scale: 0.3 });
  }
  return spots;
}
function squares({ id, x, y, unit, size: size2, height: tall, model }, matrix, width, height) {
  if (size2 > 340 && tall < 0.35 * size2) return [];
  const [x0, y0, w, h] = model.area;
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let corner = 0; corner < 8; corner++) {
    const east = x0 + (corner & 1 ? w : 0);
    const north = y0 + (corner & 2 ? h : 0);
    const up = corner & 4 ? tall : 0;
    const spot = onScreen(matrix, x + east * unit, y - north * unit, up * unit, width, height);
    if (!spot) return [];
    left = Math.min(left, spot[0]);
    right = Math.max(right, spot[0]);
    top = Math.min(top, spot[1]);
    bottom = Math.max(bottom, spot[1]);
  }
  const inset = (right - left) * 0.1;
  left = Math.max(left + inset, 0);
  right = Math.min(right - inset, width);
  top = Math.max(top, 0);
  bottom = Math.min(bottom, height);
  const [wide, high] = [right - left, bottom - top];
  const side = Math.min(wide, high);
  if (side < 14) return [];
  const count = Math.min(9, Math.ceil(Math.max(wide, high) / side));
  return Array.from({ length: count }, (_, index) => {
    const share = count > 1 ? index / (count - 1) : 0.5;
    return {
      id: id + index,
      x: wide > high ? left + side / 2 + (wide - side) * share : (left + right) / 2,
      y: wide > high ? (top + bottom) / 2 : top + side / 2 + (high - side) * share,
      scale: side / ROOM
    };
  });
}

// src/landmarks/symbols.js
var BADGE_TEXT = {
  light: { text: "#7a7466", halo: "rgba(255,255,255,.95)" },
  dark: { text: "#eceef0", halo: "#25303f" }
};
var DRAWING_TEXT = {
  light: { text: "#3c4043", halo: "rgba(255,255,255,.95)" },
  dark: { text: "#e8eaed", halo: "#1b2636" }
};
var byZoom = (...stops) => ["interpolate", ["linear"], ["zoom"], ...stops];
var isChosen = (chosen = "") => ["==", ["get", "id"], chosen];
var inOrder = (chosen) => ["case", isChosen(chosen), -1, ["get", "rank"]];
var fromAfar = (chosen) => ["any", ["<=", ["get", "from"], 12.8], isChosen(chosen)];
var middle = (landmark) => landmark.middle ?? landmark.at;
function collection(landmarks, properties) {
  return {
    type: "geojson",
    data: {
      type: "FeatureCollection",
      features: landmarks.map((landmark) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: middle(landmark) },
        properties: { id: landmark.id, rank: landmark.rank, ...properties(landmark) }
      }))
    }
  };
}
function badgeLayers({ theme, font: font2, from, chosen }) {
  const { text, halo } = BADGE_TEXT[theme];
  const names = {
    id: "landmark-names",
    type: "symbol",
    source: "landmark-names",
    minzoom: from,
    layout: {
      "icon-image": ["get", "icon"],
      "icon-size": byZoom(14, 0.66, 16, 1),
      "icon-padding": 1,
      "text-field": ["get", "label"],
      "text-font": font2,
      "text-size": 10.5,
      "text-letter-spacing": 0.03,
      "text-line-height": 1.08,
      "text-max-width": 7.5,
      "text-anchor": "top",
      "text-offset": byZoom(14, ["literal", [0, 1.75]], 16, ["literal", [0, 2.62]]),
      "text-padding": 2,
      "symbol-sort-key": inOrder(chosen)
    },
    paint: { "text-color": text, "text-halo-color": halo, "text-halo-width": 1.5, "text-halo-blur": 0.3 }
  };
  const far = { ...names, id: "landmark-names-far", minzoom: 12, maxzoom: from, filter: fromAfar(chosen) };
  return { names, far };
}
var roomLayer = {
  id: "landmark-room",
  type: "symbol",
  source: "landmark-room",
  layout: {
    "icon-image": "landmark|room",
    "icon-size": ["get", "scale"],
    "icon-allow-overlap": true,
    "icon-padding": 0
  }
};
function drawingLayer({ theme, font: font2, chosen }) {
  const { text, halo } = DRAWING_TEXT[theme];
  return {
    id: "landmark-drawings",
    type: "symbol",
    source: "landmark-drawings",
    minzoom: 12.8,
    layout: {
      "icon-image": ["get", "icon"],
      "icon-anchor": "bottom",
      "icon-size": byZoom(13, 0.8, 16, 1),
      "text-field": ["format", ["get", "label"], {}, ["get", "below"], { "font-scale": 0.84 }],
      "text-font": font2,
      "text-size": 14,
      "text-anchor": "top",
      "text-offset": [0, 0.15],
      "text-max-width": 9,
      "text-line-height": 1.12,
      "symbol-sort-key": inOrder(chosen),
      "icon-padding": 4
    },
    paint: { "text-color": text, "text-halo-color": halo, "text-halo-width": 1.5, "text-halo-blur": 0.3 }
  };
}
function pinLayer(places) {
  return {
    id: "landmark-pins",
    type: "symbol",
    source: "landmark-pins",
    minzoom: 14.6,
    layout: { ...places.layout, visibility: "visible", "symbol-sort-key": ["get", "rank"] },
    paint: places.paint
  };
}
function pinProperties({ name, names = {}, local, class: kind = "attraction" }) {
  const there = names[local] ?? "";
  const languages = Object.fromEntries(Object.entries(names).map(([code, text]) => [`name:${code}`, text]));
  return { class: kind, name: there || name, "name:latin": name, "name:nonlatin": there, ...languages, "name:en": name };
}

// src/landmarks/index.js
var DEFAULTS = {
  as: "models",
  theme: "light",
  lang: "en",
  animate: true,
  url: LANDMARKS,
  placesLayer: "place-pins",
  from: 13.8
  // zoom level of the first badges
};
var BADGE = 128;
var LAYERS = [
  "landmark-names",
  "landmark-names-far",
  "landmark-pins",
  "landmark-room",
  "landmark-drawings",
  "landmarks"
];
var CLICKABLE = ["landmark-names", "landmark-names-far", "landmark-pins", "landmark-drawings"];
var onMap3 = /* @__PURE__ */ new WeakMap();
function addLandmarks(map, options) {
  const there = onMap3.get(map);
  if (there) return options ? there.update(options) : there;
  const landmarks = new Landmarks(map, options);
  onMap3.set(map, landmarks);
  return landmarks;
}
var landmarksOf = (map) => onMap3.get(map);
var Landmarks = class {
  /** Every landmark, and those to show: the chosen one first, then the more famous ones. */
  landmarks = [];
  ranked = [];
  /** The map's own matrix, from the last frame. */
  matrix = null;
  #models = new ModelLayer(this);
  #signs = new Signs(this);
  #below = {};
  #events = [];
  #wanted;
  #hidden = "";
  #drawing = false;
  #standing;
  #chosen;
  constructor(map, options) {
    this.map = map;
    this.#wanted = { onClick: (landmark) => this.flyTo(landmark.id), ...options };
    this.options = { ...DEFAULTS, ...this.#wanted };
    this.files = landmarkFiles({
      url: this.options.url,
      fetch: this.options.fetch ?? ((address) => globalThis.fetch(address))
    });
    onMissingImage(map, (name) => this.#picture(name));
    this.#listen();
    this.ready = this.#load();
    this.ready.catch((error) => console.warn(error.message));
    replaceBuildings(map, this.#houses);
  }
  get colors() {
    return BADGE_TEXT[this.options.theme] ?? BADGE_TEXT.light;
  }
  /** Changes some options, for example `{ theme: 'dark' }` or `{ as: 'drawings' }`. */
  update(options) {
    Object.assign(this.#wanted, options);
    this.#draw();
    return this;
  }
  /** Takes everything off the map again. */
  remove() {
    for (const [name, ...rest] of this.#events) this.map.off(name, ...rest);
    this.#events = [];
    replaceBuildings(this.map);
    this.#models.clear();
    this.#signs.clear();
    onMap3.delete(this.map);
    const tidy = () => {
      if (onMap3.has(this.map)) return;
      this.#clear();
      leaveOutRoads(this.map, []);
    };
    if (styleReady(this.map)) tidy();
    else this.map.once("style.load", tidy);
  }
  /** All landmarks with their names, places and areas. */
  list() {
    return this.landmarks.map(({ id, name, names, area: area2, at, rank, size: size2, height, view }) => ({
      ...{ id, name, names: names ?? {}, area: area2, at, rank, size: size2, height },
      view: { bearing: view[0], pitch: view[1] }
    }));
  }
  /** The ids of the models one can see now. */
  visible() {
    return this.landmarks.filter(({ visible, state }) => visible && state === "ready").map(({ id }) => id);
  }
  /** Resolves once every model in sight is drawn. */
  async settled() {
    await this.ready;
    await new Promise((go) => setTimeout(go, 60));
    if (this.options.as === "models") await this.#models.settled();
  }
  /** Flies to a landmark, to the side from which it is seen best. */
  async flyTo(id, options = {}) {
    await this.ready;
    const landmark = this.landmarks.find((each) => each.id === id);
    if (!landmark) throw new Error(`humanlike-maps has no landmark "${id}"`);
    this.#choose(id);
    const { map } = this;
    const { at, size: size2, height, view } = landmark;
    const canvas2 = map.getCanvas();
    const wide = Math.max(size2, height * 1.25, 38);
    const share = wide > 1e3 ? 0.62 : 0.42;
    const metres = EARTH * Math.cos(at[1] * RADIAN);
    const flat = this.options.as === "drawings";
    map.flyTo({
      center: flat ? middle(landmark) : at,
      zoom: Math.min(19, Math.log2(metres * canvas2.clientWidth * share / (512 * wide))),
      bearing: flat ? 0 : (view[0] + 540) % 360 - 180,
      pitch: flat ? 0 : view[1],
      offset: [0, flat ? 0 : canvas2.clientHeight * 0.14],
      duration: 1600,
      ...options
    });
  }
  // What follows is used by the other files of this folder
  bounds() {
    const bounds = this.map.getBounds();
    return {
      west: worldX(bounds.getWest()),
      east: worldX(bounds.getEast()),
      north: worldY(bounds.getNorth()),
      south: worldY(bounds.getSouth())
    };
  }
  /**
   * From straight above, the names of streets lie on the models: a road across a bridge keeps its name.
   * On a tilted map the models stand before them.
   */
  order(tilted) {
    const { map } = this;
    const { flat, standing: standing2 } = this.#below;
    if (flat !== standing2 && map.getLayer("landmarks")) map.moveLayer("landmarks", tilted ? standing2 : flat);
  }
  /** What no other sign may cover on a tilted map, as boxes on the screen: the signs, and models as small as a statue. */
  boxes() {
    return this.#signs.boxes;
  }
  /** The landmarks that stand on the map as models now. */
  standing() {
    return this.#shown().filter(({ state }) => state === "ready");
  }
  /** Bridges take the place of their own roads, once their models are there. */
  replaceRoads() {
    if (!styleReady(this.map)) return;
    leaveOutRoads(
      this.map,
      this.#shown().filter(({ over, state }) => over && state === "ready")
    );
  }
  badgePath = ({ id }) => `badges/${id}${this.options.theme === "dark" ? "-dark" : ""}.webp`;
  click = (id) => {
    const [landmark] = this.list().filter((each) => each.id === id);
    if (landmark && this.options.onClick) this.options.onClick(landmark);
  };
  async #load() {
    const list = await this.files.list();
    this.landmarks = list.map((entry) => {
      const [lon, lat] = entry.at;
      const wide = Math.max(entry.size, entry.height * 1.25);
      return {
        ...entry,
        x: worldX(lon),
        y: worldY(lat),
        unit: metre(lat),
        // large ones show from farther away
        from: entry.from ?? clamp(14.4 - Math.max(0, Math.log2(wide / 260)), 12, 14.4),
        top: [0, 0, entry.height]
      };
    });
    this.#draw();
  }
  #listen() {
    const { map } = this;
    const on = (...event) => {
      this.#events.push(event);
      map.on(...event);
    };
    on("style.load", () => this.#draw());
    on("styledata", () => this.#gone() && this.#draw());
    on("render", () => this.options.as === "models" && this.landmarks.length && this.#signs.update());
    on("move", () => this.#hideTwins());
    on("webglcontextlost", () => {
      this.#models.forget();
      this.#signs.clear();
    });
    for (const id of CLICKABLE) {
      on("click", id, (event) => this.click(event.features[0].properties.id));
      on("mouseenter", id, () => this.options.onClick && (map.getCanvas().style.cursor = "pointer"));
      on("mouseleave", id, () => map.getCanvas().style.cursor = "");
    }
  }
  /** The landmark one flies to keeps its name, whatever stands beside it. */
  #choose(id) {
    const { map } = this;
    this.#chosen = id;
    this.#rank();
    if (!styleReady(map)) return;
    for (const layer of ["landmark-names", "landmark-names-far", "landmark-drawings"]) {
      if (map.getLayer(layer)) map.setLayoutProperty(layer, "symbol-sort-key", inOrder(id));
    }
    if (map.getLayer("landmark-names-far")) map.setFilter("landmark-names-far", fromAfar(id));
  }
  #rank() {
    const first = ({ id }) => id === this.#chosen;
    this.ranked = this.landmarks.filter(({ off }) => !off).sort((a, b) => first(b) - first(a) || a.rank - b.rank || b.size - a.size);
  }
  /** Follows the style, unless you said otherwise: its theme and language, and which landmarks to show. */
  #prepare() {
    const { theme, lang, landmarks: as } = about(this.map);
    const said = Object.fromEntries(Object.entries({ as, theme, lang, ...this.#wanted }).filter(([, value]) => value));
    this.options = { ...DEFAULTS, ...said, onClick: this.#wanted.onClick, animate: this.#wanted.animate ?? true };
    const { filter } = this.options;
    for (const landmark of this.landmarks) {
      const code = this.options.lang === "local" ? landmark.local : this.options.lang;
      landmark.title = landmark.names?.[code] ?? landmark.name;
      landmark.label = landmark.title.toLocaleUpperCase(landmark.names?.[code] ? code : "en");
      landmark.off = filter ? !filter(landmark) : false;
    }
    this.#rank();
  }
  /** Whether the layers were taken away from a style that is ready. */
  #gone() {
    if (this.#drawing || !this.landmarks.length) return false;
    const id = this.options.as === "drawings" ? "landmark-drawings" : "landmark-names";
    try {
      return !this.map.getLayer(id) && styleReady(this.map);
    } catch {
      return false;
    }
  }
  #draw() {
    if (this.#drawing || !this.landmarks.length || !styleReady(this.map)) return;
    this.#drawing = true;
    try {
      this.#clear();
      this.#signs.clear();
      this.#hidden = "";
      this.#prepare();
      if (this.options.as === "drawings") this.#addDrawings();
      else this.#addModels();
      this.#hideTwins();
      this.#replaceHouses();
      this.replaceRoads();
    } finally {
      this.#drawing = false;
    }
  }
  /** Other landmarks than before stand in for other houses. */
  #replaceHouses() {
    const standing2 = this.#shown().map(({ id }) => id).sort().join();
    if (this.#standing !== void 0 && this.#standing !== standing2) replaceBuildings(this.map, this.#houses);
    this.#standing = standing2;
  }
  #houses = async () => {
    const there = await this.ready.then(
      () => true,
      () => false
    );
    const houses = there ? await this.files.houses() : {};
    const mine = this.#shown().filter(({ id }) => houses[id]);
    return {
      points: mine.flatMap(
        ({ id, x, y, unit }) => (houses[id].points ?? []).map(([east, north]) => [x + east * unit, y - north * unit])
      ),
      ids: [...new Set(mine.flatMap(({ id }) => houses[id].ids ?? []))]
    };
  };
  /** The landmarks that stand on the map as models. */
  #shown() {
    return this.options.as === "models" ? this.ranked : [];
  }
  #clear() {
    const { map } = this;
    this.#below = {};
    for (const id of LAYERS) if (map.getLayer(id)) map.removeLayer(id);
    for (const id of LAYERS) if (map.getSource(id)) map.removeSource(id);
  }
  #addModels() {
    const { map, options, ranked } = this;
    const layers = map.getStyle().layers;
    const places = layers.findIndex(({ id }) => id === options.placesLayer);
    const labels2 = layers.find(({ type }) => type === "symbol")?.id;
    const above = layers.slice(places + 1);
    const badges = ranked.filter(({ badge }) => badge !== false);
    const street = layers.findIndex((each) => each.type === "symbol" && each["source-layer"] === "transportation_name");
    const standing2 = places < 0 ? labels2 : options.placesLayer;
    this.#below = { standing: standing2, flat: street >= 0 && street < places ? layers[street].id : standing2 };
    map.addLayer(this.#models, isTilted(map) ? standing2 : this.#below.flat);
    map.addSource(
      "landmark-names",
      collection(badges, ({ id, label, from }) => ({ label, from, icon: `landmark|${id}|${options.theme}` }))
    );
    map.addSource("landmark-room", collection([]));
    const { names, far } = badgeLayers({ ...options, font: this.#font("semibold"), chosen: this.#chosen });
    map.addLayer(far, places < 0 ? void 0 : (above.find(({ id }) => /^(town|city)/.test(id)) ?? above[0])?.id);
    map.addLayer(roomLayer);
    this.#addPins(layers[places]);
    map.addLayer(names);
  }
  #addDrawings() {
    const { map, options, ranked } = this;
    const layers = map.getStyle().layers;
    const below = ({ names, local, title }) => {
      const there = names?.[local];
      return there && there !== title ? `
${there}` : "";
    };
    map.addSource(
      "landmark-drawings",
      collection(
        ranked.filter(({ drawing }) => drawing),
        (landmark) => ({
          label: landmark.title,
          below: below(landmark),
          icon: `drawing|${landmark.id}|${options.theme}`
        })
      )
    );
    this.#addPins(layers.find(({ id }) => id === options.placesLayer));
    map.addLayer(drawingLayer({ ...options, font: this.#font("regular"), chosen: this.#chosen }));
  }
  #addPins(places) {
    if (!places) return;
    this.map.addSource("landmark-pins", collection(this.ranked, pinProperties));
    this.map.addLayer(pinLayer(places));
  }
  /** Letters of the device, or those the style itself brings along. */
  #font(weight) {
    if (this.options.font) return this.options.font;
    if (this.map.getStyle().glyphs) return [weight === "regular" ? "Noto Sans Regular" : "Noto Sans Bold"];
    return this.options.as === "drawings" ? [weight, "Roboto", "sans-serif"] : [weight, "-apple-system", "system-ui", "Roboto", "sans-serif"];
  }
  /** The map's own pins for the same places step back. Only for landmarks around here: names repeat in the world. */
  #hideTwins() {
    const { map, options } = this;
    if (!map.style || map.getZoom() < 10 || !map.getLayer(options.placesLayer)) return;
    const { lng, lat } = map.getCenter();
    const near = this.ranked.filter(({ at }) => Math.abs(at[1] - lat) < 0.35 && Math.abs(at[0] - lng) < 0.45);
    const key = near.map(({ id }) => id).join();
    if (key === this.#hidden) return;
    const twins = [
      ...new Set(near.flatMap(({ name, names, aliases = [] }) => [name, ...Object.values(names ?? {}), ...aliases]))
    ];
    const isTwin = (field) => ["match", ["coalesce", ["get", field], ""], twins, true, false];
    const marked = ["any", isTwin("name"), isTwin("name:latin"), isTwin("name:en")];
    const filter = map.getFilter(options.placesLayer);
    const own = this.#hidden ? filter?.[1] : filter;
    this.#hidden = key;
    map.setFilter(options.placesLayer, twins.length ? ["all", own ?? true, ["!", marked]] : own);
  }
  /** The map asks for a badge or a drawing: it gets a clear one at once, and the real one when it is there. */
  #picture(name) {
    const { map } = this;
    const [kind, id, theme] = name.split("|");
    if (kind !== "landmark" && kind !== "drawing" || map.hasImage(name)) return;
    if (id === "room") return void map.addImage(name, clearPicture(84));
    const suffix = theme === "dark" ? "-dark" : "";
    const landmark = this.landmarks.find((each) => each.id === id);
    const [width, height] = kind === "landmark" ? [BADGE, BADGE] : landmark?.drawing ?? [1, 1];
    map.addImage(name, clearPicture(width, height), { pixelRatio: kind === "landmark" ? BADGE / 57 : 2 });
    const path = kind === "landmark" ? `badges/${id}${suffix}.webp` : `drawings/${id}${suffix}.png`;
    this.files.picture(path).then(
      (image) => {
        const put = () => {
          if (!map.hasImage(name)) return;
          map.updateImage(name, pixels(image, width, height));
          map.triggerRepaint();
        };
        if (map.style) put();
        else map.once("style.load", put);
      },
      (error) => console.warn(error.message)
    );
  }
};

// src/looks.js
var parkOrGarden = (park, garden) => ["match", ["get", "subclass"], "park", park, garden];
var ROAD_WIDTHS = {
  motorway: {
    5: 0.8,
    6: 1.1,
    7: 1.1,
    8: 1.1,
    9: 1.4,
    10: 2,
    11: 3,
    12: 3.5,
    13: 4,
    14: 4.5,
    15: 5.5,
    16: 9.5,
    17: 18,
    18: 34
  },
  trunk: { 6: 0.4, 8: 0.6, 9: 0.9, 10: 1.5, 11: 2.1, 12: 2.6, 13: 3.2, 14: 4.5, 15: 5.5, 16: 9.5, 17: 18, 18: 34 },
  primary: { 8: 0.4, 9: 0.5, 10: 0.8, 11: 1.3, 12: 1.7, 13: 2.1, 14: 3.2, 15: 5, 16: 8.5, 17: 16, 18: 30 },
  secondary: { 9: 0.3, 10: 0.5, 11: 1, 12: 1.4, 13: 2.3, 14: 3.3, 15: 5, 16: 7.6, 17: 15, 18: 28 },
  tertiary: { 10: 0.3, 11: 0.6, 12: 0.9, 13: 1.6, 14: 2.5, 15: 3.6, 16: 6, 17: 10, 18: 20 },
  minor: { 11.5: 0.3, 12: 0.45, 13: 1.3, 14: 2, 15: 3.1, 16: 4.6, 17: 7.4, 18: 15.5 },
  service: { 14: 0.5, 15: 1.1, 16: 2, 17: 3.5, 18: 5.5 },
  path: { 13: 0.5, 15: 0.8, 16: 1.2, 17: 2, 18: 3 }
};
var MATERIAL_WIDTHS = {
  motorway: { 5: 0.6, 7: 1, 9: 1.5, 10: 2, 11: 3, 12: 3.3, 13: 4.6, 14: 5.2, 15: 7.5, 16: 12, 17: 20, 18: 36 },
  trunk: { 6: 0.5, 7: 0.8, 9: 1.4, 10: 1.8, 11: 2.5, 12: 3, 13: 4.5, 14: 5.2, 15: 7.5, 16: 12, 17: 20, 18: 36 },
  primary: { 7: 0.4, 9: 0.9, 10: 1.2, 11: 2.1, 12: 3, 13: 4.2, 14: 5, 15: 7, 16: 11, 17: 19, 18: 34 },
  secondary: { 9: 0.8, 10: 1.1, 11: 1.6, 12: 2.6, 13: 3.6, 14: 5, 15: 6.5, 16: 9, 17: 16, 18: 30 },
  tertiary: { 10: 0.5, 11: 0.9, 12: 1.6, 13: 1.9, 14: 2.8, 15: 4.4, 16: 7, 17: 12, 18: 24 },
  minor: { 11.5: 0.3, 12: 0.6, 13: 1.2, 14: 2.2, 15: 3.6, 16: 4.8, 17: 9.5, 18: 17 },
  service: { 14: 0.6, 15: 1.4, 16: 2.8, 17: 4.6, 18: 8 }
};
var cupertinoLight = {
  name: "Cupertino light",
  houses: "#dddcd5",
  land: { 4: "#dfecb9", 7: "#e0f0c1", 10: "#dfefc1", 11: "#deecbf", 12: "#f5f4eb", 15: "#f6f4eb", 16: "#f4f0eb" },
  town: { 5: "#f1f0eb", 9: "#f1f0eb", 10: "#f4f1ea", 12: "#f6f4eb" },
  farm: { 7: "#e0f0c1", 11: "#dfedbf", 12: "#ddebbe", 15: "#e3efc8" },
  grass: { 7: "#e4eec7", 10: "#dfeec4", 11: "#cde7b2", 12: "#cae8b3", 13: "#c4e6ab", 15: "#cdebb0" },
  wood: { 7: "#c4e6ab", 10: "#c4e6ab", 11: "#cae8b3", 12: "#cae8b3", 13: "#bfe4a6", 14: "#bce2a2" },
  park: {
    8: "#d1ebb3",
    10: "#c8e7ae",
    12: "#c3e5a9",
    13: "#bce2a2",
    14: "#bce2a2",
    15: parkOrGarden("#bce2a2", "#c6e8aa"),
    16: parkOrGarden("#bbe2a1", "#cdebb0")
  },
  rock: { 7: "#e9eecc", 13: "#d3e6b8" },
  sand: "#f5f0d8",
  ice: "#f4f8fa",
  shops: { 11: "#fbeed4", 13: "#fdf1da", 15: "#fef5e3" },
  campus: "#f5eddb",
  school: "#f1eee6",
  hospital: { 11: "#fae3df", 15: "#faeae7" },
  airport: "#dfe9f0",
  pitch: "#c3eca8",
  cemetery: { 10: "#d1ebb2", 13: "#c6eaa8" },
  busy: { far: "rgb(254,244,221)", near: "rgb(254,239,209)", more: 1.6 },
  water: "#8ddbf6",
  runway: "#f3f6f8",
  building: { 14.5: "#e8e9e2", 15: "#e5e7df", 16: "#e0e3db" },
  buildingFade: { 14.4: 0, 15: 0.55 },
  hills: { power: { 6: 0.28, 11: 0.34, 14: 0.2 }, shadow: "rgba(96,124,60,.55)", light: "rgba(255,255,240,.5)" },
  edge: 1.3,
  roads: {
    service: {
      fill: { 14: "#ffffff", 18: "#fbfbfb" },
      edge: { 15: "#e6e6e2", 18: "#e2e2df" },
      edgeFrom: 15.5
    },
    minor: {
      fill: { 11.5: "#e8e8e3", 12.4: "#e4e6e3", 13: "#fefefe" },
      edge: { 12.8: "#e4e5e3", 13: "#dcdddc" },
      edgeFrom: 12.8
    },
    tertiary: {
      fill: { 10: "#e4e3df", 12: "#dadcde", 13: "#fefefe" },
      edge: { 12: "#e3e5e8", 13: "#dcdddc" }
    },
    secondary: {
      fill: { 9: "#dcdcdc", 10: "#d4d6da", 11: "#ced2d7", 12: "#dadcdf", 13: "#fefefe" },
      edge: { 12: "#c2c4c6", 13: "#dadbdb" }
    },
    primary: {
      fill: { 8: "#d3d8e2", 10: "#d1d4dd", 11: "#ccd4d9", 12: "#d6d8db", 13: "#e2e5e8", 18: "#e0e3e6" },
      edge: { 10: "#c4ccd2", 11: "#b3bbcb", 12: "#bcbdbf", 15: "#b7b9bb" },
      edgeFrom: 11
    },
    trunk: {
      fill: { 6: "#c3cbdc", 9: "#b9c2d3", 10: "#b9c1cf", 11: "#bfc5cd", 12: "#cfd1d5", 13: "#d8dbdf", 16: "#e0e3e6" },
      edge: { 9: "#9aa5b8", 11: "#a2a7b2", 13: "#a9abad", 16: "#b5b7b9" },
      edgeFrom: 10
    },
    motorway: {
      fill: {
        5: "#7fa3d6",
        6.5: "#86a4d0",
        7.5: "#9cabc8",
        8: "#b2bdd5",
        9: "#aeb9d1",
        10: "#b3bbcc",
        11: "#b3b7c2",
        12: "#b3b5b9",
        14.3: "#b3b5b9",
        15: "#e0e3e6"
      },
      edge: { 8: "#8e9cb8", 10: "#909ab1", 11: "#8c919e", 12: "#949599", 15: "#b6b8ba" },
      edgeFrom: 8
    }
  },
  path: { 14: "#e9e8e0", 16: "#dcdbd5" },
  rail: "#d6d6d3",
  ferry: "#82cdf0",
  border: "#a98a9c",
  region: "rgba(178,104,142,.5)",
  dots: true,
  arrows: "#b1b3b5",
  signs: { road: "#1a7bf2|#ffffff", motorway: "#0aa180|#ffffff" },
  suburbsAsTowns: true,
  text: {
    halo: "rgba(255,255,255,.92)",
    city: "#37393b",
    town: "#3b3d3f",
    district: "#5b6064",
    street: "#54585b",
    streetBig: "#3f4245",
    water: "#5f9dbd",
    country: "#7b345e"
  },
  pins: {
    icon: {
      food: "#f58220",
      shop: "#f2ac0c",
      hotel: "#9a5fd6",
      culture: "#e2479f",
      sight: "#5c7bdc",
      green: "#2fae55",
      health: "#e33c4a",
      transit: "#2a7df0",
      grey: "#8b9099"
    },
    text: {
      food: "#b34a0c",
      shop: "#8a6400",
      hotel: "#6f3fae",
      culture: "#ad2676",
      sight: "#3f5bb8",
      green: "#1f7a3a",
      health: "#b81f33",
      transit: "#1660c4",
      grey: "#5f656e"
    }
  }
};
var cupertinoDark = {
  name: "Cupertino dark",
  houses: "#5b7593",
  land: {
    4: "#3e7660",
    6: "#3b7360",
    7: "#376f59",
    10: "#346d56",
    11: "#316756",
    12: "#314256",
    13: "#314256",
    14: "#35455b",
    15: "#374d64"
  },
  town: { 5: "#374960", 7: "#314256", 13: "#314256", 14: "#35455b" },
  farm: { 7: "#376f59", 8: "#346d56", 11: "#316756", 15: "#316655" },
  grass: { 7: "#2f6f60", 10: "#23685e", 11: "#1b645b", 12: "#045c5c", 13: "#075b5b", 16: "#00615b" },
  wood: { 7: "#026a66", 8: "#02615e", 10: "#046360", 12: "#025d5d", 14: "#015858" },
  park: { 8: "#0d5e5d", 10: "#015f5a", 12: "#015d5c", 14: "#025a5a", 16: parkOrGarden("#005858", "#00615b") },
  rock: "#3b6058",
  sand: "#6e6f63",
  ice: "#5b7a8c",
  shops: { 11: "#494973", 13: "#46496f", 16: "#3f4d6e" },
  campus: "#43474f",
  school: "#35485a",
  hospital: { 11: "#4d4452", 15: "#454a5c" },
  airport: "#314e77",
  pitch: "#016b4d",
  cemetery: "#0d5e5d",
  busy: { far: "rgb(70,73,111)", near: "rgb(72,72,106)", more: 1.6 },
  water: { 11: "#213782", 12: "#1c347a" },
  runway: "#4b6a94",
  building: { 14.6: "#526c88", 15: "#577493", 16: "#5f7ca0" },
  buildingFade: { 14.4: 0, 15: 0.55 },
  hills: { power: { 6: 0.25, 11: 0.3, 14: 0.2 }, shadow: "rgba(4,34,44,.6)", light: "rgba(120,190,170,.22)" },
  edge: 1.3,
  roads: {
    service: {
      fill: { 14: "#4a5d75", 15.4: "#43566d", 16: "#313e4e", 18: "#313d4d" }
    },
    minor: {
      fill: { 11.5: "#3b4b60", 12.4: "#435266", 13: "#5a6a7f", 14: "#63758d", 15: "#526074", 16: "#2e343f" },
      edge: { 13: "#2e3d50", 15: "#33465b", 16: "#374a63" },
      edgeFrom: 13
    },
    tertiary: {
      fill: { 10: "#3c4c61", 12: "#56667b", 13: "#5d6d82", 14: "#63758d", 15: "#526074", 16: "#2e343f" },
      edge: { 12: "#2f3e51", 14: "#313e53", 16: "#374a63" }
    },
    secondary: {
      fill: { 9: "#46566b", 11: "#6b7d95", 12: "#687990", 13: "#6a7a91", 14: "#6b7d95", 15: "#586679", 16: "#2e343f" },
      edge: { 11: "#2f3e51", 13: "#2b3848", 15: "#30415a", 16: "#374a63" },
      edgeFrom: 11
    },
    primary: {
      fill: { 8: "#56687f", 10: "#64768c", 11: "#7487a0", 12: "#788aa1", 14: "#7c8ea7", 15: "#616f84", 16: "#2e343f" },
      edge: { 10: "#2f3e51", 13: "#283444", 15: "#2d3c4d", 16: "#374a63" },
      edgeFrom: 10
    },
    trunk: {
      fill: {
        6: "#7088a8",
        8: "#8095b6",
        10: "#889dbf",
        12: "#869bbd",
        13: "#8598b9",
        14: "#8196b7",
        15: "#6c7c94",
        16: "#2e343f"
      },
      edge: { 9: "#2e3d51", 14: "#2f3e53", 15: "#42526a", 16: "#374a63" },
      edgeFrom: 9
    },
    motorway: {
      fill: {
        5: "#6f86a8",
        7: "#8096b6",
        8: "#889dbf",
        11: "#889dbf",
        12: "#869bbd",
        14: "#8196b7",
        15: "#616f84",
        16: "#2e343f"
      },
      edge: { 7: "#2f3e52", 12: "#2f3e52", 14: "#3d4d63", 16: "#374a63" },
      edgeFrom: 7
    }
  },
  path: { 14: "#3c5668", 16: "#46606f" },
  rail: "#4a5c73",
  ferry: "#25459a",
  border: "#c3a9bb",
  region: "rgba(205,160,190,.42)",
  dots: true,
  arrows: "#9aa9ba",
  signs: { road: "#2a6fd0|#cfdcf0", motorway: "#13876f|#cfe9e1" },
  suburbsAsTowns: true,
  text: {
    halo: "rgba(28,38,52,.88)",
    city: "#ffffff",
    town: "#f1f4f8",
    district: "#dde5ee",
    street: "#c3cfdc",
    streetBig: "#e6ecf3",
    water: "#5c82cf",
    country: "#bb98ad"
  },
  pins: {
    icon: {
      food: "#e98a3a",
      shop: "#dda62a",
      hotel: "#9b6fd0",
      culture: "#d65aa4",
      sight: "#6b86dc",
      green: "#46a35c",
      health: "#e0535c",
      transit: "#3d86ec",
      grey: "#8f98a5"
    },
    text: {
      food: "#ffb27a",
      shop: "#f5cf6e",
      hotel: "#cfb0f5",
      culture: "#ff9fd2",
      sight: "#b9c8ff",
      green: "#93dd9f",
      health: "#ff9ba0",
      transit: "#9cc6ff",
      grey: "#cdd4dd"
    }
  }
};
var material = {
  font: ["Roboto"],
  landmarks: "drawings",
  widths: MATERIAL_WIDTHS,
  capitals: false
};
var materialLight = {
  ...material,
  name: "Material light",
  houses: "#e6e8ec",
  districtCaps: true,
  twoNames: true,
  edge: 1.3,
  land: {
    4: "#c4f0dc",
    6: "#c8f2dd",
    7: "#cef5df",
    8: "#e2f2e1",
    9: "#eff1e3",
    10: "#f4efe3",
    11: "#f4f0e8",
    12: "#f5f4f2",
    13: "#f4f2f2",
    14: "#f4f2f2",
    15: "#f6f4f4",
    16: "#f7f6f6"
  },
  town: { 7: "#f6f6f6", 11: "#f6f6f6", 12: "#f5f4f4", 13: "#f4f2f2" },
  farm: { 6: "#cdf1dd", 8: "#e6f0e0", 9: "#f4efe4", 14: "#f4f1ea" },
  grass: { 6: "#b6eed1", 9: "#d3f7e1", 12: "#d3f7e1", 13: "#c2f0d4" },
  wood: { 6: "#a4e9c6", 7: "#aeefc8", 9: "#baefce", 11: "#c8f2d8", 12: "#c4f1d5", 13: "#c2f0d4" },
  park: "#c2f0d4",
  cemetery: { 10: "#c2f0d4", 13: "#b6eeca" },
  rock: { 8: "#efece0", 13: "#f0eeec" },
  sand: "#f6ebcd",
  ice: "#fbfdfd",
  shops: { 11: "#f7efdd", 15: "#f8f3e8" },
  campus: { 11: "#ececeb", 14: "#efebeb", 16: "#f3f1f1" },
  school: { 12: "#eeeceb", 14: "#efebeb", 16: "#f3f1f1" },
  hospital: "#fde8e5",
  airport: { 9: "#d8e2f4", 11: "#dde4f6", 14: "#e4e9f6" },
  pitch: "#b6eeca",
  busy: { far: "rgb(247,239,221)", near: "rgb(253,241,214)", more: 1.1 },
  water: { 5: "#7bd4e9", 6: "#81d5e9", 7: "#86d7eb", 9: "#90d9ed" },
  runway: "#c5d1ec",
  building: { 15.3: "#eceef1", 16: "#dfe1e7" },
  buildingFade: { 15.2: 0, 16: 0.66 },
  buildingLine: "#c9cddd",
  roads: {
    service: {
      fill: { 14: "#e0e5e9", 15: "#d5dde4", 16: "#dae0e7", 18: "#cdd7e1" }
    },
    minor: {
      fill: {
        11.5: "#e6eaed",
        12: "#dfe5e9",
        13: "#d7dfe5",
        14: "#d7e0e5",
        15: "#cbd6df",
        16: "#cad8e5",
        17: "#bac9d6",
        18: "#a9b8c8"
      },
      edge: { 15: "#c6d1da", 16: "#bcc8d4", 17: "#adbac8" },
      edgeFrom: 15
    },
    tertiary: {
      fill: { 10: "#dfe6eb", 11: "#d5dee5", 13: "#d7e0e5", 15: "#cad6df", 16: "#cad8e5", 17: "#bac9d6" },
      edge: { 14: "#c3ced5", 15: "#bdc8d0", 16: "#bcc8d4", 17: "#aebbc8" },
      edgeFrom: 14
    },
    secondary: {
      fill: { 9: "#d5dde4", 11: "#d5dee5", 12: "#d7e0e5", 15: "#cfdae3", 16: "#c8d6e3", 17: "#bac9d6" },
      edge: { 13.5: "#c6d1d8", 14: "#bdc8cf", 16: "#b8c5d2" },
      edgeFrom: 13.5
    },
    primary: {
      fill: { 7: "#c9d3e2", 9: "#c0cbdd", 11: "#b7c6d8", 12: "#b3c4d7", 14: "#abbfd1", 16: "#aec1d3" },
      edge: { 9: "#a9b8d0", 12: "#93a9c4", 14: "#90a7be" },
      edgeFrom: 11
    },
    trunk: {
      fill: { 6: "#aabcd4", 11: "#aabcd4", 12: "#9aafca", 13: "#8aa4be" },
      edge: { 7: "#99aac8", 9: "#8d9fc0", 11: "#93a4c4", 12: "#6b85ac", 13: "#6f90b1" },
      edgeFrom: 7
    },
    motorway: {
      fill: { 5: "#aabcd4", 11: "#aabcd4", 12: "#9aafca", 13: "#8aa4be" },
      edge: { 6: "#99aac8", 9: "#8d9fc0", 11: "#93a4c4", 12: "#6b85ac", 13: "#6f90b1" },
      edgeFrom: 6
    }
  },
  path: { 14: "#b4ddcb", 16: "#93d3b8" },
  rail: { 11: "#d9dce0", 13: "#d0d4d6" },
  ferry: "#50c1e1",
  ferryWidth: 0.7,
  ferryDash: [4, 3],
  border: "#74787d",
  region: "rgba(110,116,122,.45)",
  dots: true,
  signs: { road: "#3877c6|#ffffff", motorway: "#1f8f4e|#ffffff" },
  suburbsAsTowns: true,
  text: {
    halo: "#ffffff",
    city: "#1f2023",
    town: "#33353a",
    district: "#2b2c30",
    street: "#53626f",
    streetBig: "#33445a",
    water: "#2f8ca6"
  },
  pins: {
    drop: true,
    icon: {
      food: "#ff8022",
      shop: "#3b8cf0",
      hotel: "#f546b9",
      culture: "#b469ff",
      sight: "#b469ff",
      green: "#16a672",
      health: "#f64955",
      transit: "#4d6679",
      grey: "#7a92a1"
    },
    text: {
      food: "#d75800",
      shop: "#2368c4",
      hotel: "#e424af",
      culture: "#8340d4",
      sight: "#8340d4",
      green: "#12875f",
      health: "#dd3843",
      transit: "#33495a",
      grey: "#56707f"
    }
  }
};
var materialDark = {
  ...material,
  name: "Material dark",
  houses: "#33425f",
  districtCaps: true,
  twoNames: true,
  edge: 1.3,
  land: { 4: "#1f3a45", 7: "#213b47", 9: "#1f2f40", 11: "#1e2a3e" },
  town: { 7: "#212e43", 13: "#1f2b40" },
  farm: { 7: "#203743", 10: "#1f2f3f" },
  grass: { 7: "#23434f", 12: "#254853" },
  wood: { 6: "#264a54", 12: "#234451", 14: "#254853" },
  park: "#264a54",
  cemetery: "#223f4a",
  rock: "#242f42",
  sand: "#33384a",
  ice: "#2f3b4d",
  shops: "#26324e",
  campus: "#262f4a",
  school: "#262f4a",
  hospital: "#3c3e57",
  airport: "#26324e",
  pitch: "#28525c",
  busy: { far: "rgb(39,51,82)", near: "rgb(41,54,88)", more: 0.8 },
  water: "#02122a",
  runway: "#3a4764",
  building: { 15.2: "#223049", 16: "#2a3857" },
  buildingFade: { 15: 0, 15.8: 0.75 },
  roads: {
    service: {
      fill: { 14: "#27334a", 16: "#2f3c55" }
    },
    minor: {
      fill: { 11.5: "#263248", 13: "#2d3a53", 15: "#34435f", 17: "#3a4a68" },
      edge: "#1a2438",
      edgeFrom: 14
    },
    tertiary: {
      fill: { 10: "#2b384f", 13: "#34435f", 16: "#3c4d6b" },
      edge: "#1a2438",
      edgeFrom: 13
    },
    secondary: {
      fill: { 9: "#334158", 12: "#40506b", 16: "#46587a" },
      edge: "#182235",
      edgeFrom: 12
    },
    primary: {
      fill: { 7: "#3b4a62", 11: "#4a5a72", 16: "#50638a" },
      edge: "#162033",
      edgeFrom: 10
    },
    trunk: {
      fill: { 6: "#4b5d7b", 10: "#576f93" },
      edge: "#162033",
      edgeFrom: 8
    },
    motorway: {
      fill: { 5: "#4b5d7b", 9: "#576f93" },
      edge: "#162033",
      edgeFrom: 7
    }
  },
  path: "#3a5a66",
  rail: "#3b3f5c",
  ferry: "#2f5a8a",
  ferryWidth: 0.7,
  ferryDash: [4, 3],
  border: "#7d8aa0",
  region: "rgba(125,138,160,.4)",
  dots: true,
  signs: { road: "#3b6fb5|#d9e4f5", motorway: "#2b7d52|#d5efe0" },
  suburbsAsTowns: true,
  text: {
    halo: "#17202f",
    city: "#e3e8ef",
    town: "#c3ccd8",
    district: "#a9b4c4",
    street: "#93a2b6",
    streetBig: "#b9c4d3",
    water: "#6d9bd3"
  },
  pins: {
    drop: true,
    icon: {
      food: "#f0a35e",
      shop: "#7fb4f5",
      hotel: "#f08bc9",
      culture: "#c996f0",
      sight: "#c996f0",
      green: "#8fcf9c",
      health: "#f28b82",
      transit: "#9db0c4",
      grey: "#9fb1c0"
    },
    text: {
      food: "#e6a366",
      shop: "#8ab4f8",
      hotel: "#ee94cd",
      culture: "#cfa2ee",
      sight: "#cfa2ee",
      green: "#8fc79a",
      health: "#f28b82",
      transit: "#c0cbd8",
      grey: "#9fb0c2"
    }
  }
};
var thinner = (widths2, factor) => Object.fromEntries(Object.entries(widths2).map(([zoom, px]) => [zoom, px * factor]));
var minimal = {
  quiet: true,
  capitals: false,
  widths: {
    ...ROAD_WIDTHS,
    motorway: ROAD_WIDTHS.trunk,
    trunk: ROAD_WIDTHS.primary,
    primary: ROAD_WIDTHS.primary,
    secondary: ROAD_WIDTHS.tertiary,
    tertiary: thinner(ROAD_WIDTHS.tertiary, 0.8),
    minor: thinner(ROAD_WIDTHS.minor, 0.75)
  }
};
var minimalLight = {
  ...minimal,
  name: "Minimal light",
  houses: "#ebecf0",
  land: "#f4f4f6",
  park: "#eaeeea",
  wood: "#eceff0",
  cemetery: null,
  water: "#dfe4eb",
  building: "#ecedf1",
  buildingFade: { 15.2: 0, 16.2: 1 },
  roads: {
    minor: {
      fill: { 12.5: "#f7f7f9", 14: "#ffffff" }
    },
    tertiary: {
      fill: { 10: "#fafafb", 12: "#ffffff" }
    },
    secondary: {
      fill: "#ffffff"
    },
    primary: {
      fill: { 8: "#e9eaee", 12: "#ffffff" }
    },
    trunk: {
      fill: { 6: "#e4e6eb", 12: "#ffffff" }
    },
    motorway: {
      fill: { 5: "#dfe1e7", 12: "#ffffff" }
    }
  },
  border: "#d3d6dd",
  text: {
    halo: "#f4f4f6",
    city: "#5d616b",
    town: "#868a95",
    district: "#9a9ea9",
    street: "#a7abb5",
    streetBig: "#9a9ea9",
    water: "#a9b4c4"
  }
};
var minimalDark = {
  ...minimal,
  name: "Minimal dark",
  houses: "#1c1f25",
  land: "#0e0f12",
  park: "#12161a",
  wood: "#101317",
  cemetery: null,
  water: "#1a1e27",
  building: "#14161a",
  buildingFade: { 15.2: 0, 16.2: 1 },
  roads: {
    minor: {
      fill: { 12.5: "#14161a", 14: "#1b1d23" }
    },
    tertiary: {
      fill: { 10: "#17191e", 13: "#1f2228" }
    },
    secondary: {
      fill: "#23262d"
    },
    primary: {
      fill: { 8: "#1f2228", 12: "#282b33" }
    },
    trunk: {
      fill: { 6: "#23262d", 12: "#2d3039" }
    },
    motorway: {
      fill: { 5: "#262930", 12: "#30343e" }
    }
  },
  border: "#2f333c",
  text: {
    halo: "#0e0f12",
    city: "#b4b8c3",
    town: "#868b97",
    district: "#70747f",
    street: "#5c606b",
    streetBig: "#6b6f7a",
    water: "#465063"
  }
};
var looks = {
  cupertino: { light: cupertinoLight, dark: cupertinoDark },
  material: { light: materialLight, dark: materialDark },
  minimal: { light: minimalLight, dark: minimalDark }
};

// src/places/boxes.js
var SQUARE = 100;
function squaresOf([left, top, right, bottom], x = 0, y = 0) {
  const line = (value) => Math.floor(value / SQUARE);
  const all2 = [];
  for (let i = line(left - x); i <= line(right + x); i++) {
    for (let j = line(top - y); j <= line(bottom + y); j++) all2.push(i * 4096 + j);
  }
  return all2;
}
var touches = ([left, top, right, bottom], others, x = 0, y = 0) => others.some((each) => left - x < each[2] && right + x > each[0] && top - y < each[3] && bottom + y > each[1]);
var Net = class {
  boxes = [];
  #squares = /* @__PURE__ */ new Map();
  add(box) {
    this.boxes.push(box);
    for (const square of squaresOf(box)) {
      if (this.#squares.has(square)) this.#squares.get(square).push(box);
      else this.#squares.set(square, [box]);
    }
  }
  touches(box, x, y) {
    return squaresOf(box, x, y).some((square) => touches(box, this.#squares.get(square) ?? [], x, y));
  }
};
var Crowd = class {
  #squares = /* @__PURE__ */ new Map();
  #asked = 0;
  /** @param {[number, number]} spot the place itself, from which its box stays the same while the map grows */
  add([x, y], [left, top, right, bottom], from) {
    const sign = { x, y, box: [left - x, top - y, right - x, bottom - y], from, asked: 0 };
    for (const square of squaresOf([left, top, right, bottom])) {
      if (this.#squares.has(square)) this.#squares.get(square).push(sign);
      else this.#squares.set(square, [sign]);
    }
  }
  /** How much nearer until this sign stands clear of all more important ones that are there by then. */
  room([x, y], box, gapX, gapY) {
    const asked = ++this.#asked;
    const [left, top, right, bottom] = [box[0] - x - gapX, box[1] - y - gapY, box[2] - x + gapX, box[3] - y + gapY];
    const apart = (way, before, after) => way > 0 ? before / way : way < 0 ? after / -way : 99;
    let from = 0;
    for (const square of squaresOf(box, gapX, gapY)) {
      for (const other of this.#squares.get(square) ?? []) {
        if (other.asked === asked) continue;
        other.asked = asked;
        const clear = Math.min(
          apart(x - other.x, other.box[2] - left, right - other.box[0]),
          apart(y - other.y, other.box[3] - top, bottom - other.box[1])
        );
        if (clear > 1 && other.from < clear) from = Math.max(from, clear);
      }
    }
    return from;
  }
};

// src/places/markers.js
var PINS = ".maplibregl-marker";
var Markers = class {
  #map;
  #said;
  #watch;
  /** `onChange` hears of markers that come, go or look different while the map stands still. */
  constructor(map, onChange) {
    this.#map = map;
    this.#watch = new MutationObserver(() => {
      if (!map.isMoving() && this.#said !== String(this.#read())) onChange();
    });
    const what = { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "hidden"] };
    this.#watch.observe(map.getCanvasContainer(), what);
  }
  #read() {
    const { left, top } = this.#map.getCanvas().getBoundingClientRect();
    const boxes = [];
    for (const marker of this.#map.getCanvasContainer().querySelectorAll(PINS)) {
      for (const each of [marker, ...marker.querySelectorAll(":not(svg *)")]) {
        const box = each.getBoundingClientRect();
        const isThere = box.width && box.height;
        if (isThere) boxes.push([box.left - left, box.top - top, box.right - left, box.bottom - top]);
      }
    }
    return boxes;
  }
  /** The room they take now, on the screen. */
  room() {
    const boxes = this.#read();
    this.#said = String(boxes);
    const room = new Net();
    for (const box of boxes) room.add(box);
    return room;
  }
  remove() {
    this.#watch.disconnect();
  }
};

// src/places/sight.js
var Sight = class {
  constructor(matrix, width, height) {
    Object.assign(this, { matrix, width, height });
  }
  /** How far away a place is from the camera. 0 and less is behind it. */
  depth(x, y, z = 0) {
    const m = this.matrix;
    return m[3] * x + m[7] * y + m[11] * z + m[15];
  }
  /** The spot of a place in pixels, or nothing when it is behind the camera. */
  spot(x, y, z = 0) {
    const m = this.matrix;
    const depth2 = this.depth(x, y, z);
    if (depth2 <= 0) return null;
    return [
      ((m[0] * x + m[4] * y + m[8] * z + m[12]) / depth2 + 1) / 2 * this.width,
      (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / depth2) / 2 * this.height
    ];
  }
  /** The place on the ground behind a spot of the screen, and how far away it is. Nothing in the sky. */
  ground(left, top) {
    const m = this.matrix;
    const [across, up] = [2 * left / this.width - 1, 1 - 2 * top / this.height];
    const [a, b, c] = [m[0] - across * m[3], m[4] - across * m[7], across * m[15] - m[12]];
    const [d, e, f] = [m[1] - up * m[3], m[5] - up * m[7], up * m[15] - m[13]];
    const whole = a * e - b * d;
    const [x, y] = [(c * e - b * f) / whole, (a * f - c * d) / whole];
    const depth2 = this.depth(x, y);
    return depth2 > 0 ? [x, y, depth2] : null;
  }
  /** Where the camera stands. */
  eye() {
    const m = this.matrix;
    const rows = [0, 1, 3].map((row) => [m[row], m[4 + row], m[8 + row], -m[12 + row]]);
    const [p, q, r] = rows;
    const solve = (i, j, k) => p[i] * (q[j] * r[k] - q[k] * r[j]) - p[j] * (q[i] * r[k] - q[k] * r[i]) + p[k] * (q[i] * r[j] - q[j] * r[i]);
    const whole = solve(0, 1, 2);
    return [solve(3, 1, 2) / whole, solve(0, 3, 2) / whole, solve(0, 1, 3) / whole];
  }
  /** Whether another matrix shows the same picture. */
  isLike(other) {
    return Boolean(other) && this.matrix.every((value, i) => Math.abs(value - other[i]) <= 1e-9 * (1 + Math.abs(value)));
  }
};

// src/places/names.js
var ROOM2 = "place-room";
var BEYOND = 100;
var SEEN2 = 40;
var Names = class {
  #map;
  #before;
  #streets = [];
  // the layers of their names, and which layer follows each
  #low = false;
  #room = "";
  constructor(map) {
    this.#map = map;
    onMissingImage(map, (id) => {
      const [name, width, height] = id.split("|");
      if (name !== ROOM2 || map.hasImage(id)) return;
      const [wide, tall] = [width / 4, height / 4];
      map.addImage(id, { width: wide, height: tall, data: new Uint8Array(4 * wide * tall) }, { pixelRatio: 0.25 });
    });
  }
  /** Looks at a new style. `before` is the layer of the places. */
  start(before) {
    const map = this.#map;
    const { layers } = map.getStyle();
    this.#before = before;
    this.#low = false;
    this.#room = "";
    const isFlat = ({ layout = {} }) => !["text", "icon"].some((each) => layout[`${each}-rotation-alignment`] === "viewport");
    this.#streets = layers.flatMap((layer, i) => {
      const alongStreets = /^transportation/.test(layer["source-layer"]) && layer.layout?.["symbol-placement"] === "line";
      return layer.type === "symbol" && alongStreets && isFlat(layer) ? [[layer.id, layers[i + 1]?.id]] : [];
    });
    if (!map.getSource(ROOM2)) map.addSource(ROOM2, SOURCE);
    if (!map.getLayer(ROOM2)) map.addLayer(LAYER3, before);
  }
  /** Leaves the map as it was. */
  remove() {
    const map = this.#map;
    this.#lift();
    if (map.getLayer(ROOM2)) map.removeLayer(ROOM2);
    if (map.getSource(ROOM2)) map.removeSource(ROOM2);
  }
  /** Puts the names of the streets under the houses while the map is tilted, and above them again. */
  sort() {
    const map = this.#map;
    const down = isTilted(map) && Boolean(map.getLayer(LAYER2));
    if (!down) return this.#lift();
    const order = map.getLayersOrder();
    const houses = order.indexOf(LAYER2);
    for (const [id] of this.#streets) if (order.indexOf(id) > houses) map.moveLayer(id, LAYER2);
    this.#low = true;
  }
  #lift() {
    const map = this.#map;
    if (!this.#low) return;
    this.#low = false;
    for (const [id, next] of [...this.#streets].reverse()) {
      if (map.getLayer(id)) map.moveLayer(id, map.getLayer(next) ? next : this.#before);
    }
    landmarksOf(map)?.order(isTilted(map));
  }
  /**
   * Where the names of the map are now, as boxes: those a sign keeps away from, and those of the streets, which are only
   * in the way of dots. The library knows them for the moment in which it has placed them, so they move along.
   *
   * @param {(x: number, y: number) => boolean} isBare whether no house stands before a spot of the ground
   */
  boxes(sight, isBare) {
    const placement = this.#map.style?.placement;
    const index = placement?.collisionIndex;
    const { boxKeys, bboxes, circles } = index?.grid ?? {};
    const matrix = matrixOf(index);
    const [fixed, loose] = [[], []];
    if (!boxKeys || !bboxes || !circles || !matrix) return { fixed, loose };
    const then = new Sight(matrix, sight.width, sight.height);
    const still = sight.isLike(matrix);
    const move = (x, y) => {
      if (still) return [x, y];
      const place = then.ground(x, y);
      return place && sight.spot(place[0], place[1]);
    };
    const streets = new Set(this.#streets.map(([id]) => id));
    const known2 = /* @__PURE__ */ new Map();
    const isStreet = (key) => {
      if (!known2.has(key)) {
        const { featureIndex, bucketIndex } = placement.retainedQueryData?.[key] ?? {};
        known2.set(key, Boolean(featureIndex?.bucketLayerIDs?.[bucketIndex]?.some((id) => streets.has(id))));
      }
      return known2.get(key);
    };
    boxKeys.forEach((key, i) => {
      if ((key?.overlapMode ?? "never") !== "never" || isStreet(key?.bucketInstanceId)) return;
      const [left, top, right, bottom] = [0, 1, 2, 3].map((side) => bboxes[4 * i + side] - BEYOND);
      const middle2 = move((left + right) / 2, (top + bottom) / 2);
      if (middle2) fixed.push(around(middle2, (right - left) / 2, (bottom - top) / 2));
    });
    for (let i = 0; i + 2 < circles.length; i += 3) {
      const middle2 = move(circles[i] - BEYOND, circles[i + 1] - BEYOND);
      const radius = circles[i + 2] * 0.8;
      if (middle2 && isBare(...middle2)) loose.push(around(middle2, radius, radius));
    }
    return { fixed, loose };
  }
  /**
   * Keeps the names of streets away from the signs: under each lies an empty picture of its size. The map draws pictures
   * smaller the farther away they are, so these are larger by as much.
   */
  keepRoom(boxes, sight, middle2) {
    const source = this.#map.getSource(ROOM2);
    if (!source) return;
    const size2 = 512 * 2 ** this.#map.getZoom();
    const features = [];
    const key = [];
    for (const [left, top, right, bottom] of boxes) {
      const place = sight.ground((left + right) / 2, (top + bottom) / 2);
      if (!place || place[2] > SEEN2 * middle2) continue;
      const [x, y, depth2] = place;
      const [wide, tall] = [8 * Math.round((right - left) / 8), 4 * Math.round((bottom - top) / 4)];
      const scale = 1 / clamp(0.5 + 0.5 * middle2 / depth2, 0.5, 4);
      key.push([Math.round(x * size2 / 5), Math.round(y * size2 / 5), wide, tall, scale.toFixed(1)].join(" "));
      const coordinates = [x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RADIAN];
      features.push({
        type: "Feature",
        properties: { icon: `${ROOM2}|${wide}|${tall}`, scale },
        geometry: { type: "Point", coordinates }
      });
    }
    const room = key.sort().join();
    if (room === this.#room) return;
    this.#room = room;
    source.setData({ type: "FeatureCollection", features });
  }
};
var SOURCE = { type: "geojson", data: { type: "FeatureCollection", features: [] } };
var LAYER3 = {
  id: ROOM2,
  type: "symbol",
  source: ROOM2,
  layout: {
    "icon-image": ["get", "icon"],
    "icon-size": ["get", "scale"],
    "icon-overlap": "cooperative",
    "icon-padding": 1
  }
};
function keepNames(style2, before) {
  style2.sources[ROOM2] = SOURCE;
  const at = style2.layers.findIndex(({ id }) => id === before);
  style2.layers.splice(at, 0, LAYER3);
}
var around = ([x, y], wide, tall) => [x - wide, y - tall, x + wide, y + tall];
function matrixOf(index) {
  try {
    return index.projectedCamera?.mercatorMatrix ?? index.transform.getProjectionDataForCustomLayer(false).mainMatrix;
  } catch {
    return null;
  }
}

// src/places/pictures.js
var RIM = 2.5;
var DOT = { disc: 2.6, whole: 4.2 };
var LETTERS = 12;
var LINE2 = 13;
var WIDEST = 114;
var LINES = 3;
var FULL = 2 * Math.PI;
var PAPER = {
  light: { halo: [255, 255, 255], strong: 0.8, icon: () => "#fff", shadow: "rgba(60,50,30,.3)" },
  dark: {
    ...{ halo: [24, 31, 46], strong: 0.84, shadow: "rgba(0,0,0,.34)" },
    icon: (color) => `color-mix(in srgb, ${color} 24%, #120c08)`
  }
};
var rgba = (color, alpha) => `rgba(${[...color, alpha]})`;
var font = (size2) => `bold ${size2}px -apple-system, system-ui, Roboto, sans-serif`;
function canvas(wide, tall, ratio2) {
  const node = document.createElement("canvas");
  node.width = Math.ceil(wide * ratio2);
  node.height = Math.ceil(tall * ratio2);
  Object.assign(node, { wide, tall });
  const pen = node.getContext("2d");
  pen.scale(ratio2, ratio2);
  return pen;
}
function circle(pen, radius, fill) {
  const middle2 = pen.canvas.wide / 2;
  pen.fillStyle = fill;
  pen.beginPath();
  pen.arc(middle2, middle2, radius, 0, FULL);
  pen.fill();
}
function disc2(pen, radius, whole, color, paper, ratio2) {
  pen.save();
  pen.shadowColor = paper.shadow;
  pen.shadowBlur = radius * 0.28 * ratio2;
  pen.shadowOffsetY = radius * 0.1 * ratio2;
  circle(pen, whole - 0.3, "#000");
  pen.restore();
  pen.globalCompositeOperation = "destination-out";
  circle(pen, whole, "#000");
  pen.globalCompositeOperation = "source-over";
  circle(pen, whole, rgba(paper.halo, paper.strong));
  const middle2 = pen.canvas.wide / 2;
  const shine = pen.createLinearGradient(0, middle2 - radius, 0, middle2 + radius);
  shine.addColorStop(0, `color-mix(in srgb, ${color} 78%, #fff3cf)`);
  shine.addColorStop(1, color);
  circle(pen, radius, shine);
}
function drawSign({ shape, paint }, radius, paper, ratio2) {
  const pen = canvas(34, 34, ratio2);
  disc2(pen, radius, radius + RIM, paint, paper, ratio2);
  if (SHAPES[shape]) {
    pen.fillStyle = paper.icon(paint);
    pen.translate(17 - 0.61 * radius, 17 - 0.61 * radius);
    pen.scale(0.0813 * radius, 0.0813 * radius);
    pen.fill(new Path2D(SHAPES[shape]));
  } else circle(pen, 0.32 * radius, paper.icon(paint));
  return Object.assign(pen.canvas, { size: radius });
}
function drawDot(paint, paper, ratio2) {
  const pen = canvas(13, 13, ratio2);
  disc2(pen, DOT.disc, DOT.whole, paint, paper, ratio2);
  return pen.canvas;
}
function drawName({ rows, wide }, ink, onLeft, size2, paper, ratio2) {
  const scale = size2 / LETTERS;
  const [width, height] = [wide * scale + 8, rows.length * LINE2 * scale + 8];
  const write3 = (pen2, how) => {
    pen2.font = font(size2);
    pen2.textAlign = onLeft ? "right" : "left";
    rows.forEach((row, i) => pen2[how](row, onLeft ? width - 4 : 4, 4 + (LINE2 * i + 10.6) * scale));
  };
  const edge = canvas(width, height, ratio2);
  Object.assign(edge, { lineJoin: "round", lineWidth: 4.4, strokeStyle: rgba(paper.halo, 1) });
  write3(edge, "strokeText");
  const pen = canvas(width, height, ratio2);
  pen.save();
  pen.globalAlpha = paper.strong;
  pen.shadowColor = paper.shadow;
  pen.shadowBlur = 2.4 * ratio2;
  pen.shadowOffsetY = 1.1 * ratio2;
  pen.drawImage(edge.canvas, 0, 0, width, height);
  pen.restore();
  pen.fillStyle = ink;
  write3(pen, "fillText");
  return Object.assign(pen.canvas, { size: size2 });
}
var ruler;
var widths = /* @__PURE__ */ new Map();
function widthOf(word) {
  if (!widths.has(word)) {
    if (!ruler) {
      ruler = canvas(1, 1, 1);
      ruler.font = font(LETTERS);
    }
    if (widths.size > 8e3) widths.clear();
    widths.set(word, ruler.measureText(word).width);
  }
  return widths.get(word);
}
var lineWidth = (words) => words.reduce((sum, word) => sum + widthOf(word), 0) + (words.length - 1) * widthOf(" ");
function balanced(words, count) {
  let best;
  const cut = (from, left, lines) => {
    if (!left) {
      if (from < words.length) return;
      const wide = Math.max(...lines.map(lineWidth));
      if (!best || wide < best.wide) best = { wide, lines };
      return;
    }
    for (let to = from + 1; to <= words.length - left + 1; to++) cut(to, left - 1, [...lines, words.slice(from, to)]);
  };
  cut(0, count, []);
  return best;
}
function filled(words) {
  const lines = [[]];
  for (const word of words) {
    const line = lines.at(-1);
    if (!line.length || lineWidth([...line, word]) <= WIDEST) line.push(word);
    else if (lines.length < LINES) lines.push([word]);
    else {
      line.push("\u2026");
      break;
    }
  }
  return lines;
}
function linesOf(name) {
  const words = name.split(/\s+/);
  let lines = [words];
  if (lineWidth(words) > WIDEST && words.length > 1) {
    let best;
    for (let count = 2; count <= Math.min(LINES, words.length) && words.length < 12; count++) {
      best = balanced(words, count);
      if (best.wide <= WIDEST) break;
    }
    lines = best?.lines ?? filled(words);
  }
  return { rows: lines.map((line) => line.join(" ")), wide: Math.ceil(Math.max(...lines.map(lineWidth))) };
}
var KEPT2 = 3e6;
var AT_ONCE = 5;
var Pictures = class {
  /** Counts how often all began anew. */
  era = 0;
  /** Whether something is still to be drawn. */
  open = false;
  #all = /* @__PURE__ */ new Map();
  #size = 0;
  #left = 0;
  #paper;
  #ratio;
  /** All pictures anew: in other colours, or for another screen. */
  use({ theme, ratio: ratio2 }) {
    this.#paper = PAPER[theme] ?? PAPER.light;
    this.#ratio = ratio2;
    this.#all.clear();
    this.#size = 0;
    this.era++;
  }
  /** Before each frame. */
  begin() {
    this.#left = AT_ONCE;
    this.open = false;
  }
  dot = ({ paint }) => this.#get(`dot|${paint}`, () => drawDot(paint, this.#paper, this.#ratio));
  sign = (look, radius) => this.#get(`sign|${look.shape}|${look.paint}|${radius}`, () => drawSign(look, radius, this.#paper, this.#ratio));
  name(place, onLeft, size2) {
    const left = onLeft && place.lines.rows.length > 1;
    return this.#get(
      `name|${place.look.name}|${place.look.ink}|${left}|${size2}`,
      () => drawName(place.lines, place.look.ink, left, size2, this.#paper, this.#ratio)
    );
  }
  /** Nothing when this frame has drawn enough: then the next one goes on. */
  #get(key, draw) {
    const there = this.#all.get(key);
    if (there) return there;
    if (this.#left-- <= 0) {
      this.open = true;
      return null;
    }
    const picture = draw();
    this.#all.set(key, picture);
    this.#size += picture.width * picture.height;
    if (this.#size > KEPT2) this.#tidy();
    return picture;
  }
  /** The oldest go first. */
  #tidy() {
    for (const [key, { width, height }] of this.#all) {
      if (this.#size <= 0.7 * KEPT2) break;
      this.#all.delete(key);
      this.#size -= width * height;
    }
  }
};

// src/places/paint.js
var DOTTED = 1;
var SIGN = 2;
var NAME2 = 5.2;
var [COME, GO, FOLLOW] = [250, 200, 90];
var towards = (value, goal, step) => Math.abs(goal - value) < 0.01 ? goal : value + (goal - value) * (1 - Math.exp(-step / FOLLOW));
var Painter = class {
  /** Radius of the disc of a sign and size of its letters: where they go, and where they are. */
  disc = 0;
  letters = 0;
  #disc = 0;
  #letters = 0;
  #canvas = document.createElement("canvas");
  #pictures = new Pictures();
  #pen = this.#canvas.getContext("2d");
  #signs = /* @__PURE__ */ new Map();
  // the last picture of each kind of sign
  #theme;
  #ratio;
  #risen = 0;
  #last = 0;
  constructor(map) {
    this.#canvas.className = "place-signs";
    this.#canvas.style.cssText = "position:absolute;left:0;top:0;pointer-events:none";
    map.getCanvas().after(this.#canvas);
  }
  remove() {
    this.#canvas.remove();
  }
  use(theme) {
    this.#theme = theme;
    this.#ratio = void 0;
  }
  /**
   * One frame.
   *
   * @param {Set} places those to draw. Who has faded out goes from here
   * @param sight the camera
   * @param {{ ratio: number, still: boolean, risen: number, animate: boolean }} now
   * @returns whether something is still on its way
   */
  paint(places, sight, { ratio: ratio2, still, risen: risen2, animate }) {
    const now = performance.now();
    const step = animate ? clamp(now - this.#last, 0, 60) : Infinity;
    const come = step / COME;
    const go = step / GO;
    this.#last = now;
    this.#fit(sight, ratio2);
    const pictures = this.#pictures;
    pictures.begin();
    this.#disc = this.#disc ? towards(this.#disc, this.disc, step) : this.disc;
    this.#letters = this.#letters ? towards(this.#letters, this.letters, step) : this.letters;
    this.#risen = places.size ? towards(this.#risen, risen2, step) : risen2;
    let busy = this.#disc !== this.disc || this.#letters !== this.letters || this.#risen !== risen2;
    const [dots, signs] = [[], []];
    for (const place of places) {
      const { look } = place;
      const isNew = place.size < 1 || place.name < 1 || place.alpha < 1;
      if (place.is === SIGN && look && isNew && !this.#isDrawn(place, still)) {
        busy = true;
        if (!place.alpha) continue;
        place.size = Math.max(0, place.size - come);
        place.name = Math.max(0, place.name - come);
      }
      if (!place.alpha && place.is) {
        place.size = place.name = place.is === SIGN ? 1 : 0;
        place.before = void 0;
        place.drawn = place.height;
      }
      place.alpha = clamp(place.alpha + (place.is ? come : -go), 0, 1);
      if (place.is === SIGN) {
        place.size = Math.min(1, place.size + come);
        place.name = Math.min(1, place.name + come);
      } else if (place.is === DOTTED) {
        place.name = 0;
        place.before = void 0;
        place.size = Math.max(0, place.size - go);
      }
      if (place.before && (place.before.name -= go) <= 0) place.before = void 0;
      place.drawn = towards(place.drawn, place.height, step);
      if (!place.alpha) {
        places.delete(place);
        place.said = void 0;
        continue;
      }
      if (!look) continue;
      const grows = place.is === SIGN ? place.size < 1 || place.name < 1 : place.size > 0;
      if (place.alpha < 1 || place.before || place.is && grows || place.drawn !== place.height) busy = true;
      const spot = sight.spot(place.x, place.y, place.drawn * this.#risen * place.square.unit);
      place.pixel = spot;
      if (!spot || spot[0] < -140 || spot[0] > sight.width + 140 || spot[1] < -30 || spot[1] > sight.height + 30)
        continue;
      if (place.size > 0) signs.push(place);
      else dots.push(place);
    }
    const pen = this.#pen;
    const near = still ? (value) => Math.round(value * ratio2) / ratio2 : (value) => value;
    const put = (picture, x, y, scale = 1) => {
      if (!picture) return;
      const [wide, tall] = [picture.wide * scale, picture.tall * scale];
      pen.drawImage(picture, near(x - wide / 2), near(y - tall / 2), wide, tall);
    };
    for (const { alpha, look, pixel } of dots) {
      pen.globalAlpha = ease(alpha);
      put(pictures.dot(look), ...pixel);
    }
    signs.sort((a, b) => a.pixel[1] - b.pixel[1]);
    for (const place of signs) {
      const { look, size: size2, side, pixel: spot, before } = place;
      const [x, y] = spot;
      const alpha = ease(place.alpha);
      const grown = ease(size2);
      const radius = DOT.whole + (this.#disc + RIM - DOT.whole) * grown;
      if (grown < 1) {
        pen.globalAlpha = alpha;
        put(pictures.dot(look), x, y, radius / DOT.whole);
      }
      const sign = this.#sign(look, still);
      pen.globalAlpha = alpha * grown;
      put(sign, x, y, sign ? radius / (sign.size + RIM) : 1);
      const write3 = (onLeft, strength) => {
        const name = strength > 0 && this.#name(place, onLeft, still);
        if (!name) return;
        const scale = this.#letters / name.size;
        const away = this.#disc + NAME2;
        const left = onLeft ? x - away - place.lines.wide * this.#letters / LETTERS : x + away;
        pen.globalAlpha = alpha * ease(strength);
        const [wide, tall] = [name.wide * scale, name.tall * scale];
        pen.drawImage(name, near(left - 4 * scale), near(y - tall / 2), wide, tall);
      };
      if (before) write3(before.side, before.name);
      write3(side, place.name);
    }
    pen.globalAlpha = 1;
    return busy || pictures.open;
  }
  /** What a sign covers, when it stands at a spot: [left, top, right, bottom]. */
  boxOf({ lines }, onLeft, [x, y]) {
    const scale = this.letters / LETTERS;
    const rim = this.disc + RIM;
    const long = this.disc + NAME2 + lines.wide * scale;
    const half = Math.max(rim, lines.rows.length * LINE2 * scale / 2 + 1);
    return onLeft ? [x - long, y - half, x + rim, y + half] : [x - rim, y - half, x + long, y + half];
  }
  #fit({ width, height }, ratio2) {
    const canvas2 = this.#canvas;
    const [wide, tall] = [Math.round(width * ratio2), Math.round(height * ratio2)];
    if (this.#ratio !== ratio2) {
      this.#ratio = ratio2;
      this.#signs.clear();
      this.#pictures.use({ theme: this.#theme, ratio: ratio2 });
    }
    if (canvas2.width !== wide || canvas2.height !== tall) {
      Object.assign(canvas2, { width: wide, height: tall });
      canvas2.style.width = `${width}px`;
      canvas2.style.height = `${height}px`;
    } else {
      this.#pen.setTransform(1, 0, 0, 1, 0, 0);
      this.#pen.clearRect(0, 0, wide, tall);
    }
    this.#pen.setTransform(ratio2, 0, 0, ratio2, 0, 0);
    this.#pen.imageSmoothingQuality = "high";
  }
  #isDrawn = (place, still) => Boolean(this.#pictures.dot(place.look) && this.#sign(place.look, still) && this.#name(place, place.side, still));
  // While the map moves, the pictures at hand serve, a little larger or smaller. Once it rests each is drawn in its size.
  #sign(look, still) {
    const key = `${look.shape}|${look.paint}`;
    const old = this.#signs.get(key);
    if (old && (old.size === this.disc || !still)) return old;
    const sign = this.#pictures.sign(look, this.disc);
    if (sign) this.#signs.set(key, sign);
    return sign ?? old;
  }
  #name(place, onLeft, still) {
    const { era } = this.#pictures;
    const { said } = place;
    const old = said?.era === era && said.onLeft === onLeft && said.text === place.look.name ? said.picture : void 0;
    if (old && (old.size === this.letters || !still)) return old;
    const picture = this.#pictures.name(place, onLeft, this.letters);
    if (picture) place.said = { picture, onLeft, era, text: place.look.name };
    return picture ?? old;
  }
};

// src/places/reader.js
function makeReader() {
  const CELLS2 = 512;
  const LEVELS = [13, 14, 15, 16, 17, 18, 22];
  const BLOCKS = 48;
  const DOOR = 5;
  const TWIN = 45;
  const OPEN = "park garden dog_park pitch stadium golf beach swimming_pool attraction castle monument historic railway";
  const isOpen = ({ class: kind }) => OPEN.split(" ").includes(kind);
  const compare = {
    "==": (a, b) => a === b,
    "!=": (a, b) => a !== b,
    "<": (a, b) => a < b,
    "<=": (a, b) => a <= b,
    ">": (a, b) => a > b,
    ">=": (a, b) => a >= b
  };
  const text = (value) => value === null || value === void 0 ? "" : String(value);
  function say(expression, tags, zoom, known2 = {}) {
    if (!Array.isArray(expression)) return expression;
    const [name, ...rest] = expression;
    const [first, second, third] = rest;
    const value = (part) => say(part, tags, zoom, known2);
    if (compare[name]) return compare[name](value(first), value(second));
    switch (name) {
      case "literal":
        return first;
      case "get":
        return tags[value(first)];
      case "has":
        return tags[value(first)] !== void 0;
      case "zoom":
        return zoom;
      case "let": {
        const more = { ...known2 };
        for (let i = 0; i + 1 < rest.length; i += 2) more[rest[i]] = say(rest[i + 1], tags, zoom, more);
        return say(rest[rest.length - 1], tags, zoom, more);
      }
      case "var":
        return known2[first];
      case "!":
        return !value(first);
      case "all":
        return rest.every(value);
      case "any":
        return rest.some(value);
      case "coalesce":
        for (const part of rest) {
          const found = value(part);
          if (found !== null && found !== void 0) return found;
        }
        return null;
      case "case":
        for (let i = 0; i + 1 < rest.length; i += 2) if (value(rest[i])) return value(rest[i + 1]);
        return value(rest[rest.length - 1]);
      case "match": {
        const wanted = value(first);
        for (let i = 1; i + 1 < rest.length; i += 2) {
          const label = rest[i];
          if (Array.isArray(label) ? label.includes(wanted) : label === wanted) return value(rest[i + 1]);
        }
        return value(rest[rest.length - 1]);
      }
      case "step": {
        const at = value(first);
        let found = second;
        for (let i = 2; i < rest.length; i += 2) if (at >= rest[i]) found = rest[i + 1];
        return value(found);
      }
      case "in":
        return Boolean(value(second)?.includes?.(value(first)));
      case "+":
        return rest.reduce((sum, part) => sum + Number(value(part) ?? 0), 0);
      case "*":
        return rest.reduce((all2, part) => all2 * Number(value(part) ?? 0), 1);
      case "-":
        return rest.length > 1 ? value(first) - value(second) : -value(first);
      case "/":
        return value(first) / value(second);
      case "to-number":
        return Number(value(first));
      case "to-string":
        return text(value(first));
      case "concat":
        return rest.map((part) => text(value(part))).join("");
      case "format":
        return rest.map((part) => part && typeof part === "object" && !Array.isArray(part) ? "" : text(value(part))).join("");
      case "upcase":
        return text(value(first)).toUpperCase();
      case "downcase":
        return text(value(first)).toLowerCase();
      case "split":
        return text(value(first)).split(value(second));
      case "join":
        return value(first).join(value(second));
      case "slice":
        return value(first).slice(value(second), third === void 0 ? void 0 : value(third));
      default:
        throw new Error(`"${name}" in the layer of the places`);
    }
  }
  function clothe({ filter, name, order, color, icon }, tags) {
    const from = LEVELS.find((zoom) => say(filter, tags, zoom));
    if (from === void 0) return null;
    const last3 = LEVELS[LEVELS.length - 1];
    const said = text(say(name, tags, last3)).trim();
    if (!said) return null;
    const [, shape, paint] = text(say(icon, tags, last3)).split("|");
    return { from, name: said, order: Number(say(order, tags, last3)) || 0, ink: say(color, tags, last3), shape, paint };
  }
  const letters = new TextDecoder();
  function eachObject(bytes, wanted, found) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const written2 = (from, to) => letters.decode(bytes.subarray(from, to));
    const signed2 = (value) => value >> 1 ^ -(value & 1);
    let at = 0;
    const number2 = () => {
      let value = 0;
      let place = 1;
      let byte;
      do {
        byte = bytes[at++];
        value += (byte & 127) * place;
        place *= 128;
      } while (byte > 127);
      return value;
    };
    const end = () => {
      const size2 = number2();
      return at + size2;
    };
    const skip = (kind) => {
      if (kind === 0) number2();
      else if (kind === 2) at = end();
      else at += kind === 1 ? 8 : 4;
    };
    const valueUpTo = (to) => {
      let value;
      while (at < to) {
        const field = number2() >> 3;
        if (field === 1) {
          const last3 = end();
          value = written2(at, last3);
          at = last3;
        } else if (field === 2) {
          value = view.getFloat32(at, true);
          at += 4;
        } else if (field === 3) {
          value = view.getFloat64(at, true);
          at += 8;
        } else {
          value = number2();
          if (field === 6) value = signed2(value);
          if (field === 7) value = Boolean(value);
        }
      }
      return value;
    };
    const ringsOf2 = ([from, to], extent) => {
      const rings = [];
      let ring;
      let x = 0;
      let y = 0;
      at = from;
      while (at < to) {
        const command = number2();
        const kind = command & 7;
        if (kind === 7) continue;
        for (let left = command >> 3; left > 0; left--) {
          x += signed2(number2());
          y += signed2(number2());
          if (kind === 1) rings.push(ring = []);
          ring.push(x / extent, y / extent);
        }
      }
      return rings;
    };
    const object = ([from, to], { keys, values, extent }) => {
      const tags = {};
      let type;
      let id;
      let shape = [0, 0];
      at = from;
      while (at < to) {
        const tag = number2();
        if (tag === 8) id = number2();
        else if (tag === 24) type = number2();
        else if (tag === 18) {
          for (const last3 = end(); at < last3; ) {
            const key = keys[number2()];
            tags[key] = values[number2()];
          }
        } else if (tag === 34) {
          const last3 = end();
          shape = [at, last3];
          at = last3;
        } else skip(tag & 7);
      }
      found(tags, type, ringsOf2(shape, extent), id);
    };
    const layer = (to) => {
      const all2 = { keys: [], values: [], extent: 4096 };
      const objects = [];
      let name;
      while (at < to) {
        const tag = number2();
        const field = tag >> 3;
        if (field === 5) all2.extent = number2();
        else if ((tag & 7) !== 2) skip(tag & 7);
        else {
          const last3 = end();
          if (field === 1) name = written2(at, last3);
          if (field === 1 && name !== wanted) break;
          if (field === 2) objects.push([at, last3]);
          if (field === 3) all2.keys.push(written2(at, last3));
          if (field === 4) all2.values.push(valueUpTo(last3));
          at = last3;
        }
      }
      if (name === wanted) for (const each of objects) object(each, all2);
      at = to;
    };
    while (at < bytes.length) {
      const tag = number2();
      if (tag === 26) layer(end());
      else skip(tag & 7);
    }
  }
  function holds2(rings, x, y) {
    let inside = false;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const [ay, by] = [ring[i + 1], ring[j + 1]];
        if (ay > y !== by > y && x < (ring[j] - ring[i]) * (y - ay) / (by - ay) + ring[i]) inside = !inside;
      }
    }
    return inside;
  }
  function areaOf2(ring) {
    let area2 = 0;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      area2 += ring[j] * ring[i + 1] - ring[i] * ring[j + 1];
    }
    return area2 / 2;
  }
  function boxOf2(ring) {
    let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < ring.length; i += 2) {
      west = Math.min(west, ring[i]);
      east = Math.max(east, ring[i]);
      north = Math.min(north, ring[i + 1]);
      south = Math.max(south, ring[i + 1]);
    }
    return [west, north, east, south];
  }
  function eachCell(rings, visit) {
    const [, north, , south] = boxOf2(rings[0]);
    const last3 = Math.min(CELLS2 - 1, Math.floor(south * CELLS2 - 0.5));
    for (let row = Math.max(0, Math.ceil(north * CELLS2 - 0.5)); row <= last3; row++) {
      const y = (row + 0.5) / CELLS2;
      const walls = [];
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const [ay, by] = [ring[i + 1], ring[j + 1]];
          if (ay > y !== by > y) walls.push((ring[j] - ring[i]) * (y - ay) / (by - ay) + ring[i]);
        }
      }
      walls.sort((a, b) => a - b);
      for (let i = 0; i + 1 < walls.length; i += 2) {
        const to = Math.min(CELLS2 - 1, Math.floor(walls[i + 1] * CELLS2 - 0.5));
        for (let column = Math.max(0, Math.ceil(walls[i] * CELLS2 - 0.5)); column <= to; column++) {
          visit(row * CELLS2 + column);
        }
      }
    }
  }
  function nearestWall(ring, x, y, most, further) {
    let found;
    let best = most;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [ax, ay] = [ring[j], ring[j + 1]];
      const [dx, dy] = [ring[i] - ax, ring[i + 1] - ay];
      const along = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const [wx, wy] = [ax + dx * along, ay + dy * along];
      const away = Math.hypot(x - wx, y - wy);
      if (away >= best) continue;
      best = away;
      const more = (away + further) / (away || 1);
      found = [x + (wx - x) * more, y + (wy - y) * more, away];
    }
    return found;
  }
  function blocks() {
    const all2 = /* @__PURE__ */ new Map();
    const line = (value) => Math.floor(value * BLOCKS);
    return {
      add(x, y, thing) {
        const key = line(x) * 1e3 + line(y);
        if (all2.has(key)) all2.get(key).push(thing);
        else all2.set(key, [thing]);
      },
      near([west, north, east, south]) {
        const found = [];
        for (let x = line(west); x <= line(east); x++) {
          for (let y = line(north); y <= line(south); y++) found.push(...all2.get(x * 1e3 + y) ?? []);
        }
        return found;
      }
    };
  }
  function eachHouse(bytes, gone, found) {
    const give = (tags, rings) => {
      const box = boxOf2(rings[0]);
      const isGone = ([x, y]) => x > box[0] && x < box[2] && y > box[1] && y < box[3] && holds2(rings, x, y);
      if (!gone.some(isGone)) found(tags, rings, box);
    };
    eachObject(bytes, "building", (tags, type, rings) => {
      if (type !== 3) return;
      let turn = 0;
      let house;
      for (const ring of rings) {
        const way = Math.sign(areaOf2(ring));
        turn ||= way;
        if (house && way !== turn) house.push(ring);
        else {
          if (house) give(tags, house);
          house = [ring];
        }
      }
      if (house) give(tags, house);
    });
  }
  function moveToTowers(bytes, gone, places, metres) {
    const shops = blocks();
    const parts = blocks();
    const outlines = [];
    for (const place of places) shops.add(place.x, place.y, place);
    eachHouse(bytes, gone, (tags, rings, box) => {
      const area2 = Math.abs(areaOf2(rings[0]));
      if (tags.hide_3d) return void outlines.push({ rings, box, area: area2 });
      if ((tags.render_height ?? 0) < 45) return;
      const [x, y] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
      parts.add(x, y, { ring: rings[0], x, y, area: area2, height: tags.render_height });
    });
    for (const { rings, box, area: area2 } of outlines) {
      const inside = shops.near(box).filter(({ x, y }) => holds2(rings, x, y));
      if (!inside.length) continue;
      const towers = parts.near(box).filter((part) => part.area > 0.08 * area2 && holds2([rings[0]], part.x, part.y));
      if (!towers.length) continue;
      const highest = towers.reduce((a, b) => b.height > a.height ? b : a);
      for (const place of inside) {
        const isUp = ({ ring, height }) => height > 0.7 * highest.height && holds2([ring], place.x, place.y);
        if (holds2([highest.ring], place.x, place.y) || towers.some(isUp)) continue;
        const wall = nearestWall(highest.ring, place.x, place.y, 9, 3 / metres);
        if (wall) [place.x, place.y] = wall;
      }
    }
  }
  function roofs(bytes, spots, open, metres, gone) {
    const count = spots.length / 2;
    const heights2 = new Float32Array(count);
    const places = Float32Array.from(spots);
    const field = new Uint16Array(CELLS2 * CELLS2);
    const reach = DOOR / metres;
    const nearest = new Float32Array(count).fill(reach);
    const steps = /* @__PURE__ */ new Map();
    const shops = blocks();
    for (let i = 0; i < count; i++) shops.add(spots[2 * i], spots[2 * i + 1], i);
    const build = ({ render_height: height = 5 }, rings, [west, north, east, south]) => {
      const tenths = Math.min(65535, Math.round(height * 10));
      eachCell(rings, (cell) => {
        if (field[cell] < tenths) field[cell] = tenths;
      });
      const around2 = [west - reach, north - reach, east + reach, south + reach];
      for (const i of shops.near(around2)) {
        const [x, y] = [spots[2 * i], spots[2 * i + 1]];
        if (x < around2[0] || x > around2[2] || y < around2[1] || y > around2[3]) continue;
        if (holds2(rings, x, y)) heights2[i] = Math.max(heights2[i], height);
        else if (!open[i] && !heights2[i]) {
          const wall = nearestWall(rings[0], x, y, nearest[i], 1 / metres);
          if (!wall) continue;
          nearest[i] = wall[2];
          steps.set(i, [wall[0], wall[1], height]);
        }
      }
    };
    const outlines = [];
    eachHouse(bytes, gone, (tags, ...house) => {
      if (tags.hide_3d) outlines.push([tags, ...house]);
      else build(tags, ...house);
    });
    const hasParts = ([, rings, [west, north, east, south]]) => {
      const step = Math.min(Math.max(east - west, south - north) / 5, 0.01);
      let [all2, built] = [0, 0];
      for (let x = west + step / 2; x < Math.min(east, 1); x += step) {
        for (let y = north + step / 2; y < Math.min(south, 1); y += step) {
          if (x < 0 || y < 0 || !holds2(rings, x, y)) continue;
          all2++;
          if (field[Math.floor(y * CELLS2) * CELLS2 + Math.floor(x * CELLS2)]) built++;
        }
      }
      return built >= all2 / 2;
    };
    for (const house of outlines.filter((each) => !hasParts(each))) build(...house);
    for (const [i, [x, y, height]] of steps) {
      if (heights2[i]) continue;
      heights2[i] = height;
      places.set([x, y], 2 * i);
    }
    return { heights: heights2, places, field, tallest: field.reduce((a, b) => Math.max(a, b), 0) / 10 };
  }
  function square(bytes, { layer, words, look, metres, gone }) {
    const list = [];
    eachObject(bytes, layer, (all2, type, [spot], id) => {
      if (type !== 1 || !spot) return;
      const [x, y] = spot;
      if (x < 0 || y < 0 || x >= 1 || y >= 1) return;
      const tags = Object.fromEntries(words.filter((word) => all2[word] !== void 0).map((word) => [word, all2[word]]));
      list.push({ id, tags, x, y, spot, look: clothe(look, tags) });
    });
    const named = /* @__PURE__ */ new Map();
    for (const place of list) {
      const { name } = place.tags;
      const other = named.get(name);
      place.twin = Boolean(name && other && Math.hypot(other.x - place.x, other.y - place.y) * metres < TWIN);
      if (name && !place.twin) named.set(name, place);
    }
    moveToTowers(bytes, gone, list, metres);
    const spots = Float32Array.from(list.flatMap(({ x, y }) => [x, y]));
    const open = Uint8Array.from(list, ({ tags }) => isOpen(tags) ? 1 : 0);
    return { list, spots, open, ...roofs(bytes, spots, open, metres, gone) };
  }
  return { square, roofs, clothe, eachCell };
}

// src/places/worker.js
var reader;
var readHere = () => reader ??= makeReader();
var worker;
var last2 = 0;
var waiting = /* @__PURE__ */ new Map();
function start() {
  const text = `const reader = (${makeReader})()
    onmessage = ({ data: [id, what, args] }) => {
      try {
        const result = reader[what](...args)
        postMessage([id, result], [result.field.buffer])
      } catch {
        postMessage([id])
      }
    }`;
  const address = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
  const made = new Worker(address);
  URL.revokeObjectURL(address);
  made.onmessage = ({ data: [id, result] }) => {
    const { done, here } = waiting.get(id) ?? {};
    if (!waiting.delete(id)) return;
    if (result) done(result);
    else here();
  };
  made.onerror = () => {
    worker = null;
    for (const { here } of waiting.values()) here();
    waiting.clear();
  };
  return made;
}
function read2(what, ...args) {
  return new Promise((done, failed) => {
    const here = () => {
      try {
        done(readHere()[what](...args));
      } catch (error) {
        failed(error);
      }
    };
    try {
      if (worker === void 0) worker = start();
    } catch {
      worker = null;
    }
    if (!worker) return here();
    waiting.set(++last2, { done, here });
    worker.postMessage([last2, what, args]);
  });
}

// src/places/squares.js
var ZOOM = 14;
var WORLD = 2 ** ZOOM;
var CELLS = 512;
var MOST2 = 36;
var PAUSES2 = [400, 1200, 3600];
var MODEL = 0.05;
var FARTHEST2 = 1500;
var average = (value) => Array.isArray(value) ? value.reduce((a, b) => a + b, 0) / value.length : value;
var Squares = class {
  /** Metres of the tallest thing around here. */
  tallest = 0;
  /** How many tiles are on their way. */
  busy = 0;
  #map;
  #all = /* @__PURE__ */ new Map();
  #failed = -Infinity;
  #changed;
  #turn = 0;
  constructor(map, changed) {
    this.#map = map;
    this.#changed = changed;
  }
  [Symbol.iterator]() {
    return this.#all.values();
  }
  /** `source`: the vector source, `layer`: the places in it, `words`: what to keep of each, `look`: what the style says. */
  use(wanted) {
    Object.assign(this, wanted);
  }
  clear() {
    this.#turn++;
    this.#all.clear();
  }
  has = ([x, y]) => Boolean(this.#all.get(`${x}/${y}`)?.spots);
  /** Asks for the squares in sight, the nearest first, and lets go of those left behind. */
  want(list, now) {
    for (const [x, y] of list) {
      const square = this.#all.get(`${x}/${y}`);
      if (square) square.used = now;
      else if (now - this.#failed > 3e3) this.#ask(x, y);
    }
    const left = [...this.#all.values()].filter(({ spots, used }) => spots && now - used > 2e3);
    left.sort((a, b) => a.used - b.used);
    for (const { key } of left.slice(0, Math.max(0, this.#all.size - MOST2))) this.#all.delete(key);
    this.tallest = Math.max(0, ...[...this].map(({ tallest }) => tallest));
  }
  async #ask(x, y) {
    const { tiles } = this.source;
    if (!tiles) return;
    const key = `${x}/${y}`;
    const turn = this.#turn;
    const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + 0.5) / WORLD)));
    const metres = EARTH * Math.cos(latitude) / WORLD;
    const square = { key, x, y, metres, unit: 1 / (metres * WORLD), places: [], tallest: 0, used: performance.now() };
    this.#all.set(key, square);
    this.busy++;
    try {
      const { layer, words, look } = this;
      const [bytes, gone] = await Promise.all([this.#fetch(x, y), this.#gone(square)]);
      const { list, ...found } = await read2("square", bytes, { layer, words, look, metres, gone });
      if (turn !== this.#turn) return;
      square.places = list.map(({ id, tags, spot, look: own, twin }) => ({
        ...{ id, tags, spot, twin, square, look: look === this.look ? own : void 0 },
        ...{ is: 0, alpha: 0, size: 0, name: 0, side: 0 }
      }));
      this.#stand(square, found);
      Object.assign(square, { spots: found.spots, open: found.open });
    } catch (error) {
      if (turn !== this.#turn) return;
      this.#all.delete(key);
      this.#failed = performance.now();
      setTimeout(this.#changed, 3100);
      console.warn(`humanlike-maps: no places for ${key}: ${error.message}`);
    } finally {
      this.busy--;
      this.#changed();
    }
  }
  async #fetch(x, y) {
    const row = this.source.scheme === "tms" ? WORLD - 1 - y : y;
    for (let turn = 0; ; turn++) {
      try {
        return await fetchTile(this.#map, this.source, [ZOOM, x, row], AbortSignal.timeout?.(15e3));
      } catch (error) {
        if (turn === PAUSES2.length) throw error;
        await new Promise((go) => setTimeout(go, PAUSES2[turn]));
      }
    }
  }
  /** A spot in each house of a square that a landmark stands in for. */
  async #gone({ x, y }) {
    const { points } = await replacedHouses(this.#map);
    const near = ([a, b]) => a > -0.1 && a < 1.1 && b > -0.1 && b < 1.1;
    return points.map((point) => [point[0] * WORLD - x, point[1] * WORLD - y]).filter(near);
  }
  /** Other landmarks than before stand in for other houses. */
  async again() {
    const turn = this.#turn;
    await Promise.all(
      [...this].map(async (square) => {
        const { spots, open, metres } = square;
        if (!spots) return;
        this.busy++;
        try {
          const [bytes, gone] = await Promise.all([this.#fetch(square.x, square.y), this.#gone(square)]);
          const found = await read2("roofs", bytes, spots, open, metres, gone);
          if (turn === this.#turn) this.#stand(square, found);
        } catch {
        } finally {
          this.busy--;
          this.#changed();
        }
      })
    );
  }
  #stand(square, { heights: heights2, places, field, tallest }) {
    Object.assign(square, { field, tallest, landmarks: /* @__PURE__ */ new Set() });
    square.places.forEach((place, i) => {
      place.x = (square.x + places[2 * i]) / WORLD;
      place.y = (square.y + places[2 * i + 1]) / WORLD;
      place.height = heights2[i];
      if (!place.alpha) place.drawn = heights2[i];
    });
  }
  /**
   * Landmarks are models of their own, none of the houses in the tiles. Once they are there they count as houses, and
   * places inside stand on their roof.
   */
  addLandmarks(landmarks) {
    for (const { id, x, y, height, unit, model } of landmarks) {
      if (!model?.parts) continue;
      for (const square of this) {
        if (!square.field || square.landmarks.has(id)) continue;
        square.landmarks.add(id);
        const metre2 = unit * WORLD;
        const [left, top] = [x * WORLD - square.x, y * WORLD - square.y];
        const [west, south, wide, high] = model.area;
        const [from, to] = [left + west * metre2, left + (west + wide) * metre2];
        const [upper, lower] = [top - south * metre2, top - (south + high) * metre2];
        if (Math.max(from, to) < 0 || Math.min(from, to) > 1) continue;
        if (Math.max(upper, lower) < 0 || Math.min(upper, lower) > 1) continue;
        this.#raise(square, height, model.parts, ([east, north]) => [
          left + east * MODEL * metre2,
          top - north * MODEL * metre2
        ]);
      }
    }
  }
  #raise(square, height, parts, place) {
    const { field } = square;
    const under = /* @__PURE__ */ new Set();
    for (const [, tops, ...rings] of parts) {
      const tenths = Math.round(average(tops) * MODEL * 10);
      if (!(tenths > 0)) continue;
      const own = rings.map((ring) => {
        const moved2 = new Array(ring.length);
        for (let i = 0; i < ring.length; i += 2) [moved2[i], moved2[i + 1]] = place([ring[i], ring[i + 1]]);
        return moved2;
      });
      readHere().eachCell(own, (cell) => {
        if (field[cell] >= tenths) return;
        field[cell] = tenths;
        under.add(cell);
      });
    }
    if (!under.size) return;
    square.tallest = Math.max(square.tallest, height);
    this.tallest = Math.max(this.tallest, height);
    for (const each of square.places) {
      const [column, row] = [each.x * WORLD - square.x, each.y * WORLD - square.y];
      const cell = Math.floor(row * CELLS) * CELLS + Math.floor(column * CELLS);
      if (!under.has(cell)) continue;
      each.height = field[cell] / 10;
      if (!each.alpha) each.drawn = each.height;
    }
  }
  /**
   * Whether something taller stands between a place and the eye: one walks along the line, cell by cell.
   *
   * @param {{ x: number, y: number, height: number }} place
   * @param {[number, number, number]} eye
   * @param {number} risen how much of their height the houses have, from 0 to 1
   * @param {number} more metres that a place may be lower
   */
  hides({ x, y, height }, eye, risen2, more = 0) {
    const whole = CELLS * WORLD;
    const [fromX, fromY] = [x * whole, y * whole];
    const [wayX, wayY] = [eye[0] * whole - fromX, eye[1] * whole - fromY];
    const way = Math.hypot(wayX, wayY);
    if (way < 2) return false;
    const unit = 1 / (EARTH * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * y)))));
    const start2 = height * risen2 + 1 + more;
    const slope = (eye[2] / unit - start2) / way;
    const end = Math.min(way, (this.tallest * risen2 - start2) / slope, FARTHEST2);
    const [stepX, stepY] = [wayX / way, wayY / way];
    let [column, row] = [-1, -1];
    let field;
    for (let step = 1.6; step < end; step++) {
      const [cellX, cellY] = [Math.floor(fromX + stepX * step), Math.floor(fromY + stepY * step)];
      if (cellX >> 9 !== column || cellY >> 9 !== row) {
        column = cellX >> 9;
        row = cellY >> 9;
        field = this.#all.get(`${column}/${row}`)?.field;
      }
      if (field && field[(cellY & 511) * CELLS + (cellX & 511)] / 10 * risen2 > start2 + slope * step) return true;
    }
    return false;
  }
};
function whereIs({ square, spot: [x, y] }) {
  const [east, south] = [(square.x + x) / WORLD, (square.y + y) / WORLD];
  return [east * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * south))) / RADIAN];
}

// src/places/index.js
var DISCS = [8.06, 8.31, 8.56, 9.81, 10.19];
var GROWTH = [0.887, 0.918, 0.948, 1];
var DOTS_FROM = 16.05;
var FARTHEST3 = 14.6;
var SPACE = { above: [18, 12], tilted: [5, 3.5], less: [4, 3] };
var LASTING = 2;
var EARLIER = 1.5;
var EDGES = { above: [400, 250, 250], tilted: [160, 16, 100] };
var AGAIN = 250;
var REST = 100;
var PATIENCE = 1500;
var LATE = 6e3;
var CAMERA = "place-signs";
var HIDDEN = 24;
var DEFAULTS2 = { layer: "place-pins", theme: void 0, animate: true, onClick: void 0 };
var KEPT3 = ["class", "subclass", "name", "name:en", "name:latin", "name:nonlatin"];
var onMap4 = /* @__PURE__ */ new WeakMap();
var canShow = (map) => Boolean(map.getLayersOrder && map.getPixelRatio && map.getProjection && map.setLayerZoomRange);
function addPlaces(map, options) {
  const there = onMap4.get(map);
  if (there) return options ? there.update(options) : there;
  const places = new Places(map, options);
  onMap4.set(map, places);
  return places;
}
var keepPlaces = (map, style2) => onMap4.get(map)?.keep(style2);
var Places = class {
  #map;
  #options;
  #names;
  #painter;
  #squares;
  #live = /* @__PURE__ */ new Set();
  // the places one sees, with those that fade out
  #events = [];
  #forget;
  #markers;
  #frame = 0;
  #layer;
  // what the style says about the places
  #from;
  // the zoom level of that layer
  #sight;
  // the camera of the last frame
  #decidedFor;
  // the matrix, and the names of the map, of the last decision
  #placement;
  #round = 0;
  #decided = -Infinity;
  #movedAt = 0;
  #waiting;
  // since when there is nothing to see yet
  #roomed = -Infinity;
  #dirty = true;
  #fading = false;
  constructor(map, options) {
    this.#map = map;
    this.#options = { ...DEFAULTS2, ...options };
    if (!canShow(map)) return;
    this.#names = new Names(map);
    this.#painter = new Painter(map);
    this.#squares = new Squares(map, () => this.#wake());
    this.#listen();
    this.#start();
  }
  /** Changes some options, for example `{ theme: 'dark' }`. */
  update(options) {
    Object.assign(this.#options, options);
    if (this.#painter) this.#start();
    return this;
  }
  /** Gives the map its own pins back. */
  remove() {
    onMap4.delete(this.#map);
    this.#stop();
    if (!this.#painter || !styleReady(this.#map)) return;
    this.#names.remove();
    this.#give();
  }
  /** The places one sees now: `sign` says who carries a sign, `point` where it is on the screen. */
  visible() {
    const { width = 0, height = 0 } = this.#sight ?? {};
    const isInside = ({ is, look, pixel }) => is && look && pixel?.[0] > 0 && pixel[1] > 0 && pixel[0] < width && pixel[1] < height;
    return [...this.#live].filter(isInside).map(told);
  }
  /** The place at a spot of the screen, or nothing. `reach` is how many pixels beside it still count. */
  at(point, reach = 4) {
    const [x, y] = Array.isArray(point) ? point : [point.x, point.y];
    const covers = (place) => {
      if (!place.is || !place.pixel || !place.look) return false;
      const half = DOT.whole;
      const [left, top] = place.pixel;
      const dot = [left - half, top - half, left + half, top + half];
      return touches(
        [x, y, x, y],
        [place.is === SIGN ? this.#painter.boxOf(place, place.side, place.pixel) : dot],
        reach,
        reach
      );
    };
    const found = [...this.#live].filter(covers);
    const away = ({ is, pixel }) => is === SIGN ? 0 : 1 + Math.hypot(pixel[0] - x, pixel[1] - y);
    found.sort((a, b) => away(a) - away(b));
    return found.length ? told(found[0]) : null;
  }
  /** Resolves once all places in sight are there and stand still. */
  async settled() {
    if (!this.#layer) return;
    this.#map.triggerRepaint();
    for (let quiet = 0; quiet < 5; ) {
      await new Promise((go) => setTimeout(go, 60));
      quiet = this.#squares.busy || this.#dirty || this.#fading ? 0 : quiet + 1;
      if (!this.#layer || !onMap4.has(this.#map)) return;
    }
  }
  // -------------------------------------------------------------------------------------------------------------------
  // The layer of the style
  keep(style2) {
    const { layer } = this.#options;
    const pins = style2.layers.find(({ id }) => id === layer);
    if (!this.#layer || !pins) return;
    this.#from = pins.minzoom ?? 0;
    Object.assign(pins, { minzoom: HIDDEN, maxzoom: HIDDEN });
    keepNames(style2, layer);
  }
  /** All places are in the tiles of zoom 14. On a map with hills the houses would stand higher than we think. */
  #fits() {
    const map = this.#map;
    const layer = map.getLayer(this.#options.layer);
    const source = layer?.type === "symbol" && map.getSource(layer.source);
    return source?.type === "vector" && source.maxzoom === ZOOM && !map.getTerrain?.();
  }
  /** Takes the layer over, or looks at it again. */
  #start() {
    const map = this.#map;
    if (!this.#events.length || !styleReady(map)) return;
    if (!this.#fits()) {
      if (this.#layer) {
        this.#names.remove();
        this.#give();
      }
      this.#layer = void 0;
      return this.#wake();
    }
    const { layers, metadata } = map.getStyle();
    const layer = layers.find(({ id }) => id === this.#options.layer);
    if (layer.minzoom !== HIDDEN) {
      this.#from = layer.minzoom ?? 0;
      map.setLayerZoomRange(layer.id, HIDDEN, HIDDEN);
    }
    this.#layer = layer.id;
    if (!map.getLayer(CAMERA)) map.addLayer(this.#camera, layer.id);
    this.#names.start(layer.id);
    this.#squares.use({ source: map.getSource(layer.source), layer: layer["source-layer"] });
    const theme = this.#options.theme ?? metadata?.["humanlike-maps"]?.theme ?? "light";
    this.#read(theme);
    this.#wake();
  }
  /** The names, colours and pictures the style wants for the places. */
  #read(theme) {
    const map = this.#map;
    const id = this.#layer;
    const layout = (name) => map.getLayoutProperty(id, name);
    const look = {
      filter: map.getFilter(id) ?? true,
      name: layout("text-field"),
      icon: layout("icon-image"),
      order: layout("symbol-sort-key") ?? 0,
      color: map.getPaintProperty(id, "text-color") ?? "#333333"
    };
    this.#squares.shown = layout("visibility") !== "none";
    const key = JSON.stringify([look, theme]);
    if (key === this.#squares.key) return;
    const words = [.../* @__PURE__ */ new Set([...KEPT3, ...wordsIn(Object.values(look))])];
    if (words.some((word) => !this.#squares.words?.includes(word))) this.#squares.clear();
    this.#squares.use({ key, look, words, theme });
    this.#painter.use(theme);
    for (const { places } of this.#squares) for (const place of places) place.look = void 0;
    for (const place of this.#live) this.#dress(place);
  }
  /** The layer shows its pins again. */
  #give() {
    const map = this.#map;
    if (map.getLayer(CAMERA)) map.removeLayer(CAMERA);
    if (map.getLayer(this.#layer)) map.setLayerZoomRange(this.#layer, this.#from, HIDDEN);
  }
  /** A layer that draws nothing: it is told the camera of every frame. */
  #camera = {
    id: CAMERA,
    type: "custom",
    render: (_, args) => {
      const matrix = args.defaultProjectionData?.mainMatrix ?? args;
      const { clientWidth, clientHeight } = this.#map.getCanvas();
      this.#sight = new Sight(Array.from(matrix), clientWidth, clientHeight);
    }
  };
  #listen() {
    const map = this.#map;
    const on = (name, listener) => {
      this.#events.push([name, listener]);
      map.on(name, listener);
    };
    const look = () => {
      if (map.style && this.#fits() !== Boolean(this.#layer && map.getLayer(CAMERA))) this.#start();
    };
    on("style.load", () => this.#start());
    on("styledata", look);
    on("sourcedata", ({ sourceDataType }) => sourceDataType === "metadata" && queueMicrotask(look));
    on("terrain", () => this.#start());
    on("render", () => this.#sight && this.#draw(true));
    on("click", (event) => {
      const place = this.#options.onClick && this.at(event.point);
      if (place) this.#options.onClick(place, event);
    });
    let isOver = false;
    on("mousemove", ({ point }) => {
      if (!this.#options.onClick || map.isMoving()) return;
      const isNow = Boolean(this.at(point, 0));
      if (isNow !== isOver) map.getCanvas().style.cursor = isNow ? "pointer" : "";
      isOver = isNow;
    });
    on("remove", () => this.#stop());
    this.#forget = onReplacedHouses(map, () => this.#squares.again());
    this.#markers = new Markers(map, () => this.#wake());
  }
  #stop() {
    for (const [name, listener] of this.#events) this.#map.off(name, listener);
    this.#events = [];
    this.#forget?.();
    this.#markers?.remove();
    cancelAnimationFrame(this.#frame);
    this.#painter?.remove();
    this.#squares?.clear();
    this.#live.clear();
  }
  // -------------------------------------------------------------------------------------------------------------------
  // Frame by frame
  #wake() {
    this.#dirty = true;
    if (this.#events.length) this.#map.triggerRepaint();
  }
  #draw(isMapFrame) {
    const map = this.#map;
    const now = performance.now();
    const { placement } = map.style ?? {};
    if (isMapFrame && (!this.#sight.isLike(this.#decidedFor) || this.#placement !== placement)) this.#dirty = true;
    if (this.#dirty && now - this.#decided >= AGAIN) this.#decide(now);
    this.#fading = this.#painter.paint(this.#live, this.#sight, {
      ratio: map.getPixelRatio(),
      still: !map.isMoving(),
      risen: this.#risen(),
      animate: this.#options.animate !== false
    });
    if ((this.#fading || this.#dirty) && !this.#frame) this.#frame = requestAnimationFrame(this.#between);
  }
  /** Between two pictures of the map fades go on, and the last decision after a movement is made. */
  #between = () => {
    this.#frame = 0;
    if (this.#map.style) this.#draw(false);
  };
  /** How much of their height the houses have. */
  #risen() {
    return risen(this.#map) > 0 ? clamp((this.#map.getZoom() - HOUSES_FROM) / 0.3, 0, 1) : 0;
  }
  #dress(place) {
    const { look } = this.#squares;
    place.look = readHere().clothe(look, place.tags);
    place.lines = place.look && this.#live.has(place) ? linesOf(place.look.name) : void 0;
    return place.look;
  }
  // -------------------------------------------------------------------------------------------------------------------
  // Who carries a sign, who is a dot, who is not there
  #decide(now) {
    const map = this.#map;
    const sight = this.#sight;
    if (!styleReady(map) || !map.getLayersOrder().length) return void (this.#decided = now - AGAIN + 60);
    if (!sight.isLike(this.#decidedFor)) this.#movedAt = now;
    this.#decided = now;
    this.#decidedFor = sight.matrix;
    this.#placement = map.style?.placement;
    this.#dirty = false;
    const round = ++this.#round;
    if (this.#layer) this.#read(this.#squares.theme);
    if (this.#layer && this.#squares.shown && map.getZoom() >= this.#from) {
      if (!this.#spread(now, sight, round)) return void (this.#round = round - 1);
    } else this.#names.keepRoom([]);
    for (const place of this.#live) if (place.round !== round) place.is = 0;
  }
  #spread(now, sight, round) {
    const map = this.#map;
    const squares2 = this.#squares;
    const [zoom, pitch] = [map.getZoom(), map.getPitch()];
    this.#names.sort();
    const { lng, lat } = map.getCenter();
    const middle2 = sight.depth(worldX(lng), worldY(lat));
    if (!(middle2 > 0)) {
      this.#decided = now - AGAIN + 60;
      this.#dirty = true;
      return false;
    }
    const front = sight.ground(sight.width / 2, sight.height / 2);
    const seen = front ? zoom - Math.log2(front[2] / middle2) : zoom;
    const { disc: disc3, letters } = sizesAt(seen, pitch);
    Object.assign(this.#painter, { disc: disc3, letters });
    const around2 = squaresAround(sight, middle2 * 2 ** Math.max(0.7, zoom - FARTHEST3));
    squares2.want(around2, now);
    const isWhole = tilesLoaded(map) && !squares2.busy && around2.filter(([, , , inside]) => inside).slice(0, 6).every(squares2.has);
    if (this.#live.size) this.#waiting = void 0;
    else {
      this.#waiting ??= now;
      if (now - this.#waiting < PATIENCE && !isWhole) {
        this.#decided = now - AGAIN + 60;
        this.#dirty = true;
        return false;
      }
    }
    const height = this.#risen();
    if (height) squares2.addLandmarks(landmarksOf(map)?.standing() ?? []);
    const isAbove = pitch < 20;
    const all2 = this.#inReach(sight, { zoom, middle: middle2, height, isAbove, round });
    const isMoving = map.isMoving();
    const atRest = !isMoving && now - this.#movedAt > REST;
    const eye = sight.eye();
    const isSeen = (place) => {
      place.seen ??= !height || !squares2.hides(place, eye, height, atRest ? 0 : 1.5 * place.is);
      return place.seen;
    };
    const isBare = (x, y) => {
      if (!height || pitch < 18) return true;
      const place = sight.ground(x, y);
      return Boolean(place) && !squares2.hides({ x: place[0], y: place[1], height: 0 }, eye, height);
    };
    const { fixed, loose } = this.#names.boxes(sight, isBare);
    fixed.push(...landmarksOf(map)?.boxes() ?? []);
    const near = clamp((pitch - 20) / 40, 0, 1) * (0.5 + 0.5 * clamp(seen - 16, 0, 1));
    const space = SPACE.above.map((value, i) => value + (SPACE.tilted[i] - value) * near);
    const own = this.#markers.room();
    const taken = new Net();
    const crowd = new Crowd();
    for (const place of all2) {
      if (place.zoom < place.look.from - EARLIER || !isSeen(place)) continue;
      const had = place.is === SIGN && !atRest;
      const [gapX, gapY] = had ? space.map((value, i) => value - SPACE.less[i]) : space;
      const [edgeX, edgeY] = had ? [-2, -2] : [3, 2];
      place.lines ??= linesOf(place.look.name);
      let best = Infinity;
      let side;
      for (const onLeft of had ? [place.side, !place.side] : [false, true]) {
        const box = this.#painter.boxOf(place, onLeft, place.pixel);
        if (touches(box, fixed, edgeX, edgeY) || own.touches(box, edgeX, edgeY)) continue;
        const from = crowd.room(place.plan, this.#painter.boxOf(place, onLeft, place.plan), gapX, gapY);
        if (from < best) [best, side] = [from, onLeft];
        if (best <= 1) break;
      }
      if (best <= LASTING) crowd.add(place.plan, this.#painter.boxOf(place, side, place.plan), best);
      if (best > 1) continue;
      place.next = SIGN;
      place.turn = side;
      taken.add(this.#painter.boxOf(place, side, place.pixel));
    }
    if (seen >= DOTS_FROM) this.#addDots(all2, { atRest, isSeen, taken, own, fixed, loose });
    for (const place of all2) {
      if (place.next && !place.is) this.#live.add(place);
      if (place.next === SIGN) {
        if (place.is === SIGN && place.turn !== place.side) {
          place.before = { side: place.side, name: place.name };
          place.name = 0;
        }
        place.side = place.turn;
      }
      place.is = place.next;
    }
    if (!isMoving || now - this.#roomed > 600) {
      this.#roomed = now;
      this.#names.keepRoom(taken.boxes, sight, middle2);
    } else this.#dirty = true;
    if (!atRest || !isWhole && now - this.#movedAt < LATE) this.#dirty = true;
    return true;
  }
  /** The places on the screen and just beyond its edges, the more important ones first. */
  #inReach(sight, { zoom, middle: middle2, height, isAbove, round }) {
    const [aside, above, below] = isAbove ? EDGES.above : EDGES.tilted;
    const all2 = [];
    for (const { places, unit } of this.#squares) {
      for (const place of places) {
        if (place.look === null || place.twin) continue;
        const { x, y } = place;
        const spot = sight.spot(x, y, place.height * height * unit);
        if (!spot || spot[0] < -aside || spot[0] > sight.width + aside) continue;
        if (spot[1] < -above || spot[1] > sight.height + below) continue;
        const seenFrom = zoom + Math.log2(middle2 / sight.depth(x, y, place.height * height * unit));
        if (seenFrom < FARTHEST3 || !(place.look ?? this.#dress(place))) continue;
        const plan = isAbove && sight.spot(x, y) || spot;
        Object.assign(place, { pixel: spot, plan, zoom: seenFrom, round, next: 0, seen: void 0 });
        all2.push(place);
      }
    }
    return all2.sort((a, b) => a.look.order - b.look.order || a.x - b.x);
  }
  #addDots(all2, { atRest, isSeen, taken, own, fixed, loose }) {
    const spots = /* @__PURE__ */ new Set();
    const isDot = ({ is }) => is === DOTTED;
    const inOrder2 = atRest ? all2 : [...all2.filter(isDot), ...all2.filter((place) => !isDot(place))];
    for (const place of inOrder2) {
      if (place.next || !isSeen(place)) continue;
      const [x, y] = place.pixel;
      const spot = [x, y, x, y];
      if (taken.touches(spot, 3.5, 3) || own.touches(spot, 2, 2)) continue;
      if (touches(spot, fixed, 1, 1) || touches(spot, loose, 2, 2)) continue;
      const key = `${Math.round(x / 4)}/${Math.round(y / 4)}`;
      if (spots.has(key)) continue;
      spots.add(key);
      place.next = DOTTED;
    }
  }
};
function sizesAt(zoom, pitch) {
  const step = Math.floor(zoom - 0.05 + (pitch > 5 ? 0.08 : 0)) - 14;
  const at = clamp(zoom - 15, 0, GROWTH.length - 1.001);
  const [from, to] = GROWTH.slice(Math.floor(at));
  return {
    disc: DISCS[clamp(step, 0, DISCS.length - 1)],
    letters: Math.round(8 * LETTERS * (from + (to - from) * (at % 1))) / 8
  };
}
function squaresAround(sight, reach) {
  const size2 = 2 ** ZOOM;
  const all2 = /* @__PURE__ */ new Map();
  for (let row = 0; row <= 10; row++) {
    for (let column = -2; column <= 14; column++) {
      const place = sight.ground(column / 12 * sight.width, row / 8 * sight.height);
      if (!place || place[2] > reach) continue;
      const [x, y] = [Math.floor(place[0] * size2), Math.floor(place[1] * size2)];
      if (y < 0 || y >= size2) continue;
      const isInside = column >= 0 && column <= 12 && row <= 8;
      const there = all2.get(`${x}/${y}`);
      if (there) {
        there[2] = Math.min(there[2], place[2]);
        there[3] ||= isInside;
      } else all2.set(`${x}/${y}`, [(x + size2) % size2, y, place[2], isInside]);
    }
  }
  return [...all2.values()].sort((a, b) => a[2] - b[2]).slice(0, 24);
}
function wordsIn(expression) {
  if (!Array.isArray(expression)) return [];
  const [name, word] = expression;
  if ((name === "get" || name === "has") && typeof word === "string") return [word];
  return expression.flatMap(wordsIn);
}
function tilesLoaded(map) {
  try {
    return map.areTilesLoaded();
  } catch {
    return false;
  }
}
function told(place) {
  const { id, look, tags, is, pixel } = place;
  const { class: kind, subclass } = tags;
  return {
    id,
    name: look.name,
    class: kind,
    subclass,
    at: whereIs(place),
    sign: is === SIGN,
    point: pixel,
    properties: tags
  };
}

// src/steady.js
function makeSteady(library) {
  const source = library?.GeoJSONSource?.prototype;
  const { loadTile, abortTile } = source ?? {};
  if (loadTile?.length !== 1 || !abortTile || source.steady || parseInt(library.getVersion?.()) > 5) return;
  source.steady = true;
  const making = /* @__PURE__ */ new WeakMap();
  source.loadTile = function(tile) {
    const now = making.get(tile);
    if (now) {
      now.next ??= now.done.then(() => {
        tile.state = "reloading";
        return this.loadTile(tile);
      });
      return now.next;
    }
    const made = loadTile.call(this, tile);
    const job = {};
    const free = () => {
      if (making.get(tile) === job) making.delete(tile);
    };
    job.done = made.then(free, free);
    making.set(tile, job);
    return made;
  };
  source.abortTile = function(tile) {
    making.delete(tile);
    return abortTile.call(this, tile);
  };
}

// src/names.js
var replace = (text, from, to) => ["join", ["split", text, from], to];
var replaceAll = (text, pairs2) => pairs2.reduce((done, [from, to]) => replace(done, from, to), text);
var pairs = (text) => text.split(" ").map((pair) => pair.split("|"));
var PLAIN_CAPITALS = pairs("\u0386|\u0391 \u0388|\u0395 \u0389|\u0397 \u038A|\u0399 \u038C|\u039F \u038E|\u03A5 \u038F|\u03A9 \u0399\u0308\u0301|\u03AA \u03A5\u0308\u0301|\u03AB");
var LETTERS2 = "\u039F\u03A5|OU \u0391\u03A5|AV \u0395\u03A5|EV \u0393\u0393|NG \u0391|A \u0392|V \u0393|G \u0394|D \u0395|E \u0396|Z \u0397|I \u0399|I \u039A|K \u039B|L \u039C|M \u039D|N \u039E|X \u039F|O \u03A0|P \u03A1|R \u03A3|S \u03A4|T \u03A5|Y \u03A6|F \u03A9|O \u03AA|I \u03AB|Y";
var CAPITALS = pairs(`${LETTERS2} \u0398|TH \u03A7|CH \u03A8|PS AVT|AFT EVT|EFT AVS|AFS EVS|EFS AVK|AFK EVK|EFK`);
var SMALL2 = pairs(
  `\u03BF\u03C5|ou \u03BF\u03CD|ou \u03B1\u03C5|av \u03B1\u03CD|av \u03B5\u03C5|ev \u03B5\u03CD|ev \u03B3\u03B3|ng \u03B3\u03C7|nch \u03B8|th \u03C7|ch \u03C8|ps \u03B1|a \u03AC|a \u03B2|v \u03B3|g \u03B4|d \u03B5|e \u03AD|e \u03B6|z \u03B7|i \u03AE|i \u03B9|i \u03AF|i \u03CA|i \u0390|i \u03BA|k \u03BB|l \u03BC|m \u03BD|n \u03BE|x \u03BF|o \u03CC|o \u03C0|p \u03C1|r \u03C3|s \u03C2|s \u03C4|t \u03C5|y \u03CD|y \u03CB|y \u03B0|y \u03C6|f \u03C9|o \u03CE|o \u039F\u03C5|Ou \u039F\u03CD|Ou \u0391\u03C5|Av \u0391\u03CD|Av \u0395\u03C5|Ev \u0395\u03CD|Ev \u0386|A \u0388|E \u0389|I \u038A|I \u038C|O \u038E|Y \u038F|O ${LETTERS2} AVT|AFT EVT|EFT`
);
var HARD = ["av", "ev", "Av", "Ev"].flatMap(
  (from) => ["t", "s", "k", "f"].map((next) => [from + next, `${from[0]}f${next}`])
);
var spelled = (text, first, pairs2) => ["slice", replaceAll(["concat", " ", text], [...first, ...pairs2]), 1];
var B = [" \u039C\u03A0", " B"];
var inCapitals = (text) => spelled(["upcase", text], [B, ...PLAIN_CAPITALS], CAPITALS);
function inSmallLetters(text) {
  const two = (letters) => [
    letters[0],
    ["case", ["var", "capitals"], letters.slice(1), letters[1] + letters[2].toLowerCase()]
  ];
  const first = [B, [" \u039C\u03C0", " B"], [" \u03BC\u03C0", " b"], ...["\u0398TH", "\u03A7CH", "\u03A8PS"].map(two)];
  return ["let", "capitals", ["==", text, ["upcase", text]], spelled(text, first, [...SMALL2, ...HARD])];
}
var SCRIPTS = Object.fromEntries(
  [
    ["el", "\u0370", "\u0400"],
    ["ru uk be bg mk sr kk", "\u0400", "\u0530"],
    ["hy", "\u0530", "\u0590"],
    ["he", "\u0590", "\u0600"],
    ["ar fa ur pnb", "\u0600", "\u0700"],
    ["hi", "\u0900", "\u0980"],
    ["pa", "\u0A00", "\u0A80"],
    ["ta", "\u0B80", "\u0C00"],
    ["te", "\u0C00", "\u0C80"],
    ["kn", "\u0C80", "\u0D00"],
    ["ml", "\u0D00", "\u0D80"],
    ["th", "\u0E00", "\u0E80"],
    ["ka", "\u10A0", "\u1100"],
    ["am", "\u1200", "\u1380"],
    ["ja", "\u3040", "\uA000"],
    ["zh zh-Hans zh-Hant", "\u4E00", "\uA000"],
    ["ko", "\uAC00", "\uD7B0"]
  ].flatMap(([languages, first, after]) => languages.split(" ").map((each) => [each, [first, after]]))
);
function nameIn(lang) {
  const [name, latin] = [
    ["get", "name"],
    ["get", "name:latin"]
  ];
  if (lang === "local") return ["coalesce", name, ""];
  if (!Object.hasOwn(SCRIPTS, lang)) return ["coalesce", ["get", `name:${lang}`], latin, name, ""];
  const [first, after] = SCRIPTS[lang];
  const text = ["to-string", name];
  const readable = ["all", [">=", text, first], ["<", text, after]];
  return ["coalesce", ["get", `name:${lang}`], ["case", readable, text, ["coalesce", latin, name, ""]]];
}
function spelling({ colors, lang, portable }) {
  const plain = nameIn(lang);
  const local = ["coalesce", ["get", "name:nonlatin"], ""];
  const small = colors.capitals === false;
  const capitals = (text) => portable ? ["upcase", text] : replaceAll(["upcase", text], PLAIN_CAPITALS);
  const inLatin = !portable && lang !== "local" && lang !== "el";
  const known2 = ["any", ["has", `name:${lang}`], ["has", "name:latin"]];
  const everyday = {
    plain: inLatin ? ["case", known2, plain, inSmallLetters(plain)] : plain,
    capitals: inLatin ? ["case", known2, ["upcase", plain], inCapitals(plain)] : capitals(plain)
  };
  everyday.title = small ? everyday.plain : everyday.capitals;
  const withLocal = (text, below) => {
    if (!colors.twoNames || portable || lang === "local") return text;
    const [said, line] = [
      ["var", "said"],
      ["concat", "\n", below]
    ];
    const second = ["case", ["any", ["==", local, ""], ["==", below, said]], "", line];
    return ["let", "said", text, ["format", said, {}, second, { "font-scale": 0.82 }]];
  };
  return { plain, title: small ? plain : capitals(plain), everyday, local, capitals, withLocal };
}

// src/style.js
var TILES = "https://tiles.openfreemap.org/planet";
var GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
var TERRAIN = "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp";
var CREDITS = [
  '<a href="https://humanlike-co.github.io/humanlike-maps/" target="_blank" rel="nofollow">Humanlike Maps</a>',
  '<a href="https://www.openmaptiles.org/" target="_blank">\xA9 OpenMapTiles</a>',
  '<a href="https://www.openstreetmap.org/copyright" target="_blank">\xA9 OpenStreetMap</a>'
].join(" ");
var HILLS_CREDIT = '<a href="https://mapterhorn.com/attribution" target="_blank">\xA9 Mapterhorn</a>';
function style(look = "cupertino", options = {}) {
  const { theme = "light", lang = "en", fonts = "device", places = true, tiles = TILES } = options;
  const colors = typeof look === "string" ? looks[look]?.[theme] : look;
  if (!colors?.land)
    throw new Error(`humanlike-maps has no look "${look}" (${theme}). There are ${Object.keys(looks).join(", ")}.`);
  const portable = fonts === "noto";
  const sprite = options.sprite ?? (typeof look === "string" ? `${SPRITES}${look}-${theme}` : false);
  const context = { colors, portable, font: fontStacks(colors, portable), names: spelling({ colors, lang, portable }) };
  return {
    version: 8,
    name: colors.name ?? "Own look",
    // landmarks and buildings read this, and follow the style by themselves
    metadata: { "humanlike-maps": { theme, lang, houses: colors.houses, landmarks: colors.landmarks } },
    ...portable && { glyphs: GLYPHS },
    ...sprite && { sprite },
    sources: {
      osm: {
        type: "vector",
        ...tiles.includes("{z}") ? { tiles: [tiles], maxzoom: 14 } : { url: tiles },
        attribution: CREDITS
      },
      ...colors.hills && {
        hills: {
          type: "raster-dem",
          tiles: [TERRAIN],
          encoding: "terrarium",
          tileSize: 512,
          maxzoom: 12,
          attribution: HILLS_CREDIT
        }
      }
    },
    // a soft light, for houses in 3D
    light: { anchor: "viewport", color: "#ffffff", intensity: 0.2, position: [1.2, 210, 35] },
    layers: [...ground(context), ...roads(context), ...borders(context), ...labels(context, places)]
  };
}
function byZoom2(value, curve) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const stops = Object.entries(value).map(([zoom, at]) => [Number(zoom), at]).sort((a, b) => a[0] - b[0]);
  if (stops.length === 1) return stops[0][1];
  return ["interpolate", curve ? ["exponential", curve] : ["linear"], ["zoom"], ...stops.flat()];
}
var isOne = (field, values) => ["match", ["get", field], values, true, false];
var isClass = (...classes) => isOne("class", classes);
var isSubclass = (...subclasses) => isOne("subclass", subclasses);
var all = (...filters) => ["all", ...filters];
var not = (filter) => ["!", filter];
var notInTunnel = ["!=", ["get", "brunnel"], "tunnel"];
var DEVICE = ["-apple-system", "system-ui", "Roboto", "sans-serif"];
var NARROW = ["Avenir Next Condensed", "sans-serif-condensed", "Roboto Condensed", "Arial Narrow", ...DEVICE];
function fontStacks(colors, portable) {
  if (portable) {
    const [regular, bold, italic] = [["Noto Sans Regular"], ["Noto Sans Bold"], ["Noto Sans Italic"]];
    return { regular, medium: regular, semibold: bold, bold, narrow: bold, italic };
  }
  const own = colors.font ?? [];
  const stack = [...own, ...DEVICE];
  return {
    regular: ["regular", ...stack],
    medium: ["medium", ...stack],
    semibold: ["semibold", ...stack],
    bold: ["bold", ...stack],
    narrow: ["semibold", ...own.length ? stack : NARROW],
    italic: ["medium italic", ...stack]
  };
}
var PARKS = ["park", "garden", "golf_course", "recreation_ground", "village_green"];
var BUILT_UP = [
  "residential",
  "suburb",
  "neighbourhood",
  "quarter",
  "commercial",
  "industrial",
  "retail",
  "garages",
  "railway"
];
var BUSY = [
  ...["shop", "cafe", "restaurant", "clothing_store", "fast_food", "bar", "grocery", "bakery", "hairdresser", "bank"],
  ...["pharmacy", "lodging", "beer", "ice_cream", "alcohol_shop", "butcher", "office", "laundry", "post"]
];
function ground({ colors }) {
  const layers = [{ id: "land", type: "background", paint: { "background-color": byZoom2(colors.land) } }];
  const area2 = (id, sourceLayer, filter, color, { minzoom, maxzoom } = {}) => {
    if (!color) return;
    layers.push({
      id,
      type: "fill",
      source: "osm",
      "source-layer": sourceLayer,
      filter,
      ...minzoom && { minzoom },
      ...maxzoom && { maxzoom },
      paint: { "fill-color": byZoom2(color) }
    });
  };
  area2("farmland", "landcover", isClass("farmland"), colors.farm);
  area2("built-up", "landuse", isClass(...BUILT_UP), colors.town, { maxzoom: 14 });
  area2("grass", "landcover", all(isClass("grass"), not(isSubclass(...PARKS))), colors.grass);
  area2("wetland", "landcover", isClass("wetland"), colors.grass);
  area2("wood", "landcover", isClass("wood"), colors.wood);
  area2("rock", "landcover", isClass("rock"), colors.rock);
  area2("sand", "landcover", isClass("sand"), colors.sand);
  area2("ice", "landcover", isClass("ice"), colors.ice);
  area2("retail", "landuse", isClass("retail", "commercial"), colors.shops, { minzoom: 11 });
  area2("campus", "landuse", isClass("university", "college"), colors.campus, { minzoom: 11 });
  area2("school", "landuse", isClass("school", "kindergarten"), colors.school, { minzoom: 13 });
  area2("hospital", "landuse", isClass("hospital"), colors.hospital, { minzoom: 11 });
  area2("airport", "aeroway", isClass("aerodrome"), colors.airport);
  area2("cemetery", "landuse", isClass("cemetery"), colors.cemetery ?? colors.park);
  if (colors.busy) layers.push(...busyStreets(colors.busy));
  area2("park", "landcover", all(isClass("grass"), isSubclass(...PARKS)), colors.park);
  area2("pitch", "landuse", isClass("pitch", "stadium", "playground", "track"), colors.pitch, { minzoom: 13 });
  area2("zoo", "landuse", isClass("zoo", "theme_park"), colors.park);
  if (colors.hills) {
    layers.push({
      id: "hills",
      type: "hillshade",
      source: "hills",
      maxzoom: 15,
      paint: {
        "hillshade-exaggeration": byZoom2(colors.hills.power),
        "hillshade-shadow-color": colors.hills.shadow,
        "hillshade-highlight-color": colors.hills.light,
        "hillshade-accent-color": "rgba(0,0,0,0)",
        "hillshade-illumination-direction": 315
      }
    });
  }
  area2("water", "water", notInTunnel, colors.water);
  layers.push({
    id: "river",
    type: "line",
    source: "osm",
    "source-layer": "waterway",
    minzoom: 8,
    filter: all(notInTunnel, ["!=", ["get", "intermittent"], 1]),
    paint: { "line-color": byZoom2(colors.water), "line-width": byZoom2({ 8: 0.4, 12: 0.9, 14: 1.6, 18: 8 }, 1.4) }
  });
  if (colors.runway) {
    const runwayOr = (runway, taxiway) => ["match", ["get", "class"], "runway", runway, taxiway];
    layers.push({
      id: "runway",
      type: "line",
      source: "osm",
      "source-layer": "aeroway",
      minzoom: 10,
      filter: isClass("runway", "taxiway"),
      paint: {
        "line-color": colors.runway,
        "line-width": byZoom2({ 10: 0.6, 13: runwayOr(5, 1.2), 16: runwayOr(40, 9) }, 1.6)
      }
    });
  }
  if (colors.building) {
    layers.push({
      id: "building",
      type: "fill",
      source: "osm",
      "source-layer": "building",
      minzoom: 14,
      paint: {
        "fill-color": byZoom2(colors.building),
        "fill-opacity": byZoom2(colors.buildingFade ?? { 14: 0, 14.6: 0.4, 15: 1 }),
        ...colors.buildingLine && { "fill-outline-color": colors.buildingLine }
      }
    });
  }
  return layers;
}
function busyStreets({ far, near, more = 1 }) {
  const strength = Object.fromEntries(
    Object.entries({ 14: 0.32, 15: 0.42, 16: 0.55, 17: 0.7 }).map(([zoom, v]) => [zoom, v * more])
  );
  const glow = (id, minzoom, maxzoom, color, opacity) => {
    const clear = color.replace("rgb(", "rgba(").replace(")", ",0)");
    return {
      id,
      type: "heatmap",
      source: "osm",
      "source-layer": "poi",
      minzoom,
      maxzoom,
      filter: isClass(...BUSY),
      paint: {
        "heatmap-weight": 1,
        "heatmap-intensity": byZoom2(strength),
        "heatmap-radius": byZoom2({ 14: 13, 15: 26, 16: 52, 17: 104, 18: 208 }, 2),
        "heatmap-opacity": opacity,
        "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, clear, 0.3, clear, 0.36, color, 1, color]
      }
    };
  };
  return [glow("busy", 13.5, 14.7, far, byZoom2({ 13.5: 0, 14: 1 })), glow("busy-near", 14.7, 24, near, 1)];
}
var ROADS = {
  motorway: { classes: ["motorway"], from: 5 },
  trunk: { classes: ["trunk"], from: 6 },
  primary: { classes: ["primary"], from: 8 },
  secondary: { classes: ["secondary"], from: 9 },
  tertiary: { classes: ["tertiary"], from: 10 },
  minor: { classes: ["minor", "busway"], from: 11.5 },
  service: { classes: ["service", "track"], from: 14.5 }
};
var HAS_RAMPS = ["motorway", "trunk", "primary"];
var ROUND = { "line-cap": "round", "line-join": "round" };
function roads({ colors }) {
  const layers = [];
  const line = (id, filter, paint, { minzoom, layout } = {}) => layers.push({
    id,
    type: "line",
    source: "osm",
    "source-layer": "transportation",
    minzoom,
    filter,
    ...layout && { layout },
    paint
  });
  const widths2 = colors.widths ?? ROAD_WIDTHS;
  const width = (kind, extra = 0) => {
    const at = (px) => HAS_RAMPS.includes(kind) ? ["case", ["==", ["get", "ramp"], 1], px * 0.6 + extra, px + extra] : px + extra;
    return byZoom2(Object.fromEntries(Object.entries(widths2[kind]).map(([zoom, px]) => [zoom, at(px)])));
  };
  if (colors.path) {
    const paint = {
      "line-color": byZoom2(colors.path),
      "line-width": byZoom2(ROAD_WIDTHS.path),
      "line-opacity": byZoom2({ 13.5: 0, 14.2: 1 })
    };
    line("path", all(isClass("path"), notInTunnel, not(isSubclass("platform"))), paint, {
      minzoom: 13.5,
      layout: ROUND
    });
  }
  if (colors.rail) {
    const paint = { "line-color": byZoom2(colors.rail), "line-width": byZoom2({ 11: 0.4, 14: 1.1, 17: 2.4 }) };
    line("rail", all(isClass("rail", "transit"), notInTunnel, not(isSubclass("subway"))), paint, { minzoom: 11 });
  }
  const kinds = Object.keys(colors.roads);
  for (const kind of kinds) {
    const { edge, edgeFrom } = colors.roads[kind];
    if (!edge) continue;
    const paint = { "line-color": byZoom2(edge), "line-width": width(kind, colors.edge ?? 1.2) };
    const minzoom = edgeFrom ?? Math.max(ROADS[kind].from, 12);
    line(`${kind}-edge`, all(isClass(...ROADS[kind].classes), notInTunnel), paint, { minzoom, layout: ROUND });
  }
  for (const kind of kinds) {
    const paint = { "line-color": byZoom2(colors.roads[kind].fill), "line-width": width(kind) };
    line(kind, all(isClass(...ROADS[kind].classes), notInTunnel), paint, { minzoom: ROADS[kind].from, layout: ROUND });
  }
  if (colors.ferry) {
    const paint = {
      "line-color": colors.ferry,
      "line-width": colors.ferryWidth ?? 0.45,
      "line-opacity": 0.6,
      ...colors.ferryDash && { "line-dasharray": colors.ferryDash }
    };
    line("ferry", isClass("ferry"), paint, { minzoom: 6 });
  }
  return layers;
}
function borders({ colors }) {
  const layers = [];
  const onLand = ["!=", ["get", "maritime"], 1];
  if (colors.region) {
    layers.push({
      id: "region",
      type: "line",
      source: "osm",
      "source-layer": "boundary",
      minzoom: 4.6,
      // from farther away they would drown the borders of the countries
      maxzoom: 10,
      filter: all(["==", ["get", "admin_level"], 4], onLand),
      layout: ROUND,
      paint: { "line-color": colors.region, "line-width": 0.9 }
    });
  }
  if (colors.border) {
    layers.push({
      id: "border",
      type: "line",
      source: "osm",
      "source-layer": "boundary",
      filter: all(["==", ["get", "admin_level"], 2], onLand),
      layout: ROUND,
      paint: { "line-color": colors.border, "line-width": byZoom2({ 3: 0.7, 8: 1.6 }) }
    });
  }
  return layers;
}
var PLACES = [
  { classes: ["restaurant"], icon: "restaurant", group: "food" },
  { classes: ["fast_food"], icon: "fast-food", group: "food" },
  { classes: ["cafe"], icon: "cafe", group: "food" },
  { classes: ["bar", "beer"], icon: "bar", group: "food" },
  { classes: ["bakery"], icon: "bakery", group: "food" },
  { classes: ["ice_cream"], icon: "ice-cream", group: "food" },
  { classes: ["shop", "clothing_store", "gift", "music"], icon: "shop", group: "shop" },
  { classes: ["grocery"], icon: "grocery", group: "shop" },
  { classes: ["lodging"], icon: "lodging", group: "hotel" },
  { classes: ["museum", "art_gallery"], icon: "museum", group: "culture" },
  { classes: ["theatre"], icon: "theatre", group: "culture" },
  { classes: ["cinema"], icon: "cinema", group: "culture" },
  { classes: ["library"], icon: "library", group: "culture" },
  { classes: ["attraction", "castle", "monument", "historic"], icon: "star", group: "sight" },
  { classes: ["place_of_worship"], icon: "place-of-worship", group: "grey" },
  { classes: ["park", "garden", "dog_park"], icon: "park", group: "green" },
  { classes: ["stadium", "pitch", "sports_centre", "golf"], icon: "pitch", group: "green" },
  { classes: ["zoo", "aquarium"], icon: "zoo", group: "green" },
  { classes: ["hospital", "doctors", "clinic"], icon: "hospital", group: "health" },
  { classes: ["pharmacy"], icon: "pharmacy", group: "health" },
  { classes: ["railway"], icon: "rail", group: "transit" },
  { classes: ["bank"], icon: "bank", group: "grey" },
  { classes: ["post"], icon: "post", group: "grey" },
  { classes: ["school", "college", "university"], icon: "college", group: "grey" },
  { classes: ["fuel"], icon: "fuel", group: "grey" },
  { classes: ["townhall", "embassy", "police"], icon: "town-hall", group: "grey" },
  { classes: ["swimming_pool", "beach"], icon: "swimming", group: "transit" }
];
var MINOR = ["ruins", "viewpoint", "archaeological_site", "wayside_shrine", "clinic", "doctors", "library", "books"];
function labels({ colors, portable, font: font2, names }, places) {
  const layers = [];
  const ink = colors.text;
  const small = colors.capitals === false;
  const { quiet, dots } = colors;
  const halo = (width = 1.4, blur = 0.4) => ({
    "text-halo-color": ink.halo,
    "text-halo-width": width,
    "text-halo-blur": blur
  });
  const text = (id, sourceLayer, { minzoom, maxzoom, filter }, layout, paint) => layers.push({
    id,
    type: "symbol",
    source: "osm",
    "source-layer": sourceLayer,
    ...minzoom && { minzoom },
    ...maxzoom && { maxzoom },
    filter,
    layout: { "text-field": names.title, ...layout },
    paint
  });
  if (colors.arrows) {
    layers.push({
      id: "one-way",
      type: "symbol",
      source: "osm",
      "source-layer": "transportation",
      minzoom: 14,
      filter: all(
        ["has", "oneway"],
        ["!=", ["get", "oneway"], 0],
        isClass("primary", "secondary", "tertiary", "minor", "trunk")
      ),
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": byZoom2({ 14: 110, 16: 190 }),
        "icon-image": `arrow|${colors.arrows}`,
        "icon-rotate": ["case", ["==", ["get", "oneway"], -1], 180, 0],
        "icon-size": byZoom2({ 14: 0.62, 17: 1 }),
        "icon-padding": byZoom2({ 14: 2, 16: 6 })
      }
    });
  }
  if (ink.water) {
    text(
      "water-name",
      "water_name",
      { maxzoom: 13, filter: ["==", ["geometry-type"], "Point"] },
      {
        "text-field": names.plain,
        "text-font": quiet ? font2.regular : font2.italic,
        "text-size": byZoom2({ 4: 11, 12: 12.5 }),
        "text-letter-spacing": 0.04,
        "text-max-width": 5
      },
      { "text-color": ink.water }
    );
  }
  if (ink.street) {
    const street = (id, minzoom, classes, stack2, size2, color, spacing2) => text(
      id,
      "transportation_name",
      { minzoom, filter: isClass(...classes) },
      {
        "text-field": names.everyday.title,
        "symbol-placement": "line",
        "text-font": stack2,
        "text-size": byZoom2(size2),
        "text-letter-spacing": small ? 0 : 0.06,
        "symbol-spacing": byZoom2(spacing2),
        "text-max-angle": 32,
        "text-padding": 3
      },
      { "text-color": color, ...halo(1.6, 0.2) }
    );
    if (!quiet) {
      const size2 = small ? { 14: 10.4, 16: 12, 18: 14 } : { 14: 8.4, 16: 10, 18: 12 };
      const stack2 = small ? font2.regular : font2.medium;
      street("street-small", 14, ["minor", "service", "track", "path"], stack2, size2, ink.street, { 14: 190, 16: 260 });
    }
    const middle2 = small ? { 13.6: 11, 16: 12.6, 18: 15 } : { 13.6: 9.4, 16: 10.6, 18: 13 };
    street("street-mid", quiet ? 15 : 13.6, ["secondary", "tertiary"], font2.medium, middle2, ink.street, 300);
    const large = small ? { 12: 10.6, 16: 13.4, 18: 16 } : { 12: 9.8, 16: 11.6, 18: 14 };
    const stack = small ? font2.medium : font2.semibold;
    street(
      "street-big",
      quiet ? 14 : 12,
      ["motorway", "trunk", "primary"],
      stack,
      large,
      ink.streetBig ?? ink.street,
      340
    );
  }
  if (colors.signs) {
    const sign = (id, classes, image) => text(
      id,
      "transportation_name",
      {
        minzoom: 6,
        maxzoom: 16,
        filter: all(isClass(...classes), ["has", "ref"], ["<=", ["length", ["get", "ref"]], 5])
      },
      {
        "text-field": ["get", "ref"],
        "text-font": font2.bold,
        "text-size": 9.5,
        "icon-image": `sign|${image}`,
        "icon-text-fit": "both",
        "icon-text-fit-padding": [2.5, 4.5, 2.5, 4.5],
        "symbol-placement": "line",
        "symbol-spacing": 520,
        "text-rotation-alignment": "viewport",
        "icon-rotation-alignment": "viewport",
        "text-padding": 30
      },
      { "text-color": "#ffffff" }
    );
    sign("sign-motorway", ["motorway"], colors.signs.motorway);
    sign("sign-road", ["trunk", "primary"], colors.signs.road);
  }
  if (places && colors.pins) placePins(text, { colors, portable, font: font2, names, halo });
  const districtSize = small ? { 12: 10.5, 14: 12.5, 16: 14 } : { 12: 11.5, 14: 14.5, 16: 16 };
  text(
    "district",
    "place",
    {
      minzoom: 11.8,
      maxzoom: 16.6,
      filter: isClass(...quiet ? ["suburb", "quarter"] : ["neighbourhood", "quarter", "suburb"])
    },
    {
      "text-field": colors.districtCaps ? names.withLocal(names.everyday.capitals, names.capitals(names.local)) : names.everyday.title,
      "text-font": small ? font2.medium : font2.narrow,
      "text-size": byZoom2(districtSize),
      "text-letter-spacing": colors.districtCaps ? 0.1 : small ? 0.01 : 0.035,
      "text-max-width": 7,
      "text-line-height": 1.02,
      "symbol-sort-key": ["get", "rank"],
      "text-padding": byZoom2({ 12: 16, 15: 6 })
    },
    { "text-color": ink.district ?? ink.town, ...halo(1.5, 0.4) }
  );
  text(
    "island",
    "place",
    { minzoom: 8, maxzoom: 15, filter: isClass("island", "islet") },
    { "text-field": names.plain, "text-font": font2.italic, "text-size": 12.5, "text-max-width": 7 },
    { "text-color": ink.district ?? ink.town, ...halo() }
  );
  text(
    "village",
    "place",
    { minzoom: quiet ? 13 : 10.5, maxzoom: 15, filter: isClass(...quiet ? ["village"] : ["village", "hamlet"]) },
    {
      "text-field": names.plain,
      "text-font": font2.semibold,
      "text-size": byZoom2({ 10: 11.5, 14: 14 }),
      "text-max-width": 7
    },
    { "text-color": ink.town, ...halo() }
  );
  const byRank = (...steps) => ["step", ["get", "rank"], ...steps];
  const spacing = dots && { "text-letter-spacing": 0.02 };
  const besideDot = (id, kind, size2, color) => text(
    id,
    "place",
    { minzoom: 4, maxzoom: 8, filter: isClass(kind) },
    {
      "text-field": names.plain,
      "icon-image": byRank(`dot|${ink.city}|ring`, 7, `dot|${ink.city}|full`),
      "icon-size": byZoom2({ 4: 0.8, 8: 1 }),
      "text-font": font2.semibold,
      "text-size": byZoom2(size2),
      ...beside(["bottom-left", "bottom-right", "top-left", "top-right"], 0.22, portable),
      "text-letter-spacing": 0.02,
      "text-max-width": 8,
      "symbol-sort-key": ["get", "rank"],
      "icon-padding": 0,
      "text-padding": 1
    },
    { "text-color": color, ...halo(1.3, 0.3) }
  );
  if (dots) besideDot("town-dot", "town", { 5: 10, 8: 12 }, ink.town);
  const suburbFromFar = all(isClass("suburb"), ["<", ["zoom"], 11.8]);
  text(
    "town",
    "place",
    {
      minzoom: dots ? 8 : 7.5,
      maxzoom: 14,
      filter: colors.suburbsAsTowns ? ["any", isClass("town"), suburbFromFar] : isClass("town")
    },
    {
      "text-field": names.plain,
      "text-font": font2.semibold,
      "text-size": byZoom2({ 8: 11.5, 11: byRank(17, 11, 15.5, 13, 13), 13: 18 }),
      "text-max-width": 7,
      "symbol-sort-key": ["get", "rank"],
      "text-padding": 6,
      ...spacing
    },
    { "text-color": ink.town, ...halo() }
  );
  if (dots) besideDot("city-dot", "city", { 4: byRank(13, 4, 12, 8, 10), 8: byRank(18, 5, 15, 9, 13) }, ink.city);
  text(
    "city",
    "place",
    { minzoom: dots ? 8 : 3.5, maxzoom: 12, filter: isClass("city") },
    {
      "text-field": names.plain,
      "text-font": font2.semibold,
      "text-size": byZoom2({ 4: byRank(14, 4, 12, 8, 10.5), 8: byRank(21, 5, 16, 9, 13), 11: byRank(25, 5, 19, 9, 16) }),
      "text-max-width": 7,
      "symbol-sort-key": ["get", "rank"],
      ...spacing
    },
    { "text-color": ink.city, ...halo(1.8, 0.5) }
  );
  text(
    "country",
    "place",
    { maxzoom: 6.8, filter: isClass("country") },
    {
      "text-field": ink.country ? names.title : names.plain,
      "text-font": font2.bold,
      "text-size": byZoom2({ 2: 10, 6: 14 }),
      "text-max-width": 7,
      ...ink.country && { "text-letter-spacing": 0.08 }
    },
    { "text-color": ink.country ?? ink.city, ...halo(1.2, 0.4) }
  );
  return layers;
}
function beside(sides, away, portable) {
  const [x, y] = sides[0] === "left" ? [away, 0] : [away * 0.7, away * -0.7];
  return {
    "text-variable-anchor": sides,
    "text-radial-offset": away,
    "text-justify": "auto",
    ...portable && { "text-anchor": sides[0], "text-offset": [Number(x.toFixed(3)), Number(y.toFixed(3))] }
  };
}
function placePins(text, { colors, portable, font: font2, names, halo }) {
  const { drop, icon, text: ink } = colors.pins;
  const perClass = (key, rest) => [
    "match",
    ["get", "class"],
    ...PLACES.flatMap((place) => [place.classes, place[key]]),
    rest
  ];
  const group = perClass("group", "grey");
  const perGroup = (values, rest) => ["match", group, ...Object.entries(values).flat(), rest];
  const color = ({ grey, ...others }) => perGroup(others, grey);
  const known2 = (limit2) => ["case", isSubclass(...MINOR), 0, limit2];
  const far = { sight: 4, transit: 9, culture: 9, green: 9, hotel: 2, health: 1, food: 1, shop: 1 };
  const near = { sight: 5, transit: 60, culture: 40, green: 40, hotel: 7, food: 9, shop: 6, health: 3 };
  const close = { sight: 8, food: 60, shop: 45, health: 25, grey: 12 };
  const limit = [
    ...["step", ["zoom"], known2(perGroup(far, 0))],
    ...[15, known2(perGroup(near, 1)), 16, known2(perGroup(close, 200)), 17, known2(9999), 17.7, 9999]
  ];
  const order = { sight: 0, transit: 6, culture: 14, green: 12, hotel: 30, food: 24, shop: 30, health: 44 };
  text(
    "place-pins",
    "poi",
    {
      minzoom: 13.8,
      filter: all(
        isClass(...PLACES.flatMap((place) => place.classes)),
        ["has", "name"],
        ["<=", ["get", "rank"], limit]
      )
    },
    {
      "text-field": names.withLocal(names.everyday.plain, names.local),
      "icon-image": ["concat", drop ? "drop|" : "pin|", perClass("icon", "dot"), "|", color(icon)],
      "icon-size": byZoom2(drop ? { 14: 0.86, 17: 1 } : { 14: 0.74, 17: 0.92 }),
      "text-font": drop ? font2.regular : font2.bold,
      "text-size": byZoom2(drop ? { 14: 12.6, 17: 14 } : { 14: 10.8, 17: 12 }),
      ...beside(["left", "right"], drop ? 1.02 : 0.92, portable),
      "text-max-width": 8,
      "text-line-height": 1.06,
      "text-letter-spacing": 0.01,
      "symbol-sort-key": ["+", perGroup(order, 60), ["get", "rank"]],
      "icon-padding": 4
    },
    { "text-color": color(ink), ...halo(1.5, 0.3) }
  );
}

// src/map.js
var DEFAULTS3 = {
  look: "cupertino",
  theme: "auto",
  lang: "en",
  places: true,
  landmarks: void 0,
  // all looks but the minimal one have them
  buildings: true,
  tiles: void 0,
  evenDrag: true
  // the ground follows the hand as on Apple Maps
};
var settingsOf = /* @__PURE__ */ new WeakMap();
var partsOf = /* @__PURE__ */ new WeakMap();
function createMap(library, options = {}) {
  const MapClass = library.Map ?? library;
  const [own, rest] = split(options);
  const [major, minor] = versionOf(MapClass);
  makeSteady(library);
  const map = new MapClass({
    ...major > 1 && { maxPitch: 68 },
    // from 69 on the horizon comes into the picture, with nothing above it
    canvasContextAttributes: { antialias: true },
    // smooth edges for the models
    antialias: true,
    // the same for MapLibre GL JS 4
    attributionControl: { compact: true },
    // as in MapLibre GL JS, but without its own name before the credits
    ...rest
  });
  addIcons(map);
  askAgain(map);
  if (own.evenDrag ?? DEFAULTS3.evenDrag) evenDrag(map);
  if (rest.trackResize !== false) fillBox(map);
  const canUseDeviceFonts = major > 5 || major === 5 && minor >= 20;
  const settings = { ...DEFAULTS3, ...own, library, fonts: canUseDeviceFonts ? "device" : "noto" };
  settingsOf.set(map, settings);
  partsOf.set(map, /* @__PURE__ */ new Map());
  apply(map, settings);
  const device = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
  const follow = () => settings.theme === "auto" && apply(map, settings);
  device?.addEventListener("change", follow);
  map.on("remove", () => {
    device?.removeEventListener("change", follow);
    settingsOf.delete(map);
  });
  return map;
}
function fillBox(map) {
  const box = map.getContainer();
  const first = new ResizeObserver(() => {
    if (!box.clientWidth || !box.clientHeight) return;
    first.disconnect();
    const canvas2 = map.getCanvas();
    if (canvas2.clientWidth !== box.clientWidth || canvas2.clientHeight !== box.clientHeight) map.resize();
  });
  first.observe(box);
  map.on("remove", () => first.disconnect());
}
function setLook(map, options) {
  const settings = settingsOf.get(map);
  if (!settings) throw new Error("setLook needs a map made with createMap");
  apply(map, Object.assign(settings, split(options)[0]));
}
async function apply(map, settings) {
  const { look, lang, places, landmarks, buildings, tiles, fonts } = settings;
  const theme = settings.theme === "auto" ? deviceTheme() : settings.theme;
  const next = style(look, { theme, lang, places, tiles, fonts, sprite: false });
  const { osm, hills } = next.sources;
  if (hills) hills.attribution = `${osm.attribution} ${hills.attribution}`;
  const colors = typeof look === "string" ? looks[look][theme] : look;
  const letters = lettersOfPage(colors);
  if (letters) {
    const turn = settings.turn = (settings.turn ?? 0) + 1;
    await letters;
    if (turn !== settings.turn || !settingsOf.has(map)) return;
  }
  toggle(map, addLandmarks, landmarks ?? look !== "minimal");
  toggle(map, addBuildings, buildings && { library: settings.library, ...buildings });
  toggle(map, addPlaces, (places === "signs" || places.as === "signs") && !colors.pins?.drop && places);
  keepBuildings(map, next);
  keepPlaces(map, next);
  map.setStyle(next, {
    diff: fonts === "device" && styleReady(map),
    // newer versions change only what differs, without a flash
    validate: typeof look !== "string"
    // our own looks are known to be right, and the check takes time at every start
  });
}
function lettersOfPage({ font: font2 = [] }) {
  const fonts = globalThis.document?.fonts;
  const wanted = font2.flatMap((family) => [400, 500, 600, 700].map((weight) => `${weight} 16px "${family}"`));
  const missing = wanted.filter((each) => fonts && !fonts.check(each));
  if (!missing.length) return null;
  const patience = new Promise((done) => setTimeout(done, 3e3));
  return Promise.race([Promise.allSettled(missing.map((each) => fonts.load(each))), patience]);
}
function toggle(map, add, wanted) {
  const parts = partsOf.get(map);
  if (wanted) parts.set(add, add(map, typeof wanted === "object" ? wanted : {}));
  else parts.get(add)?.remove();
  if (!wanted) parts.delete(add);
}
var deviceTheme = () => globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
function split(options) {
  const own = {};
  const rest = {};
  for (const [key, value] of Object.entries(options)) (key in DEFAULTS3 ? own : rest)[key] = value;
  return [own, rest];
}
var versionOf = (MapClass) => String(MapClass.prototype.version ?? "0.0").split(".").map(Number);
export {
  addBuildings,
  addIcons,
  addLandmarks,
  addPlaces,
  createMap,
  evenDrag,
  looks,
  setLook,
  style
};
