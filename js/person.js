// The person view: everything known about one person, and one-tap links to
// their family. Shown as a side panel on a laptop and a full sheet on a phone.

import { smartQuotes, displayName, factsFor, formatDate, formatDateShort, isLiving, lifeYears, nameParts, yearOf, RATINGS } from './model.js';
import { avatar, estToggle, html, personRow, ratingFor, ratingLegend, photoSrc, plural } from './ui.js';
import { birthEstimate } from './estimates.js';
import { lifetimeSection } from './world-view.js';
import { suggestMailto } from './suggest.js';
import { answerActions, personNewLine } from './decide.js';
import { suggestForm } from './forms.js';
import { resolvePlace } from './places.js';

// "For you to decide", on a fact or record that is an open question.
function decideMark(app, q) {
  if (!q) return html``;
  return html`<div class="fact-decide" id="pq-${q.id}">
    <p class="fact-decide-q"><span class="q-dot" aria-hidden="true">?</span><span class="visually-hidden">For you to decide: </span>${q.text}</p>
    ${answerActions(app, q, { compact: true })}
  </div>`;
}

// A "Still looking for" item about this person: quieter than a question to decide.
function lookingMark(app, q) {
  return html`<div class="fact-decide is-looking" id="pq-${q.id}">
    <p class="fact-decide-q">${smartQuotes(q.text)}</p>
    ${q.helps ? html`<p class="dl-helps"><span class="dl-label">Might help:</span> ${smartQuotes(q.helps)}</p>` : ''}
    ${answerActions(app, q, { compact: true })}
  </div>`;
}

// "Know something more?": a pre-filled email to the family's contact.
// With an in-page form set up (and usable here), the form takes the place of the email button.
function suggestSection(app, id) {
  const who = nameParts(app.model.get(id)).given;
  const form = suggestForm(app, id);
  if (form) {
    return html`<section class="suggest" aria-labelledby="h-suggest">
      <h2 id="h-suggest">Know something more?</h2>
      <p>If something about ${who} is wrong or missing, or you have a memory to share, write it here and it goes straight to ${app.model.meta.contactName || 'the family'}.</p>
      ${form}
    </section>`;
  }
  const pageUrl = typeof location !== 'undefined' && /^https?:$/.test(location.protocol) ? `${location.href.split('#')[0]}#/person/${id}` : '';
  const s = suggestMailto(app.model, id, { pageUrl });
  if (!s) return '';
  return html`<section class="suggest" aria-labelledby="h-suggest">
    <h2 id="h-suggest">Know something more?</h2>
    <p>If something about ${who} is wrong or missing, or you have a memory or a photo to share, send it to ${s.name}. The email opens ready to write, and photos can be attached.</p>
    <div class="suggest-actions">
      <a class="btn" href="${s.href}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg>Send ${s.name} a correction or a memory</a>
      <button type="button" class="btn btn-quiet" data-copy-email="${s.email}">Copy the email address</button>
    </div>
    <p class="suggest-status" role="status" aria-live="polite"></p>
  </section>`;
}

function sourceText(app, ids) {
  const names = (ids || []).map((id) => app.model.sources.get(id)).filter(Boolean).map((s) => [s.title, s.date ? formatDate(s.date) : ''].filter(Boolean).join(', '));
  return names.length ? `Source: ${names.join('; ')}` : '';
}

// The place as written; a link to the map when it is one of the places in tree.json.
function placeHtml(app, text, placeId) {
  const pl = resolvePlace(app.placeIndex, text, placeId);
  return pl ? html`<a href="#/map/${pl.id}" title="Show on the map">${text}</a>` : html`${text}`;
}

function factRow(app, f, q = null) {
  const value = f.value || (f.date ? formatDate(f.date) : '');
  return html`<li class="fact">
    <span class="fact-label">${f.label}${f.value && f.date ? html`<span class="fact-when" title="${formatDate(f.date)}">${formatDateShort(f.date)}</span>` : ''}</span>
    <span class="fact-value">${value || (f.place ? '' : 'Not known')}${f.place ? html`<span class="fact-place">${placeHtml(app, f.place, f.placeId || f.origin?.placeId)}</span>` : ''}</span>
    <span class="fact-meta">${ratingFor(app, f.rating, f.sources)}<span class="fact-source">${sourceText(app, f.sources)}</span></span>
    ${f.note ? html`<span class="fact-note">${f.note}</span>` : ''}
    ${decideMark(app, q)}
  </li>`;
}

