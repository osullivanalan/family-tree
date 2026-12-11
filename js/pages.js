// Home, search and the direct line. Everything on these pages is derived
// from tree.json, so it stays right as research adds people and records.

import {
  RATINGS, ancestorLines, displayName, factsFor, formatDate, generationCount, isLiving,
  lifeYears, nameParts, normalise, parseDate, shortYear, smartQuotes, yearOf,
} from './model.js';
import { esc, html, joinNames, personRow, plural, raw, ratingBadge } from './ui.js';
import { birthEstimate, estReason, estSentence } from './estimates.js';
import { generalMailto } from './suggest.js';
import { placesWithEntries } from './timeline.js';
import { homeDecideCard, homeNewSection } from './decide.js';

// ---------- shared derivations ----------

function birthKey(p) {
  const d = parseDate(p.born);
  if (!d) return null;
  return d.year * 10000 + (d.month || 0) * 100 + (d.day || 0);
}

export function earliestAndNewest(model) {
  const dated = [...model.people.values()].filter((p) => birthKey(p) != null);
  dated.sort((a, b) => birthKey(a) - birthKey(b));
  return { earliest: dated[0], newest: dated[dated.length - 1] };
}

// The viewer's ancestor lines, one per distinct top couple.
export function directLines(model, id) {
  const all = ancestorLines(model, id).filter((l) => l.length > 1);
  const kept = [];
  const inKept = new Set();
  for (const line of all) {
    const top = line[0];
    const partnerInKept = model.partnersOf(top).some(({ id: p }) => inKept.has(p));
    if (inKept.has(top) || partnerInKept) continue;
    kept.push(line);
    for (const x of line) inKept.add(x);
  }
  return kept;
}

