// Small DOM helpers shared by the views.

import { RATINGS, RATING_WORDS, displayName, initials, isLiving, lifeYears } from './model.js';
import { birthEstimate, estSentence } from './estimates.js';
import { sourceHref } from './sources.js';

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// html`...` tagged template: values are escaped unless wrapped in raw().
export function raw(s) { return { __raw: String(s) }; }
export function html(strings, ...values) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i < values.length) {
      const v = values[i];
      if (v == null || v === false) return;
      if (Array.isArray(v)) out += v.map((x) => (x && x.__raw != null ? x.__raw : esc(x))).join('');
      else if (v.__raw != null) out += v.__raw;
      else out += esc(v);
    }
  });
  return raw(out);
}

export function mount(el, content) {
  el.innerHTML = content.__raw != null ? content.__raw : String(content);
}

export const RATING_ICONS = {
  confirmed: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="currentColor"/><path d="m6 10.3 2.6 2.6L14.2 7.3" fill="none" stroke="var(--r-confirmed-bg)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  probable: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10 2.2a7.8 7.8 0 0 1 0 15.6z" fill="currentColor"/></svg>',
  uncertain: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.8" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2.4"/><path d="M7.9 8a2.2 2.2 0 1 1 3 2c-.6.3-.9.8-.9 1.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="10" cy="14.4" r="1.1" fill="currentColor"/></svg>',
  family: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 4.5h13a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H9l-3.8 3v-3H3.5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
};

// The evidence pill. With `href` (one fact's record on the Sources page) it is a link
// that looks the same, with a small arrow; without, a plain label (legends, summaries).
export function ratingBadge(rating, meta, { href = null } = {}) {
  const r = RATING_WORDS[rating] ? rating : 'family';
  const explain = meta?.ratings?.[r] || '';
  if (href) {
    return html`<a class="rating rating-${r} rating-link" href="${href}" data-src-link title="${explain ? `${explain} See the record.` : 'See the record'}" aria-label="${RATING_WORDS[r].label}: see the record">${raw(RATING_ICONS[r])}<span class="rating-word">${RATING_WORDS[r].label}</span><span class="rating-go" aria-hidden="true">›</span></a>`;
  }
  return html`<span class="rating rating-${r}" title="${explain}">${raw(RATING_ICONS[r])}<span>${RATING_WORDS[r].label}</span></span>`;
}

// The pill for one fact, entry or record: a link to its record on the Sources page when
// one of its sources can be opened there.
export function ratingFor(app, rating, sources) {
  return ratingBadge(rating, app.model.meta, { href: sourceHref(app.archiveOf, sources) });
}

// "What do these labels mean?": each label with its sentence from meta.ratings.
// One copy, used on the person page, the timeline and the Sources page. With
// `sources`, a last line points to where the records come from.
export function ratingLegend(meta, { sources = false } = {}) {
  return html`<ul>${RATINGS.map((r) => html`<li>${ratingBadge(r, meta)} ${meta?.ratings?.[r] || ''}</li>`)}</ul>${sources ? html`<p class="rating-help-more"><a href="#/sources">Where the records come from</a></p>` : ''}`;
}

export function photoSrc(app, path) {
  if (!path) return null;
  const file = typeof path === 'string' ? path : path.file;
  if (!file) return null;
  return app.photos?.[file] || file;
}

export function avatar(app, p, size) {
  const style = size ? ` style="--size:${size}px"` : '';
  const src = p.photo ? photoSrc(app, p.photo) : null;
  if (src) {
    const alt = typeof p.photo === 'object' && p.photo.caption ? p.photo.caption : `Portrait of ${displayName(p)}`;
    return html`<span class="avatar"${raw(style)}><img src="${src}" alt="${alt}" loading="lazy"></span>`;
  }
  return html`<span class="avatar" aria-hidden="true"${raw(style)}>${initials(p)}</span>`;
}