function familySection(app, id) {
  const { model } = app;
  const groups = [];
  const parents = model.parentsOf(id);
  if (parents.length) {
    groups.push(html`<div class="family-group"><h3>Parents</h3><ul class="list">${parents.map((p) => html`<li>${personRow(app, p, { size: 40 })}</li>`)}</ul></div>`);
  }
  const unions = model.unionsFor(id);
  const partners = unions.map((u) => ({ u, id: u.partners.find((x) => x !== id) })).filter((x) => x.id && model.get(x.id));
  if (partners.length) {
    groups.push(html`<div class="family-group"><h3>${partners.length > 1 ? 'Partners' : unions[0].kind === 'partnership' ? 'Partner' : 'Married to'}</h3><ul class="list">${partners.map(({ u, id: pid }) => {
      const bits = [];
      if (u.marriage?.date) bits.push(`married ${formatDate(u.marriage.date)}`);
      if (u.marriage?.place && !isLiving(model.get(pid)) && !isLiving(model.get(id))) bits.push(u.marriage.place);
      return html`<li>${personRow(app, pid, { size: 40, extra: bits.join(', ') })}</li>`;
    })}</ul></div>`);
  }
  const withKids = unions.filter((u) => (u.children || []).some((c) => model.get(c)));
  for (const u of withKids) {
    const other = u.partners.find((x) => x !== id);
    const title = withKids.length > 1 && other && model.get(other) ? `Children with ${nameParts(model.get(other)).given}` : 'Children';
    groups.push(html`<div class="family-group"><h3>${title} <span class="count">(${u.children.length})</span></h3><ul class="list">${u.children.filter((c) => model.get(c)).map((c) => html`<li>${personRow(app, c, { size: 40 })}</li>`)}</ul></div>`);
  }
  const sibs = model.siblingsOf(id);
  if (sibs.length) {
    groups.push(html`<div class="family-group"><h3>Brothers and sisters <span class="count">(${sibs.length})</span></h3><ul class="list">${sibs.map((s) => html`<li>${personRow(app, s, { size: 40 })}</li>`)}</ul></div>`);
  }
  if (!groups.length) return html`<p class="empty">No family links recorded yet.</p>`;
  return html`${groups}`;
}

// Who holds the original of a record page, from the record's own address. The National
// Library's licence asks for a notice naming the licence and a link to the image.
const NLI_TERMS = 'https://registers.nli.ie/terms_of_use_en.pdf';
function imageCredit(r) {
  if (r.imageCredit) return html`${r.imageCredit}`;
  const url = String(r.url || '');
  if (/registers\.nli\.ie/.test(url)) return html`Image: National Library of Ireland, Catholic Parish Registers, reduced in size and used under the <a href="${NLI_TERMS}" target="_blank" rel="noopener noreferrer">NLI licence</a> for non-commercial use. <a href="${url}" target="_blank" rel="noopener noreferrer">The original page</a>.`;
  if (/nationalarchives\.ie/.test(url)) return html`Image: National Archives of Ireland, census returns. Shown here for the family’s private study.`;
  if (/irishgenealogy\.ie/.test(url)) return html`Image: General Register Office, from irishgenealogy.ie. Shown here for the family’s private study.`;
  if (/familysearch\.org/.test(url)) return html`Image: US National Archives passenger lists, from FamilySearch.`;
  return '';
}

