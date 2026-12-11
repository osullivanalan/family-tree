// The person card opened in place: on the timeline and the map, a person link
// opens the person's page in a panel over the page instead of switching to the
// tree, so the reader keeps their place. Closing it returns focus to the link.
//
// Any element with data-person-sheet makes the person links inside it open here;
// links inside the panel (parents, children) swap the panel's contents.

import { displayName } from './model.js';
import { renderPerson } from './person.js';
import { mount } from './ui.js';

export function installPersonSheet(app, { onViewAs } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  dlg.setAttribute('aria-labelledby', 'person-title');
  dlg.innerHTML = `<div class="sheet-top">
      <span class="sheet-hint">Person</span>
      <button type="button" class="close-btn" data-close-sheet aria-label="Close and go back"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    </div>
    <div class="sheet-body"></div>`;
  document.body.appendChild(dlg);
  const body = dlg.querySelector('.sheet-body');
  let opener = null;
  // While the panel is open the address bar holds the person's own link, so it can be
  // copied or shared; closing puts back the address of the page underneath.
  let under = null;
  let shown = null;
  const setUrl = (hash) => { try { history.replaceState(history.state, '', hash); } catch (err) { /* file:// in some browsers */ } };
  const restoreUrl = () => {
    if (under != null && location.hash === shown) setUrl(under);
    under = null; shown = null;
  };

  const open = (id, from) => {
    if (!app.model.get(id)) return false;
    if (!dlg.open) { opener = from || document.activeElement; under = location.hash || '#/'; }
    shown = `#/person/${encodeURIComponent(id)}`;
    setUrl(shown);
    mount(body, renderPerson(app, id));
    dlg.querySelector('.sheet-hint').textContent = displayName(app.model.get(id));
    if (!dlg.open) dlg.showModal();
    body.scrollTop = 0;
    dlg.scrollTop = 0;
    dlg.querySelector('#person-title')?.focus({ preventScroll: true });
    return true;
  };
  const close = ({ restore = true } = {}) => {
    if (!dlg.open) return;
    restoreUrl();
    dlg.close();
  };
  dlg.addEventListener('close', () => {
    const back = opener;
    opener = null;
    restoreUrl();
    mount(body, '');
    if (back && back.isConnected && document.contains(back)) back.focus({ preventScroll: true });
  });

  // Capture phase: the map's popups stop clicks from bubbling.
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.('a[href^="#/person/"]');
    if (!a) return;
    const inSheet = dlg.contains(a);
    if (!inSheet && !a.closest('[data-person-sheet]')) return;
    const id = decodeURIComponent(a.getAttribute('href').slice('#/person/'.length).split('?')[0]);
    if (open(id, inSheet ? null : a)) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-close-sheet]')) { close(); return; }
    const va = e.target.closest('[data-view-as]');
    if (va) { const id = va.dataset.viewAs; close({ restore: false }); onViewAs?.(id); }
  });
  // Following any other link (the tree, a line, the map) leaves the page: close quietly.
  window.addEventListener('hashchange', () => { if (dlg.open) { opener = null; dlg.close(); } });

  return { open, close, get isOpen() { return dlg.open; } };
}
