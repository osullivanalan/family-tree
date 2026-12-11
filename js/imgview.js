// The record viewer: a page image opened full size over whatever is showing.
// Scroll or pinch to zoom, drag to move, double-click or double-tap to jump in
// and out. Any element with data-imgview="<image address>" opens it; optional
// data-caption (shown under the top bar) and data-href (the archive's own page).

const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function installImageViewer({ resolve = null } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = 'imgview';
  dlg.setAttribute('aria-label', 'Record image');
  dlg.innerHTML = `
    <div class="imgview-bar">
      <p class="imgview-cap"></p>
      <a class="imgview-src" target="_blank" rel="noopener noreferrer" hidden>See it at the archive</a>
      <div class="imgview-tools" role="group" aria-label="Zoom">
        <button type="button" data-iv="out" aria-label="Zoom out"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button>
        <button type="button" data-iv="in" aria-label="Zoom in"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>
        <button type="button" data-iv="fit" aria-label="Fit the whole page on screen"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button>
        <button type="button" data-iv="close" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      </div>
    </div>
    <div class="imgview-stage" tabindex="0" role="img"><img alt="" draggable="false"></div>
    <p class="imgview-hint" aria-hidden="true"></p>`;
  document.body.append(dlg);
  const stage = dlg.querySelector('.imgview-stage');
  const img = dlg.querySelector('img');
  const cap = dlg.querySelector('.imgview-cap');
  const src = dlg.querySelector('.imgview-src');
  const hint = dlg.querySelector('.imgview-hint');

  // s is the drawn scale (1 = the image's own pixels); fit is the scale that shows the whole page.
  const v = { s: 1, x: 0, y: 0, fit: 1, max: 4, w: 0, h: 0 };
  let opener = null;

  const apply = () => {
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    const w = v.w * v.s;
    const h = v.h * v.s;
    v.x = w <= sw ? (sw - w) / 2 : clampNum(v.x, sw - w, 0);
    v.y = h <= sh ? (sh - h) / 2 : clampNum(v.y, sh - h, 0);
    img.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.s})`;
    stage.classList.toggle('is-zoomed', v.s > v.fit * 1.01);
  };
  const measure = () => {
    v.w = img.naturalWidth;
    v.h = img.naturalHeight;
    if (!v.w || !v.h) return;
    v.fit = Math.min(stage.clientWidth / v.w, stage.clientHeight / v.h, 1);
    v.max = Math.max(2, v.fit * 6);
  };
  const fit = () => { measure(); v.s = v.fit; v.x = 0; v.y = 0; apply(); };
  // Zoom to scale s keeping the point (cx, cy) of the stage still.
  const zoomTo = (s, cx = stage.clientWidth / 2, cy = stage.clientHeight / 2) => {
    const next = clampNum(s, v.fit, v.max);
    const k = next / v.s;
    v.x = cx - (cx - v.x) * k;
    v.y = cy - (cy - v.y) * k;
    v.s = next;
    apply();
  };
  const at = (e) => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

  img.addEventListener('load', () => { dlg.classList.remove('is-loading'); fit(); });
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [cx, cy] = at(e);
    zoomTo(v.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), cx, cy);
  }, { passive: false });

  const pointers = new Map();
  let moved = 0;
  let pinch = null;
  let lastTap = 0;
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, at(e));
    if (pointers.size === 1) moved = 0;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, s: v.s };
    }
  });
  stage.addEventListener('pointermove', (e) => {
    const was = pointers.get(e.pointerId);
    if (!was) return;
    const now = at(e);
    pointers.set(e.pointerId, now);
    if (pointers.size === 1) {
      v.x += now[0] - was[0];
      v.y += now[1] - was[1];
      moved += Math.abs(now[0] - was[0]) + Math.abs(now[1] - was[1]);
      apply();
    } else if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      moved += 10;
      zoomTo(pinch.s * (Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
  });
  const lift = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size < 2) pinch = null;
    if (pointers.size || moved > 6 || e.type === 'pointercancel') return;
    // A tap that did not drag: twice quickly jumps in or back out; once, off the page while it fits, closes.
    const now = Date.now();
    const [cx, cy] = at(e);
    if (now - lastTap < 320) {
      lastTap = 0;
      if (v.s > v.fit * 1.01) fit(); else zoomTo(Math.min(v.max, Math.max(v.fit * 2.5, 1)), cx, cy);
      return;
    }
    lastTap = now;
    const onPage = cx >= v.x && cx <= v.x + v.w * v.s && cy >= v.y && cy <= v.y + v.h * v.s;
    if (!onPage && v.s <= v.fit * 1.01) dlg.close();
  };
  stage.addEventListener('pointerup', lift);
  stage.addEventListener('pointercancel', lift);

  dlg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-iv]');
    if (!b) return;
    if (b.dataset.iv === 'close') dlg.close();
    else if (b.dataset.iv === 'fit') fit();
    else zoomTo(v.s * (b.dataset.iv === 'in' ? 1.5 : 1 / 1.5));
  });
  dlg.addEventListener('keydown', (e) => {
    const step = 80;
    if (e.key === '+' || e.key === '=') zoomTo(v.s * 1.5);
    else if (e.key === '-' || e.key === '_') zoomTo(v.s / 1.5);
    else if (e.key === '0') fit();
    else if (e.key === 'ArrowLeft') { v.x += step; apply(); }
    else if (e.key === 'ArrowRight') { v.x -= step; apply(); }
    else if (e.key === 'ArrowUp') { v.y += step; apply(); }
    else if (e.key === 'ArrowDown') { v.y -= step; apply(); }
    else return;
    e.preventDefault();
  });
  dlg.addEventListener('close', () => {
    pointers.clear();
    img.removeAttribute('src');
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  });
  window.addEventListener('resize', () => { if (dlg.open) { const zoomed = v.s > v.fit * 1.01; measure(); if (!zoomed) v.s = v.fit; apply(); } });

  const open = (el) => {
    opener = el;
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    cap.textContent = el.dataset.caption || '';
    stage.setAttribute('aria-label', el.dataset.caption || 'Record image');
    src.hidden = !el.dataset.href;
    if (el.dataset.href) src.href = el.dataset.href; else src.removeAttribute('href');
    hint.textContent = coarse ? 'Pinch to zoom · drag to move · double-tap to jump in' : 'Scroll to zoom · drag to move · double-click to jump in';
    dlg.classList.add('is-loading');
    dlg.showModal();
    stage.focus({ preventScroll: true });
    // A locked image has no address until it has been fetched and opened.
    Promise.resolve(el.dataset.imgview || (resolve ? resolve(el) : null)).then((url) => {
      if (!dlg.open || opener !== el) return;
      if (!url) { hint.textContent = 'The image could not be loaded.'; return; }
      img.src = url;
      if (img.complete && img.naturalWidth) { dlg.classList.remove('is-loading'); fit(); }
    }).catch(() => { hint.textContent = 'The image could not be loaded. Check the connection and try again.'; });
  };
  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('[data-imgview]');
    if (el) { e.preventDefault(); open(el); }
  });
  return { open, close: () => dlg.close() };
}
