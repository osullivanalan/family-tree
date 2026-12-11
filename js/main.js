// App shell: loads the data (unlocking it if needed), keeps track of who is
// viewing, and routes between home, tree, person, search and the direct line.
//
// Routes (all hash based, so they work on GitHub Pages and from a file):
//   #/                 home
//   #/tree             tree around the viewer;  #/tree/<id> around <id>
//   #/tree/all         the whole family
//   #/branches         the whole family as an outline;  #/branches/<id> opened to <id>;
//                      #/branches/family/<id> the family <id> married in from
//   #/person/<id>      a person, over the tree
//   #/search?q=<name>  search
//   #/line             the viewer's direct line;  #/line/<id> someone else's
//   #/decide           open questions for the reader;  #/decide/<question id> one of them
//   #/new              who and what is new since the 2023 document
//   #/timeline         the family's story in date order; #/timeline/story | family | all
//                      picks the view (remembered on the device)
//   #/map              where the family lived;  #/map/<place id> focused on one place
//   #/sources          the websites and archives the records came from;
//                      #/sources/<archive id>?s=<source id> opened at one of them
// Any route takes ?as=<id> to view the site as that person.

import { buildModel, displayName, isLiving, lifeYears, nameParts, typo } from './model.js';
import { relationship } from './kinship.js';
import { TreeView } from './tree-view.js';
import { BranchesView } from './branches-view.js';
import { deriveQuestions, openByPerson, splitQuestions } from './questions.js';
import { newSince } from './newsince.js';
import { highlightKey, renderDecide, renderNew } from './decide.js';
import { installForms } from './forms.js';
import { renderPerson } from './person.js';
import { renderHome, renderLine, renderSearch, searchResultsHtml } from './pages.js';
import { buildPlaceIndex } from './places.js';
import { TIMELINE_MODES, collectEntries } from './timeline.js';
import { MODE_LABELS, renderTimeline, wireTimeline } from './timeline-view.js';
import { renderMap, startMap } from './map-view.js';
import { installPersonSheet } from './sheet.js';
import { installImageViewer } from './imgview.js';
import { buildWorld, installWorldDialog } from './world-view.js';
import { renderToday, wireToday } from './today-view.js';
import { notesFor } from './today.js';
import { archiveIndex } from './sources.js';
import { renderSources, wireSources } from './sources-view.js';
import { announce, html, mount, sideFilter } from './ui.js';
import { sideEntries, sideModel, sideSets, sidesOf } from './sides.js';
import { lockScreen, tryRemembered, forgetDevice, decryptFile } from './lock.js';

const VIEWER_KEY = 'ost.viewer';
const THEME_KEY = 'ost.theme';
const HL_KEY = 'ost.highlights';
const TL_KEY = 'ost.timeline';
const WORLD_KEY = 'ost.world';
const NOTES_KEY = 'ost.notes';
const SIDE_KEY = 'ost.side';

const app = {
  model: null,
  photos: {},
  viewerId: null,
  route: null,
  relCache: new Map(),
  tree: null,
  branches: null,
  stageMode: 'canvas',
  questions: [],       // every question to decide (open and decided), worded for this viewer
  looking: [],         // "Still looking for": open research questions, not counted as "to decide"
  openBy: new Map(),   // person id -> open questions
  newSince: new Map(), // person id -> { state: 'person' | 'info', line }
  highlights: true,    // the "new since the document" borders // 'canvas' (the SVG tree) or 'branches' (the outline), in the tree page
  placeIndex: null,    // places[] by id and by alias (places.js)
  timeline: [],        // every timeline entry (timeline.js); the map groups them by place
  sides: [],           // meta.sides, when the tree names two or more (sides.js)
  side: 'all',         // 'all' or one side's id: narrows the whole-family tree, the outline, the timeline and the map
  sideIds: null,       // the people on that side, or null for everyone
  treeModel: null,     // the model the whole-family tree and the outline draw: everyone, or one side
  entries: [],         // the timeline entries the timeline and map show: all, or one side's
  mapView: null,       // the live map, while #/map is showing
  sheet: null,         // the person card opened in place on the timeline, map and Sources page
  archiveOf: null,     // source id -> archive id (sources.js), for "About this source"
  world: null,         // "The world at the time": { events, byYear, years, categories } (world-view.js)
  worldOn: true,       // the markers for the wider world (remembered on the device)
  worldDialog: null,   // the dialog listing one year's world events
  rel(id) {
    const key = `${this.viewerId}>${id}`;
    if (!this.relCache.has(key)) {
      const r = relationship(this.model, this.viewerId, id);
      this.relCache.set(key, { ...r, text: typo(r.text), label: typo(r.label), short: typo(r.short) });
    }
    return this.relCache.get(key);
  },
};

