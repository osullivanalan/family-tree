// "For you to decide" and "New since the 2023 document": the two pages, the
// answer buttons, and the small pieces the person page and home page reuse.
// The questions and the new-since states are derived in questions.js and
// newsince.js; this file only draws them.

import { formatDate, nameParts, typo, yearOf } from './model.js';
import { answerFace, answersFor, decisionText, familyDistances } from './questions.js';
import { newCounts } from './newsince.js';
import { answerMailto } from './suggest.js';
import { activeForm, answerButtons } from './forms.js';
import { html, personRow, plural, ratingFor, raw } from './ui.js';

function pageUrl(hash) {
  if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return '';
  return `${location.href.split('#')[0]}${hash}`;
}

// Three answers ("Still looking for" items take one): an in-page form when one is set up and usable here (forms.js),
// otherwise email links. Nothing when there is neither.
export function answerActions(app, q, { compact = false } = {}) {
  if (q.decided) return html``;
  const form = answerButtons(app, q, { compact });
  if (form) return form;
  const links = answersFor(q).map((a) => [a, answerMailto(app.model, q, a, { pageUrl: pageUrl(`#/decide/${q.id}`) })]);
  if (!links[0][1]) return html``;
  return html`<div class="dq-actions${compact ? ' is-compact' : ''}" role="group" aria-label="Your answer">
    ${links.map(([a, m]) => { const f = answerFace(q, a); return html`<a class="btn btn-quiet dq-answer dq-answer-${a}${f.alone ? '' : ' is-icon'}" href="${m.href}"${raw(f.attrs)}>${raw(f.inner)}</a>`; })}
  </div>`;
}

function sourceLine(app, ids) {
  const list = (ids || []).map((id) => app.model.sources.get(id)).filter(Boolean);
  if (!list.length) return html``;
  return html`<p class="dq-source">Source: ${list.map((s, i) => html`${i ? '; ' : ''}${s.title}${s.date ? `, ${formatDate(s.date)}` : ''}${s.url ? html` <a href="${s.url}" target="_blank" rel="noopener noreferrer">see it online</a>` : ''}`)}</p>`;
}

function decisionBlock(q) {
  const d = q.decision;
  const who = [d.by ? `by ${d.by}` : '', d.date ? formatDate(d.date) : ''].filter(Boolean).join(', ');
  return html`<div class="dq-decision">
    <p><strong>${decisionText(d)}</strong>${who ? html`<span class="dq-who-said">: decided ${who}</span>` : ''}</p>
    ${d.text ? html`<blockquote>${d.text}</blockquote>` : ''}
  </div>`;
}

export function questionCard(app, q) {
  return html`<li class="dq${q.decided ? ' is-decided' : ''}" id="q-${q.id}">
    <p class="dq-flag">${q.decided ? 'Decided' : html`<span class="q-dot" aria-hidden="true">?</span>For you to decide`}</p>
    <h3 class="dq-q" tabindex="-1">${q.text}</h3>
    ${q.says ? html`<div class="dq-says">
      <p class="dq-label">${q.about === 'Question' ? 'More about this' : `What the record says (${q.about.toLowerCase()})`}</p>
      <blockquote>${q.says}</blockquote>
      ${q.rating ? html`<p>${ratingFor(app, q.rating, q.sources)}</p>` : ''}
    </div>` : ''}
    ${q.note ? html`<p class="dq-note">${q.note}</p>` : ''}
    ${sourceLine(app, q.sources)}
    ${q.decided ? decisionBlock(q) : answerActions(app, q)}
  </li>`;
}

// The questions grouped by person, nearest to the viewer first.
function groups(app, list) {
  const { model } = app;
  const dist = familyDistances(model, app.viewerId);
  const by = new Map();
  for (const q of list) {
    const key = q.personId || '';
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(q);
  }
  const keyOf = (pid) => [pid ? (dist.get(pid) ?? 999) : 1000, yearOf(model.get(pid)?.born) ?? 3000];
  return [...by.entries()].sort((a, b) => {
    const [da, ya] = keyOf(a[0]); const [db, yb] = keyOf(b[0]);
    return da - db || ya - yb;
  });
}

// Where an answer goes, in the mode this page is in: the in-page form, or an email.
function howAnswersGo(app) {
  const name = app.model.meta.contactName || 'the family';
  if (activeForm(app)) return ` Each answer goes straight to ${name} from this page.`;
  if (app.model.meta.contactEmail) return ` Each answer opens an email to ${name}, with the question already written in.`;
  return '';
}