function recordsSection(app, p, qs = []) {
  const records = Array.isArray(p.records) ? p.records : [];
  if (!records.length) {
    return html`<div class="empty"><strong>Nothing found yet</strong>Birth, marriage and death registers, census returns and other documents will appear here once they have been found and checked.</div>`;
  }
  return html`<div>${records.map((r) => {
    const lazy = !!(r.image && app.lazy?.[r.image]); // locked site: fetched and opened when it comes near
    const img = r.image ? (lazy ? '' : photoSrc(app, r.image)) : null;
    return html`<article class="record">
      <div class="record-title">${r.title || 'Record'}</div>
      ${r.citation ? html`<div class="record-cite">${r.citation}</div>` : ''}
      ${img != null ? html`<button type="button" class="record-img${lazy ? ' is-waiting' : ''}" data-lazy-file="${lazy ? r.image : ''}" data-imgview="${img}" data-caption="${[r.title, r.citation].filter(Boolean).join(' · ')}" data-href="${r.url || ''}" aria-label="Open the page full size: ${r.imageAlt || r.title || 'record image'}">
        ${lazy ? html`<img data-lazy-file="${r.image}" alt="${r.imageAlt || r.title || 'Record image'}">` : html`<img src="${img}" alt="${r.imageAlt || r.title || 'Record image'}" loading="lazy">`}
        <span class="record-img-open" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>Open full size</span>
      </button>
      <p class="record-credit">${imageCredit(r)}</p>` : ''}
      ${r.transcription ? html`<blockquote>${r.transcription}</blockquote>` : ''}
      <div class="record-meta">
        ${ratingFor(app, RATINGS.includes(r.rating) ? r.rating : 'probable', r.sources)}
        ${r.url ? html`<a href="${r.url}" target="_blank" rel="noopener noreferrer">See the record online</a>` : ''}
      </div>
      ${r.note ? html`<p class="fact-note">${r.note}</p>` : ''}
      ${decideMark(app, qs.find((q) => q.record === r))}
    </article>`;
  })}</div>`;
}

function memoriesSection(app, p) {
  const memories = Array.isArray(p.memories) ? p.memories : [];
  const stories = (app.model.tree.stories || []).filter((s) => (s.people || []).includes(p.id));
  if (!memories.length && !stories.length) {
    return html`<div class="empty"><strong>No family memories written down yet</strong>Know a story about ${nameParts(p).given}? Pass it on so it can be added here, in the words it was told.</div>`;
  }
  return html`${memories.map((m) => html`<figure class="memory">
      <p>${m.text}</p>
      <footer>${m.toldBy ? `Told by ${m.toldBy}` : 'Family memory'}${m.date ? `, ${formatDate(m.date)}` : ''}</footer>
    </figure>`)}
    ${stories.map((s) => html`<figure class="memory">
      ${s.title ? html`<p><strong>${s.title}</strong></p>` : ''}
      <p>${s.text}</p>
      <footer>${s.toldBy ? `Told by ${s.toldBy}` : 'Family story'}</footer>
    </figure>`)}`;
}

function timelineSection(app, p) {
  const events = (Array.isArray(p.timeline) ? p.timeline : []).filter((e) => e && (e.title || e.text));
  if (!events.length) return '';
  const sorted = [...events].sort((a, b) => (yearOf(a.date) ?? 9999) - (yearOf(b.date) ?? 9999));
  return html`<section aria-labelledby="h-timeline"><h2 id="h-timeline">Life in dates</h2>
    <ol class="timeline">${sorted.map((e) => html`<li><span class="tl-year">${yearOf(e.date) ?? ''}</span>
      <span class="tl-text">${e.title || e.text}${e.place ? `, ${e.place}` : ''} ${ratingFor(app, RATINGS.includes(e.rating) ? e.rating : app.model.meta.defaultRating || 'family', e.sources)}</span></li>`)}</ol></section>`;
}

function notesFor(app, p) {
  const notes = [];
  if (p.note) notes.push(p.note);
  for (const u of app.model.unionsFor(p.id)) if (u.note) notes.push(u.note);
  const pu = app.model.parentUnion.get(p.id);
  if (pu?.note && /placed here|without saying/i.test(pu.note)) notes.push(pu.note);
  return notes.map(smartQuotes);
}

function citedSources(app, p) {
  const ids = new Set([p.source || app.model.meta.defaultSource].filter(Boolean));
  for (const f of p.facts || []) for (const s of f.sources || []) ids.add(s);
  for (const r of p.records || []) for (const s of r.sources || []) ids.add(s);
  return [...ids].map((id) => app.model.sources.get(id)).filter(Boolean);
}

// "About this source": the website or archive it came from, on the Sources page.
function aboutSource(app, s) {
  const archive = app.archiveOf?.get(s.id);
  return archive ? html` · <a class="about-source" href="#/sources/${archive}?s=${encodeURIComponent(s.id)}">About this source</a>` : '';
}

