// "The family today": a one-off page for the living family, household by household,
// with the dogs, full-size family photos, snow, and a full-screen "Present" mode.
// Everything on it comes from tree.json (see today.js). People link to their cards,
// which open in place; the tree, map and timeline are one tap away.

import { formatDate, nameParts, typo, yearOf } from './model.js';
import { avatar, html, joinNames, photoSrc, plural, raw, reducedMotion } from './ui.js';
import { deriveToday, notesFor, petAge } from './today.js';

const SNOW_KEY = 'ost.snow';
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private mode */ } return null; };

const firstName = (p) => p.known || nameParts(p).given;
const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const word = (n) => NUMBER[n] || String(n);
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

const PAW = '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="6.500" cy="10" rx="1.900" ry="2.500"/><ellipse cx="10" cy="6" rx="1.900" ry="2.500"/><ellipse cx="14" cy="6" rx="1.900" ry="2.500"/><ellipse cx="17.500" cy="10" rx="1.900" ry="2.500"/><path d="M12 11.500c-2.800 0-5 2.600-5 4.900 0 1.500 1.100 2.300 2.500 2.300 1 0 1.600-.500 2.500-.500s1.500.500 2.500.500c1.400 0 2.500-.800 2.500-2.300 0-2.300-2.200-4.900-5-4.900z"/></svg>';

// A private note for a part of this page: only in the page at all when notes are switched on.
function note(app, key) {
  if (!app.notesOn) return '';
  const texts = notesFor(app.model.tree, key);
  return html`<aside class="pnote" aria-label="Private note">
    <p class="pnote-tag">Private note <code>${key}</code></p>
    ${texts.length ? texts.map((t) => html`<p>${t}</p>`) : html`<p class="pnote-empty">Nothing written for this part yet.</p>`}
  </aside>`;
}

function photoFigure(app, ph, i, cls = '') {
  const src = photoSrc(app, ph.file);
  return html`<figure class="td-photo ${cls}" style="--tilt:${[-1.4, 1.1, -0.6, 1.6, -1.1, 0.7][i % 6]}deg">
    <button type="button" class="td-photo-btn" data-td-zoom="${src}" data-caption="${ph.caption || ''}" aria-label="${ph.caption ? `Open the photo: ${ph.caption}` : 'Open the photo'}">
      <img src="${src}" alt="${ph.caption || 'Family photo'}" loading="lazy">
    </button>
    ${ph.caption ? html`<figcaption>${ph.caption}</figcaption>` : ''}
  </figure>`;
}

function personChip(app, id) {
  const p = app.model.get(id);
  const rel = id === app.viewerId ? 'You' : app.rel(id).text;
  return html`<li><a class="td-chip" href="#/person/${id}">
    ${avatar(app, p, null)}
    <span class="td-chip-text"><span class="td-chip-name">${firstName(p)}</span>
    <span class="td-chip-sub">${rel}${yearOf(p.born) ? html` · born ${yearOf(p.born)}` : ''}</span></span>
  </a></li>`;
}

function petChip(app, pet, year) {
  const age = petAge(pet, year);
  const src = pet.photo ? photoSrc(app, pet.photo) : null;
  return html`<li><span class="td-chip td-chip-pet">
    ${src ? html`<span class="avatar"><img src="${src}" alt="${pet.name}" loading="lazy"></span>` : html`<span class="avatar td-paw">${raw(PAW)}</span>`}
    <span class="td-chip-text"><span class="td-chip-name">${pet.name}</span>
    <span class="td-chip-sub">${cap(pet.kind || 'pet')}${age != null ? html` · ${age}` : ''}${pet.note ? html` · ${pet.note}` : ''}</span></span>
  </span></li>`;
}

