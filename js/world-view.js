// "The world at the time", drawn: the quiet year marker on timeline entries, the
// "Meanwhile" line, the on/off switch, "In <name>'s lifetime" on the person page,
// the map's caption, and the dialog that lists a year's events with previous/next
// years to wander through time. The rules are in world.js.

import { isLiving, nameParts, smartQuotes, yearOf } from './model.js';
import { birthYearOrEstimate, birthEstimate, estLabel } from './estimates.js';
import {
  CATEGORY_WORDS, WORLD_CATEGORIES, adjacentYears, ageFacts, ageLine, filterCategories, groupWorldByYear,
  lifetimeEvents, ongoingIn, teasePick, teaseTitle, worldEvents,
} from './world.js';
import { html, mount, plural, raw } from './ui.js';

const HIDDEN_KEY = 'ost.worldHidden';

export const GLOBE = '<svg class="globe" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5M12 3.5C9.4 5.9 8.2 8.7 8.2 12s1.2 6.1 3.8 8.5"/></svg>';
const EXTERNAL = '<svg class="ext" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';

function store(k, v) {
  try {
    if (v === undefined) return localStorage.getItem(k);
    if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
  } catch (e) { return null; }
  return null;
}

// Everything the views need, worked out once when the data loads.
export function buildWorld(tree) {
  const events = worldEvents(tree);
  const { byYear, years } = groupWorldByYear(events);
  return { events, byYear, years, categories: WORLD_CATEGORIES.filter((c) => events.some((e) => e.category === c)) };
}

export const worldOn = (app) => app.worldOn !== false && !!app.world?.events.length;

// The marker on the first entry of a year: "In the world 2".
export function worldMarker(app, year) {
  const n = app.world?.byYear.get(year)?.length || 0;
  if (!n) return '';
  return html`<button type="button" class="wm" data-world-year="${year}" aria-label="${year} in the wider world: ${n === 1 ? 'one thing' : `${n} things`}. Open">${raw(GLOBE)}<span class="wm-long" aria-hidden="true">In the world</span><span class="wm-short" aria-hidden="true">World</span>${n > 1 ? html`<span class="wm-n" aria-hidden="true">${n}</span>` : ''}</button>`;
}

// The "Meanwhile" card for years no entry marks: a tease made from the events themselves,
// "1916 Easter Rising · 1928 First Irish Free State coins · and 7 more ›", opening the
// dialog at the first year. Phones show one title, tablets two, wider screens three: the
// "and N more" for each is drawn and the stylesheet keeps the one that matches.
const TEASE_MAX = 3;
export function meanwhileLine(mw) {
  if (!mw || !mw.count) return '';
  const when = mw.first === mw.last ? `${mw.first}` : `${mw.first}–${mw.last}`;
  const { shown } = teasePick(mw.events || [], TEASE_MAX);
  const more = (k) => mw.count - Math.min(k, shown.length);
  const spoken = shown.map((e) => `${e.year}, ${teaseTitle(smartQuotes(e.title))}`).join('; ');
  const label = `Meanwhile, in the wider world, ${when.replace('–', ' to ')}: ${spoken}${more(TEASE_MAX) ? `; and ${more(TEASE_MAX)} more` : ''}. Open`;
  const moreSpans = [1, 2, 3].map((k) => (more(k) ? html`<span class="tl-mw-more tl-mw-more-${k}">and ${more(k)} more</span>` : ''));
  return html`<p class="tl-meanwhile"><button type="button" class="tl-mw" data-world-year="${mw.first}" aria-label="${label}">
    <span class="tl-mw-label" aria-hidden="true">${raw(GLOBE)}<span class="tl-mw-long">Meanwhile, in the wider world</span><span class="tl-mw-short">Meanwhile, in the world</span><span class="tl-mw-when">${when}</span></span>
    <span class="tl-mw-tease" aria-hidden="true">${shown.map((e, i) => html`${i ? html`<span class="tl-mw-sep tl-mw-n${i + 1}">·</span>` : ''}<span class="tl-mw-i tl-mw-n${i + 1}"><b class="tl-mw-y">${e.year}</b> ${teaseTitle(smartQuotes(e.title))}</span>`)}${moreSpans}</span>
    <span class="tl-mw-go" aria-hidden="true">›</span>
  </button></p>`;
}