export function renderPerson(app, id) {
  const { model } = app;
  const p = model.get(id);
  if (!p) return html`<div class="person"><h1 class="person-name" tabindex="-1">Not found</h1><p>There is no one with that link in the tree.</p></div>`;
  const rel = app.rel(id);
  const living = isLiving(p);
  const parts = nameParts(p);
  const facts = factsFor(model, p);
  const aka = [];
  if (!living && p.birthSurname && p.birthSurname !== p.surname) aka.push(`born ${[p.given, p.birthSurname].join(' ')}`);
  if (p.known && p.known !== parts.given) aka.push(`known as ${p.known}`);
  const isViewer = id === app.viewerId;
  // No years at all: the estimated birth year, marked as one; a tap shows why.
  const est = !lifeYears(p) ? birthEstimate(model, id) : null;
  const estT = est ? estToggle(app, id, est, id) : null;

  const head = html`<div class="person-head">
    ${avatar(app, p, null)}
    <div>
      <p class="person-rel">${rel.text}</p>
      <h1 class="person-name" id="person-title" tabindex="-1">${displayName(p)}</h1>
      ${aka.length ? html`<p class="person-aka">${aka.join(' · ')}</p>` : ''}
      ${lifeYears(p) ? html`<p class="person-years">${lifeYears(p)}</p>` : ''}
      ${estT ? html`<p class="person-years">Born ${estT.button} <span class="est-word">estimated</span></p>${estT.line}` : ''}
    </div>
    <button type="button" class="share-btn" data-share aria-label="Share ${parts.given}’s page" title="Share this page"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6"/></svg></button>
  </div>`;

  // Short labels to keep the card compact; the full meaning is the tooltip and the spoken label.
  const fullTree = `Open the tree centred on ${parts.given}`;
  const fullOnly = `Show only ${parts.given}’s ancestors and descendants in the tree`;
  const fullAs = `See the tree as ${parts.given}: every card is labelled by its relationship to ${parts.given}`;
  const fullLine = `${parts.given}’s line, generation by generation`;
  const actions = html`<div class="person-actions${isViewer ? ' is-three' : ''}">
    <a class="btn btn-quiet" href="#/tree/${id}" title="${fullTree}" aria-label="${fullTree}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/></svg>Show in tree</a>
    <a class="btn btn-quiet" href="#/tree/only/${id}" title="${fullOnly}" aria-label="${fullOnly}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2.5" width="6" height="4.5" rx="1"/><rect x="9" y="9.75" width="6" height="4.5" rx="1"/><rect x="9" y="17" width="6" height="4.5" rx="1"/><path d="M12 7v2.75M12 14.25V17"/></svg>Direct family</a>
    ${isViewer ? '' : html`<button type="button" class="btn btn-quiet" data-view-as="${id}" title="${fullAs}" aria-label="${fullAs}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6.5 9.5-6.5S21.500 12 21.500 12s-3.5 6.5-9.5 6.500S2.500 12 2.500 12z"/><circle cx="12" cy="12" r="2.800"/></svg>View as ${parts.given}</button>`}
    <a class="btn btn-quiet" href="#/line/${id}" title="${fullLine}" aria-label="${fullLine}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="5" r="1.800"/><circle cx="6" cy="12" r="1.800"/><circle cx="6" cy="19" r="1.800"/><path d="M6 6.800v3.400M6 13.800v3.400M11 5h8M11 12h8M11 19h8"/></svg>${parts.given}’s line</a>
  </div>`;

  if (living) {
    const born = facts.find((f) => f.type === 'birth');
    return html`<div class="person">
      ${head}
      ${actions}
      ${app.newSince?.get(id)?.state === 'person' ? personNewLine(app, id) : ''}
      ${born ? html`<section aria-labelledby="h-facts"><h2 id="h-facts">What we know</h2><ul class="fact-list">${factRow(app, { ...born, date: String(yearOf(born.date) ?? ''), place: null })}</ul></section>` : ''}
      <section aria-labelledby="h-family"><h2 id="h-family">Family</h2>${familySection(app, id)}</section>
      <p class="private-note">${parts.given} is living, so only a first name, birth year, wedding date and place in the family are shown.</p>
      ${suggestSection(app, id)}
    </div>`;
  }

  for (const u of model.unionsFor(id)) {
    if (!u.marriage) continue;
    const other = u.partners.find((x) => x !== id);
    facts.push({
      type: 'marriage', label: 'Married',
      value: [other && model.get(other) ? `To ${displayName(model.get(other))}` : '', u.marriage.date ? formatDate(u.marriage.date) : ''].filter(Boolean).join(', '),
      place: u.marriage.place, placeId: u.marriage.placeId, rating: RATINGS.includes(u.marriage.rating) ? u.marriage.rating : model.meta.defaultRating || 'family',
      sources: u.marriage.sources || [],
    });
  }
  // Open questions about this person: on their fact, record, or on their own.
  const qs = (app.questions || []).filter((q) => !q.decided && q.people.includes(id));
  const qFor = (f) => qs.find((q) => q.fact && q.fact === f.origin) || null;
  const loose = qs.filter((q) => !q.fact && !q.record);
  const looking = (app.looking || []).filter((q) => !q.decided && q.people.includes(id));
  const photoNote = typeof p.photo === 'object' && p.photo ? [p.photo.caption, p.photo.credit && `Photo: ${p.photo.credit}`].filter(Boolean).join('. ') : '';
  const notes = notesFor(app, p);
  const sources = citedSources(app, p);
  return html`<div class="person">
    ${head}
    ${photoNote ? html`<p class="fact-source" style="margin-top:12px">${photoNote}</p>` : ''}
    ${p.summary ? html`<p class="person-summary">${p.summary}</p>` : ''}
    ${actions}
    ${qs.length ? html`<p class="decide-line"><span class="q-dot" aria-hidden="true">?</span><a href="${qs.length === 1 ? `#/decide/${qs[0].id}` : '#/decide'}">${qs.length === 1 ? 'One thing' : `${qs.length} things`} here for you to decide</a></p>` : ''}
    ${loose.length ? html`<ul class="fact-list loose-q">${loose.map((q) => html`<li class="fact">${decideMark(app, q)}</li>`)}</ul>` : ''}
    <section aria-labelledby="h-facts"><h2 id="h-facts">What we know</h2>
      ${personNewLine(app, id)}
      ${facts.length
        ? html`<ul class="fact-list">${facts.map((f) => factRow(app, f, qFor(f)))}</ul>
          <details class="rating-help"><summary>What do these labels mean?</summary>
            ${ratingLegend(model.meta, { sources: true })}</details>`
        : html`<div class="empty"><strong>No dates or places recorded yet</strong>${app.newSince?.get(id)?.state === 'person' ? `${parts.given} is known only from the record above, which gives the name and place in the family.` : `The 2023 document gives ${parts.given}’s name and place in the family.`} Dates will be added as they are found.</div>`}
    </section>
    <section aria-labelledby="h-family"><h2 id="h-family">Family</h2>${familySection(app, id)}</section>
    ${lifetimeSection(app, p)}
    ${timelineSection(app, p)}
    <section aria-labelledby="h-records"><h2 id="h-records">Records${Array.isArray(p.records) && p.records.length ? html`<span class="count">${plural(p.records.length, 'record')}</span>` : ''}</h2>${recordsSection(app, p, qs)}</section>
    <section aria-labelledby="h-memories"><h2 id="h-memories">Family memories</h2>${memoriesSection(app, p)}</section>
    ${looking.length ? html`<section aria-labelledby="h-looking"><h2 id="h-looking">Still looking for</h2>
      <p class="looking-sub">Not yet answered by the records. If you know, or know who might, ${app.model.meta.contactName ? `tell ${app.model.meta.contactName}` : 'please say'}.</p>
      <ul class="fact-list loose-q">${looking.map((q) => html`<li class="fact">${lookingMark(app, q)}</li>`)}</ul></section>` : ''}
    ${notes.length ? html`<section aria-labelledby="h-notes"><h2 id="h-notes">Notes on this entry</h2><ul class="notes">${notes.map((n) => html`<li>${n}</li>`)}</ul></section>` : ''}
    ${sources.length ? html`<section aria-labelledby="h-sources"><h2 id="h-sources">Sources</h2><ul class="notes">${sources.map((s) => html`<li><strong>${s.title}</strong>${s.collection ? `, ${s.collection}` : ''}${s.date ? `, ${s.date}` : ''}${s.note ? html`. ${s.note}` : ''}${s.url ? html` <a href="${s.url}" target="_blank" rel="noopener noreferrer">Link</a>` : ''}${aboutSource(app, s)}</li>`)}</ul></section>` : ''}
    ${suggestSection(app, id)}
  </div>`;
}