// ---------- still looking for ----------
// Open research questions that are not yes or no. Quieter than the questions to
// decide, and not counted with them. Nearest to the viewer first, then file order.
function lookingCard(app, q) {
  const { model } = app;
  const who = q.people.map((id) => model.get(id)).filter(Boolean);
  return html`<li class="dq dl${q.decided ? ' is-decided' : ''}" id="q-${q.id}">
    <h3 class="dq-q dl-q" tabindex="-1">${typo(q.text)}</h3>
    ${who.length ? html`<p class="dl-who">${who.map((p, i) => html`${i ? ' · ' : ''}<a href="#/person/${p.id}">${nameParts(p).given}</a>`)}</p>` : ''}
    ${q.says ? html`<p class="dl-detail">${typo(q.says)}</p>` : ''}
    ${q.helps ? html`<p class="dl-helps"><span class="dl-label">Might help:</span> ${typo(q.helps)}</p>` : ''}
    ${sourceLine(app, q.sources)}
    ${q.decided ? decisionBlock(q) : answerActions(app, q, { compact: true })}
  </li>`;
}

export function sortLooking(app, list) {
  const dist = familyDistances(app.model, app.viewerId);
  const near = (q) => Math.min(1000, ...q.people.map((id) => dist.get(id) ?? 999));
  return list.map((q, i) => [q, near(q), i]).sort((a, b) => (a[0].decided - b[0].decided) || a[1] - b[1] || a[2] - b[2]).map((x) => x[0]);
}

function lookingSection(app) {
  const list = app.looking || [];
  if (!list.length) return html``;
  const name = app.model.meta.contactName;
  return html`<section class="section dq-looking" aria-labelledby="h-looking">
    <h2 id="h-looking">Still looking for</h2>
    <p class="sub">Things the records have not answered. If you know, or know who might, ${name ? `tell ${name}` : 'please say'}.</p>
    <ol class="dq-list dl-list" role="list">${sortLooking(app, list).map((q) => lookingCard(app, q))}</ol>
  </section>`;
}

export function renderDecide(app) {
  const all = app.questions;
  const open = all.filter((q) => !q.decided);
  const decided = all.filter((q) => q.decided);
  const group = (prefix) => ([pid, qs], i) => html`<section class="dq-group" aria-labelledby="${prefix}-${i}">
    <h2 class="visually-hidden" id="${prefix}-${i}">${pid ? nameParts(app.model.get(pid)).given : 'The family'}</h2>
    ${pid ? html`<div class="dq-person">${personRow(app, pid)}</div>` : ''}
    <ol class="dq-list" role="list">${qs.map((q) => questionCard(app, q))}</ol>
  </section>`;
  return html`<div class="page page-narrow decide">
    <p class="eyebrow">For you to decide</p>
    <h1 tabindex="-1">${open.length ? (open.length === 1 ? 'One thing for you to decide' : `${open.length} things for you to decide`) : 'Nothing to decide just now'}</h1>
    <p class="lede">Since the 2023 document, records have turned up that may belong to the family, or that do not agree with it. None of them is taken as true until you decide.${howAnswersGo(app)}</p>
    ${open.length ? groups(app, open).map(group('dqg')) : html`<p class="empty" style="margin-top:28px">Everything found so far has been decided. New questions will appear here as research finds them.</p>`}
    ${lookingSection(app)}
    ${decided.length ? html`<section class="section dq-decided" aria-labelledby="h-decided">
      <h2 id="h-decided">Decided</h2>
      <p class="sub">What has been settled, and who settled it.</p>
      ${groups(app, decided).map(group('dqd'))}
    </section>` : ''}
  </div>`;
}

// ---------- new since the document ----------

