// The map page (#/map, #/map/<place id>): where the family lived, married and
// worked. Places come from tree.json's places[]; what happened at each is the
// timeline's entries grouped by place (timeline.js). Drawn with Leaflet
// (vendored in site/vendor/leaflet, loaded only on this page; the single file
// carries it inline). Tiles come from OpenStreetMap when online; with no tiles
// (offline, blocked, or the single offline file) the same numbered markers and
// names are drawn on a plain background, and the list below always works.

import { formatDate, smartQuotes } from './model.js';
import { esc, html, plural, raw, ratingFor, reducedMotion, sideFilter } from './ui.js';
import { placesWithEntries, lineIds } from './timeline.js';
import { PRECISION_WORDS } from './places.js';
import { entrySentence } from './timeline-view.js';
import { GLOBE, worldCaption } from './world-view.js';

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
// The Dublin preset: places inside this box (Lusk, to the north, is left out so the cluster fills the map).
const DUBLIN_BOX = { south: 53.2, north: 53.42, west: -6.42, east: -6.05 };
const MARKER = 30;      // marker diameter in pixels
const GROUP_OVER = 8;   // more markers than this crowded together become one "N places" marker
const POPUP_MAX = 6;

const lngOf = (p) => (p.lng ?? p.lon);
const shortName = (name) => smartQuotes(String(name).split(',')[0]);

function yearsText(x) {
  if (x.first == null) return 'Family memory';
  return x.first === x.last ? String(x.first) : `${x.first}–${x.last}`;
}

function eventRow(app, e) {
  return html`<li class="mp-ev${e.candidate ? ' is-candidate' : ''}">
    <span class="mp-ev-when">${e.date ? formatDate(e.date) : 'Undated'}</span>
    <span class="mp-ev-what">${raw(entrySentence(app, e))}</span>
    ${e.rating ? html`<span class="mp-ev-rating">${ratingFor(app, e.rating, e.sources)}</span>` : html`<span class="mp-ev-rating"><span class="tl-tag">In Ireland</span></span>`}
  </li>`;
}

export function mapPlaces(app) {
  const ids = lineIds(app.model, app.viewerId);
  return placesWithEntries(app.entries || app.timeline || []).map((x) => ({
    ...x,
    line: x.entries.some((e) => e.people.some((id) => ids.has(id))),
    onlyUncertain: x.entries.every((e) => e.candidate),
  }));
}

export function renderMap(app) {
  const places = mapPlaces(app);
  const years = places.map((x) => x.first).filter((y) => y != null);
  const min = years.length ? Math.floor(Math.min(...years) / 10) * 10 : 1800;
  const max = new Date().getFullYear();
  const first = places[0];
  const items = places.map((x) => html`<li class="map-item${x.line ? ' is-line' : ''}" id="mp-${x.place.id}" data-place="${x.place.id}" data-first="${x.first ?? ''}">
    <button type="button" class="map-item-btn" aria-expanded="false" aria-controls="mpd-${x.place.id}" data-select="${x.place.id}">
      <span class="pm-num${x.line ? ' is-line' : ''}${x.onlyUncertain ? ' is-uncertain' : ''}" aria-hidden="true">${x.n}</span>
      <span class="map-item-main">
        <span class="map-item-name">${smartQuotes(x.place.name)}</span>
        <span class="map-item-meta">${[x.place.modern ? `now ${smartQuotes(x.place.modern)}` : '', yearsText(x), plural(x.entries.length, 'event')].filter(Boolean).join(' · ')}${x.line ? html`<span class="map-item-line"> · your line</span>` : ''}</span>
      </span>
      <span class="chev" aria-hidden="true"></span>
    </button>
    <div class="map-item-detail" id="mpd-${x.place.id}" hidden>
      <p class="map-item-precision">${PRECISION_WORDS[x.place.precision] || ''}${x.place.note ? html`. ${smartQuotes(x.place.note)}` : ''}</p>
      <ol class="mp-evs">${x.entries.map((e) => eventRow(app, e))}</ol>
      <button type="button" class="btn btn-quiet map-show" data-show-on-map="${x.place.id}">Show on the map</button>
    </div>
  </li>`);
  return html`<div class="page map-page" data-person-sheet>
    <div class="map-head">
      <p class="eyebrow">Map</p>
      <h1 tabindex="-1">Where the family lived</h1>
      <p class="lede map-lede">${plural(places.length, 'place')} where the family lived, married and worked${first ? `, numbered in the order they first appear, from ${shortName(first.place.name)}${first.first ? ` in ${first.first}` : ''}` : ''}.<span class="map-lede-more"> Choose a place on the map or in the list to see what happened there.</span></p>
      <div class="map-tools">
        ${sideFilter(app)}
        <div class="seg map-presets" role="group" aria-label="Show on the map">
          <button type="button" data-preset="dublin" aria-pressed="true">Dublin</button>
          <button type="button" data-preset="all" aria-pressed="false">${places.some((x) => x.place.abroad) ? 'Ireland' : 'All places'}</button>
          ${places.some((x) => x.place.abroad) ? html`<button type="button" data-preset="world" aria-pressed="false">Further afield</button>` : ''}
        </div>
        <div class="map-years">
          <label for="map-year">Up to <output id="map-year-out" for="map-year">all years</output></label>
          <input type="range" id="map-year" min="${min}" max="${max}" step="1" value="${max}" aria-describedby="map-year-help">
          <button type="button" class="btn btn-quiet map-play" data-play aria-pressed="false">Play</button>
          <span class="visually-hidden" id="map-year-help">Places first recorded after this year fade out; places with something recorded in the ten years before it are ringed.</span>
        </div>
        ${app.world?.events.length ? html`<p class="map-world" id="map-world" hidden></p>` : ''}
      </div>
    </div>
    <div class="map-main">
      <div class="map-wrap">
        <div class="map-canvas" id="map-canvas" role="region" aria-label="Map of the family’s places. Tab to a numbered marker and press Enter, or use the list."></div>
        <p class="map-status" id="map-status" role="status"></p>
        <p class="map-legend"><span class="pm-num is-line" aria-hidden="true">1</span> your line was here <span class="pm-num" aria-hidden="true">2</span> other family <span class="pm-num is-uncertain" aria-hidden="true">3</span> only an uncertain record</p>
      </div>
      <div class="map-side">
        <h2 class="map-list-h">Places, in order of first appearance</h2>
        <ol class="map-list">${items}</ol>
      </div>
    </div>
  </div>`;
}