function firstNameCounts(model) {
  const counts = new Map();
  for (const p of model.people.values()) {
    const g = (p.given || '').split(/\s+/)[0];
    if (!g) continue;
    counts.set(g, (counts.get(g) || 0) + 1);
  }
  return [...counts.entries()].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function parentsPhrase(app, id) {
  const ps = app.model.parentsOf(id).map((x) => nameParts(app.model.get(x)).given);
  if (!ps.length) return '';
  return `${app.model.sexWord(id, 'son', 'daughter', 'child')} of ${joinNames(ps)}`;
}

// Who compiled the family's document, as this reader would say it: "you", "your father"
// plus their first name, or a name. From meta.compiledBy (a person id), else the document's source note.
export function compilerPhrase(app) {
  const { model } = app;
  const id = model.meta.compiledBy;
  if (id && model.get(id)) {
    if (id === app.viewerId) return 'you';
    const rel = app.rel(id);
    const given = nameParts(model.get(id)).given;
    return rel.kind === 'none' || !rel.text ? given : `${rel.text[0].toLowerCase()}${rel.text.slice(1)} ${given}`;
  }
  const note = model.sources.get(model.meta.defaultSource)?.note || '';
  const m = /Compiled by ([^.]+)/.exec(note);
  return m ? m[1] : 'the family';
}

function coupleName(model, u) {
  return joinNames(u.partners.filter((x) => model.get(x)).map((x) => displayName(model.get(x))));
}

// ---------- home ----------

export function renderHome(app) {
  const { model } = app;
  const meta = model.meta;
  const people = model.people.size;
  const gens = generationCount(model);
  const { earliest, newest } = earliestAndNewest(model);
  const viewer = model.get(app.viewerId);
  const vName = nameParts(viewer).given;
  const lines = directLines(model, app.viewerId);
  const line = lines[0] || [app.viewerId];
  const top = model.get(line[0]);
  const names = firstNameCounts(model).slice(0, 3);
  const biggest = [...model.unions.values()].filter((u) => u.children?.length).sort((a, b) => b.children.length - a.children.length).slice(0, 3);

  const newestPeople = [...model.people.values()].filter((p) => birthKey(p) != null).sort((a, b) => birthKey(b) - birthKey(a)).slice(0, 3);

  // Evidence: how many facts sit at each rating.
  const counts = Object.fromEntries(RATINGS.map((r) => [r, 0]));
  for (const p of model.people.values()) for (const f of factsFor(model, p)) counts[f.rating] = (counts[f.rating] || 0) + 1;
  for (const p of model.people.values()) for (const r of p.records || []) if (RATINGS.includes(r.rating)) counts[r.rating]++;
  const totalFacts = RATINGS.reduce((s, r) => s + counts[r], 0);

  const notes = (meta.notes || []).map((n) => (typeof n === 'string' ? { text: n } : n));
  const renamed = [...model.people.values()].filter((p) => p.birthSurname && p.birthSurname !== p.surname);
  const mainSource = model.sources.get(meta.defaultSource);

  const nameTitle = (meta.title || 'The family').replace(/^The /, '');
  return html`<div class="page">
    <p class="eyebrow">A family history</p>
    <h1 tabindex="-1">${meta.title || 'The family tree'}</h1>
    <p class="lede">${people} people across ${gens} generations, from ${displayName(earliest)}, born ${formatDate(earliest.born)}, to ${displayName(newest)}, born in ${yearOf(newest.born)}.</p>

    <div class="facts-strip" role="list">
      <div role="listitem"><div class="num">${people}</div><div class="what">people</div></div>
      <div role="listitem"><div class="num">${gens}</div><div class="what">generations</div></div>
      <div role="listitem"><div class="num">${shortYear(earliest.born)}</div><div class="what">earliest known birth</div></div>
    </div>

    <p class="lede" style="font-size:20px">Every name is shown by how it is related to you, ${vName}. <a href="#" data-pick-viewer>Not ${vName}? Choose who you are</a>.</p>

    <nav class="ways" aria-label="Ways in">
      <a class="way way-primary" href="#/tree">
        <span class="way-title">Open the family tree</span>
        <span class="way-desc">Start around you: your parents and grandparents above, brothers and sisters beside you, children and grandchildren below.</span>
        <span class="way-go">Open the tree →</span>
      </a>
      ${homeDecideCard(app)}
      ${model.tree.today?.listed ? html`<a class="way way-today" href="#/christmas">
        <span class="way-title">${model.tree.today.kicker || model.tree.today.title}</span>
        <span class="way-desc">${model.tree.today.title}: the family as it is now, household by household.</span>
        <span class="way-go">Open →</span>
      </a>` : ''}
      ${line.length > 1 ? html`<a class="way" href="#/line">
        <span class="way-title">From ${displayName(top)} to you</span>
        <span class="way-desc">${plural(line.length, 'generation')}, one after another, told as a story.</span>
        <span class="way-go">Follow your line →</span>
      </a>` : ''}
      <a class="way" href="#/search">
        <span class="way-title">Find someone</span>
        <span class="way-desc">${names.length ? `Names repeat: there are ${joinNames(names.map(([n, c]) => `${c} ${n}s`))}. Search shows each with their years and place in the family.` : 'Search by name.'}</span>
        <span class="way-go">Search →</span>
      </a>
      <div class="way way-split">
        <a class="way-main" href="#/branches">
          <span class="way-title">The whole family</span>
          <span class="way-desc">All ${people} people as a list of branches, reading top to bottom. Open the families you want to see.</span>
          <span class="way-go">See every branch →</span>
        </a>
        <a class="way-alt" href="#/tree/all">Or the whole family as one big chart</a>
      </div>
    </nav>

    ${notes.length ? html`<section class="section" aria-labelledby="h-name">
      <h2 id="h-name">The name</h2>
      ${notes.map((n) => html`<figure class="quote">
        <blockquote>${smartQuotes(n.text.replace(/\s*\(Note on the 2023 document\.\)\s*$/, ''))}</blockquote>
        <figcaption>Note on ${mainSource ? `the ${mainSource.date} family tree document` : 'the family tree'}${mainSource?.note && /Compiled by ([^.]+)/.test(mainSource.note) ? `, compiled by ${mainSource.note.match(/Compiled by ([^.]+)/)[1]}` : ''}.</figcaption>
        ${ratingBadge(meta.defaultRating || 'family', meta)}
      </figure>`)}
      ${renamed.length ? html`<ul class="list" style="margin-top:18px">${renamed.map((p) => html`<li>${personRow(app, p.id, { extra: `born ${p.birthSurname}` })}</li>`)}</ul>` : ''}
    </section>` : ''}

    ${biggest.length ? html`<section class="section" aria-labelledby="h-families">
      <h2 id="h-families">The largest families</h2>
      <p class="sub">Couples with the most children recorded.</p>
      <ul class="list">${biggest.map((u) => {
        const lead = u.partners.find((x) => model.parentUnion.has(x)) || u.partners[0];
        return html`<li><a class="row-link" href="#/person/${lead}">
          <span class="row-side" style="font:520 30px/1 var(--serif);color:var(--ink);min-width:44px;text-align:center">${u.children.length}</span>
          <span class="row-main"><span class="row-name">${coupleName(model, u)}</span>
            <span class="row-meta">${u.children.length} children: ${joinNames(u.children.slice(0, 4).map((c) => nameParts(model.get(c)).given))}${u.children.length > 4 ? ' and more' : ''}</span>
            <span class="row-rel">${nameParts(model.get(lead)).given}: ${app.rel(lead).text.replace(/^Your /, 'your ')}</span></span>
          <span class="chev" aria-hidden="true"></span></a></li>`;
      })}</ul>
    </section>` : ''}

    ${homeNewSection(app) || html`<section class="section" aria-labelledby="h-new">
      <h2 id="h-new">Newest in the family</h2><p class="sub">The most recent births recorded.</p>
      <ul class="list">${newestPeople.map((p) => html`<li>${personRow(app, p.id)}</li>`)}</ul>
    </section>`}

    <section class="section" aria-labelledby="h-evidence">
      <h2 id="h-evidence">How sure are we?</h2>
      <p class="sub">${counts.family === totalFacts
        ? `Every fact here so far is as ${compilerPhrase(app)} recorded it in the ${mainSource?.date || ''} document. As records are found and checked, each fact will say so.`.replace('  ', ' ')
        : `Each fact carries one of these labels, so you can see what has been checked against a record.`}</p>
      <div class="ratings-explained">${RATINGS.map((r) => html`<div>${ratingBadge(r, meta)}<span>${meta.ratings?.[r] || ''}</span><span class="count">${plural(counts[r], 'fact')}</span></div>`)}</div>
      ${model.tree.archives?.length ? html`<p class="home-sources"><a href="#/sources">Where the records come from</a>: the websites and archives behind these facts, and how to search them yourself.</p>` : ''}
    </section>

    ${meta.contactEmail ? html`<p class="suggest-home">Anyone in the family can send ${meta.contactName || 'us'} corrections, memories and photos: open any person and use “Know something more?” at the bottom of their page, or <a href="${generalMailto(model)}">email ${meta.contactName || 'the family'}</a>.</p>` : ''}

    <p class="footer-note">${mainSource ? `${mainSource.title}${mainSource.note ? `. ${mainSource.note.split('.')[0]}.` : ''}` : ''} ${meta.updated ? `Last updated ${formatDate(meta.updated)}.` : ''}${model.tree.archives?.length ? html` <a href="#/sources">Sources</a>: where the records come from.` : ''}</p>
  </div>`;
}

// ---------- search ----------

function searchable(p) {
  const fields = isLiving(p) ? [nameParts(p).given, p.known] : [p.given, p.surname, p.known, p.birthSurname];
  return normalise(fields.filter(Boolean).join(' ')).split(/[\s-]+/);
}

// Does a person match what was typed? Same rules as search (living people by first name only).
export function matchesName(p, q) {
  const tokens = normalise(q).split(/[\s-]+/).filter(Boolean);
  if (!tokens.length) return false;
  const words = searchable(p);
  return tokens.every((t) => words.some((w) => w.startsWith(t)));
}

export function searchPeople(model, q) {
  const tokens = normalise(q).split(/[\s-]+/).filter(Boolean);
  if (!tokens.length) return [];
  const out = [];
  for (const p of model.people.values()) {
    const words = searchable(p);
    if (!tokens.every((t) => words.some((w) => w.startsWith(t)))) continue;
    const exact = tokens.every((t) => words.includes(t));
    out.push({ p, score: exact ? 0 : 1 });
  }
  out.sort((a, b) => a.score - b.score || (yearOf(a.p.born) ?? 3000) - (yearOf(b.p.born) ?? 3000) || model.order.get(a.p.id) - model.order.get(b.p.id));
  return out.map((x) => x.p);
}

function highlight(name, q) {
  const tokens = normalise(q).split(/[\s-]+/).filter(Boolean);
  return name.split(/(\s+|-)/).map((w) => {
    const n = normalise(w);
    const t = tokens.find((tk) => n.startsWith(tk));
    if (!t || !w.trim()) return esc(w);
    // Accents and apostrophes make lengths differ; mark the whole word when unsure.
    const len = normalise(w.slice(0, t.length)) === t ? t.length : w.length;
    return `<mark>${esc(w.slice(0, len))}</mark>${esc(w.slice(len))}`;
  }).join('');
}

// Places on the map whose name, modern name or any other spelling has a word starting with every word typed.
export function searchPlaces(places, q) {
  const tokens = normalise(q).split(/[\s,-]+/).filter(Boolean);
  if (!tokens.length) return [];
  return (places || []).filter(({ place }) => {
    const words = [place.name, place.modern, ...(place.match || [])].filter(Boolean)
      .flatMap((s) => normalise(s).split(/[\s,()-]+/)).filter(Boolean);
    return tokens.every((t) => words.some((w) => w.startsWith(t)));
  });
}

function placeResultsHtml(app, q) {
  const found = searchPlaces(placesWithEntries(app.timeline || []), q);
  if (!found.length) return html``;
  const years = (x) => (x.first == null ? '' : x.first === x.last ? String(x.first) : `${x.first}–${x.last}`);
  return html`<p class="search-count" role="status">${found.length === 1 ? 'One place' : `${found.length} places`} on the map</p>
    <ul class="list">${found.map((x) => html`<li><a class="row-link" href="#/map/${x.place.id}">
      <span class="avatar" aria-hidden="true" style="--size:40px"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg></span>
      <span class="row-main"><span class="row-name">${raw(highlight(x.place.name, q))}</span>
      <span class="row-meta">${[x.place.modern ? `now ${x.place.modern}` : '', years(x), plural(x.entries.length, 'event')].filter(Boolean).join(' · ')}</span></span>
      <span class="chev" aria-hidden="true"></span></a></li>`)}</ul>`;
}

export function searchResultsHtml(app, q, { asButtons = false } = {}) {
  const { model } = app;
  const results = searchPeople(model, q);
  if (!q.trim()) return html``;
  const placesHtml = asButtons ? html`` : placeResultsHtml(app, q);
  if (!results.length) return placesHtml.__raw ? placesHtml : html`<p class="search-count">No one${asButtons ? '' : ' and no place'} called “${q}” in the tree yet. Try a first name, a surname or a place, or fewer letters.</p>`;
  const row = (p) => {
    const extra = parentsPhrase(app, p.id);
    if (!asButtons) return html`<li>${personRow(app, p.id, { extra, nameHtml: highlight(displayName(p), q) })}</li>`;
    return html`<li><button type="button" class="row-link" data-choose="${p.id}">
      <span class="avatar" aria-hidden="true" style="--size:40px">${(nameParts(p).given[0] || '').toUpperCase()}</span>
      <span class="row-main"><span class="row-name">${raw(highlight(displayName(p), q))}</span>
      <span class="row-meta">${[lifeYears(p), extra].filter(Boolean).join(' · ')}</span></span>
      <span class="chev" aria-hidden="true"></span></button></li>`;
  };
  return html`<p class="search-count" role="status">${results.length === 1 ? 'One person' : `${results.length} people`} found</p>
    <ul class="list">${results.map(row)}</ul>${placesHtml}`;
}

export function renderSearch(app, q) {
  const names = firstNameCounts(app.model).slice(0, 8);
  return html`<div class="page page-narrow">
    <h1 tabindex="-1">Find someone or somewhere</h1>
    <p class="lede" style="font-size:20px">Type any part of a first name, a surname or a place. People are shown with their years and how they are related to you; places open on the map.</p>
    <form class="search-box" role="search" onsubmit="return false">
      <label class="visually-hidden" for="q">Name or place</label>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5.5 5.5"/></svg>
      <input class="field" id="q" type="search" autocomplete="off" spellcheck="false" placeholder="For example, ${names[0]?.[0] || nameParts(app.model.get(app.viewerId)).given}" value="${q}">
    </form>
    <div id="search-results">${searchResultsHtml(app, q)}</div>
    ${names.length ? html`<div id="search-names" ${q ? raw('hidden') : ''}>
      <h2 class="search-group-title">Names that repeat in the family</h2>
      <div class="line-tabs">${names.map(([n, c]) => html`<a href="#/search?q=${encodeURIComponent(n)}">${n} <span style="color:var(--ink-3);margin-left:6px">${c}</span></a>`)}</div>
    </div>` : ''}
  </div>`;
}

// ---------- the direct line ----------

export function renderLine(app, id) {
  const { model } = app;
  const subject = model.get(id);
  const lines = directLines(model, id);
  const isViewer = id === app.viewerId;
  const sName = nameParts(subject).given;
  if (!lines.length) {
    return html`<div class="page page-narrow"><h1 tabindex="-1">${isViewer ? 'Your line' : `${sName}’s line`}</h1>
      <p class="lede">No parents are recorded yet for ${displayName(subject)}, so there is no line to follow back. ${model.partnersOf(id).length ? 'Their partner’s line may be in the tree.' : ''}</p></div>`;
  }
  const which = Math.min(Number(app.route.query.get('n') || 0), lines.length - 1);
  const line = lines[which];
  const top = model.get(line[0]);

  const items = line.map((pid, i) => {
    const p = model.get(pid);
    const next = line[i + 1];
    const rel = app.rel(pid);
    const living = isLiving(p);
    const bits = [];
    if (!living) {
      if (p.born) bits.push(`Born ${formatDate(p.born)}${p.birthPlace ? ` in ${p.birthPlace}` : ''}.`);
      if (p.died) bits.push(`Died ${formatDate(p.died)}${p.deathPlace ? ` in ${p.deathPlace}` : ''}.`);
      if (p.birthSurname && p.birthSurname !== p.surname) bits.push(`Born with the surname ${p.birthSurname}.`);
    } else if (p.born) {
      bits.push(`Born ${yearOf(p.born)}.`);
    }
    let family = '';
    if (next) {
      const u = model.parentUnion.get(next);
      const partner = u?.partners.find((x) => x !== pid);
      const kids = (u?.children || []).filter((c) => model.get(c));
      const nextName = nameParts(model.get(next)).given;
      const partnerLink = partner ? `<a href="#/person/${esc(partner)}">${esc(displayName(model.get(partner)))}</a>` : '';
      const nextLink = `<a href="#/person/${esc(next)}">${esc(nextName)}</a>`;
      if (partner) family += `With ${partnerLink}, ${model.sexWord(pid, 'he', 'she', 'they')} had `;
      else family += `${esc(nameParts(p).given)} had `;
      family += kids.length > 1 ? `${kids.length} children, among them ${nextLink}.` : `a ${esc(model.sexWord(next, 'son', 'daughter', 'child'))}, ${nextLink}.`;
    }
    // The last of the line, when they have died: who they left behind (living family only), and a farewell.
    if (!next && !living) {
      const left = [...new Set([...model.unionsFor(pid).flatMap((u) => [...u.partners.filter((x) => x !== pid), ...(u.children || [])])])]
        .filter((x) => isLiving(model.get(x)));
      const links = left.map((x) => `<a href="#/person/${esc(x)}">${esc(displayName(model.get(x)))}</a>`);
      if (links.length) family += `Survived by ${links.length > 1 ? `${links.slice(0, -1).join(', ')} and ${links.at(-1)}` : links[0]}.`;
    }
    const memories = !living && Array.isArray(p.memories) ? p.memories : [];
    const year = shortYear(p.born);
    // No birth year: the estimate (estimates.js), marked as one and explained in words.
    const est = !year ? birthEstimate(model, pid) : null;
    if (est) bits.unshift(`No record gives ${nameParts(p).given}’s birth; about ${est.year} is an estimate, ${estReason(model, pid, est)}.`);
    return html`<li class="${pid === app.viewerId ? 'is-you' : ''}">
      <div class="story-year">${year || (est ? html`<span class="est" title="${estSentence(model, pid, est)}"><span aria-hidden="true">~</span><span class="visually-hidden">about </span>${est.year}<span class="visually-hidden">, an estimate</span></span>` : '—')}${!living && p.died ? html`<small>to ${shortYear(p.died)}</small>` : ''}</div>
      <div class="story-body">
        <p class="story-rel">${rel.text}</p>
        <h2 class="story-name"><a href="#/person/${pid}">${displayName(p)}</a></h2>
        <p class="story-text">${bits.join(' ')} ${raw(family)}</p>
        ${!living && p.summary ? html`<p class="story-text" style="margin-top:8px">${p.summary}</p>` : ''}
        ${memories.map((m) => html`<figure class="memory"><p>${m.text}</p><footer>${m.toldBy ? `Told by ${m.toldBy}` : 'Family memory'}${m.date ? `, ${formatDate(m.date)}` : ''}</footer></figure>`)}
        ${!next && !living && p.died ? html`<p class="story-rip">Rest in peace.</p>` : ''}
        ${!living && (p.born || p.died) ? html`<p class="story-gen">${ratingBadge(factsFor(model, p)[0]?.rating || 'family', model.meta)}</p>` : ''}
      </div>
    </li>`;
  });

  return html`<div class="page page-narrow" data-person-sheet>
    <p class="eyebrow">${isViewer ? 'Your line' : `${displayName(subject)}’s line`}</p>
    <h1 tabindex="-1">From ${displayName(top)} to ${isViewer ? 'you' : sName}</h1>
    <p class="lede">${plural(line.length, 'generation')}, parent to child${top.born ? `, beginning about ${yearOf(top.born)}` : birthEstimate(model, top.id) ? `, beginning around ${birthEstimate(model, top.id).year} (an estimate)` : ''}.</p>
    ${lines.length > 1 ? html`<nav class="line-tabs" aria-label="Lines">${lines.map((l, i) => html`<a href="#/line/${id}?n=${i}" aria-current="${i === which ? 'true' : 'false'}">Through ${displayName(model.get(l[0]))}</a>`)}</nav>` : ''}
    <ol class="story">${items}</ol>
    <p><a class="btn" href="#/tree/${id}">See ${isViewer ? 'your' : `${sName}’s`} line in the tree</a></p>
  </div>`;
}

