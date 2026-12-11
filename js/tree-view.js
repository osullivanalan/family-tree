// The tree canvas: draws a layout as SVG and handles pan, zoom, pinch,
// keyboard and the fold/unfold buttons.

import { SIZE, layoutAll, layoutFocus } from './layout.js';
import { RATING_WORDS, buildModel, displayName, initials, isLiving, lifeYears, nameParts, yearsRating } from './model.js';
import { cardLabel } from './kinship.js';
import { birthEstimate, estSentence } from './estimates.js';
import { esc, photoSrc, reducedMotion, announce } from './ui.js';

const MIN_K = 0.12;
const MAX_K = 2.4;
const FAR_K = 0.5; // below this, cards show the first name only, larger

let measureCtx = null;
function textWidth(text, font) {
  if (typeof document === 'undefined') return text.length * 9;
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

// Shrink to fit, then shorten with an ellipsis.
function fitText(text, { size, min, weight = 400, family, max }) {
  let s = size;
  const f = (px) => `${weight} ${px}px ${family}`;
  while (s > min && textWidth(text, f(s)) > max) s -= 0.5;
  if (textWidth(text, f(s)) <= max) return { text, size: s, cut: false };
  let t = text;
  while (t.length > 1 && textWidth(t + '…', f(s)) > max) t = t.slice(0, -1);
  return { text: t.trimEnd() + '…', size: s, cut: true };
}

const SERIF = "Newsreader, Georgia, serif";
const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

export class TreeView {
  constructor(app, stage) {
    this.app = app;
    this.stage = stage;
    this.t = { x: 0, y: 0, k: 1 };
    this.layout = null;
    this.mode = 'focus';
    this.focusId = null;
    this.selectedId = null;
    this.toggled = new Map();
    this.pointers = new Map();
    this.suppressClick = false;
    this.anim = null;

    stage.innerHTML = '<svg class="tree" role="group" aria-roledescription="family tree"><g class="vp"><g class="lines"></g><g class="toggles"></g><g class="nodes"></g></g></svg>';
    this.svg = stage.querySelector('svg');
    this.vp = stage.querySelector('.vp');
    this.bind();
    this.ro = new ResizeObserver(() => this.onResize());
    this.ro.observe(stage);
    this.lastSize = { w: stage.clientWidth, h: stage.clientHeight };
  }

  get size() {
    return { w: this.stage.clientWidth || 1, h: this.stage.clientHeight || 1 };
  }

  // Show a mode. opts: { mode, focusId, selectedId, centreId, reset }
  show(opts) {
    const modeChanged = opts.mode !== this.mode || (opts.mode !== 'all' && opts.focusId !== this.focusId);
    if (modeChanged) this.toggled = new Map();
    this.mode = opts.mode;
    this.focusId = opts.focusId;
    this.selectedId = opts.selectedId || null;
    this.compute();
    this.draw();
    if (modeChanged || opts.reset || !this.hasView) {
      this.initialView(opts.centreId);
      this.hasView = true;
    } else if (opts.centreId) {
      this.ensureVisible(opts.centreId);
    }
  }

  compute() {
    const { model } = this.app;
    if (this.mode === 'line') {
      // Only one person's line: the tree is laid out as if nobody else existed.
      const sub = this.lineModel(this.focusId);
      this.layout = layoutFocus(sub, this.focusId, { toggled: this.toggled });
    } else {
      this.layout = this.mode === 'all'
        ? layoutAll(this.app.treeModel || model, { viewerId: this.app.viewerId, toggled: this.toggled })
        : layoutFocus(model, this.focusId, { toggled: this.toggled });
    }
    this.byId = new Map();
    for (const n of this.layout.nodes) if (!n.ref || !this.byId.has(n.id)) this.byId.set(n.id, n);
  }

  refresh() {
    this.compute();
    this.draw();
  }

  initialView(centreId) {
    const { w, h } = this.size;
    const phone = w < 600;
    if (this.mode === 'all' && !centreId) {
      const k = phone ? 0.8 : (h < 700 ? 0.9 : 1);
      this.centreOn(this.app.viewerId, k, false, 0.42);
      return;
    }
    const id = centreId || this.focusId;
    const k = phone ? 0.8 : (h < 700 ? 0.9 : 1);
    this.centreOn(id, k, false, 0.42);
  }

  centreOn(id, k = this.t.k, animate = true, yFrac = 0.45) {
    const n = this.byId.get(id);
    if (!n) return;
    const { w, h } = this.size;
    const target = { k, x: w / 2 - (n.x + n.w / 2) * k, y: h * yFrac - (n.y + n.h / 2) * k };
    this.setView(target, animate);
  }

  ensureVisible(id) {
    const n = this.byId.get(id);
    if (!n) return;
    const { w, h } = this.size;
    const { x, y, k } = this.t;
    const sx = n.x * k + x; const sy = n.y * k + y;
    const margin = 24;
    if (sx < margin || sy < margin || sx + n.w * k > w - margin || sy + n.h * k > h - margin) {
      this.centreOn(id, Math.max(k, 0.6), true);
    }
  }

  fit(animate = true) {
    const b = this.layout.bounds;
    const { w, h } = this.size;
    const pad = 48;
    const top = pad;
    const k = Math.max(MIN_K, Math.min(1.2, (w - pad * 2) / b.w, (h - pad - top) / b.h));
    this.setView({ k, x: (w - b.w * k) / 2 - b.x * k, y: top + (h - top - pad - b.h * k) / 2 - b.y * k }, animate);
  }

  zoomBy(factor, sx, sy, animate = true) {
    const { w, h } = this.size;
    if (sx == null) { sx = w / 2; sy = h / 2; }
    const k = Math.max(MIN_K, Math.min(MAX_K, this.t.k * factor));
    const r = k / this.t.k;
    this.setView({ k, x: sx - (sx - this.t.x) * r, y: sy - (sy - this.t.y) * r }, animate);
  }

  panBy(dx, dy) {
    this.setView({ k: this.t.k, x: this.t.x + dx, y: this.t.y + dy }, false);
  }

  setView(target, animate) {
    if (this.anim) cancelAnimationFrame(this.anim);
    if (!animate || reducedMotion()) { this.t = { ...target }; this.apply(); return; }
    const from = { ...this.t };
    const start = performance.now();
    const dur = 360;
    const ease = (p) => 1 - Math.pow(1 - p, 3);
    const step = (now) => {
      const p = Math.min(1, (now - start) / dur);
      const e = ease(p);
      this.t = { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, k: from.k + (target.k - from.k) * e };
      this.apply();
      if (p < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }

  apply() {
    const { x, y, k } = this.t;
    this.vp.setAttribute('transform', `translate(${x.toFixed(2)},${y.toFixed(2)}) scale(${k.toFixed(4)})`);
    this.svg.classList.toggle('far', k < FAR_K);
  }

  onResize() {
    const { w, h } = this.size;
    const dw = w - this.lastSize.w; const dh = h - this.lastSize.h;
    this.lastSize = { w, h };
    if (dw || dh) { this.t.x += dw / 2; this.t.y += dh / 2; this.apply(); }
  }

  // A model holding only one person's line: their ancestors, their descendants, and the
  // husbands and wives along the way. Brothers, sisters and cousins are left out.
  lineModel(id) {
    const { model } = this.app;
    const { line, partners } = this.pathFor(id);
    const keep = new Set([...line, ...partners]);
    const unions = [];
    for (const u of model.unions.values()) {
      const kids = (u.children || []).filter((c) => line.has(c));
      const ps = (u.partners || []).filter((x) => keep.has(x));
      const own = (u.partners || []).includes(id);
      if (!kids.length && !own) continue;
      if (!ps.some((x) => line.has(x)) && !kids.length) continue;
      unions.push({ ...u, partners: ps, children: kids });
    }
    for (const u of unions) for (const x of u.partners) keep.add(x);
    return buildModel({ ...model.tree, people: [...model.people.values()].filter((p) => keep.has(p.id)), unions });
  }

  // ---------- the selected person's line ----------
  // Everyone the selected person descends from, and everyone descended from them:
  // { line: Set of ids, partners: Set of ids married into that line }.
  pathFor(id) {
    const { model } = this.app;
    if (!id || !model.get(id)) return null;
    const line = new Set([id]);
    const up = [id];
    while (up.length) for (const p of model.parentsOf(up.pop())) if (!line.has(p.id ?? p)) { line.add(p.id ?? p); up.push(p.id ?? p); }
    const partners = new Set();
    const down = [id];
    const seen = new Set([id]);
    while (down.length) {
      const cur = down.pop();
      for (const u of model.unionsFor(cur)) {
        const kids = (u.children || []).filter((c) => model.get(c));
        if (cur !== id && !kids.length) continue;
        for (const x of u.partners || []) if (x !== cur && !line.has(x)) partners.add(x);
        for (const c of kids) if (!seen.has(c)) { seen.add(c); line.add(c); down.push(c); }
      }
    }
    return { line, partners };
  }

  // The lines that join the selected person's line, drawn over the plain ones.
  pathLines() {
    const P = this.path;
    if (!P) return [];
    const { model } = this.app;
    const L = this.layout;
    const near = (a, b) => Math.abs(a - b) < 1.5;
    const out = [];
    const add = (s) => out.push(`<line class="on-path" x1="${s.x1}" y1="${s.y1}" x2="${s.x2}" y2="${s.y2}"/>`);
    const byUnion = new Map();
    for (const s of L.segs) { if (!byUnion.has(s.union)) byUnion.set(s.union, []); byUnion.get(s.union).push(s); }
    for (const [uid, segs] of byUnion) {
      const u = model.unions.get(uid);
      if (!u) continue;
      const kids = (u.children || []).filter((c) => P.line.has(c));
      const own = (u.partners || []).includes(this.selectedId);
      if (!kids.length && !own) continue;
      for (const s of segs) if (s.kind === 'marriage') add(s);
      if (!kids.length) continue;
      // Where each child on the line hangs: the centre of their card.
      const xs = L.nodes.filter((n) => kids.includes(n.id)).map((n) => ({ x: n.x + SIZE.W / 2, y: n.y }));
      for (const bar of segs.filter((s) => s.kind === 'bar')) {
        const stems = segs.filter((s) => s.kind === 'stem' && near(s.y1, bar.y1) && xs.some((k) => near(k.x, s.x1) && near(k.y, s.y2)));
        if (!stems.length) continue;
        const drop = segs.find((s) => s.kind === 'drop' && near(s.y2, bar.y1));
        for (const st of stems) add(st);
        if (drop) add(drop);
        const pts = [...stems.map((st) => st.x1), ...(drop ? [drop.x1] : [])];
        const l = Math.min(...pts); const r = Math.max(...pts);
        if (r > l) add({ x1: l, y1: bar.y1, x2: r, y2: bar.y1 });
      }
      // No bar: a single child straight below, or a drop to a card.
      if (!segs.some((s) => s.kind === 'bar')) {
        for (const s of segs) {
          if (s.kind === 'stem' && xs.some((k) => near(k.x, s.x1) && near(k.y, s.y2))) add(s);
          if (s.kind === 'drop' && (xs.some((k) => near(k.x, s.x1)) || segs.some((t) => t.kind === 'stem' && near(t.x1, s.x1)))) add(s);
        }
      }
    }
    return out;
  }

  // ---------- drawing ----------
  draw() {
    const L = this.layout;
    const app = this.app;
    const lines = [];
    for (const s of L.segs) {
      lines.push(`<line x1="${s.x1}" y1="${s.y1}" x2="${s.x2}" y2="${s.y2}"/>`);
    }
    // A small ring where a couple's line meets the line down to the children.
    const rings = [];
    for (const s of L.segs) {
      if (s.kind === 'marriage' && s.y1 === s.y2) rings.push(`<circle class="ring" cx="${(s.x1 + s.x2) / 2}" cy="${s.y1}" r="4.5"/>`);
    }
    this.path = this.mode === 'line' ? null : this.pathFor(this.selectedId);
    this.vp.querySelector('.lines').innerHTML = lines.join('') + this.pathLines().join('') + rings.join('');

    const toggles = [];
    for (const t of L.toggles) {
      const p = app.model.get(t.pid);
      const who = displayName(p);
      if (t.collapsed) {
        const label = t.count === 1 ? 'Show 1 child' : `Show ${t.count} children`;
        const w = textWidth(label, `600 15px ${SANS}`) + 34;
        toggles.push(`<g class="toggle" role="button" tabindex="0" data-toggle="${esc(t.pid)}" aria-expanded="false" aria-label="${esc(label)} of ${esc(who)}" transform="translate(${t.x},${t.y})">
          <rect class="hit" x="${-w / 2 - 6}" y="-22" width="${w + 12}" height="44"/><rect x="${-w / 2}" y="-16" width="${w}" height="32" rx="16"/><text x="0" y="1">${esc(label)}</text></g>`);
      } else {
        toggles.push(`<g class="toggle" role="button" tabindex="0" data-toggle="${esc(t.pid)}" aria-expanded="true" aria-label="Hide the children of ${esc(who)}" transform="translate(${t.x},${t.y})">
          <title>Hide children</title><circle class="hit" r="21"/><circle r="12"/><line class="minus" x1="-5" y1="0" x2="5" y2="0"/></g>`);
      }
    }
    for (const b of L.badges) {
      const p = app.model.get(b.target);
      if (b.kind === 'parents') {
        const pron = p.sex === 'f' ? 'Her' : p.sex === 'm' ? 'His' : 'Their';
        const ps = b.parents.map((id) => app.model.get(id));
        const word = ps.length > 1 ? 'parents' : ps[0].sex === 'm' ? 'father' : ps[0].sex === 'f' ? 'mother' : 'parent';
        const label = `${pron} ${word}`;
        const w = textWidth(label + ' ›', `600 15px ${SANS}`) + 12;
        const names = ps.map((x) => displayName(x)).join(' and ');
        toggles.push(`<a class="badge" href="#/tree/${esc(b.target)}" aria-label="${esc(nameParts(p).given)}’s ${esc(word)}, ${esc(names)}. Show the tree around ${esc(displayName(p))}" transform="translate(${b.x},${b.y})">
          <title>${esc(names)}</title><rect x="-4" y="-14" width="${w}" height="28" rx="6"/><text x="2" y="1">${esc(label)} ›</text></a>`);
        continue;
      }
      const parents = app.model.parentsOf(b.target).map((id) => nameParts(app.model.get(id)).given);
      const label = b.count === 1 ? '1 other child' : `${b.count} other children`;
      const w = textWidth(label + ' ›', `600 15px ${SANS}`) + 12;
      toggles.push(`<a class="badge" href="#/tree/${esc(b.target)}" aria-label="${esc(parents.join(' and '))} had ${esc(label)}. Show them, centred on ${esc(displayName(p))}" transform="translate(${b.x},${b.y})">
        <rect x="-4" y="-14" width="${w}" height="28" rx="6"/><text x="2" y="1">${esc(label)} ›</text></a>`);
    }
    this.vp.querySelector('.toggles').innerHTML = toggles.join('');

    const nodes = L.nodes.map((n) => this.card(n)).join('');
    this.vp.querySelector('.nodes').innerHTML = nodes;
    this.svg.setAttribute('aria-label', this.mode === 'all'
      ? `The whole family tree, ${L.nodes.length} people`
      : `Family tree around ${displayName(app.model.get(this.focusId))}`);
    this.apply();
  }

  card(n) {
    const app = this.app;
    const p = app.model.get(n.id);
    const { W, H } = SIZE;
    const living = isLiving(p);
    const parts = nameParts(p);
    const rel = app.rel(n.id);
    const relText = cardLabel(rel, 30);
    const recorded = lifeYears(p);
    // No years at all: the estimated birth year, quietly (italic), never rated.
    const est = recorded ? null : birthEstimate(app.model, n.id);
    const years = recorded || (est ? `born ~${est.year}` : '');
    const rating = recorded ? yearsRating(app.model, p) : null;
    // Family knowledge is the baseline, so cards only flag years that a record has rated.
    const ratingWord = rating && rating !== 'family' && years ? RATING_WORDS[rating].short.toLowerCase() : '';
    const cls = ['node'];
    if (n.id === this.focusId && this.mode !== 'all') cls.push('is-focus');
    if (n.id === this.selectedId) cls.push('is-selected');
    else if (this.path?.line.has(n.id)) cls.push('is-on-path');
    else if (this.path?.partners.has(n.id)) cls.push('is-by-path');
    if (n.ref) cls.push('is-ref');
    if (n.id === app.viewerId) cls.push('is-viewer');
    // New since the 2023 document (a small corner mark; a new person also gets a "New" tab)
    // and open questions (a "?").
    const fresh = n.ref ? null : app.newSince?.get(n.id)?.state || null;
    if (fresh) cls.push(`hl-${fresh}`);
    const openQs = n.ref ? 0 : app.openBy?.get(n.id)?.length || 0;

    const tx = 72;
    const maxW = W - tx - (openQs ? 34 : 14);
    const given = fitText(parts.given, { size: 20, min: 16, weight: 600, family: SERIF, max: maxW });
    const surname = parts.surname ? fitText(parts.surname, { size: 16.5, min: 14, family: SERIF, max: maxW }) : null;
    const hasSurname = !!surname;
    const yGiven = hasSurname ? 33 : 42;
    const yYears = hasSurname ? 75 : 68;
    const yearsFit = years ? fitText(years, { size: 15, min: 13, family: SANS, max: maxW }) : null;
    const yearsW = yearsFit ? textWidth(yearsFit.text, `400 ${yearsFit.size}px ${SANS}`) : 0;
    const ratingFits = ratingWord && yearsW + textWidth(` · ${ratingWord}`, `500 13.5px ${SANS}`) <= maxW;
    const relFit = relText ? fitText(relText, { size: 14.5, min: 12.5, weight: 600, family: SANS, max: W - 28 }) : null;

    const photo = p.photo ? photoSrc(app, p.photo) : null;
    const avatar = photo
      ? `<clipPath id="clip-${esc(n.id)}-${n.ref ? 'r' : 'p'}"><circle cx="38" cy="47" r="23"/></clipPath><circle class="av" cx="38" cy="47" r="23"/><image class="av-img" href="${esc(photo)}" x="15" y="24" width="46" height="46" preserveAspectRatio="xMidYMid slice" clip-path="url(#clip-${esc(n.id)}-${n.ref ? 'r' : 'p'})"/>`
      : `<circle class="av" cx="38" cy="47" r="23"/><text class="av-text" x="38" y="47">${esc(initials(p))}</text>`;

    const where = n.ref ? this.whereFull(n.id) : '';
    const label = [displayName(p), est ? `birth year estimated at about ${est.year}. ${estSentence(app.model, n.id, est)}` : years, rel.text, rating && years ? RATING_WORDS[rating].label : '',
      fresh === 'person' ? 'New since the 2023 document' : fresh === 'info' ? 'New information found' : '',
      openQs ? (openQs === 1 ? 'One question for you to decide' : `${openQs} questions for you to decide`) : '',
      where ? `${where}. Activate to go there` : ''].filter(Boolean).join(', ');
    const you = n.id === app.viewerId
      ? `<rect class="you-tab" x="${W - 52}" y="-11" width="44" height="22" rx="11"/><text class="t-you" x="${W - 30}" y="0.5">You</text>`
      : '';
    let refTab = '';
    if (n.ref) {
      const room = n.id === app.viewerId ? W - 92 : W - 40;
      const t = fitText(`${where} ›`, { size: 13, min: 11.5, weight: 600, family: SANS, max: room });
      const tw = textWidth(t.text, `600 ${t.size}px ${SANS}`) + 20;
      refTab = `<rect class="ref-tab" x="10" y="-11" width="${tw}" height="22" rx="11"/><text class="t-ref" x="20" y="0.5" style="font-size:${t.size}px">${esc(t.text)}</text>`;
    }
    const far = fitText(parts.given.split(' ')[0], { size: 34, min: 22, weight: 600, family: SERIF, max: W - 24 });

    return `<a class="${cls.join(' ')}" href="#/person/${esc(n.id)}" data-id="${esc(n.id)}" data-ref="${n.ref ? 1 : 0}" transform="translate(${n.x},${n.y})" aria-label="${esc(label)}">
      <title>${esc(label)}</title>
      <rect class="focus-ring" x="-13" y="-13" width="${W + 26}" height="${H + 26}" rx="22"/>
      <rect class="card" width="${W}" height="${H}" rx="12"/>
      ${fresh ? `<path class="hl-corner" aria-hidden="true" d="M0.75,22 V12 A11.25,11.25 0 0 1 12,0.75 H22 Z"/>` : ''}
      <g class="t-near">
        ${avatar}
        <text class="t-given" x="${tx}" y="${yGiven}" style="font-size:${given.size}px">${esc(given.text)}</text>
        ${surname ? `<text class="t-surname" x="${tx}" y="54" style="font-size:${surname.size}px">${esc(surname.text)}</text>` : ''}
        ${yearsFit ? `<text class="t-years${est ? ' is-est' : ''}" x="${tx}" y="${yYears}" style="font-size:${yearsFit.size}px">${esc(yearsFit.text)}${ratingFits ? `<tspan class="t-rating r-${rating}"> · ${esc(ratingWord)}</tspan>` : ''}</text>` : ''}
        ${relFit ? `<line class="divider" x1="14" x2="${W - 14}" y1="86" y2="86"/><text class="t-rel" x="14" y="104" style="font-size:${relFit.size}px">${esc(relFit.text)}</text>` : ''}
      </g>
      <text class="t-far" x="${W / 2}" y="${H / 2}" style="font-size:${far.size}px">${esc(far.text)}</text>
      ${refTab}
      ${fresh === 'person' ? `<g class="new-tab" aria-hidden="true"><rect x="28" y="-10" width="44" height="20" rx="10"/><text x="50" y="0.5">New</text></g>` : ''}
      ${you}
      ${openQs ? `<g class="q-mark" aria-hidden="true"><circle cx="${W - 18}" cy="30" r="11"/><text x="${W - 18}" y="30.5">?</text></g>` : ''}
    </a>`;
  }

  // Where a cross-reference card's person is drawn in full, in a few words.
  whereFull(id) {
    const { model } = this.app;
    const given = (pid) => nameParts(model.get(pid)).given.split(' ')[0];
    const full = this.layout.nodes.find((n) => n.id === id && !n.ref);
    if (!full) {
      const fold = this.foldsHiding(id)[0];
      return fold ? `In ${given(fold)}’s folded branch` : 'Full card elsewhere';
    }
    if (full.partnerOf) return `Full card beside ${given(full.partnerOf)}`;
    const parent = model.parentsOf(id).find((p) => this.layout.nodes.some((n) => n.id === p && !n.ref));
    if (parent) return `Full card under ${given(parent)}`;
    return 'Full card elsewhere';
  }

  // Folded branches that hide someone: folds on their ancestors or their
  // partners' ancestors.
  foldsHiding(id) {
    const { model } = this.app;
    const out = [];
    const seen = new Set();
    const q = [id, ...model.partnersOf(id).map((p) => p.id)];
    while (q.length) {
      const cur = q.shift();
      if (seen.has(cur)) continue;
      seen.add(cur);
      if (cur !== id && this.toggled.get(cur) === true) out.push(cur);
      q.push(...model.parentsOf(cur));
    }
    return out;
  }

  // Activating a cross-reference card moves the view to the full card,
  // unfolding a branch first if the full card is folded away.
  goToFull(id) {
    if (!this.layout.nodes.some((n) => n.id === id && !n.ref)) {
      const folds = this.foldsHiding(id);
      if (!folds.length) return;
      for (const pid of folds) this.toggled.set(pid, false);
      this.compute();
    }
    this.selectedId = id;
    this.draw();
    this.vp.querySelector(`.node[data-id="${CSS.escape(id)}"][data-ref="0"]`)?.focus({ preventScroll: true });
    this.centreOn(id, Math.max(this.t.k, 0.6), true);
    announce(`Moved to ${displayName(this.app.model.get(id))}’s full card`);
  }

  // ---------- input ----------
  bind() {
    const st = this.stage;
    st.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
      this.moved = false;
      if (this.pointers.size === 2) this.pinchStart();
    });
    st.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x; const dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (this.pointers.size === 1) {
        if (!this.moved && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 6) return;
        if (!this.moved) {
          this.moved = true;
          st.classList.add('dragging');
          try { st.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        }
        this.panBy(dx, dy);
      } else if (this.pointers.size === 2) {
        this.moved = true;
        this.pinchMove();
      }
    });
    const end = (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.pointers.size === 0) {
        st.classList.remove('dragging');
        if (this.moved) { this.suppressClick = true; setTimeout(() => { this.suppressClick = false; }, 50); }
      }
    };
    st.addEventListener('pointerup', end);
    st.addEventListener('pointercancel', end);
    st.addEventListener('click', (e) => {
      if (this.suppressClick) { e.preventDefault(); e.stopPropagation(); return; }
      const tg = e.target.closest('[data-toggle]');
      if (tg) { e.preventDefault(); this.toggle(tg.dataset.toggle); return; }
      const ref = e.target.closest('.node[data-ref="1"]');
      if (ref && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); this.goToFull(ref.dataset.id); }
    }, true);
    st.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = st.getBoundingClientRect();
      const sx = e.clientX - r.left; const sy = e.clientY - r.top;
      const mouseWheel = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
      if (e.ctrlKey || mouseWheel) {
        const d = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
        this.zoomBy(Math.exp(-d * (e.ctrlKey ? 0.012 : 0.0022)), sx, sy, false);
      } else {
        this.panBy(-e.deltaX, -e.deltaY);
      }
    }, { passive: false });
    st.addEventListener('keydown', (e) => this.onKey(e));
    st.addEventListener('focusin', (e) => {
      const node = e.target.closest?.('.node, .toggle, .badge');
      if (node) this.keepInView(node);
    });
  }

  pinchStart() {
    const [a, b] = [...this.pointers.values()];
    this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: this.t.k };
  }

  pinchMove() {
    if (!this.pinch) return this.pinchStart();
    const [a, b] = [...this.pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const r = this.stage.getBoundingClientRect();
    const mx = (a.x + b.x) / 2 - r.left; const my = (a.y + b.y) / 2 - r.top;
    const target = this.pinch.k * (d / this.pinch.d);
    this.zoomBy(target / this.t.k, mx, my, false);
  }

  keepInView(el) {
    const r = el.getBoundingClientRect();
    const s = this.stage.getBoundingClientRect();
    const m = 40;
    let dx = 0; let dy = 0;
    if (r.left < s.left + m) dx = s.left + m - r.left;
    else if (r.right > s.right - m) dx = s.right - m - r.right;
    if (r.top < s.top + m) dy = s.top + m - r.top;
    else if (r.bottom > s.bottom - m) dy = s.bottom - m - r.bottom;
    if (dx || dy) this.setView({ k: this.t.k, x: this.t.x + dx, y: this.t.y + dy }, true);
  }

  onKey(e) {
    const node = e.target.closest?.('.node');
    const toggle = e.target.closest?.('[data-toggle]');
    if (toggle && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      this.toggle(toggle.dataset.toggle, true);
      return;
    }
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (node && dirs[e.key]) {
      e.preventDefault();
      this.moveFocus(node, dirs[e.key]);
      return;
    }
    if (dirs[e.key]) {
      e.preventDefault();
      const [dx, dy] = dirs[e.key];
      this.panBy(-dx * 90, -dy * 90);
      return;
    }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); this.zoomBy(1.25); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); this.zoomBy(0.8); }
    else if (e.key === '0') { e.preventDefault(); this.fit(); }
  }

  // Arrow keys between cards: the nearest card in that direction.
  moveFocus(fromEl, [dx, dy]) {
    const from = this.layout.nodes.find((n) => n.id === fromEl.dataset.id && String(n.ref ? 1 : 0) === fromEl.dataset.ref);
    if (!from) return;
    const fx = from.x + from.w / 2; const fy = from.y + from.h / 2;
    let best = null; let bestScore = Infinity;
    for (const n of this.layout.nodes) {
      if (n === from) continue;
      const vx = n.x + n.w / 2 - fx; const vy = n.y + n.h / 2 - fy;
      const along = vx * dx + vy * dy;
      if (along <= 1) continue;
      const across = Math.abs(vx * dy - vy * dx);
      const score = along + across * (dy ? 0.6 : 3);
      if (score < bestScore) { bestScore = score; best = n; }
    }
    if (!best) return;
    const el = this.vp.querySelector(`.node[data-id="${CSS.escape(best.id)}"][data-ref="${best.ref ? 1 : 0}"]`);
    el?.focus();
  }

  toggle(pid, keepFocus = false) {
    const before = this.byId.get(pid);
    const current = this.layout.toggles.find((t) => t.pid === pid);
    const collapsed = current ? !current.collapsed : true;
    this.toggled.set(pid, collapsed);
    this.compute();
    const after = this.byId.get(pid);
    // Keep the person whose branch changed in the same place on screen.
    if (before && after) {
      this.t.x += (before.x - after.x) * this.t.k;
      this.t.y += (before.y - after.y) * this.t.k;
    }
    this.draw();
    const who = displayName(this.app.model.get(pid));
    announce(collapsed ? `Folded away ${who}'s children` : `Showing ${who}'s children`);
    if (keepFocus) this.vp.querySelector(`[data-toggle="${CSS.escape(pid)}"]`)?.focus();
  }
}