const $ = (sel, el = document) => el.querySelector(sel);
const main = $('#main');
let firstRender = true;
let treePage = null;

function storage(k, v) {
  try {
    if (v === undefined) return localStorage.getItem(k);
    if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
  } catch (e) { return null; }
  return null;
}

// ---------- data ----------
async function loadData() {
  const title = document.title;
  if (window.__FAMILY_DATA__) return window.__FAMILY_DATA__;
  let blob = window.__FAMILY_LOCKED__ || null;
  if (!blob) {
    const url = $('meta[name="family-data"]')?.content || 'data/tree.json';
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
    const json = await res.json();
    if (json.format !== 'family-locked-v1') return { tree: json, photos: {} };
    blob = json;
  }
  const remembered = await tryRemembered(blob);
  if (remembered) return remembered;
  return lockScreen(main, blob, title);
}

// ---------- record images in the locked site ----------
// Each is its own encrypted file (app.lazy: path -> { url, type }), fetched and
// opened when its record comes near the screen, then kept for the visit.
const lazyUrls = new Map();
function lazyPhoto(file) {
  const entry = app.lazy?.[file];
  if (!entry) return Promise.resolve(null);
  if (!lazyUrls.has(file)) {
    lazyUrls.set(file, fetch(entry.url)
      .then((res) => { if (!res.ok) throw new Error(`Could not load the image (${res.status})`); return res.arrayBuffer(); })
      .then(decryptFile)
      .then((plain) => URL.createObjectURL(new Blob([plain], { type: entry.type })))
      .catch((e) => { lazyUrls.delete(file); throw e; }));
  }
  return lazyUrls.get(file);
}

function watchLazyImages() {
  if (!Object.keys(app.lazy || {}).length) return;
  const load = (img) => {
    const file = img.dataset.lazyFile;
    lazyPhoto(file).then((url) => {
      if (!url || !img.isConnected) return;
      img.src = url;
      img.closest('.record-img')?.classList.remove('is-waiting');
    }).catch(() => { img.closest('.record-img')?.classList.add('is-missing'); });
  };
  const seen = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => { for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); load(e.target); } }, { rootMargin: '600px' })
    : null;
  const adopt = (root) => {
    for (const img of root.querySelectorAll?.('img[data-lazy-file]:not([src])') || []) { if (seen) seen.observe(img); else load(img); }
  };
  new MutationObserver((muts) => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) adopt(n); }).observe(document.body, { childList: true, subtree: true });
  adopt(document.body);
}

// ---------- viewer ----------
function setViewer(id, { quiet = false } = {}) {
  if (!app.model.get(id)) return;
  app.viewerId = id;
  storage(VIEWER_KEY, id);
  $('#viewer-name').textContent = nameParts(app.model.get(id)).given;
  $('#viewer-chip').setAttribute('aria-label', `Viewing as ${displayName(app.model.get(id))}. Change`);
  if (!quiet) announce(`Now showing everyone as related to ${displayName(app.model.get(id))}`);
}

function openViewerDialog() {
  const dlg = $('#viewer-dialog');
  const living = [...app.model.people.values()].filter(isLiving).sort((a, b) => (Number(String(b.born || '0').slice(0, 4))) - Number(String(a.born || '0').slice(0, 4)));
  const listAll = () => html`<ul class="list">${living.map((p) => html`<li><button type="button" class="row-link" data-choose="${p.id}">
      <span class="avatar" aria-hidden="true" style="--size:40px">${nameParts(p).given[0]}</span>
      <span class="row-main"><span class="row-name">${displayName(p)}</span><span class="row-meta">${[lifeYears(p), app.rel(p.id).text].filter(Boolean).join(' · ')}</span></span>
      <span class="chev" aria-hidden="true"></span></button></li>`)}</ul>`;
  const def = app.model.meta.defaultViewer;
  mount(dlg, html`<div class="dialog-inner">
    <h2 id="viewer-dialog-title">Who are you?</h2>
    <p>Choose yourself, and every name in the tree will say how they are related to you.</p>
    <div class="search-box" style="margin-top:16px">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5.5 5.5"/></svg>
      <label class="visually-hidden" for="viewer-q">Your name</label>
      <input class="field" id="viewer-q" type="search" autocomplete="off" placeholder="Type your name">
    </div>
    <div class="results" id="viewer-results">${listAll()}</div>
    <div class="dialog-actions">
      ${def && def !== app.viewerId ? html`<button type="button" class="btn btn-quiet" data-choose="${def}">Back to ${nameParts(app.model.get(def)).given}</button>` : ''}
      <button type="button" class="btn btn-quiet" data-close>Cancel</button>
    </div>
  </div>`);
  const q = $('#viewer-q', dlg);
  q.addEventListener('input', () => {
    mount($('#viewer-results', dlg), q.value.trim() ? searchResultsHtml(app, q.value, { asButtons: true }) : listAll());
  });
  dlg.onclick = (e) => {
    const c = e.target.closest('[data-choose]');
    if (c) { setViewer(c.dataset.choose); dlg.close(); rerender(); return; }
    if (e.target.closest('[data-close]') || e.target === dlg) dlg.close();
  };
  dlg.showModal();
  q.focus();
}

