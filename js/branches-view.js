// The Branches view: the whole family as an indented, collapsible outline,
// reading top to bottom, with no sideways scrolling. Built from branches.js;
// person rows reuse personRow/avatar, so the living-people rule holds here too.

import { allUnions, buildOutline, filterOutline, initialOpen, pathTo } from './branches.js';
import { displayName, nameParts } from './model.js';
import { announce, html, joinNames, mount, personRow, plural, raw } from './ui.js';
import { matchesName } from './pages.js';
import { highlightKey } from './decide.js';

const STORE = 'ost.branches';
const ORDINAL = ['First', 'Second', 'Third', 'Fourth', 'Fifth'];
const TREE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/></svg>';

function session(key, value) {
  try {
    if (value === undefined) return JSON.parse(sessionStorage.getItem(key) || 'null');
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch (e) { return null; }
  return null;
}

export class BranchesView {
  constructor(app, el) {
    this.app = app;
    this.el = el;
    this.outline = null;
    this.forModel = null;
    this.renderedFor = null; // viewer id the HTML was drawn for
    this.open = new Set();
    this.query = '';
    this.selectedId = null;
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('input', (e) => { if (e.target.id === 'br-q') this.applyFilter(e.target.value); });
  }

  get model() { return this.app.treeModel || this.app.model; }

  // Build and draw if the data or the viewer changed. Returns true if drawn afresh.
  ensure() {
    if (this.forModel !== this.model) {
      this.outline = buildOutline(this.model);
      this.forModel = this.model;
      this.renderedFor = null;
    }
    if (this.renderedFor === this.app.viewerId) return false;
    const saved = session(STORE);
    const known = (ids) => ids.filter((id) => this.outline.unionInfo.has(id));
    this.open = saved && saved.viewer === this.app.viewerId && Array.isArray(saved.open)
      ? new Set(known(saved.open))
      : initialOpen(this.outline, this.model, this.app.viewerId);
    this.save();
    this.render();
    this.renderedFor = this.app.viewerId;
    return true;
  }

  save() { session(STORE, { viewer: this.app.viewerId, open: [...this.open] }); }

  // opts: { targetId, familyOf, fresh }
  show({ targetId = null, familyOf = null, fresh = false } = {}) {
    const redrawn = this.ensure();
    if (targetId && this.outline.placement.has(targetId)) {
      for (const u of pathTo(this.outline, targetId)) this.open.add(u);
      this.save();
      this.applyOpen();
      this.flash(targetId);
      return;
    }
    if (familyOf && this.outline.familyOf.has(familyOf)) {
      const sec = this.el.querySelector(`#brf-${CSS.escape(this.outline.familyOf.get(familyOf))}`);
      if (sec) {
        sec.scrollIntoView({ block: 'start' });
        sec.querySelector('h3')?.focus({ preventScroll: true });
      }
      return;
    }
    if (fresh || redrawn) {
      const you = this.el.querySelector(`#br-${CSS.escape(this.app.viewerId)}`);
      if (you) requestAnimationFrame(() => you.scrollIntoView({ block: 'center' }));
    }
  }

  // The person whose panel is open.
  select(id) {
    this.ensure();
    this.selectedId = id;
    for (const el of this.el.querySelectorAll('.is-selected')) el.classList.remove('is-selected');
    const row = id && this.el.querySelector(`#br-${CSS.escape(id)}`);
    if (!row) return;
    row.classList.add('is-selected');
    let changed = false;
    for (const u of pathTo(this.outline, id)) if (!this.open.has(u)) { this.open.add(u); changed = true; }
    if (changed) { this.save(); this.applyOpen(); }
    const r = row.getBoundingClientRect();
    const box = this.el.getBoundingClientRect();
    if (r.top < box.top || r.bottom > box.bottom) row.scrollIntoView({ block: 'center' });
  }

  focusRow(id) {
    this.el.querySelector(`#br-${CSS.escape(id)} .row-link`)?.focus({ preventScroll: true });
  }

  flash(id) {
    const row = this.el.querySelector(`#br-${CSS.escape(id)}`);
    if (!row) return;
    row.scrollIntoView({ block: 'center' });
    row.classList.remove('is-target');
    void row.offsetWidth;
    row.classList.add('is-target');
    row.querySelector('.row-link')?.focus({ preventScroll: true });
  }

  // ---------- drawing ----------
  render() {
    const { model, outline } = this;
    const main = outline.sections.find((s) => s.kind === 'main');
    const families = outline.sections.filter((s) => s.kind === 'family');
    const others = outline.sections.filter((s) => s.kind === 'other');
    const rootU = main && model.unions.get(main.unionId);
    const couple = rootU ? joinNames(rootU.partners.filter((p) => model.get(p)).map((p) => displayName(model.get(p)))) : '';
    mount(this.el, html`<div class="br-page">
      <header class="br-head">
        <h1 tabindex="-1">Every branch of the family</h1>
        <p class="br-lede">From ${couple || 'the earliest couple'} down to today. Tap a name to read about them. Each family opens and closes with its own button.</p>
        <div class="br-tools">
          <div class="search-box br-filter">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5.5 5.5"/></svg>
            <label class="visually-hidden" for="br-q">Find a name in the branches</label>
            <input class="field" id="br-q" type="search" autocomplete="off" spellcheck="false" placeholder="Find a name" value="${this.query}">
          </div>
          <div class="br-buttons">
            <button type="button" class="btn btn-quiet" data-br="open-all">Open all</button>
            <button type="button" class="btn btn-quiet" data-br="close-all">Close all</button>
          </div>
        </div>
        <p class="br-status" role="status" aria-live="polite"></p>
        ${highlightKey(this.app)}
      </header>
      ${main ? html`<section class="br-section" aria-labelledby="br-h-main">
        <h2 id="br-h-main" class="visually-hidden">Descendants of ${couple}</h2>
        <ul class="br-list" role="list">${main.nodes.map((n) => this.nodeHtml(n))}</ul>
      </section>` : ''}
      ${families.length ? html`<section class="br-section br-families" aria-labelledby="br-h-fam">
        <h2 id="br-h-fam">Families that married in</h2>
        <p class="br-sub">Where the parents of someone who married into the family are known, their family is here, ending with the person who married in.</p>
        ${families.map((s) => this.familyHtml(s))}
      </section>` : ''}
      ${others.length ? html`<section class="br-section br-families" aria-labelledby="br-h-other">
        <h2 id="br-h-other">Not yet connected</h2>
        <p class="br-sub">People in the tree whose link to the family is not recorded yet.</p>
        <ul class="br-list" role="list">${others.flatMap((s) => s.nodes.map((n) => this.nodeHtml(n)))}</ul>
      </section>` : ''}
    </div>`);
    if (this.query) this.applyFilter(this.query, { quiet: true });
    if (this.selectedId) this.select(this.selectedId);
  }

  familyHtml(s) {
    const { model } = this;
    const spouses = s.spouses.map((id) => model.get(id)).filter(Boolean);
    const title = spouses.length ? `${joinNames(spouses.map((p) => displayName(p)))}’s family` : 'A family';
    const married = spouses.map((p) => {
      const ps = model.partnersOf(p.id).map(({ id }) => displayName(model.get(id)));
      return ps.length ? `${nameParts(p).given} married ${joinNames(ps)}.` : '';
    }).filter(Boolean).join(' ');
    return html`<section class="br-family" id="brf-${s.key}" aria-labelledby="brf-h-${s.key}">
      <h3 id="brf-h-${s.key}" tabindex="-1">${title}</h3>
      ${married ? html`<p class="br-sub">${married}</p>` : ''}
      <ul class="br-list" role="list">${s.nodes.map((n) => this.nodeHtml(n))}</ul>
    </section>`;
  }

  treeLink(id) {
    const name = displayName(this.model.get(id));
    return html`<a class="br-tree" href="#/tree/${id}" aria-label="Tree around ${name}" title="Tree around ${name}">${raw(TREE_ICON)}<span class="br-tree-word" aria-hidden="true">Tree</span></a>`;
  }

  familyLink(id) {
    const key = this.outline.familyOf.get(id);
    if (!key) return '';
    const word = this.model.sexWord(id, 'His', 'Her', 'Their');
    return html`<a class="br-small-link" href="#/branches/family/${id}">${word} family ›</a>`;
  }

  nodeHtml(node) {
    const { model, app } = this;
    const id = node.id;
    const you = id === app.viewerId ? ' is-you' : '';
    if (node.ref) {
      const p = model.get(id);
      return html`<li class="br-item br-ref" data-row="${node.row}">
        <div class="br-row br-row-ref${you}">
          ${personRow(app, id)}
          ${this.treeLink(id)}
        </div>
        <p class="br-extra"><a class="br-small-link" href="#/branches/${id}">Where ${nameParts(p).given} sits in the family ›</a></p>
      </li>`;
    }
    const withPartner = node.unions.filter((u) => u.partner).length;
    let k = 0;
    const unions = node.unions.map((u) => {
      const partner = u.partner ? model.get(u.partner) : null;
      let label = '';
      if (partner) {
        const un = model.unions.get(u.id);
        const word = un?.kind === 'partnership' ? 'partner' : model.sexWord(u.partner, 'husband', 'wife', 'spouse');
        label = withPartner > 1 ? `${ORDINAL[k] || `${k + 1}th`} ${word}` : word[0].toUpperCase() + word.slice(1);
        k++;
      }
      const partnerYou = u.partner === app.viewerId ? ' is-you' : '';
      const partnerNew = u.partner && !u.partnerRef ? this.hl(u.partner) : '';
      const partnerLine = partner ? html`<div class="br-partner${partnerYou}"${u.partnerRef ? '' : raw(` id="br-${u.partner}"`)}>
          <div class="br-partner-row${partnerNew}">
            ${personRow(app, u.partner, { nameHtml: html`<span class="br-label">${label}</span>${displayName(partner)}`.__raw })}
            ${this.treeLink(u.partner)}
          </div>
          ${u.partnerRef
            ? html`<p class="br-extra"><a class="br-small-link" href="#/branches/${u.partner}">${u.again ? `Their children are listed under ${nameParts(partner).given}` : `${nameParts(partner).given} is also in the family above`} ›</a></p>`
            : (this.outline.familyOf.has(u.partner) ? html`<p class="br-extra">${this.familyLink(u.partner)}</p>` : '')}
        </div>` : '';
      if (!u.children.length) return html`<div class="br-union">${partnerLine}</div>`;
      const isOpen = this.open.has(u.id);
      const info = this.outline.unionInfo.get(u.id);
      const names = joinNames([id, u.partner].filter(Boolean).map((x) => nameParts(model.get(x)).given));
      return html`<div class="br-union">
        ${partnerLine}
        <button type="button" class="br-toggle" data-union="${u.id}" aria-expanded="${String(isOpen)}" aria-controls="brc-${u.id}">
          <span class="br-tog-icon" aria-hidden="true"></span>
          <span class="br-tog-text">${this.toggleText(isOpen, info.children)}</span><span class="visually-hidden"> of ${names}</span>
          ${info.descendants > info.children ? html`<span class="br-tog-more">${info.descendants} in this branch</span>` : ''}
        </button>
        <ul class="br-children" id="brc-${u.id}" role="list"${isOpen ? '' : raw(' hidden')}>${u.children.map((c) => this.nodeHtml(c))}</ul>
      </div>`;
    });
    return html`<li class="br-item" data-row="${node.row}">
      <div class="br-row${you}${this.hl(id)}" id="br-${id}">
        ${personRow(app, id)}
        ${this.treeLink(id)}
      </div>
      ${unions}
    </li>`;
  }

  // New since the 2023 document: a ring on the row (see app.css, "Highlights").
  hl(id) {
    const s = this.app.newSince?.get(id)?.state;
    return s ? ` hl-${s}` : '';
  }

  toggleText(open, n) {
    if (n === 1) return open ? 'Hide the child' : 'Show 1 child';
    return open ? `Hide the ${n} children` : `Show ${n} children`;
  }

  // ---------- open / close ----------
  setUnion(btn, open) {
    const ul = this.el.querySelector(`#${CSS.escape(btn.getAttribute('aria-controls'))}`);
    btn.setAttribute('aria-expanded', String(open));
    if (ul) ul.hidden = !open;
    const n = this.outline.unionInfo.get(btn.dataset.union)?.children || 0;
    btn.querySelector('.br-tog-text').textContent = this.toggleText(open, n);
  }

  applyOpen(openSet = this.open) {
    for (const btn of this.el.querySelectorAll('.br-toggle')) this.setUnion(btn, openSet.has(btn.dataset.union));
  }

  onClick(e) {
    const t = e.target.closest('[data-union]');
    if (t) {
      const open = t.getAttribute('aria-expanded') !== 'true';
      if (open) this.open.add(t.dataset.union); else this.open.delete(t.dataset.union);
      this.save();
      this.setUnion(t, open);
      return;
    }
    const b = e.target.closest('[data-br]');
    if (!b) return;
    if (b.dataset.br === 'open-all') {
      this.open = allUnions(this.outline);
      this.save();
      if (this.query) this.applyFilter('', { quiet: true, clearInput: true });
      this.applyOpen();
      announce('Every family is open');
    } else if (b.dataset.br === 'close-all') {
      this.open = new Set();
      this.save();
      if (this.query) this.applyFilter('', { quiet: true, clearInput: true });
      this.applyOpen();
      announce('Every family is closed');
    }
  }

  // ---------- filter ----------
  applyFilter(q, { quiet = false, clearInput = false } = {}) {
    this.query = q.trim();
    if (clearInput) { const input = this.el.querySelector('#br-q'); if (input) input.value = ''; }
    const status = this.el.querySelector('.br-status');
    const items = this.el.querySelectorAll('[data-row]');
    if (!this.query) {
      for (const li of items) li.classList.remove('is-out');
      this.el.classList.remove('is-filtering');
      this.applyOpen();
      if (status) status.textContent = '';
      return;
    }
    const res = filterOutline(this.outline, (id) => matchesName(this.model.get(id), this.query));
    for (const li of items) li.classList.toggle('is-out', !res.rows.has(li.dataset.row));
    this.el.classList.add('is-filtering');
    this.applyOpen(res.open);
    // The families above a match open for context, but the saved state is unchanged.
    if (status && !quiet) {
      status.textContent = res.count
        ? `${res.count === 1 ? 'One person matches' : `${res.count} people match`}, shown with the families above them. Clear the box to see everyone.`
        : `No one called “${this.query}” in the tree yet.`;
    }
  }
}