export function renderNew(app) {
  const { model } = app;
  const map = app.newSince;
  const people = [...map.entries()].filter(([, v]) => v.state === 'person');
  const info = [...map.entries()].filter(([, v]) => v.state === 'info');
  const byOrder = (a, b) => (yearOf(model.get(a[0]).born) ?? 3000) - (yearOf(model.get(b[0]).born) ?? 3000) || model.order.get(a[0]) - model.order.get(b[0]);
  people.sort(byOrder);
  info.sort(byOrder);
  const row = ([id, v]) => html`<li>${personRow(app, id, { extra: v.line })}</li>`;
  return html`<div class="page page-narrow">
    <p class="eyebrow">Since the 2023 document</p>
    <h1 tabindex="-1">What is new</h1>
    <p class="lede">Research since the 2023 document has added people and found records about people already in it. In the tree, new people have a double border and people with new information a single one.</p>
    ${people.length ? html`<section class="section" aria-labelledby="h-new-people">
      <h2 id="h-new-people">${plural(people.length, 'person', 'people')} added</h2>
      <p class="sub">Not in the 2023 document: found in the records.</p>
      <ul class="list new-list new-person">${people.map(row)}</ul>
    </section>` : ''}
    ${info.length ? html`<section class="section" aria-labelledby="h-new-info">
      <h2 id="h-new-info">New information about ${plural(info.length, 'person', 'people')}</h2>
      <p class="sub">People from the 2023 document with records found since.</p>
      <ul class="list new-list new-info">${info.map(row)}</ul>
    </section>` : ''}
    ${!people.length && !info.length ? html`<p class="empty" style="margin-top:28px">Nothing has been added since the 2023 document yet.</p>` : ''}
  </div>`;
}

// Home page pieces.
export function homeDecideCard(app) {
  const n = app.questions.filter((q) => !q.decided).length;
  if (!n) return html``;
  return html`<a class="way way-decide" href="#/decide">
    <span class="way-title"><span class="q-dot" aria-hidden="true">?</span>${n === 1 ? 'One thing for you to decide' : `${n} things for you to decide`}</span>
    <span class="way-desc">Records found since the 2023 document that may belong to the family, or that do not agree with it. Yes, no, or tell us what you know.</span>
    <span class="way-go">Look at them →</span>
  </a>`;
}

export function homeNewSection(app) {
  const { person, info } = newCounts(app.newSince);
  if (!person && !info) return null;
  return html`<section class="section" aria-labelledby="h-new">
    <h2 id="h-new">New since your document</h2>
    <p class="sub">What research has added to the 2023 document.</p>
    <div class="facts-strip new-strip" role="list">
      <div role="listitem"><div class="num">${person}</div><div class="what"><span class="hl-sample hl-sample-person" aria-hidden="true"></span>${person === 1 ? 'person added' : 'people added'}</div></div>
      <div role="listitem"><div class="num">${info}</div><div class="what"><span class="hl-sample hl-sample-info" aria-hidden="true"></span>${info === 1 ? 'person with new information' : 'people with new information'}</div></div>
    </div>
    <p style="margin-top:16px"><a class="btn btn-quiet" href="#/new">See who is new</a></p>
  </section>`;
}

// One quiet line on the person page.
export function personNewLine(app, id) {
  const v = app.newSince.get(id);
  if (!v) return html``;
  if (v.state === 'person') return html`<p class="found-line"><span class="hl-sample hl-sample-person" aria-hidden="true"></span>Not in the 2023 document. ${v.line}.</p>`;
  return html`<p class="found-line"><span class="hl-sample hl-sample-info" aria-hidden="true"></span>Found since the 2023 document: ${v.line.replace(/ found$/, '').toLowerCase()}. These carry a record rating; the rest is as the family told it.</p>`;
}

// The key to the borders, with the switch to turn them off (remembered on the device).
export function highlightKey(app) {
  const on = app.highlights !== false;
  return html`<div class="hl-key${on ? '' : ' is-off'}" role="group" aria-label="What the borders mean">
    <span class="hl-key-item hl-key-border"><span class="hl-sample hl-sample-info" aria-hidden="true"></span><span class="lbl-long">New information found</span><span class="lbl-short">New info</span></span>
    <span class="hl-key-item hl-key-border"><span class="hl-sample hl-sample-person" aria-hidden="true"></span><span class="lbl-long">New since the 2023 document</span><span class="lbl-short">New person</span></span>
    ${app.openBy?.size ? html`<span class="hl-key-item"><span class="q-dot" aria-hidden="true">?</span><span class="lbl-long">For you to decide</span><span class="lbl-short">To decide</span></span>` : ''}
    <button type="button" class="hl-toggle" data-hl-toggle aria-pressed="${String(on)}"><span class="lbl-long">Show what is new:</span><span class="lbl-short">New:</span> <strong>${on ? 'On' : 'Off'}</strong></button>
  </div>`;
}