function householdSection(app, t, h, pageKey) {
  const { model } = app;
  const names = joinNames(h.adults.map((id) => firstName(model.get(id))));
  const married = h.marriage ? html`<p class="td-wed">${h.milestone ? html`<span class="td-gold">${h.milestone} wedding year</span> ` : ''}Married ${formatDate(h.marriage)}${h.yearsMarried ? html`: <strong>${plural(h.yearsMarried, 'year')}</strong> in ${t.year}` : ''}</p>` : '';
  const [lead, ...rest] = h.photos;
  return html`<section class="td-slide td-home${h.photos.length ? ' has-photos' : ''}${h.milestone === 'Golden' ? ' is-golden' : ''}" id="td-${h.id}" aria-labelledby="tdh-${h.id}">
    <div class="td-home-text td-reveal">
      ${h.home ? html`<p class="td-kicker"><a href="#/map/${h.home.id}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6.500-6.200-6.500-11a6.500 6.500 0 0 1 13 0c0 4.800-6.500 11-6.500 11z"/><circle cx="12" cy="10" r="2.300"/></svg>${h.home.name}</a></p>` : ''}
      <h2 id="tdh-${h.id}">${names}</h2>
      ${married}
      ${h.text ? html`<p class="td-text">${h.text}</p>` : ''}
      <ul class="td-chips">${h.adults.map((id) => personChip(app, id))}</ul>
      ${h.children.length ? html`<ul class="td-chips td-chips-kids">${h.children.map((id) => personChip(app, id))}</ul>` : ''}
      ${h.pets.length ? html`<ul class="td-chips td-chips-pets">${h.pets.map((x) => petChip(app, x, t.year))}</ul>` : ''}
      <p class="td-out"><a href="#/tree/${h.head}">See ${h.adults.length > 1 || h.children.length ? 'them' : firstName(model.get(h.head))} in the tree →</a></p>
      ${note(app, `${pageKey}/${h.id}`)}
    </div>
    ${lead ? html`<div class="td-home-photos td-reveal">
      ${photoFigure(app, lead, 0, 'is-lead')}
      ${rest.length ? html`<div class="td-thumbs">${rest.map((ph, i) => photoFigure(app, ph, i + 1))}</div>` : ''}
    </div>` : ''}
  </section>`;
}

