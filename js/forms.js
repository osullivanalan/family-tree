// The in-page forms: "Know something more?" on person pages and the answers to
// "For you to decide". Used only when meta.form is set, the page is on http(s)
// and the device is online (see formMode); otherwise the email links stay.
// Sending goes through formsend.js; this file draws the forms and handles them.

import { formatDate } from './model.js';
import { ANSWERS, answerFace, answersFor } from './questions.js';
import { answerMessage, createSender, formMode, suggestMessage } from './formsend.js';
import { answerMailto, suggestMailto } from './suggest.js';
import { html, raw } from './ui.js';

const NAME_KEY = 'ost.formName';
const ANSWERED_KEY = 'ost.answered';

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { /* private mode: nothing remembered */ }
  return null;
}

export function activeForm(app) {
  if (typeof location === 'undefined') return null;
  return formMode(app.model, {
    protocol: location.protocol,
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    search: `${location.search}${location.hash.includes('?') ? `&${location.hash.split('?')[1]}` : ''}`,
  });
}

// A question to decide or a "Still looking for" item, by id.
export function findQuestion(app, id) {
  return (app.questions || []).find((x) => x.id === id) || (app.looking || []).find((x) => x.id === id) || null;
}

const rememberedName = () => store(NAME_KEY) || '';
const contactName = (app) => app.model.meta.contactName || 'the family';

function pageUrl(hash) {
  if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return '';
  return `${location.href.split('#')[0]}${hash}`;
}

// ---- answered on this device ----
function answeredMap() {
  try { return JSON.parse(store(ANSWERED_KEY) || '{}') || {}; } catch { return {}; }
}
function dayText(iso) {
  const s = formatDate(iso);
  const year = String(new Date().getFullYear());
  return s.endsWith(` ${year}`) ? s.slice(0, -year.length - 1) : s;
}
export function answeredLine(q) {
  const a = answeredMap()[q.id];
  if (!a || q.decided || !ANSWERS[a.answer]) return html``;
  return html`<p class="dq-answered"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>You answered: ${ANSWERS[a.answer].short}, on ${dayText(a.date)}</p>`;
}

// ---- the pieces ----
const field = (id, label, input, { hint = '', optional = false } = {}) => html`<div class="ff-field">
    <label for="${id}">${label}${optional ? html` <span class="ff-opt">(optional)</span>` : ''}</label>
    ${hint ? html`<p class="ff-hint" id="${id}-hint">${hint}</p>` : ''}
    ${input}
    <p class="ff-err" id="${id}-err" hidden></p>
  </div>`;

// A robot-only checkbox: hidden from people and screen readers.
const honeypot = () => html`<div class="ff-hp" aria-hidden="true"><label>Leave this empty <input type="checkbox" name="botcheck" tabindex="-1" autocomplete="off"></label></div>`;

// "Know something more?" as a form. Returns '' when the email link should be used.
export function suggestForm(app, id) {
  if (!activeForm(app)) return '';
  const mail = suggestMailto(app.model, id, { pageUrl: pageUrl(`#/person/${id}`) });
  const k = `ff-s-${id}`;
  return html`<form class="fform" data-form="suggest" data-id="${id}" novalidate>
    ${field(`${k}-msg`, 'What should be added or corrected?', html`<textarea class="field" id="${k}-msg" name="message" rows="5" required aria-describedby="${k}-msg-err"></textarea>`)}
    ${field(`${k}-how`, 'How do you know?', html`<input class="field" id="${k}-how" name="how" type="text" autocomplete="off" aria-describedby="${k}-how-hint">`, { hint: 'Were you told, or is there a document or photo?', optional: true })}
    ${field(`${k}-name`, 'Your name', html`<input class="field" id="${k}-name" name="name" type="text" autocomplete="name" required value="${rememberedName()}" aria-describedby="${k}-name-err">`)}
    ${field(`${k}-email`, 'Your email', html`<input class="field" id="${k}-email" name="email" type="email" inputmode="email" autocomplete="email" aria-describedby="${k}-email-hint ${k}-email-err">`, { hint: `Only if you would like ${contactName(app)} to reply.`, optional: true })}
    ${honeypot()}
    <div class="ff-actions"><button type="submit" class="btn">Send to ${contactName(app)}</button></div>
    <div class="ff-status" role="status" aria-live="polite"></div>
    <div class="ff-alert" role="alert"></div>
  </form>
  ${mail ? html`<p class="ff-photos">Photos or scans? The form cannot carry them: <a href="${mail.href}">send photos by email instead</a>.</p>` : ''}`;
}