// A tappable person row: avatar, name, years and relationship.
export function personRow(app, id, opts = {}) {
  const p = app.model.get(id);
  if (!p) return html``;
  const rel = app.rel(id);
  const years = lifeYears(p);
  // With no years at all, a quiet estimate of the birth year (estimates.js), marked as one.
  const est = years ? null : birthEstimate(app.model, id);
  const meta = [years ? esc(years) : est ? estInline(app, id, est).__raw : '', opts.extra ? esc(opts.extra) : ''].filter(Boolean).join(' · ');
  // Highlights: a "?" for open questions; what is new since the document is marked by the list
  // that shows the row (Branches draws a short line, and a "New" pill for a new person).
  const marks = rowMarks(app, id);
  return html`<a class="row-link${marks.cls}" href="#/person/${id}">
    ${marks.html ? html`<span class="av-wrap">${avatar(app, p, opts.size)}${raw(marks.html)}</span>` : avatar(app, p, opts.size)}
    <span class="row-main">
      <span class="row-name">${opts.nameHtml ? raw(opts.nameHtml) : displayName(p)}${marks.cls === ' hl-person' ? html`<span class="new-pill" aria-hidden="true">New</span>` : ''}</span>
      ${meta ? html`<span class="row-meta">${raw(meta)}</span>` : ''}
      ${rel.text ? html`<span class="row-rel">${rel.text}</span>` : ''}
      ${marks.sr ? html`<span class="visually-hidden">. ${marks.sr}</span>` : ''}
    </span>
    <span class="chev" aria-hidden="true"></span>
  </a>`;
}

// Markers for a person row: open questions and new-since-the-document.
export function rowMarks(app, id) {
  const qs = app.openBy?.get(id)?.length || 0;
  const fresh = app.newSince?.get(id)?.state || null;
  const sr = [
    fresh === 'person' ? 'New since the 2023 document' : fresh === 'info' ? 'New information found' : '',
    qs ? (qs === 1 ? 'One question for you to decide' : `${qs} questions for you to decide`) : '',
  ].filter(Boolean).join('. ');
  return {
    cls: fresh ? ` hl-${fresh}` : '',
    html: qs ? '<span class="q-dot q-dot-av" aria-hidden="true">?</span>' : '',
    sr,
  };
}

export function announce(text) {
  const live = document.getElementById('live');
  if (!live) return;
  live.textContent = '';
  setTimeout(() => { live.textContent = text; }, 30);
}

export function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many || one + 's'}`;
}

export function joinNames(names) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// An estimated birth year, inline and quiet: "born ~1820", in a style of its own (never
// the family's "c.1818"), with the reason as a tooltip and for screen readers.
export function estInline(app, id, est, { prefix = 'born ' } = {}) {
  const why = estSentence(app.model, id, est);
  return html`<span class="est" title="${why}">${prefix}<span aria-hidden="true">~</span><span class="visually-hidden">about </span>${est.year}<span class="visually-hidden"> (an estimate. ${why})</span></span>`;
}

// The same, as a button that shows the reason on a line of its own (the person card).
// Returns { button, line }; the line starts hidden.
export function estToggle(app, id, est, key) {
  const why = estSentence(app.model, id, est);
  const lineId = `est-why-${key}`;
  return {
    button: html`<button type="button" class="est est-btn" data-est-toggle aria-expanded="false" aria-controls="${lineId}" title="An estimate. Tap to see why"><span aria-hidden="true">~</span><span class="visually-hidden">about </span>${est.year}<span class="visually-hidden">, an estimate</span></button>`,
    line: html`<p class="est-why" id="${lineId}" hidden>${why}</p>`,
  };
}

// "Both sides / O'Sullivan / Linehan": shown only when the tree names two or more sides.
export function sideFilter(app) {
  if (!app.sides?.length) return '';
  const opts = [{ id: 'all', label: app.sides.length === 2 ? 'Both sides' : 'Everyone' }, ...app.sides];
  return html`<div class="seg side-filter" role="group" aria-label="Which side of the family">${opts.map((s) => html`<button type="button" data-side="${s.id}" aria-pressed="${String((app.side || 'all') === s.id)}">${String(s.label).replace(/'/g, '\u2019')}</button>`)}</div>`;
}