export function renderToday(app, pageKey = 'christmas') {
  const t = deriveToday(app.model);
  if (!t) return html`<div class="page page-narrow"><h1 tabindex="-1">Nothing here yet</h1><p class="lede">This page has not been set up.</p></div>`;
  const { cfg, stats } = t;
  const { model } = app;
  const kinds = [...stats.petKinds].map(([k, n]) => `${word(n)} ${n === 1 ? k : `${k}s`}`);
  const autoIntro = cap(`${joinNames([
    `${word(stats.generations)} generations`,
    stats.grandchildren ? `${word(stats.grandchildren)} ${stats.grandchildren === 1 ? 'grandchild' : 'grandchildren'}` : '',
    ...kinds,
  ].filter(Boolean))}: the family as it is in ${t.year}.`);
  const snowOn = store(SNOW_KEY) ? store(SNOW_KEY) === 'on' : !reducedMotion();
  const bulbs = Array.from({ length: 26 }, (_, i) => `<i style="--i:${i}"></i>`).join('');
  const figures = [
    stats.yearsMarried ? [stats.yearsMarried, `years married${stats.milestone ? `: the ${stats.milestone.toLowerCase()} year` : ''}`] : null,
    stats.children ? [stats.children, stats.children === 1 ? 'child' : 'children'] : null,
    stats.grandchildren ? [stats.grandchildren, stats.grandchildren === 1 ? 'grandchild' : 'grandchildren'] : null,
    stats.pets ? [stats.pets, kinds.length === 1 ? (stats.pets === 1 ? [...stats.petKinds.keys()][0] : `${[...stats.petKinds.keys()][0]}s`) : 'pets'] : null,
  ].filter(Boolean);

  return html`<div class="today" data-person-sheet data-today-key="${pageKey}">
    <canvas class="td-snow" aria-hidden="true"${snowOn ? '' : raw(' hidden')}></canvas>
    <header class="td-slide td-hero">
      <div class="td-lights" aria-hidden="true">${raw(bulbs)}</div>
      <div class="td-reveal">
        <p class="td-eyebrow">${cfg.kicker || t.year}</p>
        <h1 tabindex="-1">${typo(cfg.title || 'The family today')}</h1>
        <p class="lede">${cfg.intro || autoIntro}</p>
        <div class="td-figures" role="list">${figures.map(([n, what]) => html`<div role="listitem"><span class="td-num">${n}</span><span class="td-what">${what}</span></div>`)}</div>
        <div class="td-tools">
          <button type="button" class="btn" data-td-present><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.500v13l11-6.500z"/></svg>Present</button>
          <button type="button" class="btn btn-quiet" data-td-snow aria-pressed="${String(snowOn)}">Snow: <strong>${snowOn ? 'On' : 'Off'}</strong></button>
        </div>
        ${note(app, pageKey)}
      </div>
    </header>

    ${t.households.map((h) => householdSection(app, t, h, pageKey))}

    ${t.gallery.length ? html`<section class="td-slide td-gallery-wrap" aria-labelledby="tdh-gallery">
      <h2 id="tdh-gallery" class="td-reveal">${cfg.galleryTitle || 'The year in photos'}</h2>
      <div class="td-gallery">${t.gallery.map((ph, i) => photoFigure(app, ph, i))}</div>
      ${note(app, `${pageKey}/gallery`)}
    </section>` : ''}

    ${t.wider.length ? html`<section class="td-slide td-wider" aria-labelledby="tdh-wider">
      <div class="td-reveal">
        <h2 id="tdh-wider">${cfg.widerTitle || 'And the wider family'}</h2>
        <ul class="td-chips td-chips-wide">${t.wider.map((id) => {
          const p = model.get(id);
          const kids = model.childrenOf(id).filter((c) => model.get(c)).length;
          const partners = model.partnersOf(id).map((x) => model.get(x.id)).filter(Boolean);
          return html`<li><a class="td-chip" href="#/person/${id}">
            ${avatar(app, p, null)}
            <span class="td-chip-text"><span class="td-chip-name">${joinNames([p, ...partners].map(firstName))}</span>
            <span class="td-chip-sub">${id === app.viewerId ? 'You' : app.rel(id).text}${kids ? ` · ${plural(kids, 'child', 'children')}` : ''}</span></span>
          </a></li>`;
        })}</ul>
        ${note(app, `${pageKey}/wider`)}
      </div>
    </section>` : ''}

    ${(cfg.tour || []).length ? html`<section class="td-slide td-tour" aria-labelledby="tdh-tour">
      <div class="td-reveal">
        <h2 id="tdh-tour">${cfg.tourTitle || 'Where to look next'}</h2>
        ${cfg.tourIntro ? html`<p class="td-text">${cfg.tourIntro}</p>` : ''}
        <nav class="td-tour-grid" aria-labelledby="tdh-tour">${cfg.tour.map((x) => html`<a class="way" href="${x.href}">
          ${x.kicker ? html`<span class="td-tour-kicker">${x.kicker}</span>` : ''}
          <span class="way-title">${x.title}</span>
          ${x.text ? html`<span class="way-desc">${x.text}</span>` : ''}
          <span class="way-go">${x.go || 'Open'} →</span>
        </a>`)}</nav>
        ${note(app, `${pageKey}/tour`)}
      </div>
    </section>` : ''}

    <footer class="td-slide td-close">
      <div class="td-reveal">
        ${cfg.closing ? html`<p class="td-closing">${cfg.closing}</p>` : ''}
        <nav class="td-ways" aria-label="More of the family">
          <a class="btn" href="#/line">Where it all began</a>
          <a class="btn btn-quiet" href="#/tree">The family tree</a>
          <a class="btn btn-quiet" href="#/timeline">The timeline</a>
          <a class="btn btn-quiet" href="#/map">The map</a>
        </nav>
        ${note(app, `${pageKey}/closing`)}
      </div>
    </footer>

    <div class="td-present-bar" hidden>
      <button type="button" class="close-btn" data-td-prev aria-label="Back"><svg viewBox="0 0 24 24"><path d="m14.500 5-7 7 7 7"/></svg></button>
      <span class="td-count" aria-live="polite"></span>
      <button type="button" class="close-btn" data-td-next aria-label="Next"><svg viewBox="0 0 24 24"><path d="m9.500 5 7 7-7 7"/></svg></button>
      <button type="button" class="close-btn" data-td-exit aria-label="Stop presenting"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    </div>
    <dialog class="td-zoom" aria-label="Photo">
      <button type="button" class="close-btn" data-td-zoom-close aria-label="Close the photo"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <button type="button" class="close-btn td-zoom-prev" data-td-zoom-step="-1" aria-label="Photo before"><svg viewBox="0 0 24 24"><path d="m14.500 5-7 7 7 7"/></svg></button>
      <figure><img alt=""><figcaption></figcaption></figure>
      <button type="button" class="close-btn td-zoom-next" data-td-zoom-step="1" aria-label="Next photo"><svg viewBox="0 0 24 24"><path d="m9.500 5 7 7-7 7"/></svg></button>
    </dialog>
  </div>`;
}

// ---------- behaviour ----------

function startSnow(canvas) {
  const ctx = canvas.getContext('2d');
  let flakes = [];
  let w = 0; let h = 0; let raf = 0;
  const size = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth; h = window.innerHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(110, (w * h) / 14000));
    flakes = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, r: 1 + Math.random() * 2.600, v: 0.350 + Math.random() * 0.900, s: Math.random() * Math.PI * 2, a: 0.350 + Math.random() * 0.550 }));
  };
  const tick = () => {
    if (!canvas.isConnected) { window.removeEventListener('resize', size); return; }
    if (!canvas.hidden && !document.hidden) {
      ctx.clearRect(0, 0, w, h);
      const dark = getComputedStyle(canvas).getPropertyValue('--snow').trim() || '#fff';
      ctx.fillStyle = dark;
      for (const f of flakes) {
        f.y += f.v; f.s += 0.012; f.x += Math.sin(f.s) * 0.350;
        if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
        ctx.globalAlpha = f.a;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
      }
    }
    raf = requestAnimationFrame(tick);
  };
  size();
  window.addEventListener('resize', size);
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

