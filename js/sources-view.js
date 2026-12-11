// The Sources page (#/sources): the websites and archives the records came
// from, one block per archive, each with the records used from it and the people
// they are cited for. Everything comes from tree.json (archives[] and sources[]);
// the grouping rules are in sources.js.
//
//   #/sources                 the page
//   #/sources/<archive id>    opened at that archive, its list of records open
//   …?s=<source id>           and that record marked

import { ancestorDistances, displayName, formatDate, formatDateShort, smartQuotes } from './model.js';
import { html, plural, raw, ratingLegend } from './ui.js';
import { compilerPhrase } from './pages.js';
import { groupSources, keySources, privateTitle } from './sources.js';

const MAX_NAMES = 12;

function externalLink(url, text, cls = '') {
  return html`<a${cls ? raw(` class="${cls}"`) : ''} href="${url}" target="_blank" rel="noopener noreferrer">${text}<span class="visually-hidden"> (opens in a new tab)</span></a>`;
}

function peopleLinks(app, ids) {
  return ids.map((id, i) => html`${i ? ', ' : ''}<a class="tl-person" href="#/person/${id}">${displayName(app.model.get(id))}</a>`);
}

// Who a record is cited for, as person links (the card opens in place).
function citedFor(app, rec) {
  const { model } = app;
  if (rec.source.id === model.meta.defaultSource) return html`<p class="src-who">The starting point for everyone in the tree.</p>`;
  const ids = rec.people.filter((id) => model.get(id));
  const history = rec.events.some((e) => e.kind === 'context');
  const parts = [];
  if (ids.length) {
    const shown = ids.slice(0, MAX_NAMES);
    parts.push(html`<p class="src-who">For ${peopleLinks(app, shown)}${ids.length > shown.length ? ` and ${plural(ids.length - shown.length, 'other')}` : ''}</p>`);
  }
  if (history) parts.push(html`<p class="src-who">Used for the timeline’s “In Ireland” notes.</p>`);
  return parts.length ? html`${parts}` : '';
}

function recordItem(app, rec, marked) {
  const s = rec.source;
  return html`<li class="src-rec${marked ? ' is-marked' : ''}" id="sr-${s.id}">
    <p class="src-rec-title">${smartQuotes(privateTitle(app.model.tree, s.title || 'Untitled source'))}</p>
    <p class="src-rec-meta">${s.date ? html`<span>${formatDate(s.date)}</span>` : ''}${s.url ? externalLink(s.url, 'See it online') : ''}</p>
    ${citedFor(app, rec)}
  </li>`;
}

function archiveFacts(a) {
  const rows = [
    ['What it holds', a.covers],
    ['How to search it', a.howTo],
    ['Cost', a.cost],
  ].filter(([, v]) => v);
  return rows.length ? html`<dl class="src-facts">${rows.map(([k, v]) => html`<div><dt>${k}</dt><dd>${smartQuotes(v)}</dd></div>`)}</dl>` : '';
}