// ---------- theme ----------
function effectiveTheme() {
  const set = document.documentElement.dataset.theme;
  if (set) return set;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
function updateThemeButton() {
  const t = effectiveTheme();
  $('#theme-toggle').setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.content = t === 'dark' ? '#16191d' : '#f4efe6';
}
function toggleTheme() {
  const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  storage(THEME_KEY, next);
  updateThemeButton();
}

// ---------- routing ----------
function parseRoute() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = h.split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  return { name: parts[0] || 'home', args: parts.slice(1), query: new URLSearchParams(qs || '') };
}

function setNav(name) {
  const key = name === 'person' || name === 'branches' ? 'tree' : name === 'new' ? 'home' : name;
  for (const a of document.querySelectorAll('[data-nav]')) {
    if (a.dataset.nav === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

function focusHeading(sel) {
  if (firstRender) return;
  const el = $(sel);
  if (el) el.focus({ preventScroll: true });
}

function showPage(content, title) {
  if (treePage && treePage.isConnected) treePage.remove();
  main.classList.remove('is-tree');
  mount(main, content);
  document.title = title;
  window.scrollTo(0, 0);
  focusHeading('main h1');
}

function ensureTreePage() {
  if (!treePage) {
    treePage = document.createElement('div');
    treePage.className = 'tree-page';
    treePage.innerHTML = `
      <div class="stage">
        <div class="tree-head">
          <nav class="seg" aria-label="How much of the tree">
            <a href="#/tree" data-mode="focus" aria-current="true" data-focus-name>Around you</a>
            <a href="#/tree/all" data-mode="all" aria-current="false">Whole family</a>
            <a href="#/branches" data-mode="branches" aria-current="false">Branches</a>
          </nav>
          <p class="tree-caption" data-caption></p>
          <div class="side-slot" data-side-slot hidden></div>
          <div class="hl-key-slot" data-hl-slot></div>
        </div>
        <div class="branches" hidden></div>
        <div class="canvas" tabindex="0" role="region" aria-label="Family tree. Drag or use the arrow keys to move around; plus and minus to zoom; Tab to move between people."></div>
        <div class="zoom" role="group" aria-label="Zoom">
          <button type="button" data-zoom="in" aria-label="Zoom in"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
          <button type="button" data-zoom="out" aria-label="Zoom out"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button>
          <button type="button" data-zoom="fit" aria-label="Fit everything on screen"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button>
          <button type="button" data-zoom="me" aria-label="Back to you"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/></svg></button>
        </div>
      </div>
      <aside class="panel" hidden aria-labelledby="person-title">
        <div class="panel-top">
          <button type="button" class="btn btn-quiet" data-print>Print</button>
          <span class="spacer"></span>
          <button type="button" class="close-btn" data-close-panel aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
        </div>
        <div class="panel-body"></div>
      </aside>`;
    main.innerHTML = '';
    main.appendChild(treePage);
    main.classList.add('is-tree');
    app.tree = new TreeView(app, $('.canvas', treePage));
    app.branches = new BranchesView(app, $('.branches', treePage));
    treePage.addEventListener('click', (e) => {
      const z = e.target.closest('[data-zoom]');
      if (z) {
        const tv = app.tree;
        if (z.dataset.zoom === 'in') tv.zoomBy(1.3);
        else if (z.dataset.zoom === 'out') tv.zoomBy(1 / 1.3);
        else if (z.dataset.zoom === 'fit') tv.fit();
        else if (z.dataset.zoom === 'me') {
          if (tv.mode === 'focus' && tv.focusId !== app.viewerId) location.hash = '#/tree';
          else tv.centreOn(app.viewerId, Math.max(tv.t.k, 0.8));
        }
        return;
      }
      if (e.target.closest('[data-close-panel]')) { closePanel(); return; }
      if (e.target.closest('[data-print]')) { window.print(); return; }
      const va = e.target.closest('[data-view-as]');
      if (va) { setViewer(va.dataset.viewAs); rerender(); }
    });
    treePage.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('.panel', treePage).hidden) { e.preventDefault(); closePanel(); }
    });
  }
  if (!treePage.isConnected) {
    main.innerHTML = '';
    main.appendChild(treePage);
    main.classList.add('is-tree');
  }
  return treePage;
}