// ---------- Leaflet ----------

let leafletPromise = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;
  leafletPromise = new Promise((resolve, reject) => {
    if (!document.querySelector('link[data-leaflet]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'vendor/leaflet/leaflet.css';
      link.dataset.leaflet = '';
      // Before the app's stylesheet, so the app's rules win.
      document.head.insertBefore(link, document.querySelector('link[rel="stylesheet"]'));
    }
    const s = document.createElement('script');
    s.src = 'vendor/leaflet/leaflet.js';
    s.onload = () => (window.L ? resolve(window.L) : reject(new Error('Leaflet did not start')));
    s.onerror = () => { leafletPromise = null; reject(new Error('The map library could not be loaded')); };
    document.head.appendChild(s);
  });
  return leafletPromise;
}

// Push crowded markers apart (in screen pixels) so none overlap, keeping each near its true spot.
export function spreadPoints(points, gap = MARKER + 2, rounds = 80) {
  const pts = points.map((p) => ({ ...p, x: p.x, y: p.y }));
  for (let r = 0; r < rounds; r++) {
    let moved = false;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i]; const b = pts[j];
        let dx = b.x - a.x; let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d >= gap) continue;
        if (d < 0.01) { const ang = (j * 2.399963) % (2 * Math.PI); dx = Math.cos(ang); dy = Math.sin(ang); d = 1; }
        const push = (gap - d) / 2 + 0.01;
        const ux = dx / d; const uy = dy / d;
        if (a.fixed) { b.x += ux * push * 2; b.y += uy * push * 2; } else if (b.fixed) { a.x -= ux * push * 2; a.y -= uy * push * 2; } else {
          a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push;
        }
        moved = true;
      }
    }
    // A gentle pull home, except in the last rounds (so nothing ends up overlapping).
    if (r < rounds - 20) for (const p of pts) if (!p.fixed) { p.x += (p.ax - p.x) * 0.04; p.y += (p.ay - p.y) * 0.04; }
    if (!moved && r >= rounds - 20) break;
  }
  return pts;
}

// Single-linkage groups of points closer than `gap` pixels.
function crowds(points, gap) {
  const parent = points.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      if (Math.hypot(points[i].ax - points[j].ax, points[i].ay - points[j].ay) < gap) parent[find(i)] = find(j);
    }
  }
  const groups = new Map();
  points.forEach((p, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(p); });
  return [...groups.values()];
}