// The three answers as buttons that open a small form under the item.
// Returns '' when the email links should be used.
export function answerButtons(app, q, { compact = false } = {}) {
  if (!activeForm(app)) return '';
  const slot = `af-${compact ? 'p' : 'd'}-${q.id}`;
  return html`<div class="dq-actions${compact ? ' is-compact' : ''}" role="group" aria-label="Your answer">
      ${answersFor(q).map((a) => { const f = answerFace(q, a); return html`<button type="button" class="btn btn-quiet dq-answer dq-answer-${a}${f.alone ? '' : ' is-icon'}" data-answer="${a}" data-q="${q.id}" data-slot="${slot}" aria-expanded="false" aria-controls="${slot}"${raw(f.attrs)}>${raw(f.inner)}</button>`; })}
    </div>
    <div class="af-slot" id="${slot}"></div>
    ${answeredLine(q)}`;
}

function answerForm(app, q, answer, slot) {
  const k = `${slot}-f`;
  return html`<form class="fform af" data-form="answer" data-q="${q.id}" novalidate>
    ${answersFor(q).length > 1 ? html`<fieldset class="af-choice">
      <legend>Your answer</legend>
      ${answersFor(q).map((a) => html`<label class="af-opt"><input type="radio" name="answer" value="${a}"${a === answer ? html` checked` : ''}> ${ANSWERS[a].label}</label>`)}
    </fieldset>` : html`<input type="hidden" name="answer" value="note">`}
    ${field(`${k}-msg`, answer === 'note' ? 'What do you know?' : 'Anything to add?', html`<textarea class="field" id="${k}-msg" name="message" rows="3" aria-describedby="${k}-msg-err"></textarea>`, { optional: answer !== 'note' })}
    ${field(`${k}-name`, 'Your name', html`<input class="field" id="${k}-name" name="name" type="text" autocomplete="name" required value="${rememberedName()}" aria-describedby="${k}-name-err">`)}
    ${honeypot()}
    <div class="ff-actions">
      <button type="submit" class="btn">Send my answer</button>
      <button type="button" class="btn btn-quiet" data-af-cancel>Cancel</button>
    </div>
    <div class="ff-status" role="status" aria-live="polite"></div>
    <div class="ff-alert" role="alert"></div>
  </form>`;
}

// ---- behaviour ----
function showError(form, name, text) {
  const input = form.elements[name];
  const err = form.querySelector(`#${CSS.escape(input.id)}-err`);
  input.setAttribute('aria-invalid', 'true');
  if (err) { err.textContent = text; err.hidden = false; }
}
function clearErrors(form) {
  for (const el of form.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
  for (const el of form.querySelectorAll('.ff-err')) { el.textContent = ''; el.hidden = true; }
  form.querySelector('.ff-alert').textContent = '';
  form.querySelector('.ff-status').textContent = '';
}

function check(form, kind) {
  const v = (n) => (form.elements[n]?.value || '').trim();
  const problems = [];
  const answer = form.elements.answer?.value;
  if (kind === 'suggest' && !v('message')) problems.push(['message', 'Please write what should be added or corrected.']);
  if (kind === 'answer' && answer === 'note' && !v('message')) problems.push(['message', 'Please write what you know.']);
  if (!v('name')) problems.push(['name', 'Please give your name, so we know who it is from.']);
  if (kind === 'suggest' && v('email') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v('email'))) problems.push(['email', 'That email address does not look complete. Leave it empty if you do not need a reply.']);
  for (const [n, t] of problems) showError(form, n, t);
  if (problems.length) {
    const p = document.createElement('p');
    p.textContent = problems.length === 1 ? problems[0][1] : `Please fix the ${problems.length} things marked above.`;
    form.querySelector('.ff-alert').replaceChildren(p);
    form.elements[problems[0][0]].focus();
  }
  return !problems.length;
}

function fallbackMail(app, form, kind) {
  const v = (n) => (form.elements[n]?.value || '').trim();
  if (kind === 'suggest') {
    const id = form.dataset.id;
    return suggestMailto(app.model, id, { pageUrl: pageUrl(`#/person/${id}`), typed: { text: v('message'), how: v('how'), name: v('name') } });
  }
  const q = findQuestion(app, form.dataset.q);
  return q ? answerMailto(app.model, q, form.elements.answer.value, { pageUrl: pageUrl(`#/decide/${q.id}`), typed: { text: v('message'), name: v('name') } }) : null;
}