// The tree page holds two views of the family: the canvas and the outline.
// The canvas keeps its size while hidden, so its pan and zoom survive.
function setStageMode(mode) {
  const was = app.stageMode;
  app.stageMode = mode;
  treePage.classList.toggle('is-branches', mode === 'branches');
  $('.branches', treePage).hidden = mode !== 'branches';
  $('.canvas', treePage).inert = mode === 'branches';
  $('.zoom', treePage).hidden = mode === 'branches';
  return was !== mode;
}

function treeHash() {
  const tv = app.tree;
  if (app.stageMode === 'branches') return '#/branches';
  if (!tv) return '#/tree';
  if (tv.mode === 'all') return '#/tree/all';
  if (tv.mode === 'line') return `#/tree/only/${tv.focusId}`;
  return tv.focusId === app.viewerId ? '#/tree' : `#/tree/${encodeURIComponent(tv.focusId)}`;
}

function closePanel() {
  if (app.stageMode === 'branches') {
    const id = app.branches.selectedId;
    app.branches.selectedId = null;
    location.hash = '#/branches';
    if (id) requestAnimationFrame(() => app.branches.focusRow(id));
    return;
  }
  const id = app.tree?.selectedId;
  location.hash = treeHash();
  if (id) requestAnimationFrame(() => app.tree.vp.querySelector(`.node[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }));
}

function updateTreeChrome() {
  const tv = app.tree;
  const page = treePage;
  const focusName = nameParts(app.model.get(tv.mode === 'focus' && tv.focusId ? tv.focusId : app.viewerId)).given;
  $('[data-focus-name]', page).textContent = `Around ${app.stageMode !== 'branches' && tv.mode === 'focus' && tv.focusId && tv.focusId !== app.viewerId ? focusName : 'you'}`;
  const focusLink = $('[data-mode="focus"]', page);
  const outline = app.stageMode === 'branches';
  focusLink.setAttribute('href', tv.mode === 'focus' && !outline ? treeHash() : '#/tree');
  focusLink.setAttribute('aria-current', String(!outline && tv.mode === 'focus'));
  $('[data-mode="all"]', page).setAttribute('aria-current', String(!outline && tv.mode === 'all'));
  $('[data-mode="branches"]', page).setAttribute('aria-current', String(outline));
  const slot = $('[data-hl-slot]', page);
  slot.hidden = outline; // the outline has its own key at the top
  if (!outline) mount(slot, highlightKey(app));
  const sideSlot = $('[data-side-slot]', page);
  const wide = outline || tv.mode === 'all';
  sideSlot.hidden = !wide || !app.sides.length;
  if (!sideSlot.hidden) mount(sideSlot, sideFilter(app));
  const shown = app.treeModel.people.size;
  const sideName = app.sides.find((s) => s.id === app.side)?.label;
  const count = sideName ? `${shown} people on the ${typo(sideName)} side` : `All ${shown} people`;
  const cap = $('[data-caption]', page);
  page.classList.toggle('is-line', !outline && tv.mode === 'line');
  if (outline) cap.textContent = `${count} as an outline, from the earliest couple down. Open or close each family.`;
  else if (tv.mode === 'all') cap.textContent = `${count}. Drag to move, pinch or scroll to zoom, − to fold a branch.`;
  else if (tv.mode === 'line') {
    const p = app.model.get(tv.focusId);
    const who = tv.focusId === app.viewerId ? 'your' : `${nameParts(p).given}’s`;
    cap.innerHTML = '';
    cap.append(`Only ${who} line: ancestors above, descendants below. `);
    const back = document.createElement('a');
    back.className = 'tree-back';
    back.href = `#/tree/${tv.focusId}`;
    back.textContent = 'Show everyone again';
    cap.append(back);
  } else {
    const p = app.model.get(tv.focusId);
    const who = tv.focusId === app.viewerId ? 'your' : `${nameParts(p).given}’s`;
    cap.textContent = `${who[0].toUpperCase() + who.slice(1)} family: ancestors above, children below. Drag to move, pinch or scroll to zoom.`;
  }
}

function renderTree(route) {
  ensureTreePage();
  setStageMode('canvas');
  app.branches.selectedId = null;
  const tv = app.tree;
  const arg = route.args[0];
  const mode = arg === 'all' ? 'all' : arg === 'only' ? 'line' : 'focus';
  const want = mode === 'line' ? route.args[1] : arg;
  const focusId = mode !== 'all' ? (want && app.model.get(want) ? want : app.viewerId) : tv.focusId || app.viewerId;
  tv.show({ mode, focusId, selectedId: null, centreId: route.query.get('at') });
  $('.panel', treePage).hidden = true;
  treePage.classList.remove('has-panel');
  updateTreeChrome();
  document.title = mode === 'all' ? `The whole family · ${app.model.meta.title}` : mode === 'line' ? `${displayName(app.model.get(focusId))}’s line · ${app.model.meta.title}` : `Tree around ${displayName(app.model.get(focusId))} · ${app.model.meta.title}`;
}

function renderBranches(route) {
  const wasConnected = treePage?.isConnected;
  ensureTreePage();
  const entered = setStageMode('branches') || !wasConnected;
  const panelWasOpen = !$('.panel', treePage).hidden;
  $('.panel', treePage).hidden = true;
  treePage.classList.remove('has-panel');
  const [a, b] = route.args;
  const targetId = a && a !== 'family' && app.model.get(a) ? a : null;
  const familyOf = a === 'family' && b ? b : null;
  if (!panelWasOpen) app.branches.selectedId = null;
  app.branches.show({ targetId, familyOf, fresh: entered });
  if (panelWasOpen) app.branches.select(app.branches.selectedId);
  updateTreeChrome();
  document.title = `Every branch · ${app.model.meta.title}`;
  if (!targetId && !familyOf && !panelWasOpen) focusHeading('.branches h1');
}

function renderPersonRoute(route) {
  const id = route.args[0];
  const wasConnected = treePage?.isConnected;
  ensureTreePage();
  const tv = app.tree;
  const panel = $('.panel', treePage);
  const exists = !!app.model.get(id);
  // From the outline (or a link that asks for it), the person opens over the outline.
  const outline = (wasConnected && app.stageMode === 'branches') || route.query.get('in') === 'branches';
  setStageMode(outline ? 'branches' : 'canvas');
  if (outline) {
    if (!wasConnected) app.branches.show({ fresh: true });
    if (exists) requestAnimationFrame(() => app.branches.select(id));
  } else if (exists) {
    if (!wasConnected || !tv.layout) {
      tv.show({ mode: 'focus', focusId: id, selectedId: id });
    } else if (tv.byId.has(id)) {
      tv.selectedId = id;
      tv.draw();
    } else {
      tv.show({ mode: 'focus', focusId: id, selectedId: id });
    }
  }
  mount($('.panel-body', treePage), renderPerson(app, id));
  panel.hidden = false;
  treePage.classList.add('has-panel');
  panel.scrollTop = 0;
  updateTreeChrome();
  // Let the canvas settle to its new width, then bring the person into view.
  if (exists && !outline) requestAnimationFrame(() => tv.ensureVisible(id));
  document.title = `${exists ? displayName(app.model.get(id)) : 'Not found'} · ${app.model.meta.title}`;
  focusHeading('#person-title');
}

function renderSearchRoute(route) {
  const q = route.query.get('q') || '';
  showPage(renderSearch(app, q), `Search · ${app.model.meta.title}`);
  const input = $('#q');
  const results = $('#search-results');
  const names = $('#search-names');
  input.addEventListener('input', () => {
    mount(results, searchResultsHtml(app, input.value));
    if (names) names.hidden = !!input.value.trim();
    history.replaceState(null, '', input.value ? `#/search?q=${encodeURIComponent(input.value)}` : '#/search');
  });
  if (!firstRender || !q) { input.focus(); if (q) input.setSelectionRange(q.length, q.length); }
}

// Questions are worded for the reader ("Your document says …" to the person
// who compiled it, the default viewer), so they follow the viewer.
function refreshDerived() {
  const { decide, looking } = splitQuestions(deriveQuestions(app.model, { yourDocument: app.viewerId === app.model.meta.defaultViewer }));
  app.questions = decide;
  app.looking = looking;
  app.openBy = openByPerson(app.questions);
  const n = app.questions.filter((q) => !q.decided).length;
  // The page also holds "Still looking for", so it stays reachable with nothing to
  // decide; the count is only ever the questions to decide.
  const show = n > 0 || app.looking.some((q) => !q.decided);
  for (const a of document.querySelectorAll('[data-nav="decide"]')) {
    a.hidden = !show;
    const c = a.querySelector('[data-count]');
    if (c) c.textContent = n ? String(n) : '';
    a.setAttribute('aria-label', `For you to decide: ${n}`);
  }
  $('#tabbar').classList.toggle('has-decide', show);
}

function setHighlights(on) {
  app.highlights = on;
  document.documentElement.classList.toggle('no-highlights', !on);
  storage(HL_KEY, on ? null : 'off');
  for (const b of document.querySelectorAll('[data-hl-toggle]')) {
    b.setAttribute('aria-pressed', String(on));
    b.querySelector('strong').textContent = on ? 'On' : 'Off';
    b.closest('.hl-key')?.classList.toggle('is-off', !on);
  }
}

// Private notes (tree.privateNotes): hidden unless switched on for this device. On the
// Christmas page they sit inside each part; on any other page, in a card at the corner.
function setNotes(on) {
  app.notesOn = on;
  storage(NOTES_KEY, on ? 'on' : null);
  toast(on ? 'Private notes: on for this device' : 'Private notes: off');
}

function showFloatingNote(route) {
  document.querySelector('.pnote-float')?.remove();
  if (!app.notesOn) return;
  const onToday = route.name === 'christmas' || route.name === 'today';
  const name = route.name === 'home' ? 'home' : route.name;
  const keys = [[name, ...route.args].join('/'), name];
  const texts = onToday ? [] : [...new Set(keys)].flatMap((k) => notesFor(app.model.tree, k));
  const el = document.createElement('aside');
  el.className = `pnote pnote-float${texts.length ? '' : ' is-empty'}`;
  el.setAttribute('aria-label', 'Private note');
  const tag = document.createElement('p');
  tag.className = 'pnote-tag';
  tag.append('Private notes on ');
  const code = document.createElement('code');
  code.textContent = onToday ? 'christmas' : keys[0];
  const off = document.createElement('button');
  off.type = 'button'; off.className = 'pnote-off'; off.textContent = 'Turn off';
  off.addEventListener('click', () => { setNotes(false); rerender(); });
  tag.append(code, ' ', off);
  el.append(tag);
  for (const t of texts) { const p = document.createElement('p'); p.textContent = t; el.append(p); }
  document.body.append(el);
}

// One side of the family, or everyone: the whole-family tree, the outline, the timeline and the map.
function setSide(id, { quiet = false } = {}) {
  const side = app.sides.find((s) => s.id === id);
  app.side = side ? side.id : 'all';
  app.sideIds = side ? app.sideSets.get(side.id) : null;
  app.treeModel = side ? sideModel(app.model, app.sideIds) : app.model;
  app.entries = side ? sideEntries(app.timeline, app.sideIds) : app.timeline;
  storage(SIDE_KEY, side ? side.id : null);
  if (!quiet) announce(side ? `Showing the ${typo(side.label)} side only` : 'Showing both sides of the family');
}

// "Show the wider world": the markers, Meanwhile lines, lifetime lists and map caption.
function setWorld(on) {
  app.worldOn = on;
  document.documentElement.classList.toggle('no-world', !on);
  storage(WORLD_KEY, on ? null : 'off');
  for (const b of document.querySelectorAll('[data-world-toggle]')) {
    b.setAttribute('aria-pressed', String(on));
    b.querySelector('strong').textContent = on ? 'On' : 'Off';
  }
}

function rerender({ fromHash = false } = {}) {
  app.relCache.clear();
  const route = parseRoute();
  app.route = route;
  if (app.mapView && route.name !== 'map') { app.mapView.destroy(); app.mapView = null; }
  if (route.query.get('as') && app.model.get(route.query.get('as'))) setViewer(route.query.get('as'), { quiet: true });
  refreshDerived();
  setNav(route.name);
  switch (route.name) {
    case 'tree': renderTree(route); break;
    case 'person': renderPersonRoute(route); break;
    case 'branches': renderBranches(route); break;
    case 'decide': {
      showPage(renderDecide(app), `For you to decide · ${app.model.meta.title}`);
      const q = route.args[0] && document.getElementById(`q-${route.args[0]}`);
      if (q) { q.scrollIntoView({ block: 'start' }); q.querySelector('.dq-q')?.focus({ preventScroll: true }); }
      break;
    }
    case 'new': showPage(renderNew(app), `New since the 2023 document · ${app.model.meta.title}`); break;
    case 'timeline': {
      const arg = route.args[0];
      if (TIMELINE_MODES.includes(arg)) storage(TL_KEY, arg);
      const saved = storage(TL_KEY);
      const mode = TIMELINE_MODES.includes(arg) ? arg : TIMELINE_MODES.includes(saved) ? saved : 'story';
      showPage(renderTimeline(app, mode), `${MODE_LABELS[mode]} · Timeline · ${app.model.meta.title}`);
      wireTimeline($('.tl-page'));
      break;
    }
    case 'map': {
      const id = route.args[0] || null;
      if (app.mapView?.isConnected() && app.mapView.viewer === app.viewerId) { app.mapView.focus(id); break; }
      if (app.mapView) { app.mapView.destroy(); app.mapView = null; }
      showPage(renderMap(app), `Map · ${app.model.meta.title}`);
      app.mapView = startMap(app, $('.map-page'), id);
      break;
    }
    case 'sources': {
      const opts = { archiveId: route.args[0] || null, mark: route.query.get('s') };
      showPage(renderSources(app, opts), `Sources · ${app.model.meta.title}`);
      wireSources($('.src-page'), opts);
      break;
    }
    case 'search': renderSearchRoute(route); break;
    case 'line': {
      const id = route.args[0] && app.model.get(route.args[0]) ? route.args[0] : app.viewerId;
      showPage(renderLine(app, id), `${id === app.viewerId ? 'Your line' : displayName(app.model.get(id)) + '’s line'} · ${app.model.meta.title}`);
      break;
    }
    case 'christmas':
    case 'today': {
      const t = app.model.tree.today;
      showPage(renderToday(app, 'christmas'), `${t?.kicker || t?.title || 'The family today'} · ${app.model.meta.title}`);
      main.classList.add('is-today');
      wireToday($('.today'));
      break;
    }
    // Private notes: #/notes/on and #/notes/off switch them for this device (so does Shift+N).
    case 'notes': {
      setNotes(route.args[0] !== 'off');
      history.replaceState(null, '', '#/');
      rerender();
      return;
    }
    default:
      showPage(renderHome(app), app.model.meta.title || 'Family tree');
  }
  if (route.name !== 'christmas' && route.name !== 'today') main.classList.remove('is-today');
  showFloatingNote(route);
  // Back from the Sources page (an evidence pill was followed): the page where it was, as it was.
  const back = fromHash ? history.state?.scrollY : null;
  if (back != null && !main.classList.contains('is-tree')) requestAnimationFrame(() => window.scrollTo(0, back));
  firstRender = false;
}

// ---------- "Know something more?" ----------
// "Share this page": the phone's own share sheet where there is one; otherwise the link is copied and a toast says so.
async function sharePage() {
  const url = location.href;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: document.title, url }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  toast(await copyText(url) ? 'Link copied to the clipboard' : 'Could not copy the link here');
}