export function wireToday(root) {
  if (!root) return;
  const slides = [...root.querySelectorAll('.td-slide')];
  const bar = root.querySelector('.td-present-bar');
  const count = root.querySelector('.td-count');
  const doc = document.documentElement;
  startSnow(root.querySelector('.td-snow'));

  // Sections ease in as they come into view.
  if (!reducedMotion() && 'IntersectionObserver' in window) {
    root.classList.add('td-anim');
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
    }, { root: null, threshold: 0.120 });
    for (const el of root.querySelectorAll('.td-reveal, .td-gallery .td-photo')) io.observe(el);
  }

  // Present: full screen, one household at a time; arrows, space, a tap or a swipe move on.
  const presenting = () => doc.classList.contains('td-presenting');
  const current = () => {
    const mid = window.innerHeight / 2;
    let best = 0;
    slides.forEach((s, i) => { if (s.getBoundingClientRect().top <= mid) best = i; });
    return best;
  };
  const show = () => { if (count) count.textContent = `${current() + 1} of ${slides.length}`; };
  const go = (step) => {
    const i = Math.max(0, Math.min(slides.length - 1, current() + step));
    slides[i].scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    slides[i].querySelectorAll('.td-reveal, .td-photo').forEach((el) => el.classList.add('is-in'));
    setTimeout(show, 450);
  };
  const stop = () => {
    if (!presenting()) return;
    const i = current();
    doc.classList.remove('td-presenting');
    bar.hidden = true;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    slides[i].scrollIntoView({ block: 'start' });
  };
  const start = () => {
    const i = current();
    doc.classList.add('td-presenting');
    bar.hidden = false;
    doc.requestFullscreen?.().catch(() => {});
    slides[i].scrollIntoView({ block: 'start' });
    show();
  };
  root.addEventListener('scroll', show, { passive: true });
  const onFs = () => { if (!document.fullscreenElement && presenting() && root.isConnected) stop(); };
  document.addEventListener('fullscreenchange', onFs);
  const onKey = (e) => {
    if (!root.isConnected) { document.removeEventListener('keydown', onKey); document.removeEventListener('fullscreenchange', onFs); doc.classList.remove('td-presenting'); return; }
    if (e.target.closest?.('input, textarea, select') || document.querySelector('dialog[open]')) return;
    if (!presenting()) return;
    const onControl = e.target.closest?.('a, button');
    if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key) || (e.key === ' ' && !onControl)) { e.preventDefault(); go(1); }
    else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); go(-1); }
    else if (e.key === 'Escape') stop();
  };
  document.addEventListener('keydown', onKey);
  // Leaving the page by any link ends the presentation.
  window.addEventListener('hashchange', () => { if (!root.isConnected) { doc.classList.remove('td-presenting'); if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); } });

  // Photos open large; arrows step through every photo on the page.
  const zoom = root.querySelector('.td-zoom');
  const zooms = [...root.querySelectorAll('[data-td-zoom]')];
  let at = 0;
  const openZoom = (i) => {
    at = (i + zooms.length) % zooms.length;
    const b = zooms[at];
    zoom.querySelector('img').src = b.dataset.tdZoom;
    zoom.querySelector('img').alt = b.dataset.caption || 'Family photo';
    zoom.querySelector('figcaption').textContent = b.dataset.caption || '';
    zoom.classList.toggle('is-single', zooms.length < 2);
    if (!zoom.open) zoom.showModal();
  };
  zoom.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') openZoom(at + 1);
    if (e.key === 'ArrowLeft') openZoom(at - 1);
  });
  zoom.addEventListener('close', () => zooms[at]?.focus({ preventScroll: true }));

  root.addEventListener('click', (e) => {
    const z = e.target.closest('[data-td-zoom]');
    if (z) { openZoom(zooms.indexOf(z)); return; }
    if (e.target.closest('[data-td-zoom-close]') || e.target === zoom) { zoom.close(); return; }
    const step = e.target.closest('[data-td-zoom-step]');
    if (step) { openZoom(at + Number(step.dataset.tdZoomStep)); return; }
    if (e.target.closest('[data-td-present]')) { start(); return; }
    if (e.target.closest('[data-td-exit]')) { stop(); return; }
    if (e.target.closest('[data-td-next]')) { go(1); return; }
    if (e.target.closest('[data-td-prev]')) { go(-1); return; }
    const snow = e.target.closest('[data-td-snow]');
    if (snow) {
      const on = snow.getAttribute('aria-pressed') !== 'true';
      snow.setAttribute('aria-pressed', String(on));
      snow.querySelector('strong').textContent = on ? 'On' : 'Off';
      root.querySelector('.td-snow').hidden = !on;
      store(SNOW_KEY, on ? 'on' : 'off');
    }
  });
}