function archiveHead(a, tag = 'h2') {
  const name = smartQuotes(a.name);
  const inner = a.url ? externalLink(a.url, name) : html`${name}`;
  return html`${raw(`<${tag} class="src-name" id="src-h-${a.id}" tabindex="-1">`)}${inner}${raw(`</${tag}>`)}${a.url ? html`<p class="src-url">${a.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</p>` : ''}`;
}

function archiveBlock(app, g, { open = false, mark = null } = {}) {
  const a = g.archive;
  return html`<section class="src-archive${g.family ? ' is-family' : ''}" id="src-${a.id}" aria-labelledby="src-h-${a.id}">
    ${archiveHead(a)}
    ${archiveFacts(a)}
    ${a.note ? html`<p class="src-note">${smartQuotes(a.note)}</p>` : ''}
    <details class="src-records"${open ? raw(' open') : ''}>
      <summary>${plural(g.count, 'record')} used on this site</summary>
      <ul class="src-rec-list">${g.records.map((rec) => recordItem(app, rec, rec.source.id === mark))}</ul>
    </details>
  </section>`;
}

function keyStrip(app, groups) {
  const { model } = app;
  const tree = model.tree;
  const fam = groups.used.find((g) => g.family);
  const familyArchiveId = fam?.archive.id || null;
  const line = new Set(ancestorDistances(model, app.viewerId).keys());
  let list = keySources(tree, { lineIds: line, familyArchiveId });
  let mine = true;
  if (list.length < 4) { list = keySources(tree, { familyArchiveId }); mine = false; }
  if (!list.length) return '';
  const archiveOf = app.archiveOf || new Map();
  const nameOf = new Map(groups.used.map((g) => [g.archive.id, g.archive.short || g.archive.name]));
  return html`<section class="section src-key" aria-labelledby="h-src-key">
    <h2 id="h-src-key">Key records</h2>
    <p class="sub">${mine ? 'The records behind the main events in your own line, oldest first.' : 'The records behind the main events in the family’s story, oldest first.'}</p>
    <ol class="src-key-list">${list.map((s) => {
      const arch = archiveOf.get(s.id);
      return html`<li class="src-key-item">
        <p class="src-key-date" title="${s.date ? formatDate(s.date) : ''}">${s.date ? formatDateShort(s.date) : 'Undated'}</p>
        <p class="src-key-title">${smartQuotes(privateTitle(tree, s.title || 'Untitled source'))}</p>
        <p class="src-key-meta">${arch ? html`<a href="#/sources/${arch}?s=${encodeURIComponent(s.id)}" data-src-jump="${arch}" data-src-mark="${s.id}">${smartQuotes(nameOf.get(arch) || 'Where it is from')}</a>` : ''}${s.url ? externalLink(s.url, 'See it online') : ''}</p>
      </li>`;
    })}</ol>
  </section>`;
}

export function renderSources(app, { archiveId = null, mark = null } = {}) {
  const { model } = app;
  const meta = model.meta;
  const tree = model.tree;
  const groups = groupSources(tree);
  const doc = model.sources.get(meta.defaultSource);
  const who = compilerPhrase(app);
  const docPhrase = doc ? `the family’s own ${doc.date ? `${doc.date} ` : ''}document, compiled by ${who}` : `what the family has passed on`;
  return html`<div class="page page-narrow src-page" data-person-sheet>
    <p class="eyebrow">Sources</p>
    <h1 tabindex="-1">Where the records come from</h1>
    <p class="lede src-lede">The starting point is ${docPhrase}. Everything found since comes from the websites and archives below. Every fact on this site carries one of these labels, so you can see what has been checked:</p>
    <div class="src-legend">${ratingLegend(meta)}</div>
    <p class="src-hint">Each name below links to its website, which opens in a new tab (you need a connection for those). Tap a person’s name to see them without leaving this page.</p>
    ${keyStrip(app, groups)}
    <section class="section" aria-labelledby="h-src-used">
      <h2 id="h-src-used">The websites and archives</h2>
      <p class="sub">${plural(groups.used.length, 'place')} the records on this site came from: the family’s own papers first, then the rest by how much they were used.</p>
      ${groups.used.map((g) => archiveBlock(app, g, { open: g.archive.id === archiveId, mark: g.archive.id === archiveId ? mark : null }))}
    </section>
    ${groups.unmatched.length ? html`<section class="section" aria-labelledby="h-src-other">
      <h2 id="h-src-other">Other sources</h2>
      <p class="sub">Not yet linked to a website or archive above.</p>
      <ul class="src-rec-list">${groups.unmatched.map((rec) => recordItem(app, rec, rec.source.id === mark))}</ul>
    </section>` : ''}
    ${groups.notYet.length ? html`<section class="section src-next" aria-labelledby="h-src-next">
      <h2 id="h-src-next">Not yet used: where to look next</h2>
      <p class="sub">Nothing on this site comes from these yet. They are the next places to search.</p>
      ${groups.notYet.map((a) => html`<section class="src-archive is-next" id="src-${a.id}" aria-labelledby="src-h-${a.id}">
        ${archiveHead(a, 'h3')}
        ${archiveFacts(a)}
      </section>`)}
    </section>` : ''}
    <p class="footer-note">This page is built from the list of websites and archives in the family tree’s data file, so it can be kept up to date there.${meta.updated ? ` Last updated ${formatDate(meta.updated)}.` : ''}</p>
  </div>`;
}

// After the page is shown: open at an archive (and a record) when the link asks for it;
// "Key records" links jump within the page.
export function wireSources(root, { archiveId = null, mark = null } = {}) {
  const go = (id, sid) => {
    const block = root.querySelector(`#src-${CSS.escape(id)}`);
    if (!block) return;
    const det = block.querySelector('details');
    if (det) det.open = true;
    for (const m of root.querySelectorAll('.src-rec.is-marked')) m.classList.remove('is-marked');
    const rec = sid ? block.querySelector(`#sr-${CSS.escape(sid)}`) : null;
    if (rec) rec.classList.add('is-marked');
    (rec || block).scrollIntoView({ block: rec ? 'center' : 'start' });
    block.querySelector('.src-name')?.focus({ preventScroll: true });
  };
  if (archiveId) requestAnimationFrame(() => go(archiveId, mark));
  root.addEventListener('click', (e) => {
    const a = e.target.closest('[data-src-jump]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    history.replaceState(null, '', a.getAttribute('href'));
    go(a.dataset.srcJump, a.dataset.srcMark);
  });
  if (!printHooked) {
    printHooked = true;
    // On paper every list of records is open.
    window.addEventListener('beforeprint', () => { for (const d of document.querySelectorAll('.src-page details')) d.open = true; });
  }
}
let printHooked = false;