let toastTimer = 0;
function toast(text) {
  let el = document.querySelector('.toast');
  if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); }
  // An open dialog sits above everything else on the page, so the toast goes inside it.
  (document.querySelector('dialog[open]') || document.body).appendChild(el);
  el.textContent = text;
  el.classList.remove('is-on');
  void el.offsetWidth;
  el.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-on'), 2600);
}

async function copyText(text) {
  let done = false;
  try { await navigator.clipboard.writeText(text); done = true; } catch (e) { /* fall back below */ }
  if (!done) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try { done = document.execCommand('copy'); } catch (e) { done = false; }
    ta.remove();
  }
  return done;
}

async function copyEmail(btn) {
  const email = btn.dataset.copyEmail;
  const status = btn.closest('.suggest')?.querySelector('.suggest-status');
  const done = await copyText(email);
  const msg = done
    ? `Copied ${email}. Paste it into a new email or message.`
    : `Could not copy here. The address is ${email}.`;
  if (status) { status.textContent = ''; setTimeout(() => { status.textContent = msg; }, 30); } else announce(msg);
}

// ---------- boot ----------
async function boot() {
  updateThemeButton();
  $('#theme-toggle').addEventListener('click', toggleTheme);
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', updateThemeButton);
  let data;
  try {
    data = await loadData();
  } catch (e) {
    console.error(e);
    mount(main, html`<div class="boot"><p class="boot-title">The family tree could not be opened</p><p class="boot-note">${String(e.message || e)}</p></div>`);
    return;
  }
  app.model = buildModel(data.tree);
  app.model.meta.title = typo(app.model.meta.title || 'The family tree');
  app.photos = data.photos || {};
  app.lazy = data.lazy || {};
  app.newSince = newSince(app.model);
  app.placeIndex = buildPlaceIndex(data.tree.places);
  app.archiveOf = archiveIndex(data.tree);
  app.timeline = collectEntries(app.model, { placeIndex: app.placeIndex });
  app.sides = sidesOf(app.model);
  app.sideSets = sideSets(app.model);
  setSide(storage(SIDE_KEY), { quiet: true });
  setHighlights(storage(HL_KEY) !== 'off');
  app.world = buildWorld(data.tree);
  app.notesOn = storage(NOTES_KEY) === 'on';
  setWorld(storage(WORLD_KEY) !== 'off');
  const saved = storage(VIEWER_KEY);
  setViewer(saved && app.model.get(saved) ? saved : app.model.meta.defaultViewer || app.model.people.keys().next().value, { quiet: true });
  $('#bar').hidden = false;
  $('#tabbar').hidden = false;
  $('#viewer-chip').addEventListener('click', openViewerDialog);
  document.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-pick-viewer]');
    if (pick) { e.preventDefault(); openViewerDialog(); }
    const hl = e.target.closest('[data-hl-toggle]');
    if (hl) { setHighlights(!app.highlights); announce(app.highlights ? 'Showing what is new' : 'Borders for what is new are off'); }
    const wt = e.target.closest('[data-world-toggle]');
    if (wt) { setWorld(!app.worldOn); announce(app.worldOn ? 'Showing the wider world beside the family' : 'The wider world is hidden'); }
    // An estimated year: a tap shows the line that says how it was worked out.
    const est = e.target.closest('[data-est-toggle]');
    if (est) {
      const line = document.getElementById(est.getAttribute('aria-controls'));
      const open = est.getAttribute('aria-expanded') !== 'true';
      est.setAttribute('aria-expanded', String(open));
      if (line) line.hidden = !open;
    }
    const copy = e.target.closest('[data-copy-email]');
    if (copy) copyEmail(copy);
    if (e.target.closest('[data-share]')) sharePage();
    const sd = e.target.closest('[data-side]');
    if (sd && sd.dataset.side !== app.side) {
      setSide(sd.dataset.side);
      if (app.mapView) { app.mapView.destroy(); app.mapView = null; }
      const y = window.scrollY;
      rerender();
      window.scrollTo(0, y);
      document.querySelector(`[data-side="${CSS.escape(app.side)}"]`)?.focus({ preventScroll: true });
    }
    const forget = e.target.closest('[data-forget]');
    if (forget) { e.preventDefault(); forgetDevice(); location.reload(); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'N' || !e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    setNotes(!app.notesOn);
    rerender();
  });
  installForms(app);
  app.sheet = installPersonSheet(app, { onViewAs: (id) => { setViewer(id); rerender(); } });
  app.worldDialog = installWorldDialog(app);
  app.imageViewer = installImageViewer({ resolve: (el) => lazyPhoto(el.dataset.lazyFile) });
  watchLazyImages();
  window.addEventListener('hashchange', () => rerender({ fromHash: true }));
  // An evidence pill goes to its record on the Sources page (the card over the page closes as
  // the address changes). Remember where the reader was, so Back returns them there. Capture
  // phase: the map's popups stop clicks from bubbling.
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[data-src-link]');
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    try { history.replaceState({ ...(history.state || {}), scrollY: window.scrollY }, '', location.href); } catch (err) { /* file:// in some browsers */ }
  }, true);
  // Fonts change text widths on cards: redraw once they are ready.
  document.fonts?.ready.then(() => { if (app.tree?.layout) app.tree.draw(); });
  rerender();

  if (document.documentElement.dataset.build === 'site' && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline support unavailable:', e));
  }
}

window.__familyApp = app; // handy in the browser console
boot();