// The switch, remembered on the device: "Show the wider world: On".
export function worldToggle(app) {
  if (!app.world?.events.length) return '';
  const on = app.worldOn !== false;
  return html`<button type="button" class="hl-toggle world-toggle" data-world-toggle aria-pressed="${String(on)}">${raw(GLOBE)}Show the wider world: <strong>${on ? 'On' : 'Off'}</strong></button>`;
}

// ---------- the person page ----------

// "In Edward's lifetime": the world events between birth (or its estimate) and death,
// local and money ones picked first, eight shown, the rest behind "Show all".
export function lifetimeSection(app, p) {
  const { model } = app;
  if (!app.world?.events.length || isLiving(p)) return '';
  const born = birthYearOrEstimate(model, p.id);
  const died = yearOf(p.died);
  const { all, shown, more } = lifetimeEvents(app.world.events, born?.year, died);
  if (!all.length) return '';
  const given = nameParts(p).given;
  const keep = new Set(shown);
  const from = born.estimated ? estLabel(birthEstimate(model, p.id)) : String(born.year);
  return html`<section class="world-life" aria-labelledby="h-world-life">
    <details>
      <summary><h2 id="h-world-life">In ${given}’s lifetime</h2><span class="wl-sum">${raw(GLOBE)}${plural(all.length, 'thing')} in the wider world, ${from}–${died}</span></summary>
      ${born.estimated ? html`<p class="wl-note">From ${from}, an estimate of ${given}’s birth year: no record gives it.</p>` : ''}
      <ul class="wl-list">${all.map((e) => html`<li${keep.has(e) ? '' : raw(' class="wl-extra" hidden')}><button type="button" class="wl-item" data-world-year="${e.year}">
        <span class="wl-y">${e.year}</span><span class="wl-t">${smartQuotes(e.title)}${e.local ? html`<span class="we-local">Near home</span>` : ''}</span><span class="wl-cat cat-${e.category}">${CATEGORY_WORDS[e.category]}</span></button></li>`)}</ul>
      ${more ? html`<button type="button" class="btn btn-quiet wl-more" data-wl-more>Show all ${all.length}</button>` : ''}
    </details>
  </section>`;
}

// ---------- the map ----------

// The map's caption for a slider year: that year's world event, else the most recent
// in the ten years before. { year, event, count } or null.
export function worldCaption(app, year) {
  if (year == null || !app.world?.years.length) return null;
  let y = null;
  for (const x of app.world.years) if (x <= year && x > year - 10) y = x;
  if (y == null) return null;
  const list = app.world.byYear.get(y);
  return { year: y, event: list[0], count: list.length };
}

// ---------- the dialog ----------

function hiddenCats() {
  const v = store(HIDDEN_KEY);
  return v ? v.split(',').filter((c) => WORLD_CATEGORIES.includes(c)) : [];
}

function eventItem(e) {
  return html`<li class="we">
    <p class="we-meta"><span class="we-cat cat-${e.category}">${CATEGORY_WORDS[e.category]}</span>${e.local ? html`<span class="we-local">Near home</span>` : ''}${e.end > e.year ? html`<span class="we-span">${e.year}–${e.end}</span>` : ''}</p>
    <h3 class="we-title">${smartQuotes(e.title)}</h3>
    ${e.text ? html`<p class="we-text">${smartQuotes(e.text)}</p>` : ''}
    ${e.url ? html`<p class="we-link"><a href="${e.url}" target="_blank" rel="noopener noreferrer">Read more<span class="visually-hidden"> about ${e.title} (opens in a new tab)</span>${raw(EXTERNAL)}</a></p>` : ''}
  </li>`;
}