async function submit(app, form) {
  const kind = form.dataset.form;
  clearErrors(form);
  if (!check(form, kind)) return;
  const v = (n) => (form.elements[n]?.value || '').trim();
  const config = activeForm(app);
  let msg;
  if (kind === 'suggest') {
    const id = form.dataset.id;
    msg = suggestMessage(app.model, id, { text: v('message'), how: v('how'), name: v('name'), email: v('email'), pageUrl: pageUrl(`#/person/${id}`) });
  } else {
    const q = findQuestion(app, form.dataset.q);
    if (!q) return;
    msg = answerMessage(app.model, q, form.elements.answer.value, { text: v('message'), name: v('name'), pageUrl: pageUrl(`#/decide/${q.id}`) });
  }
  msg.botcheck = form.elements.botcheck?.checked || false;

  const button = form.querySelector('button[type=submit]');
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Sending…';
  form.setAttribute('aria-busy', 'true');
  form.querySelector('.ff-status').textContent = 'Sending…';

  const sender = config && createSender(config, { onMock: (payload) => { (window.__formSent ||= []).push(payload); } });
  const result = sender && navigator.onLine !== false
    ? await sender.send(msg)
    : { ok: false, message: 'This device is offline.' };

  form.removeAttribute('aria-busy');
  button.disabled = false;
  button.textContent = label;
  form.querySelector('.ff-status').textContent = '';

  if (result.ok) {
    store(NAME_KEY, v('name'));
    if (kind === 'answer') {
      const all = answeredMap();
      all[form.dataset.q] = { answer: form.elements.answer.value, date: new Date().toISOString().slice(0, 10) };
      store(ANSWERED_KEY, JSON.stringify(all));
    }
    const done = document.createElement('div');
    done.className = 'ff-done';
    done.setAttribute('role', 'status');
    done.tabIndex = -1;
    done.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg><p></p>`;
    done.querySelector('p').textContent = `Sent to ${contactName(app)}. Thank you.`;
    if (kind === 'answer') {
      const slot = form.parentElement;
      const host = slot.closest('.dq, .fact-decide');
      for (const b of host?.querySelectorAll(`[aria-controls="${CSS.escape(slot.id)}"]`) || []) b.setAttribute('aria-expanded', 'false');
      // Show "You answered" under the buttons, replacing an older one.
      const q = findQuestion(app, form.dataset.q);
      slot.nextElementSibling?.classList.contains('dq-answered') && slot.nextElementSibling.remove();
      if (q) slot.insertAdjacentHTML('afterend', answeredLine(q).__raw);
      slot.replaceChildren(done);
    } else {
      form.replaceWith(done);
    }
    done.focus();
    return;
  }

  // Failed: keep what they wrote and offer the email instead.
  const alert = form.querySelector('.ff-alert');
  const mail = fallbackMail(app, form, kind);
  alert.textContent = '';
  const p = document.createElement('p');
  p.textContent = `That did not send. ${result.message} What you wrote is still here: try again${mail ? ', or ' : '.'}`;
  if (mail) {
    const a = document.createElement('a');
    a.href = mail.href;
    a.textContent = 'send it by email instead';
    p.append(a, '.');
  }
  alert.append(p);
}

function openAnswer(app, button) {
  const q = findQuestion(app, button.dataset.q);
  const slot = document.getElementById(button.dataset.slot);
  if (!q || !slot) return;
  const answer = button.dataset.answer;
  const group = button.closest('.dq-actions');
  for (const b of group.querySelectorAll('[data-answer]')) b.setAttribute('aria-expanded', String(b === button));
  const existing = slot.querySelector('form');
  if (existing) {
    // Already open: switch the answer, keep what was typed.
    existing.elements.answer.value = answer;
    relabel(existing);
  } else {
    slot.innerHTML = answerForm(app, q, answer, slot.id).__raw;
  }
  (slot.querySelector(`input[type=radio][name=answer][value="${answer}"]`) || slot.querySelector('textarea')).focus();
}

// "Anything to add?" becomes "What do you know?" when that answer is chosen.
function relabel(form) {
  const note = form.elements.answer.value === 'note';
  const label = form.querySelector(`label[for="${CSS.escape(form.elements.message.id)}"]`);
  label.innerHTML = note ? 'What do you know?' : 'Anything to add? <span class="ff-opt">(optional)</span>';
}

export function installForms(app) {
  document.addEventListener('click', (e) => {
    const ans = e.target.closest('[data-answer]');
    if (ans) { e.preventDefault(); openAnswer(app, ans); return; }
    const cancel = e.target.closest('[data-af-cancel]');
    if (cancel) {
      const slot = cancel.closest('.af-slot');
      const host = slot.closest('.dq, .fact-decide');
      const opener = host?.querySelector(`[aria-controls="${CSS.escape(slot.id)}"][aria-expanded="true"]`);
      for (const b of host?.querySelectorAll(`[aria-controls="${CSS.escape(slot.id)}"]`) || []) b.setAttribute('aria-expanded', 'false');
      slot.replaceChildren();
      opener?.focus();
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.matches('form[data-form=answer] input[name=answer]')) relabel(e.target.form);
  });
  document.addEventListener('submit', (e) => {
    const form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    if (form.getAttribute('aria-busy') === 'true') return;
    submit(app, form);
  });
}