let measureCtx = null;
function textWidth(text) {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  measureCtx.font = '600 13.5px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  return measureCtx.measureText(text).width + 14;
}
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export class MapView {
  constructor(app, root, places) {
    this.app = app;
    this.root = root;
    this.places = places;
    this.byId = new Map(places.map((x) => [x.place.id, x]));
    this.selected = null;
    this.viewer = app.viewerId;
    this.year = null;
    this.timer = null;
    this.plain = false;
    this.wireList();
  }

  isConnected() { return this.root.isConnected; }

  status(text) { const s = this.root.querySelector('#map-status'); if (s) s.textContent = text; }

  async start(focusId) {
    let L;
    try { L = await loadLeaflet(); } catch (e) {
      this.root.classList.add('no-map');
      this.status('The map could not be drawn here. Every place is in the list, with what happened there.');
      if (focusId) this.expand(focusId, { scroll: true });
      return;
    }
    if (!this.root.isConnected) return;
    this.L = L;
    const canvas = this.root.querySelector('#map-canvas');
    const map = L.map(canvas, { zoomSnap: 1, zoomDelta: 1, // whole zoom levels: in-between ones leave hairline gaps between tiles
       minZoom: 2, maxZoom: 18, keyboard: true, attributionControl: true });
    this.map = map;
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    L.control.scale({ imperial: true, metric: true, position: 'bottomleft' }).addTo(map);
    map.createPane('leaders').style.zIndex = 450;
    map.createPane('labels').style.zIndex = 590;
    // A view first: layers added to a map with no view are only half added.
    // Places marked abroad (New York, say) are left out of the Ireland view and get a view of their own.
    const world = L.latLngBounds(this.places.map((x) => [x.place.lat, lngOf(x.place)]));
    const home = this.places.filter((x) => !x.place.abroad);
    const all = home.length ? L.latLngBounds(home.map((x) => [x.place.lat, lngOf(x.place)])) : world;
    const dub = this.places.filter((x) => x.place.lat > DUBLIN_BOX.south && x.place.lat < DUBLIN_BOX.north && lngOf(x.place) > DUBLIN_BOX.west && lngOf(x.place) < DUBLIN_BOX.east);
    this.bounds = { all, world, dublin: dub.length ? L.latLngBounds(dub.map((x) => [x.place.lat, lngOf(x.place)])) : all };
    map.fitBounds(this.bounds.dublin, { padding: [36, 36], animate: false });
    this.leaders = L.layerGroup().addTo(map);
    this.labels = L.layerGroup().addTo(map);
    this.groupLayer = L.layerGroup().addTo(map);

    const isFile = document.documentElement.dataset.build === 'file' || location.protocol === 'file:';
    if (isFile || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      this.goPlain(isFile
        ? 'This copy of the site works with no internet, so the map shows the places on their own, without streets. The website shows the full map.'
        : 'No internet connection, so the map shows the places on their own, without streets. The list has everything.');
    } else {
      let loaded = 0; let failed = 0;
      this.tiles = L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTRIBUTION });
      this.tiles.on('tileload', () => { loaded++; });
      this.tiles.on('tileerror', () => {
        failed++;
        if (!this.plain && failed >= 4 && loaded === 0) this.goPlain('The street map could not be loaded, so the places are shown on their own. The list has everything.');
      });
      this.tiles.addTo(map);
    }

    this.markers = new Map();
    // Popups keep clear of the zoom buttons, also on a phone-width map.
    const w = canvas.clientWidth || 600;
    const popW = Math.max(200, Math.min(340, w - 90));
    const popOpts = { maxWidth: popW, minWidth: Math.min(220, popW), autoPanPaddingTopLeft: [56, 24], autoPanPaddingBottomRight: [16, 24], className: 'mp-popup' };
    for (const x of this.places) {
      const p = x.place;
      const cls = ['pm', x.line ? 'is-line' : '', x.onlyUncertain ? 'is-uncertain' : ''].filter(Boolean).join(' ');
      const icon = L.divIcon({ className: cls, html: `<span class="pm-num">${x.n}</span>`, iconSize: [MARKER, MARKER], iconAnchor: [MARKER / 2, MARKER / 2], popupAnchor: [0, -MARKER / 2] });
      const m = L.marker([p.lat, lngOf(p)], { icon, keyboard: true, title: '', riseOnHover: true });
      m.on('add', () => {
        const el = m.getElement();
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', `${x.n}. ${p.name}. ${yearsText(x)}, ${plural(x.entries.length, 'event')}${x.line ? ', your line' : ''}`);
      });
      m.on('click', () => this.select(p.id, { from: 'map' }));
      m.bindPopup(() => this.popupHtml(x), popOpts);
      m.on('popupclose', () => { if (this.selected === p.id) this.mark(null); });
      m.addTo(map);
      this.markers.set(p.id, { m, x, latlng: L.latLng(p.lat, lngOf(p)) });
    }

    map.on('zoomend viewreset', () => this.layout());
    map.on('resize', () => this.layout());
    this.layout();
    if (focusId && this.byId.has(focusId)) this.select(focusId, { from: 'route' });
  }

  goPlain(message) {
    this.plain = true;
    if (this.tiles) { this.tiles.off(); this.map.removeLayer(this.tiles); this.tiles = null; }
    this.root.querySelector('#map-canvas').classList.add('is-plain');
    this.status(message);
    this.layout();
  }

  preset(which, { animate = !reducedMotion() } = {}) {
    if (!this.map) return;
    for (const b of this.root.querySelectorAll('[data-preset]')) b.setAttribute('aria-pressed', String(b.dataset.preset === which));
    this.map.fitBounds(this.bounds[which], { padding: [36, 36], animate });
  }

  popupHtml(x) {
    const p = x.place;
    const shown = x.entries.slice(0, POPUP_MAX);
    const more = x.entries.length - shown.length;
    return html`<div class="mp-pop" data-person-sheet>
      <p class="mp-pop-n">Place ${x.n}</p>
      <h3 class="mp-pop-name">${smartQuotes(p.name)}</h3>
      ${p.modern ? html`<p class="mp-pop-modern">Now ${smartQuotes(p.modern)}</p>` : ''}
      <p class="mp-pop-precision">${PRECISION_WORDS[p.precision] || ''}</p>
      <ol class="mp-evs">${shown.map((e) => eventRow(this.app, e))}</ol>
      ${more > 0 ? html`<button type="button" class="mp-more" data-more="${p.id}">${plural(more, 'more event')} in the list</button>` : ''}
    </div>`.__raw;
  }

  // Crowded markers: group big crowds, spread the rest, draw lines back to the true spots, place labels.
  layout() {
    const { map, L } = this;
    if (!map || !this.markers) return;
    this.leaders.clearLayers();
    this.labels.clearLayers();
    this.groupLayer.clearLayers();
    const items = [...this.markers.values()].filter((it) => !it.hiddenByYear);
    const pts = items.map((it) => { const pt = map.latLngToLayerPoint(it.latlng); return { it, ax: pt.x, ay: pt.y, x: pt.x, y: pt.y }; });
    const free = [];
    const fixed = [];
    for (const crowd of crowds(pts, MARKER)) {
      if (crowd.length > GROUP_OVER) {
        const cx = crowd.reduce((s, p) => s + p.ax, 0) / crowd.length;
        const cy = crowd.reduce((s, p) => s + p.ay, 0) / crowd.length;
        const bounds = L.latLngBounds(crowd.map((p) => p.it.latlng));
        const g = L.marker(map.layerPointToLatLng([cx, cy]), {
          icon: L.divIcon({ className: 'pm-group', html: `<span>${crowd.length}<small>places</small></span>`, iconSize: [52, 52], iconAnchor: [26, 26] }),
          keyboard: true,
        });
        g.on('add', () => { const el = g.getElement(); el.setAttribute('role', 'button'); el.setAttribute('aria-label', `${crowd.length} places close together. Zoom in to see them.`); });
        g.on('click', () => map.fitBounds(bounds, { padding: [48, 48], animate: !reducedMotion() }));
        g.addTo(this.groupLayer);
        fixed.push({ ax: cx, ay: cy, x: cx, y: cy, fixed: true, w: 52 });
        for (const p of crowd) { if (map.hasLayer(p.it.m)) map.removeLayer(p.it.m); p.it.grouped = true; }
      } else {
        for (const p of crowd) { p.it.grouped = false; if (!map.hasLayer(p.it.m)) p.it.m.addTo(map); free.push(p); }
      }
    }
    const spread = spreadPoints([...free, ...fixed], MARKER + 2);
    const boxes = [];
    for (const s of spread) {
      if (s.fixed) { boxes.push({ x: s.x - 26, y: s.y - 26, w: 52, h: 52 }); continue; }
      const { it } = s;
      it.m.setLatLng(map.layerPointToLatLng([s.x, s.y]));
      boxes.push({ x: s.x - MARKER / 2, y: s.y - MARKER / 2, w: MARKER, h: MARKER });
      if (Math.hypot(s.x - s.ax, s.y - s.ay) > 4) {
        L.polyline([it.latlng, map.layerPointToLatLng([s.x, s.y])], { pane: 'leaders', className: 'pm-leader', interactive: false, weight: 1.5 }).addTo(this.leaders);
        L.circleMarker(it.latlng, { pane: 'leaders', className: 'pm-true', radius: 3, interactive: false, weight: 1.5 }).addTo(this.leaders);
      }
    }
    // Labels: the busiest places first; each takes the first side that is free, or none.
    const order = spread.filter((s) => !s.fixed).sort((a, b) => b.it.x.entries.length - a.it.x.entries.length);
    const size = map.getSize();
    const origin = map.containerPointToLayerPoint([0, 0]);
    for (const s of order) {
      const text = shortName(s.it.x.place.name);
      const w = textWidth(text);
      const h = 22;
      const r = MARKER / 2 + 3;
      const sides = [
        { x: s.x + r, y: s.y - h / 2, ax: -r, ay: h / 2 },
        { x: s.x - r - w, y: s.y - h / 2, ax: w + r, ay: h / 2 },
        { x: s.x - w / 2, y: s.y + r, ax: w / 2, ay: -r },
        { x: s.x - w / 2, y: s.y - r - h, ax: w / 2, ay: h + r },
      ];
      const fit = sides.find((b) => {
        const box = { x: b.x, y: b.y, w, h };
        const inView = box.x > origin.x && box.y > origin.y && box.x + w < origin.x + size.x && box.y + h < origin.y + size.y;
        return inView && !boxes.some((o) => overlaps(box, o));
      });
      if (!fit) continue;
      boxes.push({ x: fit.x, y: fit.y, w, h });
      L.marker(map.layerPointToLatLng([s.x, s.y]), {
        pane: 'labels', interactive: false, keyboard: false,
        icon: L.divIcon({ className: `pm-label${s.it.x.line ? ' is-line' : ''}`, html: esc(text), iconSize: [w, h], iconAnchor: [fit.ax, fit.ay] }),
      }).addTo(this.labels);
    }
    this.applyYear();
  }

  // Highlight one marker and its list row.
  mark(id) {
    for (const [pid, it] of this.markers || []) it.m.getElement()?.classList.toggle('is-active', pid === id);
    for (const li of this.root.querySelectorAll('.map-item')) li.classList.toggle('is-active', li.dataset.place === id);
  }

  expand(id, { scroll = false } = {}) {
    for (const li of this.root.querySelectorAll('.map-item')) {
      const open = li.dataset.place === id;
      li.querySelector('.map-item-btn').setAttribute('aria-expanded', String(open));
      li.querySelector('.map-item-detail').hidden = !open;
    }
    if (scroll) this.root.querySelector(`#mp-${CSS.escape(id)}`)?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  select(id, { from = 'list' } = {}) {
    const it = this.markers?.get(id);
    this.selected = id;
    this.expand(id, { scroll: from === 'map' && this.sideBySide() });
    if (history.replaceState && location.hash !== `#/map/${id}`) history.replaceState(null, '', `#/map/${encodeURIComponent(id)}`);
    if (!it) return;
    const { map } = this;
    if (from !== 'map') {
      const zoom = Math.max(map.getZoom(), 14);
      map.setView(it.latlng, zoom, { animate: !reducedMotion() && from !== 'route' });
      // The marker may have moved when the zoom re-spread the crowd: open once it settles.
      const openIt = () => { if (it.grouped) return; it.m.openPopup(); this.mark(id); };
      if (from === 'route' || map.getZoom() === zoom) setTimeout(openIt, 0); else map.once('moveend', openIt);
    } else {
      this.mark(id);
    }
  }

  sideBySide() { return typeof matchMedia === 'function' && matchMedia('(min-width: 980px)').matches; }

  focusMarker(id) {
    const it = this.markers?.get(id);
    if (!it) return;
    const canvas = this.root.querySelector('#map-canvas');
    canvas.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
    this.select(id, { from: 'list' });
    setTimeout(() => it.m.getElement()?.focus({ preventScroll: true }), reducedMotion() ? 0 : 450);
  }

  // The year slider: places first recorded after the year fade out; places with
  // something in the ten years up to it are ringed.
  setYear(y) {
    const input = this.root.querySelector('#map-year');
    const max = Number(input.max);
    this.year = y >= max ? null : y;
    input.value = String(y);
    const out = this.root.querySelector('#map-year-out');
    let recent = 0; let shown = 0;
    for (const x of this.places) {
      const on = this.year == null || (x.first != null && x.first <= this.year);
      const now = this.year != null && x.entries.some((e) => e.year != null && e.year <= this.year && e.year > this.year - 10);
      if (on) shown++;
      if (now) recent++;
      const li = this.root.querySelector(`#mp-${CSS.escape(x.place.id)}`);
      li?.classList.toggle('is-later', !on);
      li?.classList.toggle('is-now', now);
    }
    out.textContent = this.year == null ? 'all years' : String(this.year);
    this.worldCaption();
    input.setAttribute('aria-valuetext', this.year == null ? 'All years' : `Up to ${this.year}: ${plural(shown, 'place')}, ${recent} with something in the ten years before`);
    this.applyYear();
  }

  // One quiet line under the slider: that year's world event, or the latest in the ten years before.
  worldCaption() {
    const el = this.root.querySelector('#map-world');
    if (!el) return;
    const c = worldCaption(this.app, this.year);
    el.hidden = !c;
    if (!c) { el.textContent = ''; return; }
    el.innerHTML = html`<button type="button" class="map-world-btn" data-world-year="${c.year}">${raw(GLOBE)}<span class="map-world-y">${c.year}</span> ${smartQuotes(c.event.title)}${c.count > 1 ? html`<span class="map-world-more"> and ${c.count - 1} more</span>` : ''}</button>`.__raw;
  }

  applyYear() {
    for (const [, it] of this.markers || []) {
      const x = it.x;
      const on = this.year == null || (x.first != null && x.first <= this.year);
      const now = this.year != null && x.entries.some((e) => e.year != null && e.year <= this.year && e.year > this.year - 10);
      const el = it.m.getElement();
      if (!el) continue;
      el.classList.toggle('is-later', !on);
      el.classList.toggle('is-now', now);
      el.setAttribute('tabindex', on ? '0' : '-1');
      el.setAttribute('aria-hidden', on ? 'false' : 'true');
    }
  }

  play() {
    const btn = this.root.querySelector('[data-play]');
    if (this.timer) { this.stop(); return; }
    const input = this.root.querySelector('#map-year');
    const start = Number(input.min) + 9;
    const max = Number(input.max);
    let y = this.year == null || this.year >= max - 1 ? start : this.year + 10;
    btn.setAttribute('aria-pressed', 'true');
    btn.textContent = 'Pause';
    const step = () => {
      if (!this.root.isConnected) { this.stop(); return; }
      this.setYear(Math.min(y, max));
      if (y >= max) { this.stop(); return; }
      y += 10;
    };
    step();
    this.timer = setInterval(step, 1400);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    const btn = this.root.querySelector('[data-play]');
    if (btn) { btn.setAttribute('aria-pressed', 'false'); btn.textContent = 'Play'; }
  }

  wireList() {
    this.root.addEventListener('click', (e) => {
      const sel = e.target.closest('[data-select]');
      if (sel) {
        const id = sel.dataset.select;
        const open = sel.getAttribute('aria-expanded') === 'true';
        if (open && this.selected === id) { this.expand(null); this.selected = null; this.mark(null); this.map?.closePopup(); return; }
        this.select(id, { from: 'list' });
        return;
      }
      const show = e.target.closest('[data-show-on-map]');
      if (show) { this.focusMarker(show.dataset.showOnMap); return; }
      const preset = e.target.closest('[data-preset]');
      if (preset) { this.preset(preset.dataset.preset); return; }
      const more = e.target.closest('[data-more]');
      if (more) { this.map?.closePopup(); this.expand(more.dataset.more, { scroll: true }); this.root.querySelector(`#mp-${CSS.escape(more.dataset.more)} .map-item-btn`)?.focus({ preventScroll: true }); return; }
      if (e.target.closest('[data-play]')) this.play();
    });
    this.root.addEventListener('input', (e) => {
      if (e.target.id === 'map-year') { this.stop(); this.setYear(Number(e.target.value)); }
    });
  }

  focus(id) {
    if (!id) return;
    if (this.map) this.select(id, { from: 'list' }); else this.expand(id, { scroll: true });
  }

  destroy() {
    this.stop();
    this.map?.remove();
    this.map = null;
  }
}

export function startMap(app, root, focusId) {
  const view = new MapView(app, root, mapPlaces(app));
  view.start(focusId);
  return view;
}