export function renderWorldYear(app, year, hidden = hiddenCats()) {
  const { model, world } = app;
  const all = world.byYear.get(year) || [];
  const shown = filterCategories(all, hidden);
  const visibleYears = world.years.filter((y) => filterCategories(world.byYear.get(y), hidden).length);
  const { prev, next } = adjacentYears(visibleYears, year);
  const ongoing = filterCategories(ongoingIn(world.events, year), hidden);
  const age = ageLine(model, ageFacts(model, app.viewerId, year), (id) => app.rel(id).text);
  const cats = world.categories;
  return html`<div class="wd">
    <div class="wd-top">
      <p class="wd-eyebrow">${raw(GLOBE)}The world at the time</p>
      <button type="button" class="close-btn" data-world-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    </div>
    <div class="wd-scroll">
      <h2 class="wd-year" id="world-title" tabindex="-1">${year}</h2>
      ${age ? html`<p class="wd-age">${age}</p>` : ''}
      ${cats.length > 1 ? html`<div class="wd-cats" role="group" aria-label="Kinds of event to show">${cats.map((c) => html`<button type="button" class="wd-chip cat-${c}" data-world-cat="${c}" aria-pressed="${String(!hidden.includes(c))}">${CATEGORY_WORDS[c]}</button>`)}</div>` : ''}
      ${shown.length
        ? html`<ul class="wd-list">${shown.map(eventItem)}</ul>`
        : html`<p class="wd-none">${all.length ? `Nothing in ${year} of the kinds chosen above.` : `Nothing listed for ${year}.`}</p>`}
      ${all.length > shown.length && shown.length ? html`<p class="wd-hidden-note">${plural(all.length - shown.length, 'more')} of the kinds switched off above.</p>` : ''}
      ${ongoing.length ? html`<p class="wd-ongoing">Still going on: ${ongoing.map((e, i) => html`${i ? ', ' : ''}<button type="button" class="wd-link" data-world-go="${e.year}">${smartQuotes(e.title)} (${e.year}–${e.end})</button>`)}.</p>` : ''}
    </div>
    <nav class="wd-nav" aria-label="Other years">
      <button type="button" class="btn btn-quiet" data-world-go="${prev ?? ''}" data-dir="prev"${prev == null ? raw(' disabled') : ''}>‹ ${prev ?? 'Earlier'}<span class="visually-hidden"> (the year before with something listed)</span></button>
      <button type="button" class="btn btn-quiet" data-world-go="${next ?? ''}" data-dir="next"${next == null ? raw(' disabled') : ''}>${next ?? 'Later'} ›<span class="visually-hidden"> (the next year with something listed)</span></button>
    </nav>
  </div>`;
}

export function installWorldDialog(app) {
  const dlg = document.createElement('dialog');
  dlg.className = 'dialog world-dlg';
  dlg.setAttribute('aria-labelledby', 'world-title');
  document.body.appendChild(dlg);
  let opener = null;
  let year = null;

  const draw = (focusSel) => {
    mount(dlg, renderWorldYear(app, year));
    const want = focusSel && dlg.querySelector(focusSel);
    (want && !want.disabled ? want : dlg.querySelector('#world-title')).focus({ preventScroll: true });
  };
  const open = (y, from) => {
    if (!app.world?.byYear.size) return false;
    if (!dlg.open) opener = from || document.activeElement;
    year = y;
    if (!dlg.open) dlg.showModal();
    draw();
    return true;
  };
  dlg.addEventListener('close', () => {
    const back = opener;
    opener = null;
    if (back && back.isConnected) back.focus({ preventScroll: true });
  });
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-world-close]')) { dlg.close(); return; }
    const go = e.target.closest('[data-world-go]');
    if (go && go.dataset.worldGo) {
      year = Number(go.dataset.worldGo);
      draw(go.dataset.dir ? `[data-dir="${go.dataset.dir}"]` : null);
      dlg.querySelector('.wd-scroll')?.scrollTo?.(0, 0);
      return;
    }
    const cat = e.target.closest('[data-world-cat]');
    if (cat) {
      const hidden = new Set(hiddenCats());
      const c = cat.dataset.worldCat;
      if (hidden.has(c)) hidden.delete(c); else hidden.add(c);
      // Never every kind off: that would leave nothing to wander through.
      if (hidden.size >= app.world.categories.length) hidden.delete(c);
      store(HIDDEN_KEY, hidden.size ? [...hidden].join(',') : null);
      draw(`[data-world-cat="${c}"]`);
    }
  });
  // Any [data-world-year] on any page opens the dialog at that year.
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-world-year]');
    if (b && !dlg.contains(b)) { e.preventDefault(); open(Number(b.dataset.worldYear), b); return; }
    const more = e.target.closest?.('[data-wl-more]');
    if (more) {
      const list = more.closest('.world-life');
      for (const li of list.querySelectorAll('.wl-extra')) li.hidden = false;
      const first = list.querySelector('.wl-extra .wl-item');
      more.remove();
      first?.focus();
    }
  });
  window.addEventListener('hashchange', () => { if (dlg.open) { opener = null; dlg.close(); } });
  return { open, close: () => dlg.close(), get isOpen() { return dlg.open; }, get year() { return year; } };
}
